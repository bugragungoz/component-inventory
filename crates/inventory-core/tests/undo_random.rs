//! Random sequences of imports, changes by hand and undos, with fixed seeds.
//!
//! The first test knows what must be there after an undo: the same changes made again from the start
//! without the undone imports. The second one mixes in what cannot be made again that way (merges,
//! new codes, deleted parts) and checks what holds after every undo.
//!
//! `UNDO_SEEDS=5000 cargo test -p inventory-core --release --test undo_random` plays more of them.

use std::collections::{BTreeMap, BTreeSet};
use std::fmt;

use inventory_core::components::{self, MergeGroup};
use inventory_core::diff::{blank, changes, field, set_field};
use inventory_core::imports::{self, ImportMode, ImportRequest, ImportRow, UndoResult};
use inventory_core::model::{Component, ComponentInput, MAX_QUANTITY};
use inventory_core::projects::{self, BomLineInput};
use inventory_core::{db, import_undo, schema};
use rusqlite::Connection;
use serde_json::{json, Value};

struct Rng(u64);

impl Rng {
    fn new(seed: u64) -> Rng {
        Rng(seed.wrapping_mul(0x9E37_79B9_7F4A_7C15) | 1)
    }
    fn next(&mut self) -> u64 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        self.0
    }
    fn below(&mut self, n: usize) -> usize {
        (self.next() >> 7) as usize % n
    }
    fn pick<T: Copy>(&mut self, of: &[T]) -> T {
        of[self.below(of.len())]
    }
    fn chance(&mut self, percent: usize) -> bool {
        self.below(100) < percent
    }
}

/// The parts at the start, and two codes that only imports bring. Files write them in any case.
const START: [&str; 4] = ["A1", "B2", "C3", "D4"];
const CODES: [&str; 10] = ["A1", "a1", "B2", "b2", "C3", "c3", "D4", "N5", "n5", "N6"];
const FIELDS: [&str; 6] = ["package", "location", "notes", "unit_price", "attributes.gbw", "custom_fields.cc_shelf"];

fn fold(code: &str) -> String {
    code.to_uppercase()
}

#[derive(Clone)]
enum Op {
    Import(ImportMode, Vec<ImportRow>),
    Undo(i64),
    /// Pieces put in or taken out.
    Count(String, i64),
    Edit(String, &'static str, Value),
    /// A line put on a parts list or changed, or taken off.
    List(usize, String, Option<(i64, String)>),
    New(String, i64),
    Delete(String),
    Rename(String, String),
    Merge(String, String),
}

/// Short, so that a failed sequence can be read.
impl fmt::Display for Op {
    fn fmt(&self, f: &mut fmt::Formatter) -> fmt::Result {
        match self {
            Op::Import(mode, rows) => {
                write!(f, "{mode:?}")?;
                for row in rows {
                    write!(f, " [{} x{}", row.part_code, row.quantity)?;
                    let values = serde_json::to_value(row).unwrap();
                    for name in FIELDS.iter().filter(|name| !blank(name, field(&values, name))) {
                        let mark = if row.suggested.iter().any(|s| s == name) { "?" } else { "" };
                        write!(f, " {name}{mark}={}", field(&values, name))?;
                    }
                    write!(f, "]")?;
                }
                Ok(())
            }
            Op::Undo(id) => write!(f, "undo of #{id}"),
            Op::Count(code, delta) => write!(f, "{code}: {delta:+} pieces"),
            Op::Edit(code, name, value) => write!(f, "{code}: {name}={value}"),
            Op::List(project, code, line) => write!(f, "{code}: list {project} {line:?}"),
            Op::New(code, quantity) => write!(f, "{code}: new, {quantity} pieces"),
            Op::Delete(code) => write!(f, "{code}: deleted"),
            Op::Rename(code, to) => write!(f, "{code}: now {to}"),
            Op::Merge(code, into) => write!(f, "{code}: into {into}"),
        }
    }
}

struct World {
    conn: Connection,
    projects: Vec<i64>,
}

/// A parts-list line: project, count and designators.
type Line = (i64, i64, String);

impl World {
    fn new() -> World {
        let mut conn = db::open_in_memory().unwrap();
        schema::migrate(&mut conn).unwrap();
        let projects = ["Radio", "Amp"].iter().map(|n| projects::create(&mut conn, n).unwrap().id).collect();
        let mut w = World { conn, projects };
        for (i, code) in START.iter().enumerate() {
            let mut c = ComponentInput { part_code: code.to_string(), quantity: 1000 + i as i64, ..Default::default() };
            if i % 2 == 0 {
                c.package = "old".into();
                c.unit_price = Some(0.1 + 0.2);
                c.attributes.insert("gbw".into(), json!(1.1));
            }
            components::save(&mut w.conn, &c).unwrap();
            w.list(0, code, &Some((1 + i as i64, format!("U{i}"))));
        }
        w
    }

    fn parts(&self) -> Vec<Component> {
        components::list(&self.conn).unwrap()
    }

    fn find(&self, code: &str) -> Option<Component> {
        let parts = self.parts();
        parts.iter().find(|c| c.part_code == code).or_else(|| parts.iter().find(|c| fold(&c.part_code) == fold(code))).cloned()
    }

    fn lines(&self, id: i64) -> Vec<Line> {
        let links = components::bom_links_for(&self.conn, &[id]).unwrap();
        let mut lines: Vec<Line> = links.into_iter().map(|l| (l.project_id, l.required_qty, l.note)).collect();
        lines.sort();
        lines
    }

    fn list(&mut self, project: usize, code: &str, line: &Option<(i64, String)>) -> bool {
        let Some(c) = self.find(code) else { return false };
        let project_id = self.projects[project];
        if let Some((required_qty, note)) = line.clone() {
            let line = BomLineInput { project_id, component_id: c.id, required_qty, note, ..Default::default() };
            projects::upsert_line(&self.conn, &line).unwrap();
            return true;
        }
        let there = projects::bom(&self.conn, project_id).unwrap().into_iter().find(|l| l.component_id == c.id);
        there.map(|l| projects::delete_line(&self.conn, l.id).unwrap()).is_some()
    }

    fn import(&mut self, mode: ImportMode, rows: &[ImportRow]) -> i64 {
        let request = ImportRequest { source_label: "random".into(), source_kind: "file".into(), mode, rows: rows.to_vec() };
        imports::apply(&mut self.conn, &request, "").unwrap().batch_id
    }

    /// The part of which this takes more than there is.
    fn runs_out(&self, op: &Op) -> Option<String> {
        let Op::Count(code, delta) = op else { return None };
        self.find(code).filter(|c| c.quantity + delta < 0).map(|_| fold(code))
    }

    /// Does it, and says whether it found its part.
    fn by_hand(&mut self, op: &Op) -> bool {
        match op {
            Op::Count(code, delta) => {
                let Some(c) = self.find(code) else { return false };
                components::adjust_quantity(&mut self.conn, c.id, *delta).unwrap();
            }
            Op::Edit(code, name, value) => {
                let Some(c) = self.find(code) else { return false };
                let mut v = serde_json::to_value(ComponentInput::from(&c)).unwrap();
                set_field(&mut v, name, value.clone());
                components::save(&mut self.conn, &serde_json::from_value(v).unwrap()).unwrap();
            }
            Op::List(project, code, line) => return self.list(*project, code, line),
            Op::New(code, quantity) => {
                let c = ComponentInput { part_code: code.clone(), quantity: *quantity, notes: "by hand".into(), ..Default::default() };
                return components::save(&mut self.conn, &c).is_ok();
            }
            Op::Delete(code) => {
                let Some(c) = self.find(code) else { return false };
                components::delete(&mut self.conn, &[c.id], "delete").unwrap();
            }
            Op::Rename(code, to) => {
                let Some(c) = self.find(code) else { return false };
                let c = ComponentInput { part_code: to.clone(), ..ComponentInput::from(&c) };
                return components::save(&mut self.conn, &c).is_ok();
            }
            Op::Merge(code, into) => {
                let (Some(c), Some(keep)) = (self.find(code), self.find(into)) else { return false };
                if c.id == keep.id {
                    return false;
                }
                let merge = MergeGroup { keep_id: keep.id, merge_ids: vec![c.id], part_code: None };
                components::apply_bulk(&mut self.conn, &[], &[merge], "merge").unwrap();
            }
            Op::Import(..) | Op::Undo(_) => unreachable!(),
        }
        true
    }

    /// Every table, cell by cell.
    fn dump(&self) -> String {
        let mut out = String::new();
        for table in ["components", "project_components", "stock_movements", "import_batches", "import_batch_items"] {
            let mut stmt = self.conn.prepare(&format!("SELECT * FROM {table} ORDER BY id")).unwrap();
            let n = stmt.column_count();
            let mut rows = stmt.query([]).unwrap();
            while let Some(r) = rows.next().unwrap() {
                let cells: Vec<_> = (0..n).map(|i| format!("{:?}", r.get::<_, rusqlite::types::Value>(i).unwrap())).collect();
                out.push_str(&format!("{table} {}\n", cells.join("|")));
            }
        }
        out
    }

    /// The history of every part adds up to its count, and no count leaves its range.
    fn check_counts(&self) -> Result<(), String> {
        let moved = "SELECT COALESCE(SUM(delta), 0) FROM stock_movements WHERE component_id = ?1";
        for c in self.parts() {
            let moved: i64 = self.conn.query_row(moved, [c.id], |r| r.get(0)).unwrap();
            if c.quantity != moved || !(0..=MAX_QUANTITY).contains(&c.quantity) {
                return Err(format!("{}: {} pieces, {moved} in its history", c.part_code, c.quantity));
            }
        }
        Ok(())
    }

    /// Undoes an import after checking that the preview says the same and changes nothing.
    fn undo(&mut self, id: i64) -> Result<UndoResult, String> {
        let before = self.dump();
        let preview = import_undo::preview_undo(&self.conn, id).map_err(|e| format!("preview: {e}"))?;
        if self.dump() != before {
            return Err("the preview changed something".into());
        }
        let done = import_undo::undo(&mut self.conn, id, "").map_err(|e| format!("undo: {e}"))?;
        if done != preview {
            return Err(format!("the preview said {preview:?}, the undo {done:?}"));
        }
        self.check_counts()?;
        Ok(done)
    }

    /// The parts an import has in its records with this action.
    fn recorded(&self, batch: i64, action: &str) -> BTreeMap<i64, String> {
        let sql = "SELECT component_id, part_code FROM import_batch_items WHERE batch_id = ?1 AND action LIKE ?2";
        let mut stmt = self.conn.prepare(sql).unwrap();
        let rows = stmt.query_map(rusqlite::params![batch, action], |r| Ok((r.get(0)?, r.get(1)?))).unwrap();
        rows.map(Result::unwrap).collect()
    }

    /// Parts of which a "Replace everything" that still counts found nothing: more may have been taken.
    fn found_empty(&self) -> Vec<String> {
        let sql = "SELECT i.part_code FROM import_batch_items i JOIN import_batches b ON b.id = i.batch_id
                    WHERE i.action = 'removed' AND i.qty_before = 0 AND b.status = 'applied'
                      AND EXISTS (SELECT 1 FROM stock_movements m WHERE m.component_id = i.component_id AND m.reason = 'adjust')";
        let mut stmt = self.conn.prepare(sql).unwrap();
        let codes = stmt.query_map([], |r| r.get::<_, String>(0)).unwrap().map(|c| fold(&c.unwrap())).collect();
        codes
    }

    /// Whether the part is there, or was found by a "Replace everything" that still counts.
    fn is_kept(&self, id: i64) -> bool {
        let found = "SELECT 1 FROM import_batch_items i JOIN import_batches b ON b.id = i.batch_id
                      WHERE i.component_id = ?1 AND i.action = 'removed' AND b.status = 'applied'";
        components::get(&self.conn, id).is_ok() || self.conn.prepare(found).unwrap().exists([id]).unwrap()
    }
}

fn rows(r: &mut Rng, mode: ImportMode) -> Vec<ImportRow> {
    let codes: BTreeSet<&str> = (0..1 + r.below(5)).map(|_| r.pick(&CODES)).collect();
    let mut row = |code| {
        let mut v = json!({ "part_code": code, "suggested": [] });
        // Large counts where a file sets them, so that few sequences get to 0.
        v["quantity"] = json!(if mode == ImportMode::Add { r.below(4) * 25 } else { 500 + r.below(3) * 100 });
        for name in FIELDS {
            if r.chance(45) {
                let value = if name == "unit_price" { json!(r.pick(&[0.35, 1e-7, 0.7 + 0.1])) } else { json!(r.pick(&["v1", "v2"])) };
                set_field(&mut v, name, value);
                if r.chance(25) && !name.contains('.') {
                    v["suggested"].as_array_mut().unwrap().push(json!(name));
                }
            }
        }
        serde_json::from_value(v).unwrap()
    };
    codes.into_iter().map(&mut row).collect()
}

fn import(r: &mut Rng) -> Op {
    let mode = r.pick(&[ImportMode::Add, ImportMode::Add, ImportMode::Sync, ImportMode::Replace]);
    Op::Import(mode, rows(r, mode))
}

/// `n` is different every time, so that what is written by hand can be told from everything else.
fn change(r: &mut Rng, n: usize) -> Op {
    let code = r.pick(&CODES).to_string();
    match r.below(4) {
        0 => Op::Count(code, r.pick(&[-20, -3, 4, 30])),
        1 | 2 => {
            let name = r.pick(&FIELDS);
            let value = match name {
                "unit_price" => json!(1000 + n),
                _ if r.chance(20) => json!(""),
                _ => json!(format!("by hand {n}")),
            };
            Op::Edit(code, name, value)
        }
        _ => {
            let line = r.chance(75).then(|| (1 + r.below(9) as i64, if r.chance(70) { format!("by hand {n}") } else { String::new() }));
            Op::List(r.below(2), code, line)
        }
    }
}

struct Play {
    world: World,
    /// What happened, with the id of an import.
    history: Vec<(Op, Option<i64>)>,
    undone: BTreeSet<i64>,
    /// Codes of parts that stayed although the import that made them was undone.
    stayed: BTreeSet<String>,
    /// Codes of parts of which more was taken than there was, so that the count stopped at 0.
    empty: BTreeSet<String>,
}

impl Play {
    fn new() -> Play {
        Play { world: World::new(), history: Vec::new(), undone: BTreeSet::new(), stayed: BTreeSet::new(), empty: BTreeSet::new() }
    }

    fn open(&self) -> Vec<i64> {
        self.history.iter().filter_map(|(_, id)| *id).filter(|id| !self.undone.contains(id)).collect()
    }

    fn act(&mut self, op: Op) -> Result<(), String> {
        match &op {
            Op::Import(mode, rows) => {
                let id = self.world.import(*mode, rows);
                self.history.push((op, Some(id)));
            }
            _ => {
                self.empty.extend(self.world.runs_out(&op));
                if self.world.by_hand(&op) {
                    self.history.push((op, None));
                }
            }
        }
        self.world.check_counts()
    }

    fn undo(&mut self, id: i64, check: Check) -> Result<(), String> {
        self.history.push((Op::Undo(id), None));
        let before = Before::of(&self.world, id);
        let said = self.world.undo(id)?;
        self.undone.insert(id);
        self.empty.extend(said.notes.iter().filter(|n| n.reason == "stock_below").map(|n| fold(&n.part_code)));
        self.empty.extend(self.world.found_empty());
        let stayed = before.made.iter().filter(|(made, _)| self.world.is_kept(**made));
        self.stayed.extend(stayed.map(|(_, code)| fold(code)));
        before.check(&self.world).and_then(|_| check(self)).map_err(|e| {
            let notes: Vec<_> = said.notes.iter().map(|n| (&n.part_code, &n.reason, &n.field)).collect();
            format!("{e}\n  said {notes:?}")
        })
    }

    /// The error with everything that led to it.
    fn story(&self, seed: u64, error: String) -> String {
        let line = |(op, id): &(Op, Option<i64>)| format!("  {} {op}", id.map(|id| format!("#{id}")).unwrap_or_default());
        format!("seed {seed}: {error}\n{}", self.history.iter().map(line).collect::<Vec<_>>().join("\n"))
    }
}

/// What must still be there after the undo of an import, whatever happened.
struct Before {
    parts: Vec<Component>,
    /// Parts in the records of the import, by what it did to them.
    made: BTreeMap<i64, String>,
    removed: BTreeMap<i64, String>,
    all: BTreeMap<i64, String>,
    by_hand: BTreeSet<String>,
}

impl Before {
    fn of(world: &World, batch: i64) -> Before {
        Before {
            parts: world.parts(),
            made: world.recorded(batch, "created"),
            removed: world.recorded(batch, "removed"),
            all: world.recorded(batch, "%"),
            by_hand: Before::by_hand(world),
        }
    }

    /// Everything that was written by hand, on parts and on parts lists.
    fn by_hand(world: &World) -> BTreeSet<String> {
        let mut out = BTreeSet::new();
        for c in world.parts() {
            let v = serde_json::to_value(&c).unwrap();
            for name in FIELDS {
                let value = field(&v, name);
                if value.as_f64().is_some_and(|n| n >= 1000.0) || value.as_str().is_some_and(|s| s.contains("by hand")) {
                    out.insert(format!("{name} {value}"));
                }
            }
            for (project, count, note) in world.lines(c.id).into_iter().filter(|(_, _, note)| note.contains("by hand")) {
                out.insert(format!("on list {project}: {count}, {note}"));
            }
        }
        out
    }

    fn check(&self, world: &World) -> Result<(), String> {
        if let Some(lost) = self.by_hand.difference(&Before::by_hand(world)).next() {
            return Err(format!("written by hand and gone: {lost}"));
        }
        for (id, code) in &self.removed {
            if !world.is_kept(*id) {
                return Err(format!("{code} was removed by the import and does not come back"));
            }
        }
        for c in &self.parts {
            let now = components::get(&world.conn, c.id).ok();
            if now.is_none() && !self.made.contains_key(&c.id) && world.find(&c.part_code).is_none() {
                return Err(format!("{} was there before the import and is gone", c.part_code));
            }
            if self.removed.is_empty() && !self.all.contains_key(&c.id) && now.as_ref() != Some(c) {
                return Err(format!("{} is not in the import and was changed: {now:?}", c.part_code));
            }
        }
        Ok(())
    }
}

type Check = fn(&Play) -> Result<(), String>;

/// Compares with the same history without the undone imports.
fn compare_with_replay(play: &Play) -> Result<(), String> {
    let mut replay = World::new();
    // Something was done by hand to a part that is not there without the undone imports.
    let mut other_past = BTreeSet::new();
    let mut empty = play.empty.clone();
    // Once emptied by hand and empty, a field looks like one that nobody has filled.
    let mut emptied = BTreeSet::new();
    for (op, id) in &play.history {
        match op {
            Op::Undo(_) => {}
            Op::Import(mode, rows) => {
                if !play.undone.contains(&id.unwrap()) {
                    replay.import(*mode, rows);
                }
            }
            Op::Count(code, _) | Op::Edit(code, ..) | Op::List(_, code, _) => {
                empty.extend(replay.runs_out(op));
                if !replay.by_hand(op) {
                    other_past.insert(fold(code));
                }
                if let Op::Edit(_, name, _) = op {
                    emptied.insert((fold(code), name.to_string()));
                }
            }
            _ => unreachable!(),
        }
    }
    for code in CODES.iter().map(|c| fold(c)).filter(|c| !other_past.contains(c)).collect::<BTreeSet<_>>() {
        // A part that stayed keeps the values of the import that made it.
        let stayed = play.stayed.contains(&code);
        match (play.world.find(&code), replay.find(&code)) {
            (None, None) => {}
            (None, Some(c)) => return Err(format!("{code} is missing, {} pieces should be there", c.quantity)),
            (Some(c), None) if !stayed || c.quantity != 0 => return Err(format!("{code} is there with {} pieces", c.quantity)),
            (Some(_), None) => {}
            (Some(is), Some(should)) => {
                if is.quantity != should.quantity && !empty.contains(&code) {
                    return Err(format!("{code} has {} pieces and should have {}", is.quantity, should.quantity));
                }
                let (listed, should_be) = (play.world.lines(is.id), replay.lines(should.id));
                if listed != should_be {
                    return Err(format!("{code} is on the lists as {listed:?} and should be {should_be:?}"));
                }
                let is = Component { part_code: should.part_code.clone(), quantity: should.quantity, ..is };
                let mut differ = changes(&should, &is);
                differ.retain(|f| !blank(&f.field, &f.before) || !emptied.contains(&(code.clone(), f.field.clone())));
                if !stayed && !differ.is_empty() {
                    return Err(format!("{code} differs (before: as it should be): {differ:?}"));
                }
            }
        }
    }
    Ok(())
}

/// Plays a sequence for every seed and undoes all of its imports, some on the way.
fn play_all(seeds: u64, next: fn(&mut Rng, usize) -> Op, check: Check, at_the_end: Check) {
    let seeds = std::env::var("UNDO_SEEDS").ok().and_then(|n| n.parse().ok()).unwrap_or(seeds);
    let mut undos = 0;
    let mut problems = Vec::new();
    for seed in 1..=seeds {
        let mut r = Rng::new(seed);
        let mut play = Play::new();
        let mut steps = || -> Result<(), String> {
            for step in 0..14 {
                let open = play.open();
                if open.len() > 1 && r.chance(30) {
                    play.undo(r.pick(&open), check)?;
                } else {
                    play.act(next(&mut r, step))?;
                }
            }
            while !play.open().is_empty() {
                play.undo(r.pick(&play.open()), check)?;
            }
            at_the_end(&play)
        };
        if let Err(e) = steps() {
            problems.push(play.story(seed, e));
        }
        undos += play.undone.len();
    }
    println!("{undos} undos, {} problems", problems.len());
    if let Ok(path) = std::env::var("PROBLEMS") {
        std::fs::write(path, problems.join("\n\n")).unwrap();
    }
    assert!(problems.is_empty(), "{} of {seeds} sequences failed, the first:\n{}", problems.len(), problems[0]);
}

/// With every import undone the start is there again: the same parts, from the same day.
fn is_like_the_start(play: &Play) -> Result<(), String> {
    for c in World::new().parts() {
        let now = components::get(&play.world.conn, c.id).map_err(|e| format!("{} at the end: {e}", c.part_code))?;
        if now.part_code != c.part_code {
            return Err(format!("{} is {} at the end", c.part_code, now.part_code));
        }
    }
    Ok(())
}

#[test]
fn imports_undone_in_any_order_leave_no_trace() {
    play_all(40, |r, _| import(r), compare_with_replay, is_like_the_start);
}

#[test]
fn an_undo_leaves_what_was_done_by_hand_and_by_other_imports() {
    let next = |r: &mut Rng, n| if r.chance(50) { import(r) } else { change(r, n) };
    play_all(60, next, compare_with_replay, is_like_the_start);
}

#[test]
fn nothing_that_was_there_before_or_done_since_is_lost() {
    let next = |r: &mut Rng, n| {
        let code = r.pick(&CODES).to_string();
        match r.below(10) {
            0..=3 => import(r),
            4 => Op::New(code, r.pick(&[0, 40])),
            5 => Op::Delete(code),
            6 | 7 => Op::Rename(code, r.pick(&CODES).to_string()),
            8 => Op::Merge(code, r.pick(&CODES).to_string()),
            _ => change(r, n),
        }
    };
    play_all(200, next, |_| Ok(()), |_| Ok(()));
}
