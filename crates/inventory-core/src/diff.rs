//! Differences between two states of a part, and between a backup and the current database.

use std::collections::{BTreeMap, BTreeSet};

use rusqlite::Connection;
use serde_json::{json, Value};

use crate::db::is_blank;
use crate::error::Result;
use crate::model::{BackupDiff, BomRow, ChangedPart, Component, FieldChange, Project, ProjectChange, UNCATEGORIZED};
use crate::{components, projects};

/// The fields of a part. Its parameters and the owner's columns come after them, as
/// "attributes.<key>" and "custom_fields.<key>".
const FIELDS: &[&str] = &[
    "part_code",
    "category",
    "subcategory",
    "quantity",
    "package",
    "manufacturer",
    "mpn",
    "location",
    "preferred_supplier",
    "voltage_max",
    "current_max",
    "resistance",
    "tolerance",
    "power_rating",
    "description",
    "datasheet_url",
    "unit_price",
    "notes",
    "image_path",
];

/// A field of a part (as JSON) by its name.
pub fn field<'a>(part: &'a Value, name: &str) -> &'a Value {
    match name.split_once('.') {
        Some((group, key)) => &part[group][key],
        None => &part[name],
    }
}

pub fn set_field(part: &mut Value, name: &str, value: Value) {
    match name.split_once('.') {
        Some((group, key)) if value.is_null() => {
            if let Some(values) = part.get_mut(group).and_then(Value::as_object_mut) {
                values.remove(key);
            }
        }
        Some((group, key)) => part[group][key] = value,
        None => part[name] = value,
    }
}

/// Nothing in a field: missing, null or empty text, and for the category "Uncategorized".
pub fn blank(name: &str, v: &Value) -> bool {
    is_blank(Some(v)) || (name == "category" && v == UNCATEGORIZED)
}

/// Whether two values of a field say the same. A number that went through JSON text may differ from
/// the one in the database in its last digit.
pub fn same(name: &str, a: &Value, b: &Value) -> bool {
    match (a.as_f64(), b.as_f64()) {
        (Some(x), Some(y)) => x == y || (x - y).abs() <= 1e-12 * x.abs().max(y.abs()),
        _ => a == b || (blank(name, a) && blank(name, b)),
    }
}

/// Every field in which two states of a part differ.
pub fn changes(before: &Component, after: &Component) -> Vec<FieldChange> {
    let json = |c: &Component| serde_json::to_value(c).unwrap_or(Value::Null);
    let (before, after) = (json(before), json(after));
    let mut names: Vec<String> = FIELDS.iter().map(|f| f.to_string()).collect();
    for group in ["attributes", "custom_fields"] {
        let keys: BTreeSet<&String> = [&before, &after].iter().filter_map(|c| c[group].as_object()).flat_map(|o| o.keys()).collect();
        names.extend(keys.into_iter().map(|key| format!("{group}.{key}")));
    }
    let differs = |name: &String| !same(name, field(&before, name), field(&after, name));
    names
        .into_iter()
        .filter(differs)
        .map(|name| FieldChange { before: field(&before, &name).clone(), after: field(&after, &name).clone(), field: name })
        .collect()
}

/// A project with the lines of its parts list.
type Listed = (Project, Vec<BomRow>);

/// The inventory of one database, to compare it with another one.
pub struct State {
    parts: Vec<Component>,
    projects: Vec<Listed>,
}

impl State {
    /// `conn` has today's schema.
    pub fn read(conn: &Connection) -> Result<State> {
        let listed = |p: Project| -> Result<Listed> {
            let lines = projects::bom(conn, p.id)?;
            Ok((p, lines))
        };
        let projects = projects::list(conn)?.into_iter().map(listed).collect::<Result<_>>()?;
        Ok(State { parts: components::list(conn)?, projects })
    }
}

fn project_changes((a, old_lines): &Listed, (b, lines): &Listed) -> Vec<FieldChange> {
    let mut out = Vec::new();
    let mut compare = |field: &str, before: Value, after: Value| {
        if !same(field, &before, &after) {
            out.push(FieldChange { field: field.to_string(), before, after });
        }
    };
    compare("description", json!(a.description), json!(b.description));
    compare("notes", json!(a.notes), json!(b.notes));
    compare("schematic_path", json!(a.schematic_path), json!(b.schematic_path));
    compare("boards", json!(a.boards), json!(b.boards));
    let codes: BTreeSet<&str> = old_lines.iter().chain(lines).map(|l| l.part_code.as_str()).collect();
    for code in codes {
        let on = |lines: &[BomRow]| lines.iter().find(|l| l.part_code == code).cloned();
        let (then, now) = (on(old_lines), on(lines));
        let field = format!("bom.{code}");
        let count = |l: &Option<BomRow>| json!(l.as_ref().map(|l| l.required_qty));
        compare(&field, count(&then), count(&now));
        if let (Some(then), Some(now)) = (then, now) {
            compare(&field, json!(then.note), json!(now.note));
        }
    }
    out
}

/// Projects are matched by name; of several with the same name, the first with the first.
fn project_diff(backup: &[Listed], current: &[Listed]) -> Vec<ProjectChange> {
    let mut by_name = BTreeMap::<&str, (Vec<&Listed>, Vec<&Listed>)>::new();
    for p in backup {
        by_name.entry(&p.0.name).or_default().0.push(p);
    }
    for p in current {
        by_name.entry(&p.0.name).or_default().1.push(p);
    }
    let mut out = Vec::new();
    for (name, (then, now)) in by_name {
        for i in 0..then.len().max(now.len()) {
            let (change, fields) = match (then.get(i), now.get(i)) {
                (Some(a), Some(b)) => ("changed", project_changes(a, b)),
                (Some(_), None) => ("removed", Vec::new()),
                _ => ("added", Vec::new()),
            };
            if change != "changed" || !fields.is_empty() {
                out.push(ProjectChange { name: name.to_string(), change: change.to_string(), fields });
            }
        }
    }
    out
}

/// `backup` is the older state (A), `current` the newer (B).
pub fn diff(backup: &State, current: &State) -> BackupDiff {
    let by_code = |s: &'_ State| -> BTreeMap<String, Component> { s.parts.iter().map(|c| (c.part_code.clone(), c.clone())).collect() };
    let (mut a, b) = (by_code(backup), by_code(current));
    let mut out = BackupDiff { projects: project_diff(&backup.projects, &current.projects), ..Default::default() };
    for (code, now) in b {
        match a.remove(&code) {
            None => out.added.push(now),
            Some(then) => {
                let fields = changes(&then, &now);
                if !fields.is_empty() {
                    out.changed.push(ChangedPart { part_code: code, fields });
                }
            }
        }
    }
    out.removed = a.into_values().collect();
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn c(code: &str, qty: i64) -> Component {
        Component { part_code: code.into(), quantity: qty, ..Default::default() }
    }

    fn state(parts: Vec<Component>) -> State {
        State { parts, projects: Vec::new() }
    }

    #[test]
    fn added_removed_changed() {
        let d = diff(&state(vec![c("A", 1), c("B", 2)]), &state(vec![c("B", 5), c("C", 1)]));
        assert_eq!(d.added.len(), 1);
        assert_eq!(d.removed.len(), 1);
        assert_eq!(d.changed.len(), 1);
        assert_eq!(d.changed[0].fields[0].field, "quantity");
        assert_eq!(d.changed[0].fields[0].before, Value::from(2));
        assert_eq!(d.changed[0].fields[0].after, Value::from(5));
    }
}
