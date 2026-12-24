//! What must hold when something goes wrong with the files: an old database whose newest data is still
//! in its log, a backup that is damaged or from a newer version, a database that cannot be opened.

mod common;

use std::path::{Path, PathBuf};

use inventory_core::api::{self, *};
use inventory_core::model::{BackupEntry, ComponentInput};
use inventory_core::{ApiError, Core};
use rusqlite::Connection;
use serde_json::json;

fn add(core: &Core, code: &str, quantity: i64) -> i64 {
    let component = ComponentInput { part_code: code.into(), quantity, ..Default::default() };
    api::save_component(core, SaveComponentArgs { component }).unwrap().id
}

fn codes(core: &Core) -> Vec<String> {
    let mut all: Vec<_> = api::list_components(core, NoArgs {}).unwrap().into_iter().map(|c| c.part_code).collect();
    all.sort();
    all
}

fn set(core: &Core, patch: serde_json::Value) {
    api::update_settings(core, UpdateSettingsArgs { patch }).unwrap();
}

fn backups(core: &Core) -> Vec<BackupEntry> {
    api::list_backups(core, NoArgs {}).unwrap()
}

fn restore(core: &Core, file_name: &str) -> Result<RestoreBackupResult, ApiError> {
    api::restore_backup(core, FileArgs { file_name: file_name.into() }).map_err(ApiError::from)
}

fn names(dir: &Path) -> Vec<String> {
    let mut all: Vec<_> = std::fs::read_dir(dir).unwrap().map(|e| e.unwrap().file_name().into_string().unwrap()).collect();
    all.sort();
    all
}

/// A folder as the old app leaves it when it is closed by force: part "IN-THE-LOG" is only in the
/// write-ahead log next to the database.
fn data_dir_with_a_log() -> tempfile::TempDir {
    let old = common::v0_data_dir();
    let db = old.path().join("component_inventory.db");
    let conn = Connection::open(&db).unwrap();
    conn.query_row("PRAGMA journal_mode = WAL", [], |r| r.get::<_, String>(0)).unwrap();
    conn.execute_batch("PRAGMA wal_autocheckpoint = 0; INSERT INTO components (part_code, quantity) VALUES ('IN-THE-LOG', 7);").unwrap();
    let left = tempfile::tempdir().unwrap();
    for name in ["component_inventory.db", "component_inventory.db-wal"] {
        std::fs::copy(old.path().join(name), left.path().join(name)).unwrap();
    }
    drop(conn);
    left
}

#[test]
fn the_backup_before_a_migration_holds_what_is_still_in_the_log() {
    let dir = data_dir_with_a_log();
    let core = Core::open(dir.path(), None).unwrap();
    assert!(codes(&core).contains(&"IN-THE-LOG".to_string()));
    let backup = PathBuf::from(core.migration.as_ref().unwrap().backup_path.as_ref().unwrap());
    let copy = Connection::open(&backup).unwrap();
    let n: i64 = copy.query_row("SELECT COUNT(*) FROM components WHERE part_code = 'IN-THE-LOG'", [], |r| r.get(0)).unwrap();
    let version: i64 = copy.query_row("PRAGMA user_version", [], |r| r.get(0)).unwrap();
    assert_eq!((n, version), (1, 0), "the newest part, in the old schema");
}

#[test]
fn an_old_database_becomes_a_single_file() {
    let dir = data_dir_with_a_log();
    let core = Core::open(dir.path(), None).unwrap();
    add(&core, "NEW", 1);
    assert_eq!(names(dir.path()), ["backups", "component_inventory.db", "images"]);
    // So the file on its own is the whole inventory.
    let elsewhere = tempfile::tempdir().unwrap();
    std::fs::copy(dir.path().join("component_inventory.db"), elsewhere.path().join("component_inventory.db")).unwrap();
    let there = Core::open(elsewhere.path(), None).unwrap();
    assert_eq!(codes(&there), codes(&core));
}

#[test]
fn the_oldest_backup_can_be_restored_when_the_limit_is_reached() {
    let (_d, core) = common::fresh();
    set(&core, json!({ "backup_retention": 2 }));
    for code in ["A", "B"] {
        add(&core, code, 1);
        api::auto_backup(&core, NoArgs {}).unwrap().unwrap();
    }
    add(&core, "C", 1);
    let oldest = backups(&core).pop().unwrap().file_name;
    restore(&core, &oldest).unwrap();
    assert_eq!(codes(&core), ["A"]);
    assert!(backups(&core).iter().any(|b| b.file_name == oldest), "it can be restored again");
}

#[test]
fn the_undo_of_a_restore_refuses_once_something_was_written() {
    let dir = tempfile::tempdir().unwrap();
    let core = Core::open(dir.path(), None).unwrap();
    add(&core, "OLD", 1);
    let old = core.backup("manual").unwrap();
    add(&core, "MID", 1);
    let undo = |r: &RestoreBackupResult| {
        let args = UndoBulkArgs { backup_file: r.safety_backup.file_name.clone(), generation: r.generation };
        api::undo_bulk(&core, args).map_err(ApiError::from)
    };
    let restored = restore(&core, &old.file_name).unwrap();
    undo(&restored).unwrap();
    assert_eq!(codes(&core), ["MID", "OLD"]);

    let restored = restore(&core, &old.file_name).unwrap();
    add(&core, "NEWWORK", 1);
    assert_eq!(undo(&restored).unwrap_err().code, "conflict");
    assert_eq!(codes(&core), ["NEWWORK", "OLD"]);
}

#[test]
fn a_restore_can_be_undone_with_only_one_backup_kept() {
    let (_d, core) = common::fresh();
    set(&core, json!({ "backup_retention": 1 }));
    add(&core, "A", 1);
    let first = api::auto_backup(&core, NoArgs {}).unwrap().unwrap();
    add(&core, "B", 1);
    let done = restore(&core, &first.file_name).unwrap();
    assert_eq!(codes(&core), ["A"]);
    restore(&core, &done.safety_backup.file_name).unwrap();
    assert_eq!(codes(&core), ["A", "B"]);
}

#[test]
fn a_backup_that_cannot_be_used_is_refused_before_anything_changes() {
    let (_d, core) = common::fresh();
    for i in 0..400 {
        add(&core, &format!("PART-{i}"), 1);
    }
    let good = api::create_backup(&core, CreateBackupArgs { kind: String::new() }).unwrap();
    let dir = core.paths.backups_dir.clone();
    let bytes = std::fs::read(&good.path).unwrap();
    let mut broken = bytes.clone();
    broken[8192..bytes.len() - 4096].fill(0x5a);
    std::fs::write(dir.join("broken.db"), broken).unwrap();
    std::fs::write(dir.join("text.db"), "not a database at all, only text").unwrap();
    Connection::open(dir.join("other.db")).unwrap().execute_batch("CREATE TABLE notes (x)").unwrap();
    std::fs::write(dir.join("newer.db"), bytes).unwrap();
    Connection::open(dir.join("newer.db")).unwrap().execute_batch("PRAGMA user_version = 99").unwrap();
    add(&core, "TODAY", 3);
    let (before, count) = (codes(&core), backups(&core).len());
    for (file, code) in [("broken.db", "bad_backup"), ("text.db", "bad_backup"), ("other.db", "bad_backup"), ("newer.db", "newer_schema")] {
        assert_eq!(restore(&core, file).unwrap_err().code, code, "{file}");
        assert_eq!(codes(&core), before, "{file}");
    }
    assert_eq!(backups(&core).len(), count, "nothing was started, so nothing was copied");
    assert!(!names(&core.paths.data_dir).iter().any(|n| n.starts_with("restoring")), "{:?}", names(&core.paths.data_dir));
}

#[test]
fn a_restore_keeps_todays_settings() {
    let (_d, core) = common::fresh();
    set(&core, json!({ "language": "tr", "theme": "bugra-light" }));
    let old = api::create_backup(&core, CreateBackupArgs { kind: String::new() }).unwrap();
    set(&core, json!({ "language": "en", "theme": "bugra", "low_stock_threshold": 3 }));
    restore(&core, &old.file_name).unwrap();
    let s = api::get_settings(&core, NoArgs {}).unwrap();
    assert_eq!((s.language.as_deref(), s.theme.as_str(), s.low_stock_threshold), (Some("en"), "bugra", 3));
}

#[test]
fn a_backup_renamed_by_hand_does_not_break_the_list() {
    let (_d, core) = common::fresh();
    let made = api::create_backup(&core, CreateBackupArgs { kind: String::new() }).unwrap();
    for name in ["backup_20261003_düzeltme_öncesi.db", "backup_şimdi.db", "pre-migration-vö-ö.db"] {
        std::fs::copy(&made.path, core.paths.backups_dir.join(name)).unwrap();
    }
    assert_eq!(backups(&core).len(), 4);
    add(&core, "A", 1);
    api::auto_backup(&core, NoArgs {}).unwrap().unwrap();
    restore(&core, "backup_20261003_düzeltme_öncesi.db").unwrap();
    assert!(codes(&core).is_empty());
}

#[test]
fn a_busy_day_does_not_push_out_the_days_before() {
    let (_d, core) = common::fresh();
    set(&core, json!({ "backup_retention": 3 }));
    let made = api::create_backup(&core, CreateBackupArgs { kind: String::new() }).unwrap();
    for day in 1..=20 {
        for hour in [9, 18] {
            std::fs::copy(&made.path, core.paths.backups_dir.join(format!("backup_202001{day:02}_{hour:02}0000-auto.db"))).unwrap();
        }
    }
    for i in 0..5 {
        add(&core, &format!("P{i}"), 1);
        api::auto_backup(&core, NoArgs {}).unwrap().unwrap();
    }
    let left: Vec<_> = backups(&core).into_iter().filter(|b| b.kind == "auto").collect();
    let old: Vec<_> = left.iter().filter(|b| b.file_name.starts_with("backup_2020")).map(|b| b.file_name.clone()).collect();
    assert_eq!(left.len() - old.len(), 3, "of today, as many as the owner asked for");
    assert_eq!(old.len(), 13, "with today, one for each of the last 14 days");
    assert!(old.iter().all(|n| n.contains("_180000-")), "the last one of its day: {old:?}");
    assert_eq!(old[0], "backup_20200120_180000-auto.db");
}

/// 0.3.1 copied its database file, so its backups still say "write-ahead log" in their header.
#[test]
fn reading_an_old_backup_leaves_no_files_next_to_it() {
    let (_d, core) = common::fresh();
    add(&core, "A", 1);
    let made = api::create_backup(&core, CreateBackupArgs { kind: String::new() }).unwrap();
    let old = core.paths.backups_dir.join("backup_20260101_120000.db");
    std::fs::copy(&made.path, &old).unwrap();
    let conn = Connection::open(&old).unwrap();
    conn.query_row("PRAGMA journal_mode = WAL", [], |r| r.get::<_, String>(0)).unwrap();
    drop(conn);
    let before = names(&core.paths.backups_dir);
    let diff = api::diff_backup(&core, FileArgs { file_name: "backup_20260101_120000.db".into() }).unwrap();
    assert!(diff.added.is_empty() && diff.removed.is_empty());
    assert_eq!(names(&core.paths.backups_dir), before);
    add(&core, "B", 1);
    restore(&core, "backup_20260101_120000.db").unwrap();
    assert_eq!(codes(&core), ["A"]);
    assert_eq!(names(&core.paths.backups_dir).len(), before.len() + 1, "only the safety backup is new");
    add(&core, "C", 1);
    assert_eq!(names(&core.paths.data_dir), ["backups", "component_inventory.db", "images"], "and the inventory stays one file");
}

#[test]
fn a_damaged_database_is_moved_aside_and_a_backup_takes_its_place() {
    let dir = tempfile::tempdir().unwrap();
    let core = Core::open(dir.path(), None).unwrap();
    add(&core, "A", 5);
    let good = api::create_backup(&core, CreateBackupArgs { kind: String::new() }).unwrap();
    drop(core);
    let db = dir.path().join("component_inventory.db");
    std::fs::write(&db, "damaged").unwrap();
    assert!(Core::open(dir.path(), None).is_err());

    std::fs::write(dir.path().join("backups/bad.db"), "also damaged").unwrap();
    assert!(Core::open_from_backup(dir.path(), None, "bad.db").is_err());
    assert_eq!(std::fs::read(&db).unwrap(), b"damaged", "a backup that does not work moves nothing");

    let core = Core::open_from_backup(dir.path(), None, &good.file_name).unwrap();
    assert_eq!(codes(&core), ["A"]);
    let aside: Vec<_> = names(dir.path()).into_iter().filter(|n| n.contains(".damaged-")).collect();
    assert_eq!(aside.len(), 1);
    assert_eq!(std::fs::read(dir.path().join(&aside[0])).unwrap(), b"damaged", "the old file is kept");
}

#[test]
fn closing_the_app_writes_the_last_changes_to_a_backup_and_the_drive_copy() {
    let (_d, core) = common::fresh();
    let drive = tempfile::tempdir().unwrap();
    core.write(|c| {
        inventory_core::settings::set_folder(c, inventory_core::settings::FolderKind::Drive, Some(drive.path().to_string_lossy().into()))?;
        Ok(())
    })
    .unwrap();
    set(&core, json!({ "drive_enabled": true, "drive_base_name": "stock" }));
    core.finish();
    let quiet = backups(&core).len();
    add(&core, "LAST-MINUTE", 1);
    core.finish();
    assert_eq!(backups(&core).len(), quiet + 1);
    assert_eq!(names(drive.path()), ["stock.db", "stock.json", "stock.xlsx"]);
    assert!(std::fs::read_to_string(drive.path().join("stock.json")).unwrap().contains("LAST-MINUTE"));
    core.finish();
    assert_eq!(backups(&core).len(), quiet + 1, "nothing changed, so nothing is written");
}

/// Excel holds the workbook open; the other two files must still be new.
#[cfg(windows)]
#[test]
fn one_drive_file_in_use_does_not_keep_the_others_old() {
    use std::os::windows::fs::OpenOptionsExt;
    let (_d, core) = common::fresh();
    let drive = tempfile::tempdir().unwrap();
    core.write(|c| {
        inventory_core::settings::set_folder(c, inventory_core::settings::FolderKind::Drive, Some(drive.path().to_string_lossy().into()))
    })
    .unwrap();
    set(&core, json!({ "drive_enabled": true, "drive_base_name": "stock" }));
    add(&core, "FIRST", 1);
    assert_eq!(api::sync_now(&core, NoArgs {}).unwrap().state, "ok");
    let excel = std::fs::OpenOptions::new().read(true).write(true).share_mode(1).open(drive.path().join("stock.xlsx")).unwrap();
    add(&core, "SECOND", 1);
    let status = api::sync_now(&core, NoArgs {}).unwrap();
    assert_eq!(status.state, "error");
    assert!(status.last_error.unwrap().contains("stock.xlsx"), "the message names the file");
    assert!(std::fs::read_to_string(drive.path().join("stock.json")).unwrap().contains("SECOND"));
    let copy = Connection::open(drive.path().join("stock.db")).unwrap();
    assert_eq!(copy.query_row("SELECT COUNT(*) FROM components", [], |r| r.get::<_, i64>(0)).unwrap(), 2);
    assert!(core.needs_sync(), "it is tried again");
    drop((copy, excel));
    assert_eq!(api::sync_now(&core, NoArgs {}).unwrap().state, "ok");
    assert_eq!(names(drive.path()), ["stock.db", "stock.json", "stock.xlsx"], "no temporary file is left");
}

fn computer(drive: &Path) -> (tempfile::TempDir, Core) {
    let (dir, core) = common::fresh();
    let folder = Some(drive.to_string_lossy().into_owned());
    core.write(|c| inventory_core::settings::set_folder(c, inventory_core::settings::FolderKind::Drive, folder)).unwrap();
    set(&core, json!({ "drive_enabled": true, "drive_base_name": "stock" }));
    (dir, core)
}

fn sync(core: &Core) -> inventory_core::sync::SyncStatus {
    api::sync_now(core, NoArgs {}).unwrap()
}

fn parts_in(file: &Path) -> i64 {
    Connection::open(file).unwrap().query_row("SELECT COUNT(*) FROM components", [], |r| r.get(0)).unwrap()
}

#[test]
fn a_new_computer_never_overwrites_the_copy_of_the_old_one() {
    let drive = tempfile::tempdir().unwrap();
    let copy = drive.path().join("stock.db");
    let (_old_dir, old) = computer(drive.path());
    for code in ["LM358", "NE555", "IRFZ44N"] {
        add(&old, code, 4);
    }
    assert_eq!(sync(&old).state, "ok");
    drop(old);

    let (_new_dir, new) = computer(drive.path());
    let status = sync(&new);
    assert_eq!((status.state.as_str(), status.other.unwrap().parts), ("other", Some(3)));
    new.finish();
    assert_eq!(parts_in(&copy), 3, "nothing is written until the owner decides, not even on closing");

    add(&new, "FOUND-HERE", 1);
    let done = api::load_drive_copy(&new, NoArgs {}).unwrap();
    assert_eq!(codes(&new), ["IRFZ44N", "LM358", "NE555"]);
    assert_eq!(sync(&new).state, "ok", "it is this computer's copy now");
    restore(&new, &done.safety_backup.file_name).unwrap();
    assert_eq!(codes(&new), ["FOUND-HERE"], "what was here is a backup");
}

#[test]
fn a_replaced_drive_copy_stays_in_the_folder() {
    let drive = tempfile::tempdir().unwrap();
    let (_a, old) = computer(drive.path());
    add(&old, "LM358", 4);
    sync(&old);
    let (_b, new) = computer(drive.path());
    add(&new, "A", 1);
    add(&new, "B", 1);
    assert_eq!(sync(&new).state, "other");
    assert_eq!(api::replace_drive_copy(&new, NoArgs {}).unwrap().state, "ok");
    assert_eq!(parts_in(&drive.path().join("stock.db")), 2);
    let kept = names(drive.path()).into_iter().find(|n| n.starts_with("stock-other-")).unwrap();
    assert_eq!(parts_in(&drive.path().join(kept)), 1);
}

#[test]
fn two_computers_hand_the_inventory_to_each_other() {
    let drive = tempfile::tempdir().unwrap();
    let ((_a, desk), (_b, bench)) = (computer(drive.path()), computer(drive.path()));
    add(&desk, "FROM-DESK", 1);
    assert_eq!(sync(&desk).state, "ok");
    assert_eq!(sync(&bench).state, "other");
    api::load_drive_copy(&bench, NoArgs {}).unwrap();
    add(&bench, "FROM-BENCH", 1);
    assert_eq!(sync(&bench).state, "ok");
    add(&desk, "LATER", 1);
    assert_eq!(sync(&desk).state, "other", "the bench wrote after the desk did");
    api::load_drive_copy(&desk, NoArgs {}).unwrap();
    assert_eq!(codes(&desk), ["FROM-BENCH", "FROM-DESK"]);
}

/// The versions before this one put no mark into the copy.
#[test]
fn an_update_goes_on_with_the_copy_it_wrote_before() {
    let drive = tempfile::tempdir().unwrap();
    let copy = drive.path().join("stock.db");
    let unmarked = || Connection::open(&copy).unwrap().execute("DELETE FROM settings WHERE key = 'drive_marks'", []).unwrap();
    let (_a, core) = computer(drive.path());
    add(&core, "LM358", 4);
    sync(&core);
    unmarked();
    add(&core, "NE555", 1);
    assert_eq!(sync(&core).state, "ok", "every part of the copy is here: it is this inventory's own");
    unmarked();
    let (_b, new) = computer(drive.path());
    assert_eq!(sync(&new).state, "other");
    std::fs::write(&copy, "half a download").unwrap();
    assert_eq!(sync(&core).other.unwrap().parts, None, "a file that cannot be read is not overwritten either");
}

#[cfg(windows)]
#[test]
fn a_write_that_did_not_reach_the_folder_is_not_taken_for_another_computers() {
    use std::os::windows::fs::OpenOptionsExt;
    let drive = tempfile::tempdir().unwrap();
    let copy = drive.path().join("stock.db");
    let (_a, core) = computer(drive.path());
    add(&core, "LM358", 4);
    assert_eq!(sync(&core).state, "ok");
    let held = std::fs::OpenOptions::new().read(true).share_mode(3).open(&copy).unwrap();
    for code in ["A", "B", "C"] {
        add(&core, code, 1);
        assert_eq!(sync(&core).state, "error");
    }
    drop(held);
    assert_eq!(sync(&core).state, "ok");
    assert_eq!(parts_in(&copy), 4);
}
