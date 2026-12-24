//! The user's own columns. Definitions live in `custom_columns`; values in `components.custom_fields`
//! under the column's key.

use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};

use crate::db::{int, now, text};
use crate::error::{invalid, CoreError, Result};
use crate::model::CustomColumn;
use crate::settings;

pub const TYPES: &[&str] = &["text", "number", "url"];

pub fn list(conn: &Connection) -> Result<Vec<CustomColumn>> {
    let mut stmt =
        conn.prepare("SELECT id, col_key, col_label, col_type, is_visible, order_index FROM custom_columns ORDER BY order_index, id")?;
    let rows = stmt
        .query_map([], |r| {
            Ok(CustomColumn {
                id: r.get(0)?,
                col_key: text(r, 1),
                col_label: text(r, 2),
                col_type: text(r, 3),
                is_visible: int(r, 4) != 0,
                order_index: int(r, 5),
            })
        })?
        .collect::<std::result::Result<Vec<_>, _>>()?;
    Ok(rows)
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct CustomColumnInput {
    pub id: Option<i64>,
    pub col_label: String,
    pub col_type: String,
    pub is_visible: bool,
    pub order_index: i64,
}

/// A stable key from the label: "cc_" + lower-case ASCII letters, digits and underscores. A label with
/// letters of another alphabet gets a number made from the whole label behind that, so two of them do
/// not meet in one key.
pub fn key_for(label: &str) -> String {
    let mut k = String::from("cc_");
    let mut foreign = false;
    for c in label.chars() {
        let c = match c {
            'ç' | 'Ç' => 'c',
            'ğ' | 'Ğ' => 'g',
            'ı' | 'İ' | 'I' => 'i',
            'ö' | 'Ö' => 'o',
            'ş' | 'Ş' => 's',
            'ü' | 'Ü' => 'u',
            other => other.to_ascii_lowercase(),
        };
        foreign |= c.is_alphanumeric() && !c.is_ascii();
        if c.is_ascii_alphanumeric() {
            k.push(c);
        } else if !k.ends_with('_') {
            k.push('_');
        }
    }
    let k = k.trim_end_matches('_').to_string();
    if foreign {
        // FNV-1a
        let number = label.bytes().fold(0x811c_9dc5_u32, |h, b| (h ^ u32::from(b)).wrapping_mul(0x0100_0193));
        format!("{k}_{number:08x}")
    } else if k == "cc" {
        "cc_column".to_string()
    } else {
        k
    }
}

/// The keys of deleted columns.
const RETIRED: &str = "retired_columns";

fn retired(conn: &Connection) -> Result<Vec<String>> {
    Ok(settings::internal(conn, RETIRED)?.and_then(|v| serde_json::from_value(v).ok()).unwrap_or_default())
}

/// The keys of deleted columns that are not there again, as after the restore of a backup.
pub(crate) fn deleted_keys(conn: &Connection) -> Result<Vec<String>> {
    let there = list(conn)?;
    Ok(retired(conn)?.into_iter().filter(|key| there.iter().all(|c| c.col_key != *key)).collect())
}

/// Whether a column has or had this key. Values under it may still come back: with the undo of an
/// import, or in parts from which version 1 did not remove them.
fn is_used(conn: &Connection, key: &str) -> Result<bool> {
    let sql = "SELECT EXISTS (SELECT 1 FROM custom_columns WHERE col_key = ?1)
                   OR EXISTS (SELECT 1 FROM components WHERE instr(custom_fields, ?2))
                   OR EXISTS (SELECT 1 FROM import_batch_items WHERE instr(before_json, ?2) OR instr(after_json, ?2) OR instr(line_json, ?2))";
    let found: bool = conn.query_row(sql, params![key, format!("\"{key}\"")], |r| r.get(0))?;
    Ok(found || retired(conn)?.iter().any(|k| k == key))
}

pub fn save(conn: &Connection, input: &CustomColumnInput) -> Result<CustomColumn> {
    let label: String = input.col_label.trim().chars().take(60).collect();
    if label.is_empty() {
        return Err(invalid("a column needs a name"));
    }
    let col_type = if input.col_type.is_empty() { "text".to_string() } else { input.col_type.clone() };
    if !TYPES.contains(&col_type.as_str()) {
        return Err(invalid(format!("unknown column type {col_type}")));
    }
    let id = match input.id {
        Some(id) => {
            let n = conn.execute(
                "UPDATE custom_columns SET col_label = ?1, col_type = ?2, is_visible = ?3, order_index = ?4 WHERE id = ?5",
                params![label, col_type, input.is_visible as i64, input.order_index, id],
            )?;
            if n == 0 {
                return Err(CoreError::NotFound(format!("column {id}")));
            }
            id
        }
        None => {
            let base = key_for(&label);
            let mut key = base.clone();
            let mut i = 2;
            while is_used(conn, &key)? {
                key = format!("{base}_{i}");
                i += 1;
            }
            conn.execute(
                "INSERT INTO custom_columns (col_key, col_label, col_type, is_visible, order_index) VALUES (?1, ?2, ?3, ?4, ?5)",
                params![key, label, col_type, input.is_visible as i64, input.order_index],
            )?;
            conn.last_insert_rowid()
        }
    };
    list(conn)?.into_iter().find(|c| c.id == id).ok_or_else(|| CoreError::NotFound(format!("column {id}")))
}

/// Removes the column and its value in every part, as the question in the app says. Returns how many
/// parts had a value. Its key is not given to another column.
pub fn delete(conn: &mut Connection, id: i64) -> Result<usize> {
    let tx = conn.transaction()?;
    let key: String = tx
        .query_row("SELECT col_key FROM custom_columns WHERE id = ?1", [id], |r| r.get(0))
        .optional()?
        .ok_or_else(|| CoreError::NotFound(format!("column {id}")))?;
    let mut n = 0;
    for c in crate::components::list(&tx)? {
        let mut fields = c.custom_fields;
        if fields.remove(&key).is_some() {
            tx.execute(
                "UPDATE components SET custom_fields = ?1, updated_at = ?2 WHERE id = ?3",
                params![serde_json::to_string(&fields)?, now(), c.id],
            )?;
            n += 1;
        }
    }
    tx.execute("DELETE FROM custom_columns WHERE id = ?1", [id])?;
    let mut keys = retired(&tx)?;
    if !keys.contains(&key) {
        keys.push(key);
        settings::set_internal(&tx, RETIRED, &serde_json::json!(keys))?;
    }
    tx.commit()?;
    Ok(n)
}

#[cfg(test)]
mod tests {
    use super::key_for;

    #[test]
    fn keys_are_ascii() {
        assert_eq!(key_for("Bin"), "cc_bin");
        assert_eq!(key_for("Raf / Göz"), "cc_raf_goz");
        assert_eq!(key_for("İç çap"), "cc_ic_cap");
        assert_eq!(key_for("***"), "cc_column");
        assert_eq!(key_for("Цена, USD"), "cc_usd_e3d56eb1");
    }
}
