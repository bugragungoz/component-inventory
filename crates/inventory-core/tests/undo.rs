//! Undo of an import: it takes back what the import did, and nothing that was done since.

mod common;

use inventory_core::api::{self, *};
use inventory_core::components::MergeGroup;
use inventory_core::imports::{ImportMode, ImportRequest, ImportRow, UndoResult};
use inventory_core::model::{Component, ComponentInput};
use inventory_core::projects::{BomLineInput, BomLinePatch};
use inventory_core::Core;
use serde_json::json;

fn row(code: &str, quantity: i64) -> ImportRow {
    ImportRow { part_code: code.into(), quantity, ..Default::default() }
}

fn import(core: &Core, mode: ImportMode, rows: Vec<ImportRow>) -> i64 {
    let request = ImportRequest { source_label: "test".into(), source_kind: "file".into(), mode, rows };
    api::apply_import(core, ApplyImportArgs { request }).unwrap().batch_id
}

/// Undoes an import, after checking that the preview says the same and changes nothing.
fn undo(core: &Core, id: i64) -> UndoResult {
    let before = parts(core);
    let preview = api::preview_undo_import(core, IdArgs { id }).unwrap();
    assert_eq!(parts(core), before);
    let done = api::undo_import(core, IdArgs { id }).unwrap();
    assert_eq!(UndoResult { backup_file: String::new(), ..done.clone() }, preview);
    done
}

/// The notes of an undo: code and reason.
fn notes(r: &UndoResult) -> Vec<(&str, &str)> {
    r.notes.iter().map(|n| (n.part_code.as_str(), n.reason.as_str())).collect()
}

fn part(code: &str, quantity: i64) -> ComponentInput {
    ComponentInput { part_code: code.into(), quantity, ..Default::default() }
}

fn save(core: &Core, component: ComponentInput) -> i64 {
    api::save_component(core, SaveComponentArgs { component }).unwrap().id
}

/// Every part as it is, except for the time of its last change.
fn parts(core: &Core) -> Vec<Component> {
    let mut all = api::list_components(core, NoArgs {}).unwrap();
    all.iter_mut().for_each(|c| c.updated_at.clear());
    all.sort_by_key(|c| c.id);
    all
}

fn counts(core: &Core) -> Vec<(String, i64)> {
    let mut all: Vec<_> = parts(core).into_iter().map(|c| (c.part_code, c.quantity)).collect();
    all.sort();
    all
}

fn find(core: &Core, code: &str) -> Component {
    parts(core).into_iter().find(|c| c.part_code == code).unwrap()
}

/// Changes a part the way the edit form does.
fn edit(core: &Core, code: &str, change: impl FnOnce(&mut ComponentInput)) {
    let mut c = ComponentInput::from(&find(core, code));
    change(&mut c);
    save(core, c);
}

fn project(core: &Core, name: &str) -> i64 {
    api::create_project(core, CreateProjectArgs { name: name.into() }).unwrap().id
}

fn put_on_list(core: &Core, project_id: i64, code: &str, required_qty: i64, note: &str) {
    let line = BomLineInput { project_id, component_id: find(core, code).id, required_qty, note: note.into(), ..Default::default() };
    api::upsert_bom_line(core, UpsertBomArgs { line }).unwrap();
}

/// The parts list of a project: code, count and designators.
fn list(core: &Core, id: i64) -> Vec<(String, i64, String)> {
    api::list_bom(core, IdArgs { id }).unwrap().into_iter().map(|l| (l.part_code, l.required_qty, l.note)).collect()
}

fn line(code: &str, required_qty: i64, note: &str) -> (String, i64, String) {
    (code.into(), required_qty, note.into())
}

#[test]
fn a_new_part_that_was_completed_since_stays() {
    type Change = fn(&mut ComponentInput);
    let changes: [Change; 4] = [
        |c| c.notes = "Bag 3".into(),
        |c| c.image_path = "lm358.png".into(),
        |c| drop(c.attributes.insert("gbw".into(), json!(1.1))),
        |c| drop(c.custom_fields.insert("cc_shelf".into(), json!("4"))),
    ];
    for change in changes {
        let (_d, core) = common::fresh();
        let id = import(&core, ImportMode::Add, vec![row("LM358", 10)]);
        edit(&core, "LM358", change);
        let edited = find(&core, "LM358");
        let r = undo(&core, id);
        assert_eq!(notes(&r), [("LM358", "edited_since")]);
        assert_eq!(find(&core, "LM358"), Component { quantity: 0, ..edited });
    }
}

#[test]
fn a_new_part_that_was_used_since_stays_at_zero() {
    let (_d, core) = common::fresh();
    let id = import(&core, ImportMode::Add, vec![row("USED", 10), row("MORE", 10), row("SAME", 10)]);
    for (code, delta) in [("USED", -4), ("MORE", 3), ("SAME", -4), ("SAME", 4)] {
        api::adjust_quantity(&core, AdjustArgs { id: find(&core, code).id, delta }).unwrap();
    }
    let r = undo(&core, id);
    assert_eq!(counts(&core), [("MORE".into(), 3), ("USED".into(), 0)]);
    assert_eq!(notes(&r), [("USED", "stock_below"), ("MORE", "edited_since")]);
    assert_eq!((r.reverted, r.deleted), (2, 1));
}

#[test]
fn a_part_that_was_there_before_the_import_is_never_deleted() {
    let (_d, core) = common::fresh();
    // Out of stock before the import, and again after its undo.
    save(&core, part("EMPTY", 0));
    let id = import(&core, ImportMode::Add, vec![row("EMPTY", 5)]);
    assert_eq!(undo(&core, id).deleted, 0);
    assert_eq!(counts(&core), [("EMPTY".into(), 0)]);

    // Made by one import, in a later one too, and completed by hand.
    let first = import(&core, ImportMode::Add, vec![row("NE555", 10)]);
    let second = import(&core, ImportMode::Add, vec![row("NE555", 5)]);
    edit(&core, "NE555", |c| c.location = "Box 3".into());
    assert_eq!(notes(&undo(&core, first)), [("NE555", "imported_since")]);
    assert_eq!(find(&core, "NE555").quantity, 5);
    let r = undo(&core, second);
    assert_eq!((r.deleted, notes(&r)), (0, vec![("NE555", "edited_since")]));
    let c = find(&core, "NE555");
    assert_eq!((c.quantity, c.location.as_str()), (0, "Box 3"));
}

#[test]
fn a_count_set_by_a_later_import_stays() {
    for first in [ImportMode::Add, ImportMode::Sync] {
        let (_d, core) = common::fresh();
        save(&core, part("A", 5));
        save(&core, part("B", 5));
        let start = parts(&core);
        let older = import(&core, first, vec![row("A", 200), row("B", 200)]);
        // B is counted, too, and the count says the same as before.
        let same = find(&core, "B").quantity;
        let later = import(&core, ImportMode::Sync, vec![row("A", 90), row("B", same)]);
        let r = undo(&core, older);
        assert_eq!(notes(&r), [("A", "counted_since"), ("B", "counted_since")], "{first:?}");
        assert_eq!(counts(&core), [("A".into(), 90), ("B".into(), same)]);
        // The pieces of the undone import do not come back with the undo of the count.
        assert_eq!(notes(&undo(&core, later)), []);
        assert_eq!(parts(&core), start, "{first:?}");
    }
}

#[test]
fn a_field_filled_by_an_undone_import_does_not_come_back_with_the_next_undo() {
    let (_d, core) = common::fresh();
    save(&core, part("A", 1));
    let start = parts(&core);
    let with = |package: &str| ImportRow { package: package.into(), ..row("A", 1) };
    let first = import(&core, ImportMode::Add, vec![with("SO8")]);
    let second = import(&core, ImportMode::Sync, vec![with("DIP-8")]);
    undo(&core, first);
    assert_eq!(find(&core, "A").package, "DIP-8", "what the later import says stays");
    undo(&core, second);
    assert_eq!(parts(&core), start);
}

/// Everything a "Replace everything" removed comes back, with what was done since.
#[test]
fn undo_of_replace_keeps_what_was_done_since() {
    let (_d, core) = common::fresh();
    let a = ComponentInput {
        package: "SO8".into(),
        location: "Box 1".into(),
        notes: "old".into(),
        attributes: json!({ "gbw": 1.1 }).as_object().unwrap().clone(),
        custom_fields: json!({ "cc_shelf": "4" }).as_object().unwrap().clone(),
        ..part("A", 10)
    };
    save(&core, a);
    save(&core, part("B", 5));
    let (a, b) = (find(&core, "A"), find(&core, "B"));
    let radio = project(&core, "Radio");
    put_on_list(&core, radio, "A", 2, "U1");
    put_on_list(&core, radio, "B", 1, "U2");

    // The file writes the code in another way.
    let id = import(&core, ImportMode::Replace, vec![row("a", 7), row("NEW", 3), row("ON-LIST", 3), row("TAKEN-FROM", 3)]);
    assert_eq!(list(&core, radio), [line("a", 2, "U1")]);
    api::adjust_quantity(&core, AdjustArgs { id: find(&core, "a").id, delta: -3 }).unwrap();
    edit(&core, "a", |c| c.notes = "checked".into());
    api::adjust_quantity(&core, AdjustArgs { id: find(&core, "TAKEN-FROM").id, delta: -1 }).unwrap();
    import(&core, ImportMode::Add, vec![row("C", 100)]);
    let amp = project(&core, "Amp");
    for (code, count) in [("a", 2), ("C", 2), ("ON-LIST", 1)] {
        put_on_list(&core, amp, code, count, "");
    }

    let r = undo(&core, id);
    let mut said = notes(&r);
    said.sort();
    assert_eq!(said, [("A", "edited_since"), ("ON-LIST", "used_in_project"), ("TAKEN-FROM", "stock_below")]);
    assert_eq!(find(&core, "A"), Component { quantity: 7, notes: "checked".into(), ..a }, "ten, less the three used since");
    assert_eq!(find(&core, "B"), b);
    assert_eq!(counts(&core), [("A".into(), 7), ("B".into(), 5), ("C".into(), 100), ("ON-LIST".into(), 0), ("TAKEN-FROM".into(), 0)]);
    assert_eq!(list(&core, radio), [line("A", 2, "U1"), line("B", 1, "U2")]);
    assert_eq!(list(&core, amp), [line("A", 2, ""), line("C", 2, ""), line("ON-LIST", 1, "")]);
    // The history of the part goes on: what was counted since is in it.
    let moves = api::get_component(&core, IdArgs { id: find(&core, "A").id }).unwrap().movements;
    assert_eq!(moves.iter().map(|m| m.delta).sum::<i64>(), 7);
    assert!(moves.iter().any(|m| m.delta == -3 && m.reason == "adjust"));
}

#[test]
fn undo_of_replace_keeps_changes_to_the_parts_lists() {
    let (_d, core) = common::fresh();
    for code in ["A", "B", "ne555", "NE555"] {
        save(&core, part(code, 5));
    }
    let radio = project(&core, "Radio");
    for (code, count, note) in [("A", 1, "U1"), ("B", 1, "U2"), ("ne555", 1, "U3"), ("NE555", 2, "U4, U5")] {
        put_on_list(&core, radio, code, count, note);
    }
    let start = parts(&core);
    let id = import(&core, ImportMode::Replace, vec![row("A", 5), row("B", 5), row("NE555", 5)]);
    assert_eq!(list(&core, radio)[2], line("NE555", 3, "U3, U4, U5"), "two parts became one");
    let lines = api::list_bom(&core, IdArgs { id: radio }).unwrap();
    api::update_bom_line(&core, UpdateBomArgs { patch: BomLinePatch { id: lines[0].id, required_qty: Some(4), note: None } }).unwrap();
    api::delete_bom_line(&core, IdArgs { id: lines[1].id }).unwrap();

    assert_eq!(notes(&undo(&core, id)), []);
    assert_eq!(parts(&core), start);
    let mut now = list(&core, radio);
    now.sort();
    assert_eq!(now, [line("A", 4, "U1"), line("NE555", 2, "U4, U5"), line("ne555", 1, "U3")]);
}

/// A part the file did not have, entered again by hand after the import.
#[test]
fn undo_of_replace_joins_a_part_that_was_entered_again() {
    let (_d, core) = common::fresh();
    save(&core, ComponentInput { package: "SO8".into(), location: "Box 1".into(), ..part("LM358", 10) });
    let old = find(&core, "LM358");
    let radio = project(&core, "Radio");
    put_on_list(&core, radio, "LM358", 2, "U1");
    let id = import(&core, ImportMode::Replace, vec![row("OTHER", 1)]);
    save(&core, ComponentInput { location: "Box 9".into(), ..part("lm358", 3) });
    let amp = project(&core, "Amp");
    put_on_list(&core, amp, "lm358", 1, "U7");

    let r = undo(&core, id);
    assert_eq!(notes(&r), [("LM358", "edited_since")]);
    assert_eq!(parts(&core), [Component { quantity: 13, location: "Box 9".into(), ..old }]);
    assert_eq!((list(&core, radio), list(&core, amp)), (vec![line("LM358", 2, "U1")], vec![line("LM358", 1, "U7")]));
}

#[test]
fn undo_of_replace_brings_back_a_part_that_was_deleted_since() {
    let (_d, core) = common::fresh();
    for code in ["A", "B"] {
        save(&core, part(code, 5));
    }
    let start = parts(&core);
    let id = import(&core, ImportMode::Replace, vec![row("A", 1), row("B", 1)]);
    api::delete_components(&core, IdsArgs { ids: vec![find(&core, "A").id] }).unwrap();
    let r = undo(&core, id);
    assert_eq!(notes(&r), [("A", "deleted_since")]);
    assert_eq!(parts(&core), start);
}

/// A part was given the code of another part that comes back: both stay, the renamed one under its old code.
#[test]
fn undo_of_replace_never_drops_a_part_because_its_code_was_given_away() {
    let (_d, core) = common::fresh();
    save(&core, part("A", 5));
    save(&core, part("B", 6));
    let start = parts(&core);
    let id = import(&core, ImportMode::Replace, vec![row("A", 5)]);
    edit(&core, "A", |c| c.part_code = "B".into());
    let r = undo(&core, id);
    assert_eq!(notes(&r), [("B", "code_taken")]);
    assert_eq!(parts(&core), start);
}

/// The file had the code wrong and the owner gave the new part the right one: it is the old part.
#[test]
fn undo_of_replace_knows_a_part_by_the_code_it_was_given_since() {
    let (_d, core) = common::fresh();
    save(&core, ComponentInput { location: "Box 1".into(), ..part("LM358N", 5) });
    let start = parts(&core);
    let id = import(&core, ImportMode::Replace, vec![row("LM358", 7)]);
    edit(&core, "LM358", |c| c.part_code = "LM358N".into());
    api::adjust_quantity(&core, AdjustArgs { id: find(&core, "LM358N").id, delta: 1 }).unwrap();
    assert_eq!(notes(&undo(&core, id)), [("LM358N", "edited_since")]);
    assert_eq!(parts(&core), [Component { quantity: 6, ..start[0].clone() }]);
}

/// Both codes are in use by parts that stay: the removed one comes back under a code of its own.
#[test]
fn undo_of_replace_never_drops_a_part_for_want_of_a_code() {
    let (_d, core) = common::fresh();
    save(&core, part("A", 5));
    save(&core, ComponentInput { location: "Box 2".into(), ..part("B", 6) });
    let id = import(&core, ImportMode::Replace, vec![row("A", 5)]);
    edit(&core, "A", |c| c.part_code = "B".into());
    // Not in the place of the old A: that is the part called B now.
    save(&core, part("A", 1));
    let r = undo(&core, id);
    assert_eq!(notes(&r), [("B", "edited_since"), ("B", "code_taken")]);
    assert_eq!(counts(&core), [("A".into(), 1), ("B".into(), 5), ("B (2)".into(), 6)]);
    assert_eq!(find(&core, "B (2)").location, "Box 2");
}

/// The later list says what is there, so undoing the earlier one changes nothing today, and nothing of
/// the earlier one comes back when the later one is undone as well.
#[test]
fn an_import_undone_under_a_later_replace_leaves_no_trace() {
    let (_d, core) = common::fresh();
    save(&core, ComponentInput { package: "SO8".into(), ..part("A", 5) });
    save(&core, part("B", 6));
    let radio = project(&core, "Radio");
    put_on_list(&core, radio, "A", 1, "U1");
    put_on_list(&core, radio, "B", 1, "U2");
    let (start, lines) = (parts(&core), list(&core, radio));
    let first = import(&core, ImportMode::Replace, vec![row("A", 100), row("NEW", 1)]);
    let second = import(&core, ImportMode::Add, vec![row("B", 7), row("A", 1)]);
    let third = import(&core, ImportMode::Replace, vec![row("A", 30)]);
    let r = undo(&core, first);
    assert_eq!(counts(&core), [("A".into(), 30)]);
    assert_eq!(notes(&r), [("A", "counted_since"), ("B", "deleted_since"), ("NEW", "deleted_since")]);
    assert_eq!((r.reverted, r.deleted, r.restored), (0, 0, 0));
    undo(&core, third);
    assert_eq!(counts(&core), [("A".into(), 6), ("B".into(), 13)]);
    undo(&core, second);
    assert_eq!(parts(&core), start);
    assert_eq!(list(&core, radio), lines);
}

#[test]
fn a_part_that_was_merged_since_is_named() {
    let (_d, core) = common::fresh();
    let keep_id = save(&core, part("LM358", 5));
    let id = import(&core, ImportMode::Add, vec![row("LM358", 5), row("LM358N", 5)]);
    let merges = vec![MergeGroup { keep_id, merge_ids: vec![find(&core, "LM358N").id], part_code: None }];
    api::apply_bulk(&core, BulkArgs { merges, ..Default::default() }).unwrap();
    let r = undo(&core, id);
    assert_eq!(notes(&r), [("LM358N", "merged_since")]);
    assert_eq!(counts(&core), [("LM358".into(), 10)], "the pieces that went into another part stay there");
}

#[test]
fn a_part_that_only_imports_brought_goes_with_the_last_of_them() {
    let (_d, core) = common::fresh();
    for later in [ImportMode::Add, ImportMode::Sync] {
        let first = import(&core, ImportMode::Add, vec![row("NE555", 10)]);
        let second = import(&core, later, vec![row("NE555", 5)]);
        undo(&core, first);
        assert_eq!(counts(&core), [("NE555".into(), 5)]);
        assert_eq!(undo(&core, second).deleted, 1);
        assert_eq!(counts(&core), []);
    }
}

#[test]
fn a_deleted_column_is_not_a_change_to_a_part() {
    let (_d, core) = common::fresh();
    let column = json!({ "column": { "col_label": "Raf", "col_type": "text", "is_visible": true } });
    let column = api::save_custom_column(&core, serde_json::from_value(column).unwrap()).unwrap();
    let raf = |value: &str| json!({ "cc_raf": value }).as_object().unwrap().clone();
    save(&core, ComponentInput { custom_fields: raf("1"), ..part("OLD", 1) });
    let rows = ["OLD", "NEW"].map(|code| ImportRow { custom_fields: raf("2"), ..row(code, 5) });
    let id = import(&core, ImportMode::Sync, rows.into());
    api::delete_custom_column(&core, IdArgs { id: column.id }).unwrap();
    let r = undo(&core, id);
    assert_eq!(notes(&r), []);
    assert_eq!(counts(&core), [("OLD".into(), 1)]);
    assert!(find(&core, "OLD").custom_fields.is_empty());
}

/// Every line looks for its part under the later import; that must not take a walk through all of them.
#[test]
fn a_large_replace_under_another_one_is_undone_about_as_fast_as_imported() {
    let (_d, core) = common::fresh();
    let project = api::create_project(&core, CreateProjectArgs { name: "Everything".into() }).unwrap().id;
    let rows =
        |letter: &str| (0..3_000).map(|i| ImportRow { part_code: format!("{letter}{i}"), quantity: 5, ..Default::default() }).collect();
    let import = |mode, letter: &str| {
        let request = ImportRequest { source_label: "t".into(), source_kind: "file".into(), mode, rows: rows(letter) };
        api::apply_import(&core, ApplyImportArgs { request }).unwrap().batch_id
    };
    import(ImportMode::Add, "P");
    let parts = api::list_components(&core, NoArgs {}).unwrap();
    let line = |c: &Component| BomLineInput { project_id: project, component_id: c.id, required_qty: 1, ..Default::default() };
    api::add_bom_lines(&core, AddBomLinesArgs { lines: parts.iter().take(200).map(line).collect() }).unwrap();
    let first = import(ImportMode::Replace, "p");
    // Measured against an import of the same size on the same computer: a limit in seconds fails on a slow one.
    let start = std::time::Instant::now();
    import(ImportMode::Replace, "P");
    let imported = start.elapsed();
    let start = std::time::Instant::now();
    api::undo_import(&core, IdArgs { id: first }).unwrap();
    let undone = start.elapsed();
    assert!(undone < imported * 5, "undone in {undone:?}, imported in {imported:?}");
}
