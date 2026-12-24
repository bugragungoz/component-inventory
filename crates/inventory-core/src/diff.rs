//! Differences between two states of a part, and between a backup and the current database.

use std::collections::{BTreeMap, BTreeSet};

use serde_json::Value;

use crate::db::is_blank;
use crate::model::{BackupDiff, ChangedPart, Component, FieldChange, UNCATEGORIZED};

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

pub const DIFF_FIELDS: &[&str] = &[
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
];

fn norm(v: Value) -> Value {
    match v {
        Value::Null => Value::String(String::new()),
        other => other,
    }
}

/// `backup` is the older state (A), `current` the newer (B).
pub fn diff(backup: &[Component], current: &[Component]) -> BackupDiff {
    let a: BTreeMap<&str, &Component> = backup.iter().map(|c| (c.part_code.as_str(), c)).collect();
    let b: BTreeMap<&str, &Component> = current.iter().map(|c| (c.part_code.as_str(), c)).collect();
    let mut out = BackupDiff::default();
    for (code, cb) in &b {
        match a.get(code) {
            None => out.added.push((*cb).clone()),
            Some(ca) => {
                let va = serde_json::to_value(ca).unwrap_or(Value::Null);
                let vb = serde_json::to_value(cb).unwrap_or(Value::Null);
                let fields: Vec<FieldChange> = DIFF_FIELDS
                    .iter()
                    .filter_map(|f| {
                        let before = norm(va.get(*f).cloned().unwrap_or(Value::Null));
                        let after = norm(vb.get(*f).cloned().unwrap_or(Value::Null));
                        (before != after).then(|| FieldChange { field: (*f).to_string(), before, after })
                    })
                    .collect();
                if !fields.is_empty() {
                    out.changed.push(ChangedPart { part_code: (*code).to_string(), fields });
                }
            }
        }
    }
    for (code, ca) in &a {
        if !b.contains_key(code) {
            out.removed.push((*ca).clone());
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn c(code: &str, qty: i64) -> Component {
        Component { part_code: code.into(), quantity: qty, ..Default::default() }
    }

    #[test]
    fn added_removed_changed() {
        let d = diff(&[c("A", 1), c("B", 2)], &[c("B", 5), c("C", 1)]);
        assert_eq!(d.added.len(), 1);
        assert_eq!(d.removed.len(), 1);
        assert_eq!(d.changed.len(), 1);
        assert_eq!(d.changed[0].fields[0].field, "quantity");
        assert_eq!(d.changed[0].fields[0].before, Value::from(2));
        assert_eq!(d.changed[0].fields[0].after, Value::from(5));
    }
}
