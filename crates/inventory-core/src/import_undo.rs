//! Undo of an import, in any order.
//!
//! It takes back what the import did and nothing that was done since: its pieces come off today's
//! count, a field goes back while it still holds what the import wrote, and a part is deleted only
//! when the import made it and nothing happened to it since. The notes name what was left alone.
//!
//! Imports after it have recorded the parts as they found them, with the effect that goes away now.
//! Their records are rewritten as if this import had never been there, so undoing them later does not
//! bring its pieces and values back. Counts and fields set by such an import stay as they are today.

use std::collections::hash_map::Entry;
use std::collections::{HashMap, HashSet};

use rusqlite::{params, Connection, OptionalExtension, Params, Transaction};
use serde_json::Value;

use crate::components::{self, bom_links_for, code_taken, delete_in, join_line, restore_in, update};
use crate::custom_columns;
use crate::db::{int, now, text};
use crate::diff::{blank, changes, field, same, set_field};
use crate::error::{CoreError, Result};
use crate::imports::{LineRecord, UndoNote, UndoResult};
use crate::model::{BomLink, Component, ComponentInput, DeletedSnapshot, FieldChange, MAX_QUANTITY};

pub fn undo(conn: &mut Connection, batch_id: i64, backup_file: &str) -> Result<UndoResult> {
    let tx = conn.transaction()?;
    let res = undo_in(&tx, batch_id, backup_file)?;
    tx.commit()?;
    Ok(res)
}

/// What `undo` would do, without doing it.
pub fn preview_undo(conn: &Connection, batch_id: i64) -> Result<UndoResult> {
    let tx = conn.unchecked_transaction()?;
    let res = undo_in(&tx, batch_id, "")?;
    tx.rollback()?;
    Ok(res)
}

/// One line of an import as it is recorded.
struct Item {
    id: i64,
    batch: i64,
    component_id: i64,
    part_code: String,
    /// "created", "updated", "unchanged", "removed"
    action: String,
    /// "add", "sync", "replace"
    mode: String,
    qty_before: i64,
    qty_after: i64,
    before: Option<Value>,
    after: Option<Value>,
    /// `None` in the records of version 1.
    line: Option<LineRecord>,
}

impl Item {
    /// The part a "Replace everything" removed, with its parts-list lines.
    fn removed(&self) -> Result<Option<(Component, Vec<BomLink>)>> {
        let snapshot: DeletedSnapshot = self.before.clone().map(serde_json::from_value).transpose()?.unwrap_or_default();
        Ok(snapshot.components.into_iter().next().map(|part| (part, snapshot.bom_rows)))
    }

    /// The part a line made.
    fn made(&self) -> Result<Component> {
        Ok(self.after.clone().map(serde_json::from_value).transpose()?.unwrap_or_default())
    }
}

fn json<T: serde::de::DeserializeOwned>(raw: Option<String>) -> Result<Option<T>> {
    Ok(raw.as_deref().map(serde_json::from_str).transpose()?)
}

fn items(tx: &Transaction, condition: &str, params: impl Params) -> Result<Vec<Item>> {
    let mut stmt = tx.prepare_cached(&format!(
        "SELECT i.id, i.batch_id, i.component_id, i.part_code, i.action, b.mode, i.qty_before, i.qty_after, i.before_json, i.after_json, i.line_json
           FROM import_batch_items i JOIN import_batches b ON b.id = i.batch_id WHERE {condition} ORDER BY i.batch_id, i.seq"
    ))?;
    let mut rows = stmt.query(params)?;
    let mut out = Vec::new();
    while let Some(r) = rows.next()? {
        out.push(Item {
            id: r.get(0)?,
            batch: r.get(1)?,
            component_id: r.get(2)?,
            part_code: text(r, 3),
            action: text(r, 4),
            mode: text(r, 5),
            qty_before: int(r, 6),
            qty_after: int(r, 7),
            before: json(r.get(8)?)?,
            after: json(r.get(9)?)?,
            line: json(r.get(10)?)?,
        });
    }
    Ok(out)
}

fn save_item(tx: &Transaction, it: &Item) -> Result<()> {
    let raw = |v: &Option<Value>| v.as_ref().map(Value::to_string);
    let line = it.line.as_ref().map(serde_json::to_string).transpose()?;
    tx.execute(
        "UPDATE import_batch_items SET part_code = ?1, action = ?2, qty_before = ?3, qty_after = ?4, before_json = ?5, after_json = ?6, line_json = ?7
          WHERE id = ?8",
        params![it.part_code, it.action, it.qty_before, it.qty_after, raw(&it.before), raw(&it.after), line, it.id],
    )?;
    Ok(())
}

/// A field in a recorded state. Nothing is recorded for the "unchanged" lines, until an undo writes
/// the fields it knows about.
fn recorded<'a>(state: &'a Option<Value>, name: &str) -> Option<&'a Value> {
    let state = state.as_ref()?;
    let whole = state.get("part_code").is_some();
    match name.split_once('.') {
        _ if whole => Some(field(state, name)),
        Some((group, key)) => state.get(group)?.get(key),
        None => state.get(name),
    }
}

fn record(state: &mut Option<Value>, name: &str, value: &Value) {
    let state = state.get_or_insert_with(|| Value::Object(Default::default()));
    match name.split_once('.') {
        Some((group, key)) => state[group][key] = value.clone(),
        None => state[name] = value.clone(),
    }
}

/// A part as a record says it was. A record that knows a few fields or none has the others from `part`.
fn state_on(part: &Component, state: &Option<Value>) -> Result<Component> {
    let mut out = serde_json::to_value(part)?;
    for (name, value) in state.iter().filter_map(Value::as_object).flatten() {
        match value {
            Value::Object(values) if state.as_ref().is_some_and(|s| s.get("part_code").is_none()) => {
                values.iter().for_each(|(key, v)| set_field(&mut out, &format!("{name}.{key}"), v.clone()));
            }
            _ => out[name] = value.clone(),
        }
    }
    Ok(serde_json::from_value(out)?)
}

/// What an import did to one part.
struct Effect {
    /// Pieces it added; less than 0 when it set a lower count.
    pieces: i64,
    /// Fields it changed, from `before` to `after`.
    fields: Vec<FieldChange>,
}

impl Effect {
    fn between(before: &Component, after: &Component) -> Effect {
        // The code is looked at on its own: only "Replace everything" changes one, in its spelling.
        let fields = changes(before, after).into_iter().filter(|f| f.field != "quantity" && f.field != "part_code").collect();
        Effect { pieces: after.quantity - before.quantity, fields }
    }

    fn off(&self, quantity: i64) -> i64 {
        quantity.saturating_sub(self.pieces)
    }
}

/// What the imports after the one being undone did to a part.
#[derive(Default)]
struct Later {
    /// One of them has the part.
    touched: bool,
    /// One of them set the count, so today's count is not the business of this undo.
    counted: bool,
    /// One of them says what a field is that this import had changed.
    overwrote: bool,
    /// Fields that were changed by hand before one of them.
    edited: Vec<String>,
}

/// A part that the import removed.
struct Removed {
    part: Component,
    lines: Vec<BomLink>,
    /// What stands in its place since.
    place: Option<Made>,
}

/// A part as the import made it. Nothing but the id for one that was entered or imported since.
#[derive(Default)]
struct Made {
    id: i64,
    part: Component,
    /// The parts-list lines it took over. `None` in the records of version 1.
    lines: Option<Vec<BomLink>>,
}

/// A part as it is today. Under a later "Replace everything" that is how that import found it.
struct Today {
    part: Component,
    lines: Vec<BomLink>,
    /// The record of that import.
    found_by: Option<Item>,
}

fn fold(code: &str) -> String {
    code.to_uppercase()
}

fn on(lines: &[BomLink], project_id: i64) -> Option<&BomLink> {
    lines.iter().find(|l| l.project_id == project_id)
}

fn same_lines(a: &[BomLink], b: &[BomLink]) -> bool {
    a.len() == b.len() && a.iter().all(|x| on(b, x.project_id).is_some_and(|y| x.required_qty == y.required_qty && x.note == y.note))
}

/// Parts-list lines that were `was` and are `is` for whoever took them over: `today`, with that change.
fn lines_since(is: &[BomLink], was: &[BomLink], today: &[BomLink]) -> Vec<BomLink> {
    let mut out = Vec::new();
    for line in is {
        let mut line = line.clone();
        match (on(was, line.project_id), on(today, line.project_id)) {
            (Some(_), None) => continue, // taken off the list since
            (Some(w), Some(t)) => {
                let since = t.required_qty.saturating_sub(w.required_qty);
                line.required_qty = line.required_qty.saturating_add(since).clamp(t.required_qty.clamp(0, 1), MAX_QUANTITY);
                if t.note != w.note {
                    line.note = t.note.clone();
                }
            }
            (None, Some(t)) => {
                line.required_qty = t.required_qty;
                if !t.note.trim().is_empty() {
                    line.note = t.note.clone();
                }
            }
            (None, None) => {}
        }
        out.push(line);
    }
    out.extend(today.iter().filter(|t| on(is, t.project_id).is_none() && on(was, t.project_id).is_none()).cloned());
    out
}

struct Undo<'a> {
    tx: &'a Transaction<'a>,
    batch: i64,
    /// The next "Replace everything" that still counts: what is there today is what it says.
    replaced_by: Option<i64>,
    /// Codes of the removed parts that nothing stands in for; they are needed again.
    wanted: HashSet<String>,
    /// The parts that a "Replace everything" made, by batch and code.
    heirs: HashMap<i64, HashMap<String, i64>>,
    /// The owner's columns that were deleted, as names of fields. Their values went away in every part,
    /// which is not a change to the part.
    gone: Vec<String>,
    res: UndoResult,
}

fn undo_in(tx: &Transaction, batch: i64, backup_file: &str) -> Result<UndoResult> {
    let status: Option<String> = tx.query_row("SELECT status FROM import_batches WHERE id = ?1", [batch], |r| r.get(0)).optional()?;
    match status.as_deref() {
        None => return Err(CoreError::NotFound(format!("import {batch}"))),
        Some("applied") => {}
        Some(_) => return Err(CoreError::Conflict("this import was already undone".into())),
    }
    let next_replace = "SELECT MIN(id) FROM import_batches WHERE id > ?1 AND mode = 'replace' AND status = 'applied'";
    let replaced_by = tx.query_row(next_replace, [batch], |r| r.get(0))?;
    let res = UndoResult { batch_id: batch, backup_file: backup_file.to_string(), ..Default::default() };
    let gone = custom_columns::deleted_keys(tx)?.iter().map(|key| format!("custom_fields.{key}")).collect();
    let mut undo = Undo { tx, batch, replaced_by, wanted: HashSet::new(), heirs: HashMap::new(), gone, res };

    let (removals, mut lines): (Vec<Item>, Vec<Item>) =
        items(tx, "i.batch_id = ?1", [batch])?.into_iter().partition(|it| it.action == "removed");
    let mut removed = Vec::new();
    for it in &removals {
        removed.extend(it.removed()?.map(|(part, lines)| Removed { part, lines, place: None }));
    }
    if !removed.is_empty() {
        undo.find_places(&mut removed, &lines)?;
        let taken: HashSet<i64> = removed.iter().filter_map(|r| Some(r.place.as_ref()?.id)).collect();
        lines.retain(|it| !taken.contains(&it.component_id));
        undo.wanted = removed.iter().filter(|r| r.place.is_none()).map(|r| r.part.part_code.clone()).collect();
        // First those that give back the code of another one.
        removed.sort_by_key(|r| r.place.is_none());
    }
    for mut old in removed {
        match old.place.take() {
            Some(made) => undo.bring_back(old, made)?,
            None => undo.restore(old)?,
        }
    }
    for it in lines {
        match it.action.as_str() {
            "created" => undo.take_away(it)?,
            _ => undo.take_back(it)?,
        }
    }
    tx.execute("UPDATE import_batches SET status = 'undone', undone_at = ?1 WHERE id = ?2", params![now(), batch])?;
    Ok(undo.res)
}

impl Undo<'_> {
    /// One note per part and reason; `field` names every field it is about.
    fn note(&mut self, code: &str, reason: &str, field: Option<&str>) {
        if let Some(n) = self.res.notes.last_mut().filter(|n| n.part_code == code && n.reason == reason) {
            if let (Some(names), Some(name)) = (&mut n.field, field) {
                names.push_str(", ");
                names.push_str(name);
            }
            return;
        }
        self.res.notes.push(UndoNote { part_code: code.to_string(), reason: reason.to_string(), field: field.map(str::to_string) });
    }

    /// The part is not there today: it was deleted, or joined with another part, which has its pieces.
    fn note_gone(&mut self, id: i64, code: &str) -> Result<()> {
        let last: Option<String> = self
            .tx
            .prepare_cached("SELECT reason FROM stock_movements WHERE component_id = ?1 ORDER BY id DESC LIMIT 1")?
            .query_row([id], |r| r.get(0))
            .optional()?;
        self.note(code, if last.as_deref() == Some("merge") { "merged_since" } else { "deleted_since" }, None);
        Ok(())
    }

    /// Why nothing changes today for a part that a later "Replace everything" removed.
    fn note_replaced(&mut self, code: &str) -> Result<()> {
        let there = self.tx.prepare_cached("SELECT 1 FROM components WHERE part_code = ?1")?.exists([code])?;
        self.note(code, if there { "counted_since" } else { "deleted_since" }, None);
        Ok(())
    }

    /// Whether something was done to a part, other than to its count.
    fn is_edited(&self, before: &Component, after: &Component) -> bool {
        changes(before, after).iter().any(|f| f.field != "quantity" && !self.gone.contains(&f.field))
    }

    /// Finds what stands in the place of the removed parts: a part the import made with the same code,
    /// one it made that was given the code since, or one that was entered or imported since.
    fn find_places(&self, removed: &mut [Removed], lines: &[Item]) -> Result<()> {
        type ByCode = HashMap<String, Vec<(String, i64)>>;
        fn add(to: &mut ByCode, code: String, id: i64) {
            to.entry(fold(&code)).or_default().push((code, id));
        }
        let mut places = HashMap::<i64, Made>::new();
        let mut by_code: [ByCode; 3] = Default::default();
        for it in lines {
            if let Some(today) = self.today(it.component_id)? {
                add(&mut by_code[0], it.part_code.clone(), it.component_id);
                add(&mut by_code[1], today.part.part_code, it.component_id);
                let lines = it.line.as_ref().and_then(|l| l.lists.clone());
                places.insert(it.component_id, Made { id: it.component_id, part: it.made()?, lines });
            }
        }
        let sql = match self.replaced_by {
            Some(_) => "SELECT part_code, component_id FROM import_batch_items WHERE batch_id = ?1 AND action = 'removed' ORDER BY seq",
            None => "SELECT part_code, id FROM components WHERE ?1 IS NULL ORDER BY id",
        };
        let mut stmt = self.tx.prepare(sql)?;
        let mut rows = stmt.query([self.replaced_by])?;
        while let Some(r) = rows.next()? {
            let id = r.get(1)?;
            if let Entry::Vacant(place) = places.entry(id) {
                place.insert(Made { id, ..Default::default() });
                add(&mut by_code[2], text(r, 0), id);
            }
        }
        for candidates in &by_code {
            for exact in [true, false] {
                for old in removed.iter_mut().filter(|r| r.place.is_none()) {
                    let same = candidates.get(&fold(&old.part.part_code)).into_iter().flatten();
                    let id =
                        same.filter(|(code, _)| !exact || *code == old.part.part_code).map(|(_, id)| id).find(|id| places.contains_key(id));
                    old.place = id.and_then(|id| places.remove(id));
                }
            }
        }
        Ok(())
    }

    fn today(&self, id: i64) -> Result<Option<Today>> {
        let removal = "i.component_id = ?1 AND i.batch_id > ?2 AND i.action = 'removed' AND b.status = 'applied'";
        if let Some(it) = items(self.tx, removal, [id, self.batch])?.into_iter().next() {
            return Ok(it.removed()?.map(|(part, lines)| Today { part, lines, found_by: Some(it) }));
        }
        let sql = format!("SELECT {} FROM components WHERE id = ?1", components::COLUMNS);
        let part = self.tx.prepare_cached(&sql)?.query_row([id], components::from_row).optional()?;
        let lines = bom_links_for(self.tx, &[id])?;
        Ok(part.map(|part| Today { part, lines, found_by: None }))
    }

    /// Whether another part has the code: today or, under a later "Replace everything", when that import
    /// found it.
    fn is_taken(&self, code: &str, except: i64) -> Result<bool> {
        let Some(later) = self.replaced_by else { return code_taken(self.tx, code, Some(except)) };
        let sql = "SELECT 1 FROM import_batch_items WHERE batch_id = ?1 AND action = 'removed' AND part_code = ?2 AND component_id <> ?3";
        Ok(self.tx.prepare_cached(sql)?.exists(params![later, code, except])?)
    }

    /// A part the import made: it goes away unless something happened to it since.
    fn take_away(&mut self, it: Item) -> Result<()> {
        let mut effect = Effect { pieces: it.qty_after, fields: Vec::new() };
        let later = self.take_out_of_later(it.component_id, &mut effect, None)?;
        if later.touched {
            self.hand_on(&it)?;
        }
        let Some(today) = self.today(it.component_id)? else {
            self.note_gone(it.component_id, &it.part_code)?;
            return Ok(());
        };
        let code = today.part.part_code.clone();
        let edited = self.is_edited(&it.made()?, &today.part);
        let left = if later.counted { today.part.quantity } else { effect.off(today.part.quantity) };
        let goes = left == 0 && !later.touched && !edited && today.lines.is_empty();
        if today.found_by.is_some() {
            self.note_replaced(&code)?;
        } else if !goes {
            if left < 0 {
                self.note(&code, "stock_below", None);
            }
            match () {
                _ if later.counted => self.note(&code, "counted_since", None),
                _ if later.touched => self.note(&code, "imported_since", None),
                _ if edited => self.note(&code, "edited_since", None),
                _ if !today.lines.is_empty() => self.note(&code, "used_in_project", None),
                _ if left > 0 => self.note(&code, "edited_since", Some("quantity")),
                _ => {}
            }
        }
        match today.found_by {
            _ if !goes => {
                let next = Component { quantity: left.max(0), ..today.part.clone() };
                let lines = today.lines.clone();
                self.put(today, next, lines)?;
            }
            Some(found) => drop(self.tx.execute("DELETE FROM import_batch_items WHERE id = ?1", [found.id])?),
            None => {
                delete_in(self.tx, &[today.part.id], "import-undo", Some(self.batch))?;
                self.res.deleted += 1;
            }
        }
        Ok(())
    }

    /// The part `made` stays because a later import has it too: without this import, that one would have
    /// made it. Its record says so from now on, so that undoing it as well takes the part away. Not when
    /// the part was changed by hand, or had pieces from elsewhere, before that import.
    fn hand_on(&self, made: &Item) -> Result<()> {
        let condition = "i.component_id = ?1 AND i.batch_id > ?2 AND b.status = 'applied'";
        let Some(mut it) = items(self.tx, condition, [made.component_id, self.batch])?.into_iter().next() else { return Ok(()) };
        let new = made.made()?;
        let found = state_on(&new, &it.before)?;
        let pieces = if it.mode == "add" { it.qty_after - it.qty_before } else { it.qty_after };
        let from_elsewhere = it.mode != "add" && it.qty_before != 0;
        if !matches!(it.action.as_str(), "updated" | "unchanged") || from_elsewhere || self.is_edited(&new, &found) {
            return Ok(());
        }
        let left = Component { quantity: pieces, ..state_on(&found, &it.after)? };
        it.action = "created".into();
        (it.qty_before, it.qty_after) = (0, pieces);
        (it.before, it.after) = (None, Some(serde_json::to_value(left)?));
        save_item(self.tx, &it)
    }

    /// A part that was there before the import: its count and fields go back, the part stays.
    fn take_back(&mut self, it: Item) -> Result<()> {
        let mut effect = Effect { pieces: it.qty_after - it.qty_before, fields: Vec::new() };
        if let (Some(before), Some(after)) = (it.before, it.after) {
            effect.fields = Effect::between(&serde_json::from_value(before)?, &serde_json::from_value(after)?).fields;
        }
        if effect.pieces == 0 && effect.fields.is_empty() {
            return Ok(());
        }
        let later = self.take_out_of_later(it.component_id, &mut effect, None)?;
        let Some(today) = self.today(it.component_id)? else {
            self.note_gone(it.component_id, &it.part_code)?;
            return Ok(());
        };
        let next = self.without(&today, &effect, &later, &today.part.part_code)?;
        let lines = today.lines.clone();
        self.put(today, next, lines)
    }

    /// The part as it is today, without what is left of the effect. The notes go to `code`.
    fn without(&mut self, today: &Today, effect: &Effect, later: &Later, code: &str) -> Result<Component> {
        let mut edited = later.edited.clone();
        edited.retain(|name| !self.gone.contains(name));
        let mut next = serde_json::to_value(&today.part)?;
        for f in effect.fields.iter().filter(|f| !self.gone.contains(&f.field)) {
            let value = field(&next, &f.field);
            if same(&f.field, value, &f.after) {
                set_field(&mut next, &f.field, f.before.clone());
            } else if !same(&f.field, value, &f.before) {
                edited.push(f.field.clone());
            }
        }
        let mut next: Component = serde_json::from_value(next)?;
        let left = if later.counted { next.quantity } else { effect.off(next.quantity) };
        next.quantity = left.clamp(0, MAX_QUANTITY);
        if today.found_by.is_some() {
            self.note_replaced(code)?;
            return Ok(next);
        }
        if later.counted && effect.pieces != 0 {
            self.note(code, "counted_since", None);
        } else if later.overwrote {
            self.note(code, "imported_since", None);
        }
        for name in &edited {
            self.note(code, "edited_since", Some(name));
        }
        if left < 0 {
            self.note(code, "stock_below", None);
        }
        Ok(next)
    }

    /// A part that "Replace everything" removed, with something in its place since: it takes over what
    /// was done to that and stands there instead.
    fn bring_back(&mut self, old: Removed, made: Made) -> Result<()> {
        let Some(today) = self.today(made.id)? else { return self.restore(old) };
        let mut effect = Effect::between(&old.part, &made.part);
        let later = self.take_out_of_later(made.id, &mut effect, Some(&old.part))?;

        // The old code, unless the part was renamed since; its new code may be the one of another part
        // that comes back.
        let renamed = !made.part.part_code.is_empty() && today.part.part_code != made.part.part_code;
        let free = old.part.part_code == today.part.part_code || !self.is_taken(&old.part.part_code, today.part.id)?;
        let keeps_code = !free || (renamed && !self.wanted.contains(&today.part.part_code));
        let next_code = if keeps_code { &today.part.part_code } else { &old.part.part_code }.clone();
        let next = self.without(&today, &effect, &later, &next_code)?;
        if today.found_by.is_none() && renamed && keeps_code {
            self.note(&next_code, "edited_since", Some("part_code"));
        } else if today.found_by.is_none() && renamed != keeps_code {
            // The code it does not get: the new one, or the old one.
            self.note(if renamed { &today.part.part_code } else { &old.part.part_code }, "code_taken", Some("part_code"));
        }
        let next = Component { id: old.part.id, part_code: next_code, created_at: old.part.created_at.clone(), ..next };
        // Version 1 left the lines behind when the file wrote the code in another case.
        let left_behind = made.part.part_code != old.part.part_code;
        let took = made.lines.unwrap_or_else(|| if left_behind { Vec::new() } else { old.lines.clone() });
        let lines = lines_since(&old.lines, &took, &today.lines);
        self.put(today, next, lines)
    }

    /// Writes a part as it is without this import. It may get the id of the old part it stands for.
    fn put(&mut self, today: Today, next: Component, mut lines: Vec<BomLink>) -> Result<()> {
        let (tx, id) = (self.tx, today.part.id);
        lines.iter_mut().for_each(|l| l.component_id = next.id);
        let relisted = !same_lines(&today.lines, &lines);
        let changed = !changes(&today.part, &next).is_empty();
        if changed && today.found_by.is_none() {
            update(tx, id, &ComponentInput::from(&next), "import-undo", Some(self.batch))?;
        }
        if next.id != id {
            // Its history and the records of later imports go with it.
            tx.execute("UPDATE stock_movements SET component_id = ?1 WHERE component_id = ?2", [next.id, id])?;
            tx.execute(
                "UPDATE import_batch_items SET component_id = ?1 WHERE component_id = ?2 AND batch_id > ?3",
                [next.id, id, self.batch],
            )?;
        }
        if let Some(mut it) = today.found_by {
            let code = next.part_code.clone();
            (it.part_code, it.qty_before) = (code.clone(), next.quantity);
            it.before = Some(serde_json::to_value(DeletedSnapshot { components: vec![next], bom_rows: lines.clone() })?);
            save_item(tx, &it)?;
            return if relisted { self.pass_lines_on(it.batch, &code, &today.lines, &lines) } else { Ok(()) };
        }
        if relisted || next.id != id {
            tx.execute("DELETE FROM project_components WHERE component_id = ?1", [id])?;
            tx.execute("UPDATE components SET id = ?1, created_at = ?2 WHERE id = ?3", params![next.id, next.created_at, id])?;
            for line in &lines {
                if tx.prepare_cached("SELECT 1 FROM projects WHERE id = ?1")?.exists([line.project_id])? {
                    join_line(tx, line, next.id)?;
                }
            }
        }
        self.res.reverted += i64::from(changed || relisted);
        Ok(())
    }

    /// The parts-list lines of a part that the "Replace everything" `batch` found were `was` and are
    /// `is`. The part it made under the same code took them over.
    fn pass_lines_on(&mut self, batch: i64, code: &str, was: &[BomLink], is: &[BomLink]) -> Result<()> {
        if let Entry::Vacant(heirs) = self.heirs.entry(batch) {
            let mut stmt = self.tx.prepare("SELECT part_code, id FROM import_batch_items WHERE batch_id = ?1 AND action = 'created'")?;
            let rows = stmt.query_map([batch], |r| Ok((fold(&text(r, 0)), r.get(1)?)))?;
            heirs.insert(rows.collect::<std::result::Result<_, _>>()?);
        }
        let Some(&id) = self.heirs[&batch].get(&fold(code)) else { return Ok(()) };
        for mut made in items(self.tx, "i.id = ?1", [id])? {
            // Version 1 left the lines behind when the file wrote the code in another case.
            let left_behind = made.line.is_none() && made.part_code != code;
            let took =
                made.line.as_ref().and_then(|l| l.lists.clone()).unwrap_or_else(|| if left_behind { Vec::new() } else { was.to_vec() });
            let takes = lines_since(is, was, &took);
            made.line.get_or_insert_with(Default::default).lists = Some(takes.clone());
            save_item(self.tx, &made)?;
            if let Some(today) = self.today(made.component_id)? {
                let (part, lines) = (today.part.clone(), lines_since(&takes, &took, &today.lines));
                self.put(today, part, lines)?;
            }
        }
        Ok(())
    }

    /// Puts a removed part back as it was. Under a later "Replace everything" it is not there today
    /// either; that import gets it as one of the parts it found.
    fn restore(&mut self, mut old: Removed) -> Result<()> {
        let code = old.part.part_code.clone();
        // Another part was given the code: rather a number behind it than no part.
        let mut n = 1;
        while self.is_taken(&old.part.part_code, old.part.id)? {
            n += 1;
            old.part.part_code = format!("{code} ({n})");
        }
        if n > 1 {
            self.note(&code, "code_taken", Some("part_code"));
        }
        let snapshot = DeletedSnapshot { components: vec![old.part], bom_rows: old.lines };
        if let Some(later) = self.replaced_by {
            let part = &snapshot.components[0];
            self.tx.execute(
                "INSERT INTO import_batch_items (batch_id, seq, component_id, part_code, action, qty_before, qty_after, before_json)
                 SELECT ?1, COALESCE(MAX(seq), 0) + 1, ?2, ?3, 'removed', ?4, 0, ?5 FROM import_batch_items WHERE batch_id = ?1",
                params![later, part.id, part.part_code, part.quantity, serde_json::to_string(&snapshot)?],
            )?;
            self.note_replaced(&code)?;
            if !snapshot.bom_rows.is_empty() {
                self.pass_lines_on(later, &code, &[], &snapshot.bom_rows)?;
            }
        } else {
            restore_in(self.tx, &snapshot, "import-undo", Some(self.batch))?;
            self.res.restored += 1;
        }
        Ok(())
    }

    /// Takes the effect out of the records of the imports after this one, as if this one had never been
    /// there, up to the next "Replace everything". What is left in `effect` is what the part still has
    /// of it. `comes_back` is the old part that takes the place of this one.
    fn take_out_of_later(&self, part_id: i64, effect: &mut Effect, comes_back: Option<&Component>) -> Result<Later> {
        let mut later = Later::default();
        let condition = "i.component_id = ?1 AND i.batch_id > ?2 AND b.status = 'applied'";
        for mut it in items(self.tx, condition, [part_id, self.batch])? {
            if it.action == "removed" {
                break;
            }
            later.touched = true;
            let adds = it.mode == "add";
            let created = it.action == "created";
            if created {
                // It made the part because this import had removed it. Now it finds the old one.
                it.before = comes_back.map(serde_json::to_value).transpose()?;
                it.action = "updated".into();
            }
            if !later.counted {
                let off = |q: i64| effect.off(q).clamp(0, MAX_QUANTITY);
                if adds && created {
                    (it.qty_before, it.qty_after) = (off(it.qty_before), off(it.qty_after));
                } else if !adds {
                    it.qty_before = off(it.qty_before);
                    later.counted = true;
                }
            }
            effect.fields.retain_mut(|f| {
                let found = if created { f.after.clone() } else { recorded(&it.before, &f.field).unwrap_or(&f.after).clone() };
                let left = recorded(&it.after, &f.field).unwrap_or(&found).clone();
                if !same(&f.field, &found, &f.after) {
                    if same(&f.field, &found, &left) {
                        later.edited.push(f.field.clone());
                    } else {
                        later.overwrote = true;
                    }
                    return false;
                }
                // What that import would have left, had it found the old value.
                let said = it.line.as_ref().map(|line| (field(&line.said, &f.field), line.suggested.contains(&f.field)));
                let next = match said {
                    Some((said, suggested)) if !blank(&f.field, said) && (blank(&f.field, &f.before) || (!adds && !suggested)) => said,
                    None if !same(&f.field, &left, &f.after) && (blank(&f.field, &f.before) || !adds) => &left,
                    _ => &f.before,
                }
                .clone();
                record(&mut it.before, &f.field, &f.before);
                record(&mut it.after, &f.field, &next);
                (f.before, f.after) = (next, left);
                let open = !same(&f.field, &f.before, &f.after);
                later.overwrote |= !open;
                open
            });
            if it.action == "unchanged" && (it.qty_before != it.qty_after || it.before != it.after) {
                it.action = "updated".into();
            }
            save_item(self.tx, &it)?;
        }
        Ok(later)
    }
}
