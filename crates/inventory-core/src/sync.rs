//! Google Drive (or any synced folder) snapshot. Not an API integration: the app writes
//! `<base>.xlsx`, `<base>.json` and `<base>.db` into a folder the owner picked inside their Drive for
//! Desktop folder; Drive uploads them. Each file is written to a temporary name and then renamed, so
//! the sync client never sees half a file.
//!
//! Every write puts a new mark into the copy and remembers it here. A copy in the folder with any
//! other mark was written by another computer (or before a new installation), and it may be the only
//! one left of that inventory: it is never overwritten until the owner has decided.

use std::path::{Path, PathBuf};

use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use crate::backup::{open_copy, vacuum_into};
use crate::db::table_exists;
use crate::error::{invalid, CoreError, Result};
use crate::settings;
use crate::Core;

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct SyncStatus {
    /// "off", "ok", "error", "pending", or "other": see `other`
    pub state: String,
    pub folder: Option<String>,
    pub last_sync_at: Option<String>,
    pub last_error: Option<String>,
    pub files: Vec<String>,
    /// The folder holds a copy this inventory did not write. Nothing is written until the owner loads
    /// it (`load_drive_copy`), replaces it (`replace_drive_copy`) or chooses another file name.
    pub other: Option<OtherCopy>,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct OtherCopy {
    /// None when the file cannot be read as an inventory.
    pub parts: Option<i64>,
    pub written_at: String,
}

pub enum Outcome {
    Written(Vec<String>),
    Other(OtherCopy),
}

/// The marks of the last write and of the one before it: when the last one did not reach the folder,
/// the copy there still has the older mark.
const MARKS: &str = "drive_marks";

fn marks(conn: &Connection) -> Result<Vec<String>> {
    if !table_exists(conn, "settings")? {
        return Ok(Vec::new());
    }
    Ok(settings::internal(conn, MARKS)?.and_then(|v| serde_json::from_value(v).ok()).unwrap_or_default())
}

/// The newest mark in the copy at `path`, when it can be read.
fn mark_of(path: &Path) -> Result<Option<String>> {
    Ok(marks(&open_copy(path)?)?.into_iter().next())
}

/// Says what lies at `path` when it is not this inventory's own copy.
fn other_copy(conn: &Connection, path: &Path) -> Result<Option<OtherCopy>> {
    let Ok(meta) = std::fs::metadata(path) else { return Ok(None) };
    let written_at =
        meta.modified().map(|t| chrono::DateTime::<chrono::Utc>::from(t).format("%Y-%m-%d %H:%M:%S").to_string()).unwrap_or_default();
    let Ok(theirs) = crate::backup::read_components(path) else {
        return Ok(Some(OtherCopy { parts: None, written_at }));
    };
    let ours = match mark_of(path)? {
        Some(mark) => marks(conn)?.contains(&mark),
        // Written before there were marks: ours when every part in it is still here.
        None => {
            let here: std::collections::HashSet<String> =
                crate::components::list(conn)?.iter().map(|c| c.part_code.to_uppercase()).collect();
            theirs.iter().all(|c| here.contains(&c.part_code.trim().to_uppercase()))
        }
    };
    Ok((!ours).then_some(OtherCopy { parts: Some(theirs.len() as i64), written_at }))
}

/// Where the database copy lies for these settings.
pub fn copy_path(folder: &str, base: &str) -> PathBuf {
    PathBuf::from(folder).join(format!("{}.db", settings::sanitize_base_name(base)))
}

/// Remembers that the copy at `path` is this inventory now (it was just loaded from it).
pub fn adopt(core: &Core, path: &Path) -> Result<()> {
    let mark = mark_of(path)?;
    core.read(|conn| settings::set_internal(conn, MARKS, &json!(mark.into_iter().collect::<Vec<_>>())))
}

/// Gives a copy that is about to be replaced a name of its own in the same folder.
pub fn keep_beside(path: &Path) -> Result<()> {
    if path.exists() {
        let stem = path.file_stem().unwrap_or_default().to_string_lossy().into_owned();
        let time = chrono::Local::now().format("%Y%m%d_%H%M%S");
        std::fs::rename(path, path.with_file_name(format!("{stem}-other-{time}.db")))?;
    }
    Ok(())
}

fn tmp_name(target: &Path) -> PathBuf {
    let name = target.file_name().and_then(|n| n.to_str()).unwrap_or("snapshot");
    target.with_file_name(format!(".{name}.tmp"))
}

/// Gives a finished temporary file its real name. Another program may hold the old file for a moment
/// (Drive uploading it, Excel saving it), so this waits a little; the old file is never deleted.
fn put_in_place(tmp: &Path, target: &Path) -> Result<()> {
    let mut wait = 50;
    loop {
        match std::fs::rename(tmp, target) {
            Ok(()) => return Ok(()),
            Err(_) if wait <= 400 => {
                std::thread::sleep(std::time::Duration::from_millis(wait));
                wait *= 2;
            }
            Err(e) => {
                let _ = std::fs::remove_file(tmp);
                let name = target.file_name().unwrap_or_default().to_string_lossy();
                return Err(CoreError::Io(std::io::Error::new(e.kind(), format!("{name}: {e}"))));
            }
        }
    }
}

pub fn atomic_write(target: &Path, bytes: &[u8]) -> Result<()> {
    let tmp = tmp_name(target);
    let written = std::fs::File::create(&tmp).and_then(|mut f| {
        std::io::Write::write_all(&mut f, bytes)?;
        f.sync_all()
    });
    if let Err(e) = written {
        let _ = std::fs::remove_file(&tmp);
        return Err(e.into());
    }
    put_in_place(&tmp, target)
}

pub fn check_folder(folder: &str) -> Result<PathBuf> {
    let p = PathBuf::from(folder);
    if !p.is_absolute() {
        return Err(invalid("the sync folder must be an absolute path"));
    }
    std::fs::create_dir_all(&p)?;
    Ok(p)
}

/// Writes the three files and returns the generation they hold. They come from one moment, and the
/// database is only held while it is read: writing a large workbook must not make the app wait. Each
/// file is written on its own, so one that is open in Excel does not keep the others old.
pub fn write_snapshot(core: &Core, folder: &str, base: &str) -> (u64, Result<Outcome>) {
    let base = settings::sanitize_base_name(base);
    let mut generation = 0;
    let result = (|| {
        let dir = check_folder(folder)?;
        let path = |ext: &str| dir.join(format!("{base}.{ext}"));
        let (db, json, xlsx) = (path("db"), path("json"), path("xlsx"));
        let tmp = tmp_name(&db);
        let read = core.read(|conn| {
            generation = core.generation();
            if let Some(other) = other_copy(conn, &db)? {
                return Ok(Err(other));
            }
            let there = if db.exists() { mark_of(&db)? } else { None };
            let new: String = conn.query_row("SELECT lower(hex(randomblob(8)))", [], |r| r.get(0))?;
            let known: Vec<Value> = std::iter::once(new).chain(there).map(Value::from).collect();
            settings::set_internal(conn, MARKS, &Value::from(known))?;
            vacuum_into(conn, &tmp)?;
            Ok(Ok((crate::components::list(conn)?, crate::custom_columns::list(conn)?)))
        })?;
        let (components, custom) = match read {
            Ok(contents) => contents,
            Err(other) => return Ok(Outcome::Other(other)),
        };
        let done = [
            put_in_place(&tmp, &db),
            crate::export::json(&components).and_then(|bytes| atomic_write(&json, &bytes)),
            crate::export::xlsx(&components, &custom).and_then(|bytes| atomic_write(&xlsx, &bytes)),
        ];
        done.into_iter().collect::<Result<Vec<()>>>()?;
        Ok(Outcome::Written([xlsx, json, db].iter().map(|p| p.to_string_lossy().into_owned()).collect()))
    })();
    (generation, result)
}
