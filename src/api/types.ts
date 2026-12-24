/** Mirrors the Rust types in crates/inventory-core (model.rs, imports.rs, settings.rs, ...). */

export type Json = Record<string, unknown>;

export interface Component {
  id: number;
  part_code: string;
  category: string;
  subcategory: string;
  quantity: number;
  package: string;
  manufacturer: string;
  mpn: string;
  /** Storage place: where the part is kept (drawer, box, shelf). */
  location: string;
  preferred_supplier: string;
  voltage_max: number | null;
  current_max: number | null;
  resistance: string;
  tolerance: string;
  power_rating: number | null;
  description: string;
  datasheet_url: string;
  unit_price: number | null;
  notes: string;
  image_path: string;
  attributes: Json;
  custom_fields: Json;
  created_at: string;
  updated_at: string;
}

export type ComponentInput = Omit<Component, 'id' | 'created_at' | 'updated_at'> & { id: number | null };

export interface Movement {
  id: number;
  component_id: number;
  part_code: string;
  delta: number;
  quantity_after: number;
  reason: string;
  import_batch_id: number | null;
  created_at: string;
}

export interface ProjectUse {
  project_id: number;
  project_name: string;
  /** For one board. */
  required_qty: number;
  note: string;
  /** For all boards of the project. */
  needed: number;
}

export interface ComponentDetail {
  component: Component;
  movements: Movement[];
  projects: ProjectUse[];
}

export interface BomLink {
  id: number;
  project_id: number;
  component_id: number;
  required_qty: number;
  note: string;
  created_at: string;
  updated_at: string;
}

/** What a delete took away. It goes back as it is; `generation` is the state right after the delete. */
export type Deleted<T> = T & { generation: number };

export interface DeletedSnapshot {
  components: Component[];
  bom_rows: BomLink[];
}

export interface CustomColumn {
  id: number;
  col_key: string;
  col_label: string;
  col_type: 'text' | 'number' | 'url' | string;
  is_visible: boolean;
  order_index: number;
}

export interface CustomColumnInput {
  id: number | null;
  col_label: string;
  col_type: string;
  is_visible: boolean;
  order_index: number;
}

export interface Project {
  id: number;
  name: string;
  description: string;
  notes: string;
  schematic_path: string;
  order_index: number;
  created_at: string;
  updated_at: string;
  /** How many of it are built at once. The counts on the parts list are for one. */
  boards: number;
  line_count: number;
  shortage: number;
}

export interface ProjectPatch {
  id: number;
  name?: string;
  description?: string;
  notes?: string;
  /** 1 to 100,000. */
  boards?: number;
  schematic_path?: '';
}

export interface ProjectSnapshot {
  project: Omit<Project, 'line_count' | 'shortage'> | null;
  bom_rows: BomLink[];
}

export interface BomRow {
  id: number;
  project_id: number;
  component_id: number;
  part_code: string;
  description: string;
  category: string;
  subcategory: string;
  stock: number;
  /** For one board. */
  required_qty: number;
  note: string;
  /** For all boards of the project: required x boards. */
  needed: number;
  /** max(0, needed - stock) */
  shortage: number;
}

export interface BomLineInput {
  project_id: number;
  component_id: number;
  required_qty: number;
  note: string;
  add_to_existing: boolean;
}

export interface BomLinePatch {
  id: number;
  required_qty?: number;
  note?: string;
}

export interface UsageSummary {
  component_id: number;
  project_count: number;
  total_required: number;
}

export type BackupKind = 'auto' | 'manual' | 'pre-import' | 'pre-undo' | 'pre-bulk' | 'pre-restore' | 'pre-delete' | 'pre-migration' | 'drive' | 'legacy';

export interface BackupEntry {
  file_name: string;
  path: string;
  created_at: string;
  size_bytes: number;
  kind: BackupKind;
}

export interface FieldChange {
  field: string;
  before: unknown;
  after: unknown;
}

export interface BackupDiff {
  added: Component[];
  removed: Component[];
  changed: Array<{ part_code: string; fields: FieldChange[] }>;
  projects: ProjectChange[];
}

/** A project that differs between a backup and the current inventory, matched by name. */
export interface ProjectChange {
  name: string;
  /** added: not in the backup; removed: only in the backup. */
  change: 'added' | 'removed' | 'changed';
  /**
   * For "changed": "description", "notes", "schematic_path", "boards", and "bom.<part code>" for a line of
   * the parts list, with its counts and, when they differ, with its designators.
   */
  fields: FieldChange[];
}

export interface MigrationReport {
  from_version: number;
  to_version: number;
  backup_path: string | null;
  messages: string[];
}

export interface LibraryPart {
  part_code: string;
  mpn: string;
  category: string;
  subcategory: string;
  package: string;
  manufacturer: string;
  description: string;
  datasheet_url: string;
  voltage_max: number | null;
  current_max: number | null;
  resistance: string;
  tolerance: string;
  power_rating: number | null;
  attributes: Json;
}

export interface AppInfo {
  data_dir: string;
  db_path: string;
  backups_dir: string;
  schema_version: number;
  migration: MigrationReport | null;
  library_available: boolean;
  component_count: number;
}

export interface ColumnPref {
  key: string;
  visible: boolean;
}

export interface AppSettings {
  language: string | null;
  /** "system", or the id of a theme (src/domain/themes.ts). */
  theme: string;
  /** Percent. */
  interface_size: number;
  own_title_bar: boolean;
  fill_screen: boolean;
  /** The tips on the empty inventory were closed. */
  tips_seen: boolean;
  pdf_signature: boolean;
  default_quantity: number;
  form_mode: 'detailed' | 'simple';
  low_stock_threshold: number;
  show_storage_place: 'auto' | 'show' | 'hide';
  backup_interval_minutes: number;
  backup_retention: number;
  export_folder: string | null;
  drive_enabled: boolean;
  drive_folder: string | null;
  drive_base_name: string;
  update_check: boolean;
  /** Lists that the browser extension sends open in the app. */
  browser_links: boolean;
  table_columns: ColumnPref[];
  table_sort: { column: string; direction: 'asc' | 'desc' };
  legacy_imported: boolean;
}

export type ImportMode = 'add' | 'sync' | 'replace';

export interface ImportRow {
  part_code: string;
  quantity: number;
  category: string;
  subcategory: string;
  package: string;
  manufacturer: string;
  mpn: string;
  location: string;
  preferred_supplier: string;
  description: string;
  datasheet_url: string;
  notes: string;
  resistance: string;
  tolerance: string;
  voltage_max: number | null;
  current_max: number | null;
  power_rating: number | null;
  unit_price: number | null;
  /** Values for the owner's own columns, by column key. */
  custom_fields?: Json;
  /** Parameters of the kind of part (gate charge, dropout voltage ...), by attribute key. */
  attributes?: Json;
  /**
   * Names of the fields above that the parts library or the rules filled in, not the file. They
   * complete an empty field in any mode and never replace what a part already says.
   */
  suggested?: string[];
}

export interface ImportRequest {
  source_label: string;
  source_kind: string;
  mode: ImportMode;
  rows: ImportRow[];
}

export interface ImportResult {
  batch_id: number;
  created: number;
  updated: number;
  unchanged: number;
  removed: number;
  pieces: number;
  backup_file: string;
}

export interface ImportBatch {
  id: number;
  created_at: string;
  source_label: string;
  source_kind: string;
  mode: ImportMode;
  row_count: number;
  created: number;
  updated: number;
  removed: number;
  pieces: number;
  status: 'applied' | 'undone';
  undone_at: string | null;
  backup_file: string;
}

export interface ImportBatchDetail {
  batch: ImportBatch;
  items: Array<{ part_code: string; component_id: number; action: string; qty_before: number; qty_after: number }>;
}

/** What an undo left alone, one note for each part and reason. */
export interface UndoNote {
  part_code: string;
  reason:
    | 'deleted_since' | 'merged_since' | 'edited_since' | 'used_in_project' | 'stock_below' | 'code_taken'
    /** A later import set the count. */
    | 'counted_since'
    /** A later import has the part, or set the field. */
    | 'imported_since';
  /** The fields it is about, separated by a comma. */
  field: string | null;
}

export interface UndoResult {
  batch_id: number;
  reverted: number;
  deleted: number;
  restored: number;
  notes: UndoNote[];
  backup_file: string;
}

export interface ComponentPatch {
  id: number;
  part_code?: string;
  category?: string;
  subcategory?: string;
  package?: string;
  manufacturer?: string;
  mpn?: string;
  description?: string;
  datasheet_url?: string;
  voltage_max?: number;
  current_max?: number;
  /** An empty string takes the part out of its storage place. */
  location?: string;
  /** Pieces put in (more than 0) or taken out. More than there are is a conflict. */
  quantity_delta?: number;
}

/** A change with a backup right before it. `undoBulk` takes it back as long as nothing else was written since. */
export interface BackedChange {
  backup_file: string;
  generation: number;
}

/** What a bulk change did. `backup_file` is empty when it is not undone with one. */
export interface CountResult extends BackedChange {
  count: number;
}

/** Duplicates to put together: `merge_ids` go into `keep_id`. */
export interface MergeGroup {
  keep_id: number;
  merge_ids: number[];
  /** The code the kept part gets; its own when null. */
  part_code: string | null;
}

/** Patches, then merges, all or nothing, after one backup. */
export interface BulkChange {
  patches?: ComponentPatch[];
  merges?: MergeGroup[];
  /** Shown in the movement log. */
  reason: string;
}

export interface RestoreReport {
  skipped: string[];
}

export interface RestoreBackupResult {
  safety_backup: BackupEntry;
  migration: MigrationReport;
  /** With `safety_backup`, what `undoBulk` takes to undo this restore. */
  generation: number;
}

export interface SyncStatus {
  /** other: the folder holds a copy this inventory did not write; nothing is written until the owner decides. */
  state: 'off' | 'ok' | 'error' | 'pending' | 'other';
  folder: string | null;
  last_sync_at: string | null;
  last_error: string | null;
  files: string[];
  /** For "other". `parts` is null when the file cannot be read as an inventory. */
  other: { parts: number | null; written_at: string } | null;
}

export interface WindowState {
  maximized: boolean;
  fullscreen: boolean;
  focused: boolean;
}

export interface UpdateCheck {
  status: 'skipped' | 'current' | 'available' | 'error';
  current: string | null;
  latest: string | null;
  /** The page of the release. */
  url: string | null;
  published_at: string | null;
  /** What is new since the running version, as Markdown. */
  notes: string | null;
  /** The installer for this copy; null when it can only be loaded from the page. */
  file: { name: string; size: number } | null;
  /** Why a newer version has no `file`: no installer set this copy up, or the release has none that fits. */
  no_file: 'not_installed' | 'no_installer' | null;
  error: string | null;
}

export interface UpdateProgress {
  done: number;
  total: number;
}

export interface StartupStatus {
  ok: boolean;
  error: { code: string; detail: string } | null;
  data_dir: string;
  /** Filled only when the database could not be opened: what `restoreAtStartup` can go back to. */
  backups: BackupEntry[];
}

/** A word of a scanned page and its place on the picture, in pixels. */
export interface RecognizedWord {
  text: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface RecognizedPage {
  width: number;
  height: number;
  /** How far the text is turned clockwise, in degrees. */
  angle: number;
  lines: RecognizedWord[][];
}
