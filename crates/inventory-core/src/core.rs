//! `Core` owns the database connection and the app's folders. All access goes through `read` and
//! `write`; `write` bumps a generation counter that the backup scheduler and the Drive snapshot
//! watch.

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Mutex, MutexGuard, PoisonError};

use rusqlite::Connection;

use crate::backup;
use crate::db;
use crate::error::{CoreError, Result};
use crate::library::Library;
use crate::model::{BackupEntry, MigrationReport};
use crate::schema;
use crate::sync::SyncStatus;

pub const DB_FILE_NAME: &str = "component_inventory.db";

#[derive(Debug, Clone)]
pub struct Paths {
    pub data_dir: PathBuf,
    pub db_path: PathBuf,
    pub backups_dir: PathBuf,
    pub images_dir: PathBuf,
}

impl Paths {
    pub fn new(data_dir: &Path) -> Paths {
        Paths {
            data_dir: data_dir.to_path_buf(),
            db_path: data_dir.join(DB_FILE_NAME),
            backups_dir: data_dir.join("backups"),
            images_dir: data_dir.join("images"),
        }
    }
}

/// What `Core::write_with_backup` did. `generation` is the state right after the change: as long as
/// the core is still at it, restoring `backup` takes back this change and nothing else.
pub struct Backed<T> {
    pub value: T,
    pub backup: BackupEntry,
    pub generation: u64,
}

pub struct Core {
    conn: Mutex<Connection>,
    pub paths: Paths,
    pub library: Library,
    generation: AtomicU64,
    /// After an undo, the generation whose data is back. Steps are undone one after another with it.
    same_as: Mutex<std::collections::HashMap<u64, u64>>,
    synced_generation: AtomicU64,
    backed_up_generation: AtomicU64,
    pub(crate) sync: Mutex<SyncStatus>,
    /// Held while a Drive copy is written: the timer, the button and closing the app take turns.
    pub(crate) syncing: Mutex<()>,
    pub migration: Option<MigrationReport>,
}

impl Core {
    /// Opens (or creates) the database in `data_dir`. An old database is copied to
    /// `backups/pre-migration-v<n>-<time>.db` before it is migrated.
    pub fn open(data_dir: &Path, library_path: Option<PathBuf>) -> Result<Core> {
        let paths = Paths::new(data_dir);
        std::fs::create_dir_all(&paths.data_dir)?;
        std::fs::create_dir_all(&paths.backups_dir)?;
        std::fs::create_dir_all(&paths.images_dir)?;
        let existed = paths.db_path.is_file();
        let mut conn = db::open(&paths.db_path)?;
        let mut pre_backup: Option<BackupEntry> = None;
        if existed && schema::needs_migration(&conn)? {
            let from = db::user_version(&conn)?;
            pre_backup = Some(backup::create_before_migration(&conn, &paths.backups_dir, from)?);
        }
        db::use_single_file(&conn);
        let mut report = schema::migrate(&mut conn)?;
        report.backup_path = pre_backup.map(|b| b.path);
        let migration = (report.from_version != report.to_version || !existed).then_some(report);
        Ok(Core {
            conn: Mutex::new(conn),
            paths,
            library: Library::new(library_path.unwrap_or_default()),
            generation: AtomicU64::new(0),
            same_as: Mutex::default(),
            synced_generation: AtomicU64::new(0),
            backed_up_generation: AtomicU64::new(0),
            sync: Mutex::new(SyncStatus { state: "off".into(), ..Default::default() }),
            syncing: Mutex::new(()),
            migration,
        })
    }

    /// For a database that cannot be opened: moves it aside, puts a backup in its place and opens
    /// that. When the backup does not open either, everything is as it was before.
    pub fn open_from_backup(data_dir: &Path, library_path: Option<PathBuf>, file_name: &str) -> Result<Core> {
        let paths = Paths::new(data_dir);
        let copy = backup::resolve(&paths.backups_dir, file_name)?;
        backup::check(&copy)?;
        let moved = backup::replace_damaged(&paths.db_path, &copy)?;
        Core::open(data_dir, library_path).inspect_err(|_| backup::put_back(&paths.db_path, &moved))
    }

    /// A command that panicked rolled its transaction back while it unwound, so the connection is
    /// good to use; refusing every later command would only stop the owner's work.
    fn lock(&self) -> MutexGuard<'_, Connection> {
        self.conn.lock().unwrap_or_else(PoisonError::into_inner)
    }

    pub fn read<T>(&self, f: impl FnOnce(&Connection) -> Result<T>) -> Result<T> {
        f(&self.lock())
    }

    pub fn write<T>(&self, f: impl FnOnce(&mut Connection) -> Result<T>) -> Result<T> {
        self.write_step(f).map(|(out, _)| out)
    }

    /// Like `write`, and says which generation the change made: `take_back` wants it.
    pub fn write_step<T>(&self, f: impl FnOnce(&mut Connection) -> Result<T>) -> Result<(T, u64)> {
        let mut guard = self.lock();
        let out = f(&mut guard)?;
        Ok((out, self.next_generation(None)))
    }

    /// Writes the undo of the change that made generation `of`. When nothing else was written since,
    /// the data is that of the generation before it again, so an earlier step can still be undone.
    pub fn take_back<T>(&self, of: u64, f: impl FnOnce(&mut Connection) -> Result<T>) -> Result<T> {
        let mut guard = self.lock();
        let before = self.same_data(of).then(|| self.holds(of.saturating_sub(1)));
        let out = f(&mut guard)?;
        self.next_generation(before);
        Ok(out)
    }

    /// The generation whose data generation `g` has: its own, or an earlier one after an undo.
    fn holds(&self, g: u64) -> u64 {
        self.same_as.lock().unwrap_or_else(PoisonError::into_inner).get(&g).copied().unwrap_or(g)
    }

    /// Whether the data is still, or again, that of generation `g`. Only while the connection is locked.
    fn same_data(&self, g: u64) -> bool {
        self.holds(g) == self.holds(self.generation())
    }

    /// Counts a write while the connection is locked. `holds` is the generation whose data it brought back.
    fn next_generation(&self, holds: Option<u64>) -> u64 {
        let now = self.generation.fetch_add(1, Ordering::SeqCst) + 1;
        if let Some(before) = holds {
            self.same_as.lock().unwrap_or_else(PoisonError::into_inner).insert(now, before);
        }
        now
    }

    /// A backup and a change under one lock, so the backup is exactly the state before the change.
    /// `f` gets the backup's entry. A change that fails leaves no backup behind.
    pub fn write_with_backup<T>(&self, kind: &str, f: impl FnOnce(&mut Connection, &BackupEntry) -> Result<T>) -> Result<Backed<T>> {
        let mut guard = self.lock();
        let retention = crate::settings::get(&guard)?.backup_retention;
        let backup = backup::create(&guard, &self.paths.backups_dir, kind)?;
        let value = match f(&mut guard, &backup) {
            Ok(v) => v,
            Err(e) => {
                let _ = std::fs::remove_file(&backup.path);
                return Err(e);
            }
        };
        let generation = self.next_generation(None);
        drop(guard);
        // The change is made; old copies that could not be removed are no reason to report a failure.
        let _ = backup::prune(&self.paths.backups_dir, retention, Some(&backup.file_name));
        Ok(Backed { value, backup, generation })
    }

    /// Goes back to a backup. It is checked, copied aside and brought to today's schema first, so the
    /// inventory changes in one step and only to a state that works; until then nothing is touched.
    /// The settings stay as they are today: they describe this computer, not the parts.
    /// With `only_at`, refuses when anything was written since that generation. The backup in the result
    /// is what was there before, so the restore can be undone like any other change.
    pub fn restore(&self, file_name: &str, only_at: Option<u64>) -> Result<Backed<MigrationReport>> {
        let path = backup::resolve(&self.paths.backups_dir, file_name)?;
        backup::check(&path)?;
        let staged = backup::Staged::new(&path, &self.paths.data_dir)?;
        let mut guard = self.lock();
        if only_at.is_some_and(|g| !self.same_data(g)) {
            return Err(CoreError::Conflict("the inventory changed after this step".into()));
        }
        let retention = crate::settings::get(&guard)?.backup_retention;
        crate::settings::copy(&guard, staged.conn()?)?;
        let safety = backup::create(&guard, &self.paths.backups_dir, "pre-restore")?;
        backup::copy_pages(staged.conn()?, &mut guard)?;
        // The backup of a step was made right before it, so its data is that of the generation before.
        let generation = self.next_generation(only_at.map(|g| self.holds(g.saturating_sub(1))));
        drop(guard);
        let _ = backup::prune(&self.paths.backups_dir, retention, Some(file_name));
        Ok(Backed { value: staged.migration.clone(), backup: safety, generation })
    }

    /// Before the app closes: what changed since the last automatic backup and the last Drive copy is
    /// in both. An hour's work must not depend on the app staying open until the next timer.
    pub fn finish(&self) {
        let automatic = self.read(crate::settings::get).is_ok_and(|s| s.backup_interval_minutes > 0);
        if automatic {
            let _ = crate::api::auto_backup(self, crate::api::NoArgs {});
        }
        if self.needs_sync() {
            let _ = crate::api::sync_now(self, crate::api::NoArgs {});
        }
    }

    pub fn generation(&self) -> u64 {
        self.generation.load(Ordering::SeqCst)
    }

    pub fn needs_sync(&self) -> bool {
        self.generation() != self.synced_generation.load(Ordering::SeqCst)
    }

    pub(crate) fn mark_synced(&self, generation: u64) {
        self.synced_generation.store(generation, Ordering::SeqCst);
    }

    pub fn needs_auto_backup(&self) -> bool {
        self.generation() != self.backed_up_generation.load(Ordering::SeqCst)
    }

    pub(crate) fn mark_backed_up(&self, generation: u64) {
        self.backed_up_generation.store(generation, Ordering::SeqCst);
    }

    /// A consistent copy of the database into the backup folder, then pruning by retention.
    pub fn backup(&self, kind: &str) -> Result<BackupEntry> {
        let guard = self.lock();
        let generation = self.generation();
        let retention = crate::settings::get(&guard)?.backup_retention;
        let entry = backup::create(&guard, &self.paths.backups_dir, kind)?;
        drop(guard);
        if kind == "auto" {
            self.mark_backed_up(generation);
        }
        let _ = backup::prune(&self.paths.backups_dir, retention, Some(&entry.file_name));
        Ok(entry)
    }
}
