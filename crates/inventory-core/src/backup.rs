//! Backups: consistent copies made with `VACUUM INTO`, listed newest first, pruned by retention. A
//! backup is checked, copied aside and brought to today's schema before it replaces the inventory in
//! one step (`Core::restore`).
//!
//! File names: `backup_YYYYMMDD_HHMMSS-<kind>.db` (local time). The old app wrote
//! `backup_YYYYMMDD_HHMMSS.db`; those are listed as kind "legacy". Migration backups are
//! `pre-migration-v<from>-YYYYMMDD_HHMMSS.db` and are never pruned, nor are manual ones. Retention
//! only ever deletes the automatic backups this app wrote: legacy backups and any other `.db` file
//! in the folder are listed and left alone.

use rusqlite::{backup::Backup, Connection, OpenFlags};
use std::collections::BTreeSet;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard, PoisonError};
use std::time::Duration;

use crate::components::from_row;
use crate::db::{self, column_names, open_read_only, table_exists};
use crate::error::{invalid, CoreError, Result};
use crate::model::{BackupEntry, Component, MigrationReport};
use crate::schema;

/// "drive" is a copy taken out of the Drive folder before it is loaded.
pub const KINDS: &[&str] = &["auto", "manual", "pre-import", "pre-undo", "pre-bulk", "pre-restore", "pre-delete", "drive"];
/// The kinds retention may delete: the ones this app writes on its own.
const PRUNABLE: &[&str] = &["auto", "pre-import", "pre-undo", "pre-bulk", "pre-restore", "pre-delete"];
/// The newest backup of each of this many days stays, whatever number the owner chose to keep: one
/// busy afternoon must not push out last week.
const DAYS_KEPT: usize = 14;

fn stamp() -> String {
    chrono::Local::now().format("%Y%m%d_%H%M%S").to_string()
}

fn unique_path(dir: &Path, base: &str) -> PathBuf {
    let mut p = dir.join(format!("{base}.db"));
    let mut i = 2;
    while p.exists() {
        p = dir.join(format!("{base}_{i}.db"));
        i += 1;
    }
    p
}

/// `VACUUM INTO` writes a complete, consistent copy while the connection stays open. A copy that could
/// not be finished is removed again.
pub fn vacuum_into(conn: &Connection, target: &Path) -> Result<()> {
    if target.exists() {
        std::fs::remove_file(target)?;
    }
    let p = target.to_str().ok_or_else(|| invalid("the backup path is not valid text"))?;
    conn.execute("VACUUM INTO ?1", [p]).inspect_err(|_| {
        let _ = std::fs::remove_file(target);
    })?;
    Ok(())
}

/// The whole database behind `from`, page by page, in one step for whoever reads `to`.
pub fn copy_pages(from: &Connection, to: &mut Connection) -> Result<()> {
    Backup::new(from, to)?.run_to_completion(256, Duration::from_millis(0), None)?;
    Ok(())
}

/// A copy of a database that may be old or slightly broken: rebuilt when that works, else as it is.
/// Both ways read through the connection, so data that is still in a write-ahead log is included.
fn copy_whole(conn: &Connection, target: &Path) -> Result<()> {
    if vacuum_into(conn, target).is_ok() {
        return Ok(());
    }
    let mut to = Connection::open(target)?;
    copy_pages(conn, &mut to)?;
    db::use_single_file(&to);
    Ok(())
}

/// Written under another name first: a copy the app was closed in the middle of is never listed.
fn write_entry(path: &Path, write: impl FnOnce(&Path) -> Result<()>) -> Result<BackupEntry> {
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir)?;
    }
    let part = path.with_extension("part");
    write(&part)?;
    std::fs::rename(&part, path)?;
    entry_for(path).ok_or_else(|| CoreError::Io(std::io::Error::other("backup was not written")))
}

pub fn create(conn: &Connection, dir: &Path, kind: &str) -> Result<BackupEntry> {
    if !KINDS.contains(&kind) {
        return Err(invalid(format!("unknown backup kind {kind}")));
    }
    write_entry(&unique_path(dir, &format!("backup_{}-{kind}", stamp())), |part| vacuum_into(conn, part))
}

/// Takes a database from somewhere else into the backup folder, so it can be restored like any other.
pub fn take_in(file: &Path, dir: &Path, kind: &str) -> Result<BackupEntry> {
    check(file)?;
    let conn = open_copy(file)?;
    write_entry(&unique_path(dir, &format!("backup_{}-{kind}", stamp())), |part| copy_whole(&conn, part))
}

/// The database as it is before a migration, when the schema may be old.
pub fn create_before_migration(conn: &Connection, dir: &Path, from_version: i64) -> Result<BackupEntry> {
    write_entry(&unique_path(dir, &format!("pre-migration-v{from_version}-{}", stamp())), |part| copy_whole(conn, part))
}

fn parse_name(name: &str) -> Option<(String, String)> {
    // Returns (created_at, kind).
    let stem = name.strip_suffix(".db")?;
    let ts_to_text = |ts: &str| -> Option<String> {
        // People rename copies: anything but digits here means it is their own name.
        let ts = ts.get(..15)?;
        let shaped = ts.bytes().enumerate().all(|(i, b)| if i == 8 { b == b'_' } else { b.is_ascii_digit() });
        shaped.then(|| format!("{}-{}-{} {}:{}:{}", &ts[0..4], &ts[4..6], &ts[6..8], &ts[9..11], &ts[11..13], &ts[13..15]))
    };
    if let Some(rest) = stem.strip_prefix("pre-migration-v") {
        let ts = rest.split_once('-').map(|(_, t)| t)?;
        return Some((ts_to_text(ts)?, "pre-migration".into()));
    }
    let rest = stem.strip_prefix("backup_")?;
    let created = ts_to_text(rest)?;
    let tail = &rest[15..];
    if tail.is_empty() || tail.starts_with('_') && tail[1..].chars().all(|c| c.is_ascii_digit()) {
        return Some((created, "legacy".into()));
    }
    let kind = tail.strip_prefix('-')?;
    let kind = kind.split('_').next().unwrap_or(kind);
    if KINDS.contains(&kind) {
        Some((created, kind.to_string()))
    } else {
        None
    }
}

fn entry_for(path: &Path) -> Option<BackupEntry> {
    let name = path.file_name()?.to_str()?.to_string();
    let meta = std::fs::metadata(path).ok()?;
    let (created_at, kind) = parse_name(&name).unwrap_or_else(|| {
        let t: chrono::DateTime<chrono::Local> = meta.modified().map(Into::into).unwrap_or_else(|_| chrono::Local::now());
        (t.format("%Y-%m-%d %H:%M:%S").to_string(), "legacy".into())
    });
    Some(BackupEntry { file_name: name, path: path.to_string_lossy().into_owned(), created_at, size_bytes: meta.len(), kind })
}

pub fn list(dir: &Path) -> Result<Vec<BackupEntry>> {
    if !dir.exists() {
        return Ok(Vec::new());
    }
    let mut out: Vec<(std::time::SystemTime, BackupEntry)> = std::fs::read_dir(dir)?
        .filter_map(|e| e.ok())
        .map(|e| e.path())
        .filter(|p| p.extension().and_then(|x| x.to_str()) == Some("db"))
        .filter_map(|p| Some((std::fs::metadata(&p).and_then(|m| m.modified()).unwrap_or(std::time::UNIX_EPOCH), entry_for(&p)?)))
        .collect();
    // Two copies of the same second: the file's own time says which one is newer.
    out.sort_by(|(at, a), (bt, b)| b.created_at.cmp(&a.created_at).then(bt.cmp(at)).then(b.file_name.cmp(&a.file_name)));
    Ok(out.into_iter().map(|(_, e)| e).collect())
}

/// Keeps the newest `retention` automatic backups (0 keeps all) and the newest of each of the last
/// `DAYS_KEPT` days that have one. Manual, migration and legacy backups stay, and so does any file
/// whose name this app did not write, and `keep`: the backup someone is about to go back to.
pub fn prune(dir: &Path, retention: i64, keep: Option<&str>) -> Result<usize> {
    if retention <= 0 {
        return Ok(0);
    }
    let prunable = list(dir)?.into_iter().filter(|e| PRUNABLE.contains(&e.kind.as_str()) && parse_name(&e.file_name).is_some());
    let mut days = BTreeSet::new();
    let mut removed = 0;
    for (i, e) in prunable.enumerate() {
        let first_of_its_day = days.insert(e.created_at.chars().take(10).collect::<String>());
        let stays = (i as i64) < retention || (first_of_its_day && days.len() <= DAYS_KEPT) || keep == Some(e.file_name.as_str());
        if !stays && std::fs::remove_file(&e.path).is_ok() {
            removed += 1;
        }
    }
    Ok(removed)
}

/// Resolves a backup file name to its path, refusing anything outside the backup folder.
pub fn resolve(dir: &Path, file_name: &str) -> Result<PathBuf> {
    if file_name.is_empty() || file_name.contains(['/', '\\', ':']) || file_name.starts_with('.') || !file_name.ends_with(".db") {
        return Err(invalid("not a backup file name"));
    }
    let p = dir.join(file_name);
    if !p.is_file() {
        return Err(CoreError::NotFound(format!("backup {file_name}")));
    }
    Ok(p)
}

/// Opens a copy for reading and leaves nothing behind: next to a file whose header still says
/// "write-ahead log" (0.3.1 made such copies), SQLite would create two more files.
pub(crate) fn open_copy(path: &Path) -> Result<Connection> {
    let log = path.with_extension("db-wal");
    if let (false, Some(uri)) = (log.exists(), immutable_uri(path)) {
        let flags = OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_URI | OpenFlags::SQLITE_OPEN_NO_MUTEX;
        if let Ok(conn) = Connection::open_with_flags(uri, flags) {
            return Ok(conn);
        }
    }
    open_read_only(path)
}

/// `file:///C:/…?immutable=1`: "nobody writes to this file". None for network paths.
fn immutable_uri(path: &Path) -> Option<String> {
    let text = path.to_str()?.trim_start_matches(r"\\?\").replace('\\', "/");
    if text.starts_with("//") {
        return None;
    }
    let mut uri = String::from(if text.starts_with('/') { "file://" } else { "file:///" });
    for b in text.bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'/' | b':' | b'.' | b'-' | b'_' => uri.push(b as char),
            _ => uri.push_str(&format!("%{b:02X}")),
        }
    }
    Some(uri + "?immutable=1")
}

/// Refuses a file that cannot be restored: damaged, not an inventory, or from a newer version.
pub fn check(path: &Path) -> Result<()> {
    let damaged = |e: CoreError| CoreError::BadBackup(e.to_string());
    let conn = open_copy(path).map_err(damaged)?;
    if !table_exists(&conn, "components").map_err(damaged)? {
        return Err(CoreError::BadBackup("it is not a Component Inventory database".into()));
    }
    let version = db::user_version(&conn).map_err(damaged)?;
    if version > schema::CURRENT_VERSION {
        return Err(CoreError::NewerSchema(version));
    }
    let report: String = conn.query_row("PRAGMA quick_check(1)", [], |r| r.get(0)).map_err(|e| damaged(e.into()))?;
    if report != "ok" {
        return Err(CoreError::BadBackup(report));
    }
    Ok(())
}

/// A backup copied aside and brought to today's schema, ready to take the inventory's place. The
/// copy is removed when this is dropped.
pub struct Staged {
    conn: Option<Connection>,
    path: PathBuf,
    pub migration: MigrationReport,
    /// One copy at a time: a comparison and a restore use the same file.
    _turn: MutexGuard<'static, ()>,
}

impl Staged {
    pub fn new(backup: &Path, data_dir: &Path) -> Result<Staged> {
        static TURN: Mutex<()> = Mutex::new(());
        let turn = TURN.lock().unwrap_or_else(PoisonError::into_inner);
        let path = data_dir.join("restoring.tmp");
        remove_database(&path);
        let mut staged = Staged { conn: None, path, migration: MigrationReport::default(), _turn: turn };
        copy_whole(&open_copy(backup)?, &staged.path)?;
        let mut conn = db::open(&staged.path)?;
        staged.migration = schema::migrate(&mut conn)?;
        staged.conn = Some(conn);
        Ok(staged)
    }

    pub fn conn(&self) -> Result<&Connection> {
        self.conn.as_ref().ok_or_else(|| invalid("the copy is closed"))
    }
}

impl Drop for Staged {
    fn drop(&mut self) {
        self.conn = None;
        remove_database(&self.path);
    }
}

/// The files that can belong to the database at `path`: itself, its log, the log's index, its journal.
fn database_files(path: &Path) -> impl Iterator<Item = (PathBuf, &'static str)> + '_ {
    ["", "-wal", "-shm", "-journal"].into_iter().map(|suffix| {
        let mut name = path.as_os_str().to_owned();
        name.push(suffix);
        (PathBuf::from(name), suffix)
    })
}

/// Only for files this module wrote itself.
fn remove_database(path: &Path) {
    for (file, _) in database_files(path) {
        let _ = std::fs::remove_file(file);
    }
}

/// Puts the backup in the place of a database that cannot be opened. The old files are renamed to
/// `<name>.damaged-<time>.db` and never deleted. Returns where they went.
pub fn replace_damaged(db_path: &Path, backup: &Path) -> Result<Vec<(PathBuf, PathBuf)>> {
    let aside = db_path.with_extension(format!("damaged-{}.db", stamp()));
    let mut moved = Vec::new();
    let done = (|| {
        for ((from, suffix), (to, _)) in database_files(db_path).zip(database_files(&aside)) {
            if from.exists() {
                std::fs::rename(&from, &to)
                    .map_err(|e| CoreError::Io(std::io::Error::new(e.kind(), format!("component_inventory.db{suffix}: {e}"))))?;
                moved.push((from, to));
            }
        }
        copy_whole(&open_copy(backup)?, db_path)
    })();
    match done {
        Ok(()) => Ok(moved),
        Err(e) => {
            put_back(db_path, &moved);
            Err(e)
        }
    }
}

/// Takes `replace_damaged` back: the copy goes, the old files return.
pub fn put_back(db_path: &Path, moved: &[(PathBuf, PathBuf)]) {
    if !moved.is_empty() {
        remove_database(db_path);
    }
    for (from, to) in moved {
        let _ = std::fs::rename(to, from);
    }
}

/// Reads parts from a backup of any schema version (missing columns read as empty).
pub fn read_components(path: &Path) -> Result<Vec<Component>> {
    let conn = open_copy(path)?;
    if !table_exists(&conn, "components")? {
        return Err(invalid("the file is not a Component Inventory database"));
    }
    let have = column_names(&conn, "components")?;
    let cols: Vec<String> = crate::components::COLUMNS
        .split(',')
        .map(|c| c.trim())
        .map(|c| if have.iter().any(|h| h == c) { c.to_string() } else { format!("NULL AS {c}") })
        .collect();
    let mut stmt = conn.prepare(&format!("SELECT {} FROM components", cols.join(", ")))?;
    let rows = stmt.query_map([], from_row)?.collect::<std::result::Result<Vec<_>, _>>()?;
    Ok(rows)
}

#[cfg(test)]
mod tests {
    use super::{immutable_uri, parse_name};
    use std::path::Path;

    #[test]
    fn names() {
        assert_eq!(parse_name("backup_20261003_104200.db"), Some(("2026-10-03 10:42:00".into(), "legacy".into())));
        assert_eq!(parse_name("backup_20261003_104200-pre-import.db"), Some(("2026-10-03 10:42:00".into(), "pre-import".into())));
        assert_eq!(parse_name("backup_20261003_104200-auto_2.db"), Some(("2026-10-03 10:42:00".into(), "auto".into())));
        assert_eq!(parse_name("pre-migration-v0-20261003_104200.db"), Some(("2026-10-03 10:42:00".into(), "pre-migration".into())));
        assert_eq!(parse_name("notes.db"), None);
        // Renamed by hand, with letters that are two bytes long.
        assert_eq!(parse_name("backup_20261003_düzeltme_öncesi.db"), None);
        assert_eq!(parse_name("backup_20261003_104200-öncesi.db"), None);
        assert_eq!(parse_name("backup_şşşşşşşşşşş.db"), None);
    }

    #[test]
    fn paths_as_links() {
        assert_eq!(immutable_uri(Path::new("/home/x/a b#1.db")).unwrap(), "file:///home/x/a%20b%231.db?immutable=1");
        assert_eq!(immutable_uri(Path::new(r"C:\Users\Buğra\100%.db")).unwrap(), "file:///C:/Users/Bu%C4%9Fra/100%25.db?immutable=1");
        assert_eq!(immutable_uri(Path::new(r"\\nas\share\x.db")), None);
    }
}
