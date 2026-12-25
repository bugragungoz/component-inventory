//! The command surface shared by the Tauri shell and the test bridge. Every command takes one
//! argument struct (sent from JavaScript as `{ args: {...} }`) and returns a serializable value.
//! `for_each_command!` lists them once so the shell and the bridge cannot drift.

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

use crate::components::{self, ComponentPatch, MergeGroup};
use crate::core::{Backed, Core};
use crate::custom_columns::{self, CustomColumnInput};
use crate::error::Result;
use crate::imports::{self, ImportBatch, ImportBatchDetail, ImportRequest, ImportResult, UndoResult};
use crate::model::*;
use crate::projects::{self, BomLineInput, BomLinePatch, ProjectPatch};
use crate::settings::{self, AppSettings};
use crate::sync::{Outcome, SyncStatus};
use crate::{backup, diff, import_undo, movements};

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct NoArgs {}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct IdArgs {
    pub id: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct IdsArgs {
    pub ids: Vec<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SaveComponentArgs {
    pub component: ComponentInput,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RestoreComponentsArgs {
    pub snapshot: Deleted<DeletedSnapshot>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct RestoreReport {
    /// Part codes that could not come back because the code is in use again.
    pub skipped: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AdjustArgs {
    pub id: i64,
    pub delta: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RenameCategoryArgs {
    pub from: String,
    pub to: String,
    #[serde(default)]
    pub parent: Option<String>,
}

/// What a delete took away, to be given back as it is. `generation` is the state right after the delete.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct Deleted<T> {
    #[serde(flatten)]
    pub what: T,
    #[serde(default)]
    pub generation: u64,
}

impl<T> From<(T, u64)> for Deleted<T> {
    fn from((what, generation): (T, u64)) -> Self {
        Deleted { what, generation }
    }
}

/// What a bulk change did. `backup_file` and `generation` are what `undo_bulk` takes; `backup_file` is
/// empty when there is nothing to take back that way.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct CountResult {
    pub count: i64,
    pub backup_file: String,
    pub generation: u64,
}

/// A bulk change: patches, then merges, all or nothing, after one backup.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct BulkArgs {
    pub patches: Vec<ComponentPatch>,
    pub merges: Vec<MergeGroup>,
    pub reason: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UndoBulkArgs {
    pub backup_file: String,
    pub generation: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MovementArgs {
    pub component_id: i64,
    #[serde(default = "default_limit")]
    pub limit: i64,
}

fn default_limit() -> i64 {
    50
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SaveCustomColumnArgs {
    pub column: CustomColumnInput,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UpdateSettingsArgs {
    pub patch: Value,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LegacySettingsArgs {
    pub values: Map<String, Value>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ApplyImportArgs {
    pub request: ImportRequest,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CreateProjectArgs {
    pub name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UpdateProjectArgs {
    pub patch: ProjectPatch,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RestoreProjectArgs {
    pub snapshot: Deleted<ProjectSnapshot>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UpsertBomArgs {
    pub line: BomLineInput,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AddBomLinesArgs {
    pub lines: Vec<BomLineInput>,
}

/// The undo of `add_bom_lines`: `lines` as they were before, and the parts that were not on the list.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct RestoreBomLinesArgs {
    pub project_id: i64,
    pub lines: Vec<BomLink>,
    pub added: Vec<i64>,
    /// What `add_bom_lines` returned.
    pub generation: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RestoreBomLineArgs {
    pub line: Deleted<BomLink>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UpdateBomArgs {
    pub patch: BomLinePatch,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct CreateBackupArgs {
    pub kind: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FileArgs {
    pub file_name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RestoreBackupResult {
    pub safety_backup: BackupEntry,
    pub migration: MigrationReport,
    /// With `safety_backup`, what `undo_bulk` takes to undo this restore.
    pub generation: u64,
}

impl From<Backed<MigrationReport>> for RestoreBackupResult {
    fn from(b: Backed<MigrationReport>) -> Self {
        RestoreBackupResult { safety_backup: b.backup, migration: b.value, generation: b.generation }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SearchArgs {
    pub term: String,
    #[serde(default = "default_search_limit")]
    pub limit: i64,
}

fn default_search_limit() -> i64 {
    15
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CodesArgs {
    pub codes: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppInfo {
    pub data_dir: String,
    pub db_path: String,
    pub backups_dir: String,
    pub schema_version: i64,
    pub migration: Option<MigrationReport>,
    pub library_available: bool,
    pub component_count: i64,
}

/// Lists every shared command once: `name(ArgsType) -> ReturnType`. The callback macro receives
/// the whole list.
#[macro_export]
macro_rules! for_each_command {
    ($callback:ident) => {
        $callback! {
            app_info(NoArgs) -> AppInfo,
            list_components(NoArgs) -> Vec<Component>,
            get_component(IdArgs) -> ComponentDetail,
            save_component(SaveComponentArgs) -> Component,
            delete_components(IdsArgs) -> Deleted<DeletedSnapshot>,
            restore_components(RestoreComponentsArgs) -> RestoreReport,
            adjust_quantity(AdjustArgs) -> Component,
            rename_category(RenameCategoryArgs) -> CountResult,
            apply_bulk(BulkArgs) -> CountResult,
            undo_bulk(UndoBulkArgs) -> RestoreBackupResult,
            list_movements(MovementArgs) -> Vec<Movement>,
            list_custom_columns(NoArgs) -> Vec<CustomColumn>,
            save_custom_column(SaveCustomColumnArgs) -> CustomColumn,
            delete_custom_column(IdArgs) -> CountResult,
            get_settings(NoArgs) -> AppSettings,
            update_settings(UpdateSettingsArgs) -> AppSettings,
            import_legacy_settings(LegacySettingsArgs) -> AppSettings,
            apply_import(ApplyImportArgs) -> ImportResult,
            list_imports(NoArgs) -> Vec<ImportBatch>,
            get_import(IdArgs) -> ImportBatchDetail,
            undo_import(IdArgs) -> UndoResult,
            preview_undo_import(IdArgs) -> UndoResult,
            list_projects(NoArgs) -> Vec<Project>,
            create_project(CreateProjectArgs) -> Project,
            update_project(UpdateProjectArgs) -> Project,
            delete_project(IdArgs) -> Deleted<ProjectSnapshot>,
            restore_project(RestoreProjectArgs) -> Project,
            reorder_projects(IdsArgs) -> (),
            list_bom(IdArgs) -> Vec<BomRow>,
            upsert_bom_line(UpsertBomArgs) -> BomRow,
            add_bom_lines(AddBomLinesArgs) -> CountResult,
            update_bom_line(UpdateBomArgs) -> BomRow,
            restore_bom_lines(RestoreBomLinesArgs) -> (),
            delete_bom_line(IdArgs) -> Deleted<BomLink>,
            restore_bom_line(RestoreBomLineArgs) -> bool,
            project_usage(NoArgs) -> Vec<UsageSummary>,
            create_backup(CreateBackupArgs) -> BackupEntry,
            list_backups(NoArgs) -> Vec<BackupEntry>,
            restore_backup(FileArgs) -> RestoreBackupResult,
            diff_backup(FileArgs) -> BackupDiff,
            auto_backup(NoArgs) -> Option<BackupEntry>,
            search_library(SearchArgs) -> Vec<LibraryPart>,
            lookup_library(CodesArgs) -> Vec<Option<LibraryPart>>,
            sync_status(NoArgs) -> SyncStatus,
            replace_drive_copy(NoArgs) -> SyncStatus,
            load_drive_copy(NoArgs) -> RestoreBackupResult,
            sync_now(NoArgs) -> SyncStatus
        }
    };
}

pub fn app_info(core: &Core, _: NoArgs) -> Result<AppInfo> {
    let (version, count) = core.read(|c| {
        let v = crate::db::user_version(c)?;
        let n: i64 = c.query_row("SELECT COUNT(*) FROM components", [], |r| r.get(0))?;
        Ok((v, n))
    })?;
    Ok(AppInfo {
        data_dir: core.paths.data_dir.to_string_lossy().into_owned(),
        db_path: core.paths.db_path.to_string_lossy().into_owned(),
        backups_dir: core.paths.backups_dir.to_string_lossy().into_owned(),
        schema_version: version,
        migration: core.migration.clone(),
        library_available: core.library.available(),
        component_count: count,
    })
}

pub fn list_components(core: &Core, _: NoArgs) -> Result<Vec<Component>> {
    core.read(components::list)
}

pub fn get_component(core: &Core, a: IdArgs) -> Result<ComponentDetail> {
    core.read(|c| {
        Ok(ComponentDetail {
            component: components::get(c, a.id)?,
            movements: movements::list_for(c, a.id, 50)?,
            projects: projects::for_component(c, a.id)?,
        })
    })
}

pub fn save_component(core: &Core, a: SaveComponentArgs) -> Result<Component> {
    core.write(|c| components::save(c, &a.component))
}

pub fn delete_components(core: &Core, a: IdsArgs) -> Result<Deleted<DeletedSnapshot>> {
    if a.ids.len() > 1 {
        return core
            .write_with_backup("pre-delete", |c, _| components::delete(c, &a.ids, "bulk-delete"))
            .map(|done| (done.value, done.generation).into());
    }
    core.write_step(|c| components::delete(c, &a.ids, "delete")).map(Deleted::from)
}

pub fn restore_components(core: &Core, a: RestoreComponentsArgs) -> Result<RestoreReport> {
    core.take_back(a.snapshot.generation, |c| Ok(RestoreReport { skipped: components::restore(c, &a.snapshot.what)? }))
}

pub fn adjust_quantity(core: &Core, a: AdjustArgs) -> Result<Component> {
    core.write(|c| components::adjust_quantity(c, a.id, a.delta))
}

impl From<Backed<usize>> for CountResult {
    fn from(b: Backed<usize>) -> Self {
        CountResult { count: b.value as i64, backup_file: b.backup.file_name, generation: b.generation }
    }
}

pub fn rename_category(core: &Core, a: RenameCategoryArgs) -> Result<CountResult> {
    core.write_with_backup("pre-bulk", |c, _| components::rename_category(c, &a.from, &a.to, a.parent.as_deref())).map(CountResult::from)
}

pub fn apply_bulk(core: &Core, a: BulkArgs) -> Result<CountResult> {
    let reason = if a.reason.trim().is_empty() { "bulk".to_string() } else { a.reason.chars().take(40).collect() };
    core.write_with_backup("pre-bulk", |c, _| components::apply_bulk(c, &a.patches, &a.merges, &reason)).map(CountResult::from)
}

/// Takes back a bulk change, or a restore, by restoring the backup made right before it. Only while nothing else was
/// written since: later work is never thrown away without the owner choosing a backup themself.
pub fn undo_bulk(core: &Core, a: UndoBulkArgs) -> Result<RestoreBackupResult> {
    core.restore(&a.backup_file, Some(a.generation)).map(RestoreBackupResult::from)
}

pub fn list_movements(core: &Core, a: MovementArgs) -> Result<Vec<Movement>> {
    core.read(|c| movements::list_for(c, a.component_id, a.limit))
}

pub fn list_custom_columns(core: &Core, _: NoArgs) -> Result<Vec<CustomColumn>> {
    core.read(custom_columns::list)
}

pub fn save_custom_column(core: &Core, a: SaveCustomColumnArgs) -> Result<CustomColumn> {
    core.write(|c| custom_columns::save(c, &a.column))
}

pub fn delete_custom_column(core: &Core, a: IdArgs) -> Result<CountResult> {
    core.write_with_backup("pre-bulk", |c, _| custom_columns::delete(c, a.id)).map(CountResult::from)
}

pub fn get_settings(core: &Core, _: NoArgs) -> Result<AppSettings> {
    core.read(settings::get)
}

pub fn update_settings(core: &Core, a: UpdateSettingsArgs) -> Result<AppSettings> {
    // Settings are not inventory data: no generation bump, no snapshot.
    core.read(|c| settings::update(c, &a.patch))
}

pub fn import_legacy_settings(core: &Core, a: LegacySettingsArgs) -> Result<AppSettings> {
    core.read(|c| settings::import_legacy(c, &a.values))
}

pub fn apply_import(core: &Core, a: ApplyImportArgs) -> Result<ImportResult> {
    // Checked before the backup is written: a bad line is the usual reason to refuse an import.
    imports::consolidate(&a.request.rows, &imports::PartCodes::default())?;
    core.write_with_backup("pre-import", |c, b| imports::apply(c, &a.request, &b.file_name)).map(|done| done.value)
}

pub fn list_imports(core: &Core, _: NoArgs) -> Result<Vec<ImportBatch>> {
    core.read(|c| imports::list(c, 200))
}

pub fn get_import(core: &Core, a: IdArgs) -> Result<ImportBatchDetail> {
    core.read(|c| imports::get_batch(c, a.id))
}

/// What undoing this import would do now; nothing changes.
pub fn preview_undo_import(core: &Core, a: IdArgs) -> Result<UndoResult> {
    core.read(|c| import_undo::preview_undo(c, a.id))
}

pub fn undo_import(core: &Core, a: IdArgs) -> Result<UndoResult> {
    core.write_with_backup("pre-undo", |c, b| import_undo::undo(c, a.id, &b.file_name)).map(|done| done.value)
}

pub fn list_projects(core: &Core, _: NoArgs) -> Result<Vec<Project>> {
    core.read(projects::list)
}

pub fn create_project(core: &Core, a: CreateProjectArgs) -> Result<Project> {
    core.write(|c| projects::create(c, &a.name))
}

pub fn update_project(core: &Core, a: UpdateProjectArgs) -> Result<Project> {
    core.write(|c| projects::update(c, &a.patch))
}

pub fn delete_project(core: &Core, a: IdArgs) -> Result<Deleted<ProjectSnapshot>> {
    core.write_step(|c| projects::delete(c, a.id)).map(Deleted::from)
}

pub fn restore_project(core: &Core, a: RestoreProjectArgs) -> Result<Project> {
    core.take_back(a.snapshot.generation, |c| projects::restore(c, &a.snapshot.what))
}

pub fn reorder_projects(core: &Core, a: IdsArgs) -> Result<()> {
    core.write(|c| projects::reorder(c, &a.ids))
}

pub fn list_bom(core: &Core, a: IdArgs) -> Result<Vec<BomRow>> {
    core.read(|c| projects::bom(c, a.id))
}

pub fn upsert_bom_line(core: &Core, a: UpsertBomArgs) -> Result<BomRow> {
    core.write(|c| projects::upsert_line(c, &a.line))
}

pub fn add_bom_lines(core: &Core, a: AddBomLinesArgs) -> Result<CountResult> {
    let (count, generation) = core.write_step(|c| {
        let tx = c.transaction()?;
        let mut n = 0;
        for line in &a.lines {
            projects::upsert_line(&tx, line)?;
            n += 1;
        }
        tx.commit()?;
        Ok(n)
    })?;
    Ok(CountResult { count, generation, ..Default::default() })
}

pub fn restore_bom_lines(core: &Core, a: RestoreBomLinesArgs) -> Result<()> {
    core.take_back(a.generation, |c| projects::restore_lines(c, a.project_id, &a.lines, &a.added))
}

pub fn update_bom_line(core: &Core, a: UpdateBomArgs) -> Result<BomRow> {
    core.write(|c| projects::update_line(c, &a.patch))
}

pub fn delete_bom_line(core: &Core, a: IdArgs) -> Result<Deleted<BomLink>> {
    core.write_step(|c| projects::delete_line(c, a.id)).map(Deleted::from)
}

/// False when the part is on the list again: that line stays as it is.
pub fn restore_bom_line(core: &Core, a: RestoreBomLineArgs) -> Result<bool> {
    core.take_back(a.line.generation, |c| projects::restore_line(c, &a.line.what))
}

pub fn project_usage(core: &Core, _: NoArgs) -> Result<Vec<UsageSummary>> {
    core.read(projects::usage)
}

pub fn create_backup(core: &Core, a: CreateBackupArgs) -> Result<BackupEntry> {
    let kind = if a.kind.is_empty() { "manual" } else { a.kind.as_str() };
    core.backup(kind)
}

pub fn list_backups(core: &Core, _: NoArgs) -> Result<Vec<BackupEntry>> {
    backup::list(&core.paths.backups_dir)
}

pub fn restore_backup(core: &Core, a: FileArgs) -> Result<RestoreBackupResult> {
    core.restore(&a.file_name, None).map(RestoreBackupResult::from)
}

pub fn diff_backup(core: &Core, a: FileArgs) -> Result<BackupDiff> {
    let path = backup::resolve(&core.paths.backups_dir, &a.file_name)?;
    backup::check(&path)?;
    // Compared as it would come back: an old backup gets today's schema first.
    let staged = backup::Staged::new(&path, &core.paths.data_dir)?;
    let old = diff::State::read(staged.conn()?)?;
    let now = core.read(diff::State::read)?;
    Ok(diff::diff(&old, &now))
}

/// Called by the scheduler: a backup only when something changed since the last automatic one.
pub fn auto_backup(core: &Core, _: NoArgs) -> Result<Option<BackupEntry>> {
    if !core.needs_auto_backup() {
        return Ok(None);
    }
    core.backup("auto").map(Some)
}

pub fn search_library(core: &Core, a: SearchArgs) -> Result<Vec<LibraryPart>> {
    core.library.search(&a.term, a.limit)
}

pub fn lookup_library(core: &Core, a: CodesArgs) -> Result<Vec<Option<LibraryPart>>> {
    core.library.lookup(&a.codes)
}

pub fn sync_status(core: &Core, _: NoArgs) -> Result<SyncStatus> {
    let s = core.read(settings::get)?;
    let mut status = core.sync.lock().map_err(|_| crate::error::invalid("sync lock poisoned"))?.clone();
    if !s.drive_enabled || s.drive_folder.is_none() {
        status.state = "off".into();
    } else if status.state == "off" {
        status.state = if core.needs_sync() { "pending".into() } else { "ok".into() };
    }
    status.folder = s.drive_folder.clone();
    Ok(status)
}

/// Writes the Drive snapshot now (when Drive sync is on). Errors are reported in the status,
/// not thrown, so a missing Drive folder never blocks a save.
fn drive_copy_path(core: &Core) -> Result<std::path::PathBuf> {
    let s = core.read(settings::get)?;
    let folder = s.drive_folder.ok_or_else(|| crate::error::invalid("no Drive folder chosen"))?;
    Ok(crate::sync::copy_path(&folder, &s.drive_base_name))
}

/// Writes this inventory over the copy another one left in the folder. That copy stays there under a
/// name of its own.
pub fn replace_drive_copy(core: &Core, a: NoArgs) -> Result<SyncStatus> {
    crate::sync::keep_beside(&drive_copy_path(core)?)?;
    sync_now(core, a)
}

/// Goes over to the inventory in the Drive folder: a new computer, or the other one of two. The
/// inventory that was here is a backup afterwards.
pub fn load_drive_copy(core: &Core, _: NoArgs) -> Result<RestoreBackupResult> {
    let path = drive_copy_path(core)?;
    let copy = backup::take_in(&path, &core.paths.backups_dir, "drive")?;
    let done = core.restore(&copy.file_name, None)?;
    crate::sync::adopt(core, std::path::Path::new(&copy.path))?;
    Ok(done.into())
}

pub fn sync_now(core: &Core, _: NoArgs) -> Result<SyncStatus> {
    let s = core.read(settings::get)?;
    let (Some(folder), true) = (s.drive_folder.clone(), s.drive_enabled) else {
        let mut st = core.sync.lock().map_err(|_| crate::error::invalid("sync lock poisoned"))?;
        *st = SyncStatus { state: "off".into(), ..Default::default() };
        return Ok(st.clone());
    };
    let _turn = core.syncing.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
    let (generation, result) = crate::sync::write_snapshot(core, &folder, &s.drive_base_name);
    let mut st = core.sync.lock().map_err(|_| crate::error::invalid("sync lock poisoned"))?;
    st.folder = Some(folder);
    st.last_error = None;
    st.other = None;
    match result {
        Ok(Outcome::Written(files)) => {
            core.mark_synced(generation);
            st.state = "ok".into();
            st.last_sync_at = Some(crate::db::now());
            st.files = files;
        }
        Ok(Outcome::Other(other)) => {
            st.state = "other".into();
            st.other = Some(other);
        }
        Err(e) => {
            st.state = "error".into();
            st.last_error = Some(e.to_string());
        }
    }
    Ok(st.clone())
}

/// For the shell and the bridge: runs a shared command by name with JSON arguments
/// (`{"args": {...}}`, as `invoke` sends them).
pub fn dispatch(core: &Core, cmd: &str, payload: Value) -> std::result::Result<Value, crate::error::ApiError> {
    use crate::error::ApiError;
    let args = match payload {
        Value::Object(mut m) => m.remove("args").unwrap_or(Value::Object(Map::new())),
        _ => Value::Object(Map::new()),
    };
    macro_rules! dispatch_table {
        ($($name:ident($args:ty) -> $ret:ty),* $(,)?) => {
            match cmd {
                $(stringify!($name) => {
                    let parsed: $args = serde_json::from_value(args)
                        .map_err(|e| ApiError::new("invalid_input", format!("{}: {e}", stringify!($name))))?;
                    let out: $ret = $name(core, parsed).map_err(ApiError::from)?;
                    serde_json::to_value(out).map_err(|e| ApiError::new("data", e.to_string()))
                })*
                other => Err(ApiError::new("unknown_command", other.to_string())),
            }
        };
    }
    for_each_command!(dispatch_table)
}

/// Names of every shared command, for tests and the shell's sanity check.
pub fn command_names() -> Vec<&'static str> {
    macro_rules! names {
        ($($name:ident($args:ty) -> $ret:ty),* $(,)?) => { vec![$(stringify!($name)),*] };
    }
    for_each_command!(names)
}
