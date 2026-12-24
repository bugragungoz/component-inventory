//! Bulk changes: one backup, all or nothing, and an undo that brings back exactly what was there.

mod common;

use inventory_core::api::{self, *};
use inventory_core::components::{ComponentPatch, MergeGroup};
use inventory_core::imports::{ImportMode, ImportRequest, ImportRow};
use inventory_core::model::ComponentInput;
use inventory_core::projects::{BomLineInput, ProjectPatch};
use inventory_core::{ApiError, Core};
use serde_json::json;

fn add(core: &Core, code: &str, category: &str, quantity: i64) -> i64 {
    let component = ComponentInput { part_code: code.into(), category: category.into(), quantity, ..Default::default() };
    api::save_component(core, SaveComponentArgs { component }).unwrap().id
}

fn everything(core: &Core) -> Vec<(i64, String, String, i64)> {
    let mut all: Vec<_> =
        api::list_components(core, NoArgs {}).unwrap().into_iter().map(|c| (c.id, c.part_code, c.category, c.quantity)).collect();
    all.sort();
    all
}

fn backups(core: &Core) -> usize {
    api::list_backups(core, NoArgs {}).unwrap().len()
}

#[test]
fn many_merges_take_one_backup_and_undo_brings_every_part_back() {
    let (_d, core) = common::fresh();
    let mut merges = Vec::new();
    for i in 0..40 {
        let keep = add(&core, &format!("P{i}"), "Resistors", 10);
        let other = add(&core, &format!("P{i}-B"), "Resistors", 5);
        merges.push(MergeGroup { keep_id: keep, merge_ids: vec![other], part_code: None });
    }
    let project = api::create_project(&core, CreateProjectArgs { name: "Board".into() }).unwrap();
    let line = BomLineInput { project_id: project.id, component_id: merges[0].merge_ids[0], required_qty: 3, ..Default::default() };
    api::upsert_bom_line(&core, UpsertBomArgs { line }).unwrap();
    let before = everything(&core);
    let patch = ComponentPatch { id: merges[1].keep_id, location: Some("Box 1".into()), ..Default::default() };

    let done = api::apply_bulk(&core, BulkArgs { patches: vec![patch], merges: merges.clone(), reason: "auto-categorize".into() }).unwrap();
    assert_eq!(done.count, 80, "every part that changed or went into another one, once");
    assert_eq!(everything(&core).len(), 40);
    assert_eq!(backups(&core), 1, "one backup for the whole run");

    api::undo_bulk(&core, UndoBulkArgs { backup_file: done.backup_file, generation: done.generation }).unwrap();
    assert_eq!(everything(&core), before);
    let bom = api::list_bom(&core, IdArgs { id: project.id }).unwrap();
    assert_eq!((bom[0].component_id, bom[0].required_qty), (merges[0].merge_ids[0], 3), "the parts list points at its own part again");
}

#[test]
fn undo_of_a_bulk_change_refuses_when_something_else_changed_since() {
    let (_d, core) = common::fresh();
    let a = add(&core, "A", "Diodes", 1);
    let done = api::rename_category(&core, RenameCategoryArgs { from: "Diodes".into(), to: "LEDs".into(), parent: None }).unwrap();
    api::adjust_quantity(&core, AdjustArgs { id: a, delta: 5 }).unwrap();
    let e = api::undo_bulk(&core, UndoBulkArgs { backup_file: done.backup_file, generation: done.generation }).unwrap_err();
    assert_eq!(ApiError::from(e).code, "conflict");
    assert_eq!(everything(&core), vec![(a, "A".into(), "LEDs".into(), 6)], "the later count is kept");
}

#[test]
fn a_category_renamed_into_another_one_can_be_taken_apart_again() {
    let (_d, core) = common::fresh();
    add(&core, "1N4148", "Diodes", 3);
    add(&core, "LED-R", "LEDs", 4);
    let before = everything(&core);
    let done = api::rename_category(&core, RenameCategoryArgs { from: "Diodes".into(), to: "LEDs".into(), parent: None }).unwrap();
    assert!(!done.backup_file.is_empty(), "a bulk change takes a backup first");
    assert!(everything(&core).iter().all(|c| c.2 == "LEDs"));
    api::undo_bulk(&core, UndoBulkArgs { backup_file: done.backup_file, generation: done.generation }).unwrap();
    assert_eq!(everything(&core), before);
}

#[test]
fn a_bulk_change_that_fails_changes_nothing_and_leaves_no_backup() {
    let (_d, core) = common::fresh();
    let a = add(&core, "A", "ICs", 1);
    let b = add(&core, "B", "ICs", 2);
    let before = everything(&core);
    let patches = vec![
        ComponentPatch { id: a, category: Some("Sensors".into()), ..Default::default() },
        ComponentPatch { id: b, part_code: Some("A".into()), ..Default::default() }, // taken
    ];
    assert!(api::apply_bulk(&core, BulkArgs { patches, ..Default::default() }).is_err());
    assert_eq!(everything(&core), before);
    assert_eq!(backups(&core), 0);
}

#[test]
fn deleting_a_column_deletes_its_values_and_undo_brings_both_back() {
    let (_d, core) = common::fresh();
    let column = inventory_core::custom_columns::CustomColumnInput { col_label: "RoHS".into(), is_visible: true, ..Default::default() };
    let column = api::save_custom_column(&core, SaveCustomColumnArgs { column }).unwrap();
    let mut component = ComponentInput { part_code: "A".into(), quantity: 1, ..Default::default() };
    component.custom_fields.insert(column.col_key.clone(), json!("yes"));
    let id = api::save_component(&core, SaveComponentArgs { component }).unwrap().id;
    let value = |core: &Core| api::get_component(core, IdArgs { id }).unwrap().component.custom_fields.get(&column.col_key).cloned();

    let done = api::delete_custom_column(&core, IdArgs { id: column.id }).unwrap();
    assert_eq!((done.count, value(&core)), (1, None));
    api::undo_bulk(&core, UndoBulkArgs { backup_file: done.backup_file, generation: done.generation }).unwrap();
    assert_eq!(value(&core), Some(json!("yes")));
    assert_eq!(api::list_custom_columns(&core, NoArgs {}).unwrap().len(), 1);
}

fn import(core: &Core, mode: ImportMode, rows: Vec<ImportRow>) -> Result<(), ApiError> {
    let request = ImportRequest { source_label: "count.csv".into(), source_kind: "csv".into(), mode, rows };
    api::apply_import(core, ApplyImportArgs { request }).map(|_| ()).map_err(ApiError::from)
}

#[test]
fn a_suggestion_fills_an_empty_field_and_never_replaces_the_owners_words() {
    let (_d, core) = common::fresh();
    let own = ComponentInput {
        part_code: "BC547".into(),
        quantity: 7,
        package: "SOT-23".into(),
        description: "my own words".into(),
        ..Default::default()
    };
    let id = api::save_component(&core, SaveComponentArgs { component: own }).unwrap().id;
    let row = ImportRow {
        part_code: "BC547".into(),
        quantity: 50,
        location: "Box 9".into(), // from the file
        package: "TO-92".into(),
        description: "TO-92 Single Bipolar Transistors".into(),
        manufacturer: "onsemi".into(),
        suggested: vec!["package".into(), "description".into(), "manufacturer".into()],
        ..Default::default()
    };
    import(&core, ImportMode::Sync, vec![row]).unwrap();
    let c = api::get_component(&core, IdArgs { id }).unwrap().component;
    assert_eq!((c.quantity, c.location.as_str()), (50, "Box 9"), "what the file says is set");
    assert_eq!((c.package.as_str(), c.description.as_str()), ("SOT-23", "my own words"), "a suggestion does not replace it");
    assert_eq!(c.manufacturer, "onsemi", "an empty field takes the suggestion");
}

#[test]
fn the_files_own_value_wins_over_a_suggestion_when_a_code_comes_twice() {
    let line = |package: &str, suggested: bool| ImportRow {
        part_code: "LM358".into(),
        quantity: 1,
        package: package.into(),
        suggested: if suggested { vec!["package".into()] } else { vec![] },
        ..Default::default()
    };
    for rows in [vec![line("DIP-8", true), line("SOIC-8", false)], vec![line("SOIC-8", false), line("DIP-8", true)]] {
        let (_d, core) = common::fresh();
        import(&core, ImportMode::Add, rows).unwrap();
        assert_eq!(api::list_components(&core, NoArgs {}).unwrap()[0].package, "SOIC-8");
    }
}

#[test]
fn an_import_writes_the_owners_own_columns() {
    let (_d, core) = common::fresh();
    let id = add(&core, "A", "ICs", 1);
    let row = |v: &str| ImportRow {
        part_code: "A".into(),
        quantity: 1,
        custom_fields: json!({ "cc_rohs": v }).as_object().unwrap().clone(),
        ..Default::default()
    };
    let value = |core: &Core| api::get_component(core, IdArgs { id }).unwrap().component.custom_fields.get("cc_rohs").cloned();
    import(&core, ImportMode::Add, vec![row("yes")]).unwrap();
    assert_eq!(value(&core), Some(json!("yes")));
    import(&core, ImportMode::Add, vec![row("no")]).unwrap();
    assert_eq!(value(&core), Some(json!("yes")), "adding stock fills only what is empty");
    import(&core, ImportMode::Sync, vec![row("no")]).unwrap();
    assert_eq!(value(&core), Some(json!("no")));
    import(&core, ImportMode::Sync, vec![row(" ")]).unwrap();
    assert_eq!(value(&core), Some(json!("no")), "an empty cell erases nothing");
}

#[test]
fn a_line_that_cannot_be_written_is_named() {
    let (_d, core) = common::fresh();
    let line = |code: &str, quantity| ImportRow { part_code: code.into(), quantity, ..Default::default() };
    let e = import(&core, ImportMode::Add, vec![line("A", 1), line("B", 1_500_000)]).unwrap_err();
    assert_eq!((e.code.as_str(), e.row), ("invalid_row", Some(1)));
    assert!(everything(&core).is_empty());
    assert_eq!(backups(&core), 0);
}

#[test]
fn a_projects_parts_are_taken_out_of_stock_in_one_step() {
    let (_d, core) = common::fresh();
    let (r, u) = (add(&core, "10K", "Resistors", 100), add(&core, "NE555", "ICs", 2));
    let project = api::create_project(&core, CreateProjectArgs { name: "Blinker".into() }).unwrap();
    for (component_id, required_qty) in [(r, 4), (u, 1)] {
        api::upsert_bom_line(
            &core,
            UpsertBomArgs { line: BomLineInput { project_id: project.id, component_id, required_qty, ..Default::default() } },
        )
        .unwrap();
    }
    let patch = ProjectPatch { id: project.id, boards: Some(3), ..Default::default() };
    let project = api::update_project(&core, UpdateProjectArgs { patch }).unwrap();
    assert_eq!((project.boards, project.shortage), (3, 1), "three boards need 12 and 3; one NE555 is missing");
    let bom = api::list_bom(&core, IdArgs { id: project.id }).unwrap();
    assert_eq!(bom.iter().map(|l| (l.required_qty, l.needed, l.shortage)).collect::<Vec<_>>(), [(4, 12, 0), (1, 3, 1)]);
    assert_eq!(api::get_component(&core, IdArgs { id: u }).unwrap().projects[0].needed, 3);

    let take = |id, n: i64| ComponentPatch { id, quantity_delta: Some(-n), ..Default::default() };
    let bulk = |patches| BulkArgs { patches, reason: "project-build".into(), ..Default::default() };
    let before = everything(&core);
    let refused = ApiError::from(api::apply_bulk(&core, bulk(vec![take(r, 12), take(u, 3)])).unwrap_err());
    assert_eq!(refused.code, "conflict", "{}", refused.detail);
    assert_eq!(everything(&core), before, "nothing is taken when one part is short");

    let done = api::apply_bulk(&core, bulk(vec![take(r, 12), take(u, 2)])).unwrap();
    assert_eq!(everything(&core).iter().map(|c| c.3).collect::<Vec<_>>(), [88, 0]);
    let moves = api::get_component(&core, IdArgs { id: r }).unwrap().movements;
    assert_eq!((moves[0].delta, moves[0].reason.as_str()), (-12, "project-build"));
    api::undo_bulk(&core, UndoBulkArgs { backup_file: done.backup_file, generation: done.generation }).unwrap();
    assert_eq!(everything(&core), before);

    for boards in [0, -1, 100_001] {
        let patch = ProjectPatch { id: project.id, boards: Some(boards), ..Default::default() };
        assert!(api::update_project(&core, UpdateProjectArgs { patch }).is_err(), "{boards} boards");
    }
}

#[test]
fn a_deleted_project_comes_back_with_its_number_of_boards() {
    let (_d, core) = common::fresh();
    let project = api::create_project(&core, CreateProjectArgs { name: "Blinker".into() }).unwrap();
    assert_eq!(project.boards, 1);
    api::update_project(&core, UpdateProjectArgs { patch: ProjectPatch { id: project.id, boards: Some(5), ..Default::default() } })
        .unwrap();
    let snapshot = api::delete_project(&core, IdArgs { id: project.id }).unwrap();
    assert_eq!(api::restore_project(&core, RestoreProjectArgs { snapshot }).unwrap().boards, 5);
}

#[test]
fn the_preview_of_an_import_undo_says_the_same_and_changes_nothing() {
    let (_d, core) = common::fresh();
    let old = add(&core, "LM358", "ICs", 3);
    let attributes = json!({ "gbw": 1.1 }).as_object().unwrap().clone();
    let rows = vec![
        ImportRow { part_code: "LM358".into(), quantity: 10, attributes, ..Default::default() },
        ImportRow { part_code: "BC547".into(), quantity: 50, ..Default::default() },
    ];
    let request = ImportRequest { source_label: "order".into(), source_kind: "file".into(), mode: ImportMode::Add, rows };
    let done = api::apply_import(&core, ApplyImportArgs { request }).unwrap();
    assert_eq!(api::get_component(&core, IdArgs { id: old }).unwrap().component.attributes["gbw"], 1.1);
    let before = everything(&core);
    let preview = api::preview_undo_import(&core, IdArgs { id: done.batch_id }).unwrap();
    assert_eq!((preview.reverted, preview.deleted), (1, 1));
    assert_eq!(everything(&core), before, "a preview changes nothing");
    let undone = api::undo_import(&core, IdArgs { id: done.batch_id }).unwrap();
    assert_eq!((undone.reverted, undone.deleted, undone.notes), (preview.reverted, preview.deleted, preview.notes));
    assert_eq!(everything(&core).iter().map(|c| c.3).collect::<Vec<_>>(), [3]);
}

fn save(core: &Core, component: ComponentInput) -> i64 {
    api::save_component(core, SaveComponentArgs { component }).unwrap().id
}

fn merge(core: &Core, keep_id: i64, merge_ids: Vec<i64>) -> inventory_core::model::Component {
    let merges = vec![MergeGroup { keep_id, merge_ids, part_code: None }];
    api::apply_bulk(core, BulkArgs { merges, ..Default::default() }).unwrap();
    api::get_component(core, IdArgs { id: keep_id }).unwrap().component
}

#[test]
fn a_merged_part_leaves_its_place_price_and_notes_in_the_notes() {
    let (_d, core) = common::fresh();
    let column = inventory_core::custom_columns::CustomColumnInput { col_label: "Raf no".into(), is_visible: true, ..Default::default() };
    let shelf = api::save_custom_column(&core, SaveCustomColumnArgs { column }).unwrap().col_key;
    let own = |v: &str| json!({ shelf.clone(): v }).as_object().unwrap().clone();
    let keep = ComponentInput {
        part_code: "LM7805".into(),
        quantity: 10,
        location: "Kutu 3".into(),
        unit_price: Some(5.0),
        notes: "TO-220, new".into(),
        custom_fields: own("1"),
        ..Default::default()
    };
    let keep = save(&core, keep);
    let other = ComponentInput {
        part_code: "L7805".into(),
        quantity: 5,
        location: "Kutu 7".into(),
        unit_price: Some(5.1),
        notes: "one leg bent\non two of them".into(),
        custom_fields: own("4"),
        ..Default::default()
    };
    let other = save(&core, other);
    let same =
        ComponentInput { part_code: "lm7805".into(), quantity: 2, location: "kutu 3".into(), unit_price: Some(5.0), ..Default::default() };
    let same = save(&core, same);

    let c = merge(&core, keep, vec![other, same]);
    assert_eq!((c.quantity, c.location.as_str(), c.unit_price), (17, "Kutu 3", Some(5.0)));
    assert_eq!(c.notes, "TO-220, new\nL7805 x5 \u{b7} Kutu 7 \u{b7} 5.1 \u{b7} Raf no: 4 \u{b7} one leg bent / on two of them");
}

#[test]
fn a_merge_takes_over_what_the_kept_part_does_not_have() {
    let (_d, core) = common::fresh();
    let keep = ComponentInput {
        part_code: "LM358".into(),
        quantity: 3,
        attributes: json!({ "gbw": "" }).as_object().unwrap().clone(),
        ..Default::default()
    };
    let keep = save(&core, keep);
    let other = ComponentInput {
        part_code: "LM358N".into(),
        quantity: 2,
        location: "Box 2".into(),
        unit_price: Some(0.35),
        manufacturer: "TI".into(),
        notes: "two of them used".into(),
        attributes: json!({ "gbw": 1.1 }).as_object().unwrap().clone(),
        ..Default::default()
    };
    let other = save(&core, other);
    let c = merge(&core, keep, vec![other]);
    assert_eq!((c.quantity, c.location.as_str(), c.unit_price, c.manufacturer.as_str()), (5, "Box 2", Some(0.35), "TI"));
    assert_eq!(c.attributes["gbw"], 1.1, "an empty parameter counts as missing");
    assert_eq!(c.notes, "two of them used", "nothing is lost, so no line is added");
}

#[test]
fn joined_parts_list_lines_keep_the_designators_of_both() {
    let (_d, core) = common::fresh();
    let (a, b, c) = (add(&core, "LM358N", "ICs", 1), add(&core, "LM358DR", "ICs", 2), add(&core, "LM358P", "ICs", 1));
    let project = api::create_project(&core, CreateProjectArgs { name: "Amp".into() }).unwrap();
    for (component_id, required_qty, note) in [(a, 2, "U1, U2"), (b, 2, "U2,U7"), (c, 1, "")] {
        let line = BomLineInput { project_id: project.id, component_id, required_qty, note: note.into(), ..Default::default() };
        api::upsert_bom_line(&core, UpsertBomArgs { line }).unwrap();
    }
    merge(&core, a, vec![b, c]);
    let bom = api::list_bom(&core, IdArgs { id: project.id }).unwrap();
    assert_eq!(bom.iter().map(|l| (l.required_qty, l.note.as_str())).collect::<Vec<_>>(), [(5, "U1, U2, U7")]);
}

#[test]
fn a_part_named_twice_in_a_merge_counts_once() {
    let (_d, core) = common::fresh();
    let (a, b) = (add(&core, "A", "ICs", 10), add(&core, "B", "ICs", 5));
    assert_eq!(merge(&core, a, vec![b, b, a]).quantity, 15);
}

#[test]
fn a_refused_change_to_a_project_changes_nothing() {
    let (_d, core) = common::fresh();
    let id = api::create_project(&core, CreateProjectArgs { name: "Amp".into() }).unwrap().id;
    let patch = ProjectPatch { id, name: Some("Radio".into()), notes: Some("new".into()), boards: Some(0), ..Default::default() };
    assert!(api::update_project(&core, UpdateProjectArgs { patch }).is_err());
    assert_eq!(api::list_projects(&core, NoArgs {}).unwrap()[0].name, "Amp");
}

#[test]
fn steps_are_undone_one_after_another() {
    let (_d, core) = common::fresh();
    let id = add(&core, "10K", "Resistors", 100);
    let take = |n: i64| {
        let patch = ComponentPatch { id, quantity_delta: Some(-n), ..Default::default() };
        api::apply_bulk(&core, BulkArgs { patches: vec![patch], reason: "project".into(), ..Default::default() }).unwrap()
    };
    let count = || everything(&core)[0].3;
    let undo = |d: &CountResult| api::undo_bulk(&core, UndoBulkArgs { backup_file: d.backup_file.clone(), generation: d.generation });
    let first = take(21);
    let second = take(21);
    assert!(undo(&first).is_err(), "not over a later step");
    undo(&second).unwrap();
    let third = take(5);
    undo(&third).unwrap();
    undo(&first).unwrap();
    assert_eq!(count(), 100);
    assert!(undo(&second).is_err(), "a step that is undone is not there any more");
    // A change by hand in between still stops an undo.
    let step = take(1);
    api::adjust_quantity(&core, AdjustArgs { id, delta: 1 }).unwrap();
    assert!(undo(&step).is_err());
    assert_eq!(count(), 100);
}
