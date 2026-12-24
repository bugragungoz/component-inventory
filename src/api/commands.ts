/** Typed wrappers for every command. Names match crates/inventory-core/src/api.rs and src-tauri. */
import { withTaxonomy } from '../domain/libraryMap';
import { call, callBytes, callDesktop, callWithBody } from './invoke';
import type * as T from './types';

export const api = {
  appInfo: () => call<T.AppInfo>('app_info'),
  listComponents: () => call<T.Component[]>('list_components'),
  getComponent: (id: number) => call<T.ComponentDetail>('get_component', { id }),
  saveComponent: (component: T.ComponentInput) => call<T.Component>('save_component', { component }),
  deleteComponents: (ids: number[]) => call<T.Deleted<T.DeletedSnapshot>>('delete_components', { ids }),
  restoreComponents: (snapshot: T.Deleted<T.DeletedSnapshot>) => call<T.RestoreReport>('restore_components', { snapshot }),
  adjustQuantity: (id: number, delta: number) => call<T.Component>('adjust_quantity', { id, delta }),
  renameCategory: (from: string, to: string, parent: string | null) => call<T.CountResult>('rename_category', { from, to, parent }),
  applyBulk: (change: T.BulkChange) => call<T.CountResult>('apply_bulk', change),
  undoBulk: (done: T.BackedChange) => call<T.RestoreBackupResult>('undo_bulk', { backup_file: done.backup_file, generation: done.generation }),
  listMovements: (componentId: number, limit = 50) => call<T.Movement[]>('list_movements', { component_id: componentId, limit }),
  listCustomColumns: () => call<T.CustomColumn[]>('list_custom_columns'),
  saveCustomColumn: (column: T.CustomColumnInput) => call<T.CustomColumn>('save_custom_column', { column }),
  deleteCustomColumn: (id: number) => call<T.CountResult>('delete_custom_column', { id }),
  getSettings: () => call<T.AppSettings>('get_settings'),
  updateSettings: (patch: Partial<T.AppSettings>) => call<T.AppSettings>('update_settings', { patch }),
  importLegacySettings: (values: Record<string, string>) => call<T.AppSettings>('import_legacy_settings', { values }),
  applyImport: (request: T.ImportRequest) => call<T.ImportResult>('apply_import', { request }),
  listImports: () => call<T.ImportBatch[]>('list_imports'),
  getImport: (id: number) => call<T.ImportBatchDetail>('get_import', { id }),
  undoImport: (id: number) => call<T.UndoResult>('undo_import', { id }),
  /** What undoing it would do now; nothing changes. */
  previewUndoImport: (id: number) => call<T.UndoResult>('preview_undo_import', { id }),
  listProjects: () => call<T.Project[]>('list_projects'),
  createProject: (name: string) => call<T.Project>('create_project', { name }),
  updateProject: (patch: T.ProjectPatch) => call<T.Project>('update_project', { patch }),
  deleteProject: (id: number) => call<T.Deleted<T.ProjectSnapshot>>('delete_project', { id }),
  restoreProject: (snapshot: T.Deleted<T.ProjectSnapshot>) => call<T.Project>('restore_project', { snapshot }),
  reorderProjects: (ids: number[]) => call<null>('reorder_projects', { ids }),
  listBom: (projectId: number) => call<T.BomRow[]>('list_bom', { id: projectId }),
  upsertBomLine: (line: T.BomLineInput) => call<T.BomRow>('upsert_bom_line', { line }),
  addBomLines: (lines: T.BomLineInput[]) => call<T.CountResult>('add_bom_lines', { lines }),
  updateBomLine: (patch: T.BomLinePatch) => call<T.BomRow>('update_bom_line', { patch }),
  /** Undo of `addBomLines`: `lines` as they were before, and the parts that were not on the list. */
  restoreBomLines: (args: { project_id: number; lines: Array<Pick<T.BomLink, 'component_id' | 'required_qty' | 'note'>>; added: number[]; generation: number }) =>
    call<null>('restore_bom_lines', args),
  deleteBomLine: (id: number) => call<T.Deleted<T.BomLink>>('delete_bom_line', { id }),
  /** False when the part is on the list again: that line stays as it is. */
  restoreBomLine: (line: T.Deleted<T.BomLink>) => call<boolean>('restore_bom_line', { line }),
  projectUsage: () => call<T.UsageSummary[]>('project_usage'),
  createBackup: (kind = 'manual') => call<T.BackupEntry>('create_backup', { kind }),
  listBackups: () => call<T.BackupEntry[]>('list_backups'),
  restoreBackup: (fileName: string) => call<T.RestoreBackupResult>('restore_backup', { file_name: fileName }),
  diffBackup: (fileName: string) => call<T.BackupDiff>('diff_backup', { file_name: fileName }),
  // Library parts come back in the app's taxonomy (src/domain/libraryMap.ts).
  searchLibrary: async (term: string, limit = 15) => (await call<T.LibraryPart[]>('search_library', { term, limit })).map(withTaxonomy),
  lookupLibrary: async (codes: string[]) => (await call<Array<T.LibraryPart | null>>('lookup_library', { codes })).map((p) => (p ? withTaxonomy(p) : null)),
  syncStatus: () => call<T.SyncStatus>('sync_status'),
  syncNow: () => call<T.SyncStatus>('sync_now'),
  /** Writes over another inventory's copy; that copy stays in the folder under a new name. */
  replaceDriveCopy: () => call<T.SyncStatus>('replace_drive_copy'),
  /** Goes over to the inventory in the Drive folder, after a backup of the one here. */
  loadDriveCopy: () => call<T.RestoreBackupResult>('load_drive_copy'),

  // Desktop only (native dialogs, links, files the owner picked).
  startupStatus: () => callDesktop<T.StartupStatus>('startup_status'),
  /** Opens the database again, after the owner did something about the error. */
  retryStartup: () => callDesktop<T.StartupStatus>('retry_startup'),
  /** Moves the file that cannot be opened aside (it is never deleted), restores a backup and opens it. */
  restoreAtStartup: (fileName: string) => callDesktop<T.StartupStatus>('restore_at_startup', { fileName }),
  pickFolder: (kind: 'export' | 'drive') => callDesktop<T.AppSettings | null>('pick_folder', { kind }),
  pickComponentImage: (partCode: string) => callDesktop<string | null>('pick_component_image', { partCode }),
  readImage: (path: string) => callBytes('read_image', { path }),
  pickSchematic: (projectId: number) => callDesktop<T.Project | null>('pick_schematic', { projectId }),
  readSchematic: (projectId: number) => callBytes('read_schematic', { projectId }),
  exportInventory: (format: 'csv' | 'json' | 'xlsx') => callDesktop<string | null>('export_inventory', { format }),
  saveGeneratedFile: (bytes: Uint8Array, fileName: string, extension: string) =>
    callWithBody<string | null>('save_generated_file', bytes, { 'x-file-name': fileName, 'x-extension': extension }),
  openUrl: (url: string) => callDesktop<null>('open_url', { url }),
  /** Where the browser extension lies that was installed with the app; null when it is not there. */
  extensionFolder: () => callDesktop<string | null>('extension_folder'),
  openFolder: (target: 'data' | 'backups' | 'drive' | 'extension') => callDesktop<null>('open_folder', { target }),
  /** The window takes the colors of the theme. */
  setWindowTheme: (theme: string) => callDesktop<null>('set_window_theme', { theme }),
  windowState: () => callDesktop<T.WindowState>('window_state'),
  toggleFullscreen: () => callDesktop<null>('toggle_fullscreen'),
  pressWindowButton: (button: 'minimize' | 'maximize' | 'close') => callDesktop<null>('press_window_button', { button }),
  /** The page heard that the window should close; when it asks something first, the window comes to the front. */
  closingHeard: (asks: boolean) => callDesktop<null>('closing_heard', { asks }),
  /** Shows the stored size of the interface and choice of title bar. */
  applyWindowSettings: () => callDesktop<null>('apply_window_settings'),
  takeDeepLinks: () => callDesktop<string[]>('take_deep_links'),
  checkUpdate: (manual = false) => callDesktop<T.UpdateCheck>('check_update', { manual }),
  /** Loads the installer of the version that the last check found, and checks it. */
  downloadUpdate: () => callDesktop<{ version: string }>('download_update'),
  cancelUpdate: () => callDesktop<null>('cancel_update'),
  /** Starts the checked installer and closes the app. */
  takeUpdateFailure: () => callDesktop<{ version: string; code: string; detail: string } | null>('take_update_failure'),
  installUpdate: () => callDesktop<null>('install_update'),
  /** The words of a scanned page (a PNG picture), read by Windows on this computer. */
  recognizeText: (png: Uint8Array) => callWithBody<T.RecognizedPage>('recognize_text', png, {}),
};
