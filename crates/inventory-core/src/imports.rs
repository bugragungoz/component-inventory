//! Atomic imports with an exact undo.
//!
//! One transaction per import. Every part the import creates, changes or removes is recorded in
//! `import_batch_items` with its state before and after and with what the line said, and every stock
//! movement it writes carries the batch id. `import_undo` takes an import back from these records.

use rusqlite::{params, Connection, OptionalExtension, Transaction};
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::components::{self, delete_in, find_by_code, insert, join_line, sanitize, sanitize_over, update};
use crate::db::{int, is_blank, now, text};
use crate::diff::blank;
use crate::error::{invalid, CoreError, Result};
use crate::model::{BomLink, Component, ComponentInput, DeletedSnapshot, JsonObject, MAX_IMPORT_QUANTITY, MAX_QUANTITY, UNCATEGORIZED};
use crate::taxonomy::normalize_category;

/// As many lines as the app promises to hold parts.
pub const MAX_IMPORT_ROWS: usize = 100_000;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ImportMode {
    /// Quantities are added to the stock; new parts are created; empty fields are filled.
    Add,
    /// Quantities are set to the file's; non-empty fields from the file overwrite.
    Sync,
    /// Every part is removed first; BOM lines are re-linked by part code.
    Replace,
}

impl ImportMode {
    fn as_str(self) -> &'static str {
        match self {
            ImportMode::Add => "add",
            ImportMode::Sync => "sync",
            ImportMode::Replace => "replace",
        }
    }
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct ImportRow {
    pub part_code: String,
    pub quantity: i64,
    pub category: String,
    pub subcategory: String,
    pub package: String,
    pub manufacturer: String,
    pub mpn: String,
    pub location: String,
    pub preferred_supplier: String,
    pub description: String,
    pub datasheet_url: String,
    pub notes: String,
    pub resistance: String,
    pub tolerance: String,
    pub voltage_max: Option<f64>,
    pub current_max: Option<f64>,
    pub power_rating: Option<f64>,
    pub unit_price: Option<f64>,
    /// Values for the owner's own columns, by column key.
    pub custom_fields: JsonObject,
    /// Parameters of the kind of part (gate charge, dropout voltage ...), by attribute key.
    pub attributes: JsonObject,
    /// Names of the fields above that the parts library or the rules filled in, not the file. They
    /// complete an empty field in any mode and never replace what a part already says.
    pub suggested: Vec<String>,
}

impl ImportRow {
    fn is_suggested(&self, field: &str) -> bool {
        self.suggested.iter().any(|s| s == field)
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ImportRequest {
    #[serde(default)]
    pub source_label: String,
    /// "file", "extension", "pdf", "kicad" ...
    #[serde(default)]
    pub source_kind: String,
    pub mode: ImportMode,
    pub rows: Vec<ImportRow>,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct ImportResult {
    pub batch_id: i64,
    pub created: i64,
    pub updated: i64,
    pub unchanged: i64,
    pub removed: i64,
    /// Sum of the counts that were booked: added, or set (also where a part had that count already).
    pub pieces: i64,
    pub backup_file: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ImportBatch {
    pub id: i64,
    pub created_at: String,
    pub source_label: String,
    pub source_kind: String,
    pub mode: String,
    pub row_count: i64,
    pub created: i64,
    pub updated: i64,
    pub removed: i64,
    pub pieces: i64,
    pub status: String,
    pub undone_at: Option<String>,
    pub backup_file: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ImportBatchItem {
    pub part_code: String,
    pub component_id: i64,
    pub action: String,
    pub qty_before: i64,
    pub qty_after: i64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ImportBatchDetail {
    pub batch: ImportBatch,
    pub items: Vec<ImportBatchItem>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct UndoNote {
    pub part_code: String,
    /// "deleted_since", "edited_since", "used_in_project", "stock_below", "code_taken",
    /// "counted_since" (a later import set the count), "imported_since" (a later import has the part,
    /// or set the field)
    pub reason: String,
    /// The fields it is about, separated by a comma.
    pub field: Option<String>,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct UndoResult {
    pub batch_id: i64,
    pub reverted: i64,
    pub deleted: i64,
    pub restored: i64,
    pub notes: Vec<UndoNote>,
    pub backup_file: String,
}

/// The codes of the parts that are there, to find the part a line goes to as the review screen does.
#[derive(Default)]
pub struct PartCodes {
    exact: std::collections::HashSet<String>,
    /// The oldest part of each code without regard to case.
    folded: std::collections::HashMap<String, String>,
}

impl PartCodes {
    fn read(tx: &Transaction) -> Result<PartCodes> {
        let mut out = PartCodes::default();
        let mut stmt = tx.prepare("SELECT part_code FROM components ORDER BY id")?;
        for code in stmt.query_map([], |r| Ok(text(r, 0)))? {
            let code = code?;
            out.folded.entry(code.to_uppercase()).or_insert_with(|| code.clone());
            out.exact.insert(code);
        }
        Ok(out)
    }

    /// The code of the part a line goes to: the very same code first (10m and 10M can be two parts),
    /// else one that differs only in case. A new part has its code in capitals, so its lines meet.
    fn owner(&self, code: &str) -> String {
        let code = code.trim();
        if self.exact.contains(code) {
            return code.to_string();
        }
        let folded = code.to_uppercase();
        self.folded.get(&folded).cloned().unwrap_or(folded)
    }
}

/// Same code on several lines counts once, quantities summed; other fields keep the first
/// non-empty value. Codes that differ only in case are the same code, as on the review screen; the
/// first line's spelling is kept. Lines are cleaned and checked; an invalid line fails the whole
/// import.
pub fn consolidate(rows: &[ImportRow], parts: &PartCodes) -> Result<Vec<ImportRow>> {
    if rows.len() > MAX_IMPORT_ROWS {
        return Err(invalid(format!("an import holds at most {MAX_IMPORT_ROWS} lines")));
    }
    let mut out: Vec<ImportRow> = Vec::new();
    let mut index = std::collections::HashMap::<String, usize>::new();
    for (i, raw) in rows.iter().enumerate() {
        let code = raw.part_code.trim();
        let refuse = |reason: String| Err(CoreError::InvalidRow { row: i, reason });
        if code.is_empty() {
            return refuse("no part code".into());
        }
        if code.chars().count() > 128 {
            return refuse("the part code is longer than 128 characters".into());
        }
        if raw.quantity < 0 || raw.quantity > MAX_IMPORT_QUANTITY {
            return refuse(format!("the count must be between 0 and {MAX_IMPORT_QUANTITY}"));
        }
        match index.get(&parts.owner(code)) {
            Some(&at) => {
                let seen = &mut out[at];
                seen.quantity = (seen.quantity + raw.quantity).min(MAX_QUANTITY);
                // The first value from the file wins; a suggestion only fills a gap, and gives way.
                let gives_way =
                    |seen: &ImportRow, field: &str, empty: bool| empty || (seen.is_suggested(field) && !raw.is_suggested(field));
                let mark = |seen: &mut ImportRow, field: &str| {
                    seen.suggested.retain(|s| s != field);
                    if raw.is_suggested(field) {
                        seen.suggested.push(field.to_string());
                    }
                };
                macro_rules! keep_first {
                    ($($f:ident),*) => {$(
                        if !raw.$f.trim().is_empty() && gives_way(seen, stringify!($f), seen.$f.trim().is_empty()) {
                            seen.$f = raw.$f.clone();
                            mark(seen, stringify!($f));
                        }
                    )*};
                }
                macro_rules! keep_first_number {
                    ($($f:ident),*) => {$(
                        if raw.$f.is_some() && gives_way(seen, stringify!($f), seen.$f.is_none()) {
                            seen.$f = raw.$f;
                            mark(seen, stringify!($f));
                        }
                    )*};
                }
                keep_first!(
                    category,
                    subcategory,
                    package,
                    manufacturer,
                    mpn,
                    location,
                    preferred_supplier,
                    description,
                    datasheet_url,
                    notes,
                    resistance,
                    tolerance
                );
                keep_first_number!(voltage_max, current_max, power_rating, unit_price);
                for (from, to) in [(&raw.custom_fields, &mut seen.custom_fields), (&raw.attributes, &mut seen.attributes)] {
                    for (k, v) in from {
                        if is_blank(to.get(k)) {
                            to.insert(k.clone(), v.clone());
                        }
                    }
                }
            }
            None => {
                let mut r = raw.clone();
                r.part_code = code.to_string();
                index.insert(parts.owner(code), out.len());
                out.push(r);
            }
        }
    }
    Ok(out)
}

fn without_blanks(o: &JsonObject) -> JsonObject {
    o.iter().filter(|(_, v)| !is_blank(Some(v))).map(|(k, v)| (k.clone(), v.clone())).collect()
}

fn row_to_input(r: &ImportRow) -> ComponentInput {
    ComponentInput {
        id: None,
        part_code: r.part_code.clone(),
        category: r.category.clone(),
        subcategory: r.subcategory.clone(),
        quantity: r.quantity,
        package: r.package.clone(),
        manufacturer: r.manufacturer.clone(),
        mpn: r.mpn.clone(),
        location: r.location.clone(),
        preferred_supplier: r.preferred_supplier.clone(),
        voltage_max: r.voltage_max,
        current_max: r.current_max,
        resistance: r.resistance.clone(),
        tolerance: r.tolerance.clone(),
        power_rating: r.power_rating,
        description: r.description.clone(),
        datasheet_url: if r.datasheet_url.starts_with("http://") || r.datasheet_url.starts_with("https://") {
            r.datasheet_url.clone()
        } else {
            String::new()
        },
        unit_price: r.unit_price,
        notes: r.notes.clone(),
        image_path: String::new(),
        attributes: without_blanks(&r.attributes),
        custom_fields: without_blanks(&r.custom_fields),
    }
}

fn is_empty_category(c: &str) -> bool {
    c.trim().is_empty() || c == UNCATEGORIZED
}

/// The next state of an existing part under `mode`. What the file says may replace a field when counts
/// and fields are set from the file; a suggestion never does.
fn merge_into(existing: &Component, row: &ImportRow, mode: ImportMode) -> ComponentInput {
    let mut next = ComponentInput::from(existing);
    let overwrite = |field: &str| mode == ImportMode::Sync && !row.is_suggested(field);
    next.quantity = match mode {
        ImportMode::Add => existing.quantity.saturating_add(row.quantity).min(MAX_QUANTITY),
        _ => row.quantity,
    };
    let incoming = row_to_input(row);
    if !is_empty_category(&incoming.category) && (overwrite("category") || is_empty_category(&next.category)) {
        next.category = incoming.category.clone();
    }
    macro_rules! take_text {
        ($($f:ident),*) => {$(
            if !incoming.$f.trim().is_empty() && (overwrite(stringify!($f)) || next.$f.trim().is_empty()) { next.$f = incoming.$f.clone(); }
        )*};
    }
    take_text!(
        subcategory,
        package,
        manufacturer,
        mpn,
        location,
        preferred_supplier,
        description,
        datasheet_url,
        notes,
        resistance,
        tolerance
    );
    macro_rules! take_num {
        ($($f:ident),*) => {$(
            if incoming.$f.is_some() && (overwrite(stringify!($f)) || next.$f.is_none()) { next.$f = incoming.$f; }
        )*};
    }
    // A subcategory belongs to its category; under another one that the part keeps it says nothing.
    let other_category =
        !is_empty_category(&incoming.category) && normalize_category(&incoming.category) != normalize_category(&next.category);
    if other_category && next.subcategory != existing.subcategory {
        next.subcategory = existing.subcategory.clone();
    }
    take_num!(voltage_max, current_max, power_rating, unit_price);
    for (from, to) in [(incoming.custom_fields, &mut next.custom_fields), (incoming.attributes, &mut next.attributes)] {
        for (k, v) in from {
            if mode == ImportMode::Sync || is_blank(to.get(&k)) {
                to.insert(k, v);
            }
        }
    }
    next
}

fn same_fields(a: &ComponentInput, b: &ComponentInput) -> bool {
    let mut a = a.clone();
    let mut b = b.clone();
    a.id = None;
    b.id = None;
    a == b
}

/// What a line said, kept with its record. When an earlier import is undone it shows what this one
/// would have done without that one.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub(crate) struct LineRecord {
    /// Its values under the names of a part's fields, without the empty ones.
    pub said: Value,
    /// The names of those that were only suggestions.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub suggested: Vec<String>,
    /// For a part "Replace everything" made: the parts-list lines it took over from the old one.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub lists: Option<Vec<BomLink>>,
}

impl LineRecord {
    fn new(row: &ImportRow, input: &ComponentInput) -> Result<LineRecord> {
        let mut said = serde_json::to_value(input)?;
        if let Some(fields) = said.as_object_mut() {
            fields.retain(|name, v| !blank(name, v) && !["id", "part_code", "quantity"].contains(&name.as_str()));
            fields.retain(|_, v| v.as_object().is_none_or(|values| !values.is_empty()));
        }
        Ok(LineRecord { said, suggested: row.suggested.clone(), lists: None })
    }
}

#[allow(clippy::too_many_arguments)]
fn add_item(
    tx: &Transaction,
    batch: i64,
    seq: i64,
    c_id: i64,
    code: &str,
    action: &str,
    before: i64,
    after: i64,
    before_json: Option<String>,
    after_json: Option<String>,
    line: Option<&LineRecord>,
) -> Result<()> {
    let line_json = line.map(serde_json::to_string).transpose()?;
    tx.execute(
        "INSERT INTO import_batch_items (batch_id, seq, component_id, part_code, action, qty_before, qty_after, before_json, after_json, line_json)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
        params![batch, seq, c_id, code, action, before, after, before_json, after_json, line_json],
    )?;
    Ok(())
}

/// Applies an import in one transaction. `backup_file` is the backup taken just before.
pub fn apply(conn: &mut Connection, req: &ImportRequest, backup_file: &str) -> Result<ImportResult> {
    let tx = conn.transaction()?;
    let parts = PartCodes::read(&tx)?;
    let rows = consolidate(&req.rows, &parts)?;
    tx.execute(
        "INSERT INTO import_batches (created_at, source_label, source_kind, mode, row_count, backup_file)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
        params![
            now(),
            req.source_label.chars().take(200).collect::<String>(),
            req.source_kind.chars().take(40).collect::<String>(),
            req.mode.as_str(),
            rows.len() as i64,
            backup_file
        ],
    )?;
    let batch = tx.last_insert_rowid();
    let mut res = ImportResult { batch_id: batch, backup_file: backup_file.to_string(), ..Default::default() };
    let mut seq = 0i64;

    // Replace gives every part a new id. Its picture and its parts-list lines go to the part that
    // its line makes; the lines of a part without one of its own go to the code that differs only in case.
    let mut lists = std::collections::HashMap::<String, Vec<BomLink>>::new();
    let mut pictures = std::collections::HashMap::<String, String>::new();
    if req.mode == ImportMode::Replace {
        let all = components::list(&tx)?;
        let written: std::collections::HashMap<String, String> =
            rows.iter().rev().map(|r| (r.part_code.trim().to_uppercase(), parts.owner(&r.part_code))).collect();
        let named: std::collections::HashSet<String> = rows.iter().map(|r| parts.owner(&r.part_code)).collect();
        for c in &all {
            let links = components::bom_links_for(&tx, &[c.id])?;
            let owner =
                if named.contains(&c.part_code) { &c.part_code } else { written.get(&c.part_code.to_uppercase()).unwrap_or(&c.part_code) };
            lists.entry(owner.clone()).or_default().extend(links.iter().cloned());
            if owner == &c.part_code && !c.image_path.is_empty() {
                pictures.insert(owner.clone(), c.image_path.clone());
            }
            let snap = DeletedSnapshot { components: vec![c.clone()], bom_rows: links };
            seq += 1;
            add_item(&tx, batch, seq, c.id, &c.part_code, "removed", c.quantity, 0, Some(serde_json::to_string(&snap)?), None, None)?;
        }
        let ids: Vec<i64> = all.iter().map(|c| c.id).collect();
        delete_in(&tx, &ids, "import-replace", Some(batch))?;
        res.removed = ids.len() as i64;
    }

    for row in &rows {
        let owner = parts.owner(&row.part_code);
        let mut input = row_to_input(row);
        input.image_path = pictures.remove(&owner).unwrap_or_default();
        let input = sanitize(&input)?;
        let mut line = LineRecord::new(row, &input)?;
        let existing = if req.mode == ImportMode::Replace { None } else { find_by_code(&tx, &owner)? };
        match existing {
            None => {
                let created = insert(&tx, &input, "import", Some(batch))?;
                if req.mode == ImportMode::Replace {
                    for l in lists.remove(&owner).unwrap_or_default() {
                        join_line(&tx, &l, created.id)?;
                    }
                    line.lists = Some(components::bom_links_for(&tx, &[created.id])?);
                }
                seq += 1;
                add_item(
                    &tx,
                    batch,
                    seq,
                    created.id,
                    &created.part_code,
                    "created",
                    0,
                    created.quantity,
                    None,
                    Some(serde_json::to_string(&created)?),
                    Some(&line),
                )?;
                res.created += 1;
                res.pieces += created.quantity;
            }
            Some(c) => {
                let next = sanitize_over(&merge_into(&c, row, req.mode), &[&c.datasheet_url])?;
                if same_fields(&next, &ComponentInput::from(&c)) {
                    seq += 1;
                    add_item(&tx, batch, seq, c.id, &c.part_code, "unchanged", c.quantity, c.quantity, None, None, Some(&line))?;
                    res.unchanged += 1;
                    res.pieces += if req.mode == ImportMode::Add { 0 } else { c.quantity };
                    continue;
                }
                let after = update(&tx, c.id, &next, "import", Some(batch))?;
                seq += 1;
                add_item(
                    &tx,
                    batch,
                    seq,
                    c.id,
                    &c.part_code,
                    "updated",
                    c.quantity,
                    after.quantity,
                    Some(serde_json::to_string(&c)?),
                    Some(serde_json::to_string(&after)?),
                    Some(&line),
                )?;
                res.updated += 1;
                res.pieces += if req.mode == ImportMode::Add { after.quantity - c.quantity } else { after.quantity };
            }
        }
    }

    tx.execute(
        "UPDATE import_batches SET created = ?1, updated = ?2, removed = ?3, pieces = ?4 WHERE id = ?5",
        params![res.created, res.updated, res.removed, res.pieces, batch],
    )?;
    tx.commit()?;
    Ok(res)
}

fn batch_from_row(r: &rusqlite::Row) -> rusqlite::Result<ImportBatch> {
    Ok(ImportBatch {
        id: r.get(0)?,
        created_at: text(r, 1),
        source_label: text(r, 2),
        source_kind: text(r, 3),
        mode: text(r, 4),
        row_count: int(r, 5),
        created: int(r, 6),
        updated: int(r, 7),
        removed: int(r, 8),
        pieces: int(r, 9),
        status: text(r, 10),
        undone_at: r.get::<_, Option<String>>(11)?,
        backup_file: text(r, 12),
    })
}

const BATCH_COLUMNS: &str =
    "id, created_at, source_label, source_kind, mode, row_count, created, updated, removed, pieces, status, undone_at, backup_file";

pub fn list(conn: &Connection, limit: i64) -> Result<Vec<ImportBatch>> {
    let mut stmt = conn.prepare(&format!("SELECT {BATCH_COLUMNS} FROM import_batches ORDER BY id DESC LIMIT ?1"))?;
    let rows = stmt.query_map([limit.clamp(1, 1000)], batch_from_row)?.collect::<std::result::Result<Vec<_>, _>>()?;
    Ok(rows)
}

pub fn get_batch(conn: &Connection, id: i64) -> Result<ImportBatchDetail> {
    let batch = conn
        .query_row(&format!("SELECT {BATCH_COLUMNS} FROM import_batches WHERE id = ?1"), [id], batch_from_row)
        .optional()?
        .ok_or_else(|| CoreError::NotFound(format!("import {id}")))?;
    let mut stmt = conn.prepare(
        "SELECT part_code, component_id, action, qty_before, qty_after FROM import_batch_items WHERE batch_id = ?1 ORDER BY seq",
    )?;
    let items = stmt
        .query_map([id], |r| {
            Ok(ImportBatchItem {
                part_code: text(r, 0),
                component_id: r.get(1)?,
                action: text(r, 2),
                qty_before: int(r, 3),
                qty_after: int(r, 4),
            })
        })?
        .collect::<std::result::Result<Vec<_>, _>>()?;
    Ok(ImportBatchDetail { batch, items })
}
