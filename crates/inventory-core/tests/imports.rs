//! Atomic imports and their undo.

mod common;

use inventory_core::api::{self, ApplyImportArgs, IdArgs, NoArgs, SaveComponentArgs};
use inventory_core::imports::{ImportMode, ImportRequest, ImportRow};
use inventory_core::model::ComponentInput;
use inventory_core::Core;

fn row(code: &str, qty: i64) -> ImportRow {
    ImportRow { part_code: code.into(), quantity: qty, ..Default::default() }
}

fn import(core: &Core, mode: ImportMode, rows: Vec<ImportRow>) -> inventory_core::imports::ImportResult {
    api::apply_import(
        core,
        ApplyImportArgs { request: ImportRequest { source_label: "test".into(), source_kind: "file".into(), mode, rows } },
    )
    .unwrap()
}

fn qty(core: &Core, code: &str) -> Option<i64> {
    api::list_components(core, NoArgs {}).unwrap().into_iter().find(|c| c.part_code == code).map(|c| c.quantity)
}

#[test]
fn add_mode_creates_adds_and_sums_duplicates() {
    let (_d, core) = common::fresh();
    let r = import(&core, ImportMode::Add, vec![row("LM358", 10), row("BC547", 5), row("LM358", 2)]);
    assert_eq!((r.created, r.updated, r.pieces), (2, 0, 17));
    assert_eq!(qty(&core, "LM358"), Some(12));
    let r2 = import(&core, ImportMode::Add, vec![row("LM358", 3)]);
    assert_eq!((r2.created, r2.updated, r2.pieces), (0, 1, 3));
    assert_eq!(qty(&core, "LM358"), Some(15));
    // Every movement the import wrote carries its batch id.
    let missing: i64 = core
        .read(|c| {
            Ok(c.query_row("SELECT COUNT(*) FROM stock_movements WHERE reason = 'import' AND import_batch_id IS NULL", [], |r| r.get(0))?)
        })
        .unwrap();
    assert_eq!(missing, 0);
    // A backup was taken before each import.
    let backups = api::list_backups(&core, NoArgs {}).unwrap();
    assert_eq!(backups.iter().filter(|b| b.kind == "pre-import").count(), 2);
}

/// The review screen treats "ne555" and "NE555" as one code: it sums the lines and shows the
/// stock of the part already there. What is written must be what was reviewed.
#[test]
fn codes_differing_only_in_case_are_one_part_as_in_the_review() {
    let (_d, core) = common::fresh();
    import(&core, ImportMode::Add, vec![row("NE555", 5)]);
    let r = import(&core, ImportMode::Add, vec![row("ne555", 2), row("Ne555", 3)]);
    assert_eq!((r.created, r.updated, r.pieces), (0, 1, 5));
    assert_eq!(qty(&core, "NE555"), Some(10));
    assert_eq!(api::list_components(&core, NoArgs {}).unwrap().len(), 1, "no second part was made");

    // Sync sets the summed count of the lines.
    import(&core, ImportMode::Sync, vec![row("ne555", 1), row("NE555", 2)]);
    assert_eq!(qty(&core, "NE555"), Some(3));

    // New codes on several lines in different case become one part, spelled as the first line.
    let r = import(&core, ImportMode::Add, vec![row("irfz44n", 1), row("IRFZ44N", 4)]);
    assert_eq!((r.created, r.pieces), (1, 5));
    assert_eq!(qty(&core, "irfz44n"), Some(5));

    // An exact match wins over one that differs in case.
    api::save_component(
        &core,
        SaveComponentArgs { component: ComponentInput { part_code: "bc547".into(), quantity: 1, ..Default::default() } },
    )
    .unwrap();
    api::save_component(
        &core,
        SaveComponentArgs { component: ComponentInput { part_code: "BC547".into(), quantity: 1, ..Default::default() } },
    )
    .unwrap();
    import(&core, ImportMode::Add, vec![row("BC547", 6)]);
    assert_eq!((qty(&core, "bc547"), qty(&core, "BC547")), (Some(1), Some(7)));
}

#[test]
fn add_mode_fills_empty_fields_but_keeps_curated_ones() {
    let (_d, core) = common::fresh();
    api::save_component(
        &core,
        SaveComponentArgs {
            component: ComponentInput {
                part_code: "LM358".into(),
                quantity: 1,
                description: "My dual op-amp".into(),
                ..Default::default()
            },
        },
    )
    .unwrap();
    let mut r = row("LM358", 2);
    r.description = "IC-358 AMPLIFIER DUAL SMD TR SO8 ST".into();
    r.package = "SO8".into();
    r.category = "ICs".into();
    import(&core, ImportMode::Add, vec![r]);
    let c = api::list_components(&core, NoArgs {}).unwrap().remove(0);
    assert_eq!(c.description, "My dual op-amp");
    assert_eq!(c.package, "SO8");
    assert_eq!(c.category, "ICs", "Uncategorized counts as empty");
    assert_eq!(c.quantity, 3);
}

#[test]
fn sync_mode_sets_quantities() {
    let (_d, core) = common::fresh();
    import(&core, ImportMode::Add, vec![row("A", 10)]);
    import(&core, ImportMode::Sync, vec![row("A", 4), row("B", 1)]);
    assert_eq!(qty(&core, "A"), Some(4));
    assert_eq!(qty(&core, "B"), Some(1));
}

#[test]
fn undo_reverses_only_that_batch() {
    let (_d, core) = common::fresh();
    let first = import(&core, ImportMode::Add, vec![row("A", 10), row("B", 5)]);
    let second = import(&core, ImportMode::Add, vec![row("A", 1), row("C", 7)]);
    let u = api::undo_import(&core, IdArgs { id: first.batch_id }).unwrap();
    // A was created by the first import and got +1 from the second: only the 10 go away, and a note
    // says why the part stays.
    assert_eq!(qty(&core, "A"), Some(1));
    assert_eq!(u.notes.iter().map(|n| (n.part_code.as_str(), n.reason.as_str())).collect::<Vec<_>>(), [("A", "imported_since")]);
    // B came only from the first import: it is removed.
    assert_eq!(qty(&core, "B"), None);
    assert_eq!(qty(&core, "C"), Some(7));
    // Undoing twice is refused.
    assert!(api::undo_import(&core, IdArgs { id: first.batch_id }).is_err());
    let batches = api::list_imports(&core, NoArgs {}).unwrap();
    assert_eq!(batches.iter().find(|b| b.id == first.batch_id).unwrap().status, "undone");
    assert_eq!(batches.iter().find(|b| b.id == second.batch_id).unwrap().status, "applied");
    let u2 = api::undo_import(&core, IdArgs { id: second.batch_id }).unwrap();
    // Both go: nothing but the two imports brought A, as when they are undone the other way round.
    assert_eq!(u2.deleted, 2);
    assert_eq!((qty(&core, "A"), qty(&core, "C")), (None, None));
}

#[test]
fn undo_leaves_fields_edited_after_the_import() {
    let (_d, core) = common::fresh();
    import(&core, ImportMode::Add, vec![row("A", 1)]);
    let mut r = row("A", 2);
    r.description = "from the shop".into();
    r.package = "SO8".into();
    let b = import(&core, ImportMode::Add, vec![r]);
    // The owner fixes the package by hand afterwards.
    let mut c = api::list_components(&core, NoArgs {}).unwrap().remove(0);
    c.package = "SOIC-8".into();
    api::save_component(&core, SaveComponentArgs { component: ComponentInput::from(&c) }).unwrap();
    let u = api::undo_import(&core, IdArgs { id: b.batch_id }).unwrap();
    let c = api::list_components(&core, NoArgs {}).unwrap().remove(0);
    assert_eq!(c.quantity, 1);
    assert_eq!(c.description, "", "a field nobody touched goes back");
    assert_eq!(c.package, "SOIC-8", "a field edited after the import stays");
    assert!(u.notes.iter().any(|n| n.reason == "edited_since" && n.field.as_deref() == Some("package")));
}

#[test]
fn undo_keeps_a_new_part_that_was_put_on_a_bom() {
    let (_d, core) = common::fresh();
    let b = import(&core, ImportMode::Add, vec![row("A", 3)]);
    let p = api::create_project(&core, api::CreateProjectArgs { name: "P".into() }).unwrap();
    let id = api::list_components(&core, NoArgs {}).unwrap()[0].id;
    api::upsert_bom_line(
        &core,
        api::UpsertBomArgs {
            line: inventory_core::projects::BomLineInput { project_id: p.id, component_id: id, required_qty: 1, ..Default::default() },
        },
    )
    .unwrap();
    let u = api::undo_import(&core, IdArgs { id: b.batch_id }).unwrap();
    assert_eq!(qty(&core, "A"), Some(0));
    assert!(u.notes.iter().any(|n| n.reason == "used_in_project"));
}

#[test]
fn undo_reports_when_stock_went_below_what_was_imported() {
    let (_d, core) = common::fresh();
    import(&core, ImportMode::Add, vec![row("A", 2)]);
    let b = import(&core, ImportMode::Add, vec![row("A", 5)]);
    let id = api::list_components(&core, NoArgs {}).unwrap()[0].id;
    api::adjust_quantity(&core, api::AdjustArgs { id, delta: -6 }).unwrap();
    let u = api::undo_import(&core, IdArgs { id: b.batch_id }).unwrap();
    assert_eq!(qty(&core, "A"), Some(0));
    assert!(u.notes.iter().any(|n| n.reason == "stock_below"));
}

#[test]
fn replace_relinks_bom_by_code_and_undo_restores_everything() {
    let (_d, core) = common::fresh();
    import(&core, ImportMode::Add, vec![row("KEEP", 4), row("GONE", 9)]);
    let parts = api::list_components(&core, NoArgs {}).unwrap();
    let keep = parts.iter().find(|c| c.part_code == "KEEP").unwrap().clone();
    let gone = parts.iter().find(|c| c.part_code == "GONE").unwrap().clone();
    let p = api::create_project(&core, api::CreateProjectArgs { name: "Amp".into() }).unwrap();
    for (c, req) in [(&keep, 2), (&gone, 3)] {
        api::upsert_bom_line(
            &core,
            api::UpsertBomArgs {
                line: inventory_core::projects::BomLineInput {
                    project_id: p.id,
                    component_id: c.id,
                    required_qty: req,
                    note: "n".into(),
                    ..Default::default()
                },
            },
        )
        .unwrap();
    }
    let r = import(&core, ImportMode::Replace, vec![row("KEEP", 1), row("NEW", 2)]);
    assert_eq!((r.removed, r.created), (2, 2));
    let bom = api::list_bom(&core, IdArgs { id: p.id }).unwrap();
    assert_eq!(bom.len(), 1, "KEEP is linked again by its code, GONE has no part any more");
    assert_eq!(bom[0].part_code, "KEEP");
    assert_eq!(bom[0].required_qty, 2);

    api::undo_import(&core, IdArgs { id: r.batch_id }).unwrap();
    let after = api::list_components(&core, NoArgs {}).unwrap();
    assert_eq!(after.len(), 2);
    assert_eq!(after.iter().find(|c| c.part_code == "KEEP").unwrap().id, keep.id, "the old ids come back");
    assert_eq!(qty(&core, "KEEP"), Some(4));
    assert_eq!(qty(&core, "GONE"), Some(9));
    assert_eq!(qty(&core, "NEW"), None);
    let bom = api::list_bom(&core, IdArgs { id: p.id }).unwrap();
    assert_eq!(bom.len(), 2);
}

fn save(core: &Core, component: ComponentInput) -> i64 {
    api::save_component(core, SaveComponentArgs { component }).unwrap().id
}

fn part(code: &str, quantity: i64) -> ComponentInput {
    ComponentInput { part_code: code.into(), quantity, ..Default::default() }
}

fn put_on_list(core: &Core, project_id: i64, component_id: i64, required_qty: i64, note: &str) {
    let line = inventory_core::projects::BomLineInput { project_id, component_id, required_qty, note: note.into(), ..Default::default() };
    api::upsert_bom_line(core, api::UpsertBomArgs { line }).unwrap();
}

/// The parts list of a project: code, count and designators.
fn list(core: &Core, project_id: i64) -> Vec<(String, i64, String)> {
    api::list_bom(core, IdArgs { id: project_id }).unwrap().into_iter().map(|l| (l.part_code, l.required_qty, l.note)).collect()
}

/// The review takes "bc547b" and "BC547B" for one part; its parts-list lines must not fall off because
/// the file spells the code in another way.
#[test]
fn replace_keeps_the_parts_list_lines_whatever_the_case_of_the_code() {
    let (_d, core) = common::fresh();
    let p = api::create_project(&core, api::CreateProjectArgs { name: "Amp".into() }).unwrap().id;
    put_on_list(&core, p, save(&core, part("BC547B", 4)), 2, "Q1, Q2");
    // Two old parts that differ only in case meet in one new part.
    put_on_list(&core, p, save(&core, part("NE555", 1)), 1, "U1");
    put_on_list(&core, p, save(&core, part("ne555", 1)), 2, "U2, U3");
    import(&core, ImportMode::Replace, vec![row("bc547b", 5), row("NE555", 9)]);
    assert_eq!(list(&core, p), [("bc547b".into(), 2, "Q1, Q2".into()), ("NE555".into(), 3, "U1, U2, U3".into())]);
}

#[test]
fn an_invalid_line_fails_the_whole_import_and_writes_nothing() {
    let (_d, core) = common::fresh();
    let res = api::apply_import(
        &core,
        ApplyImportArgs {
            request: ImportRequest {
                source_label: "t".into(),
                source_kind: "file".into(),
                mode: ImportMode::Add,
                rows: vec![row("A", 1), row("", 2)],
            },
        },
    );
    assert!(res.is_err());
    let res = api::apply_import(
        &core,
        ApplyImportArgs {
            request: ImportRequest {
                source_label: "t".into(),
                source_kind: "file".into(),
                mode: ImportMode::Add,
                rows: vec![row("A", 1), row("B", -1)],
            },
        },
    );
    assert!(res.is_err());
    assert!(api::list_components(&core, NoArgs {}).unwrap().is_empty());
    assert!(api::list_imports(&core, NoArgs {}).unwrap().is_empty());
}

#[test]
fn two_thousand_lines_commit_in_under_three_seconds() {
    let (_d, core) = common::fresh();
    let rows: Vec<ImportRow> = (0..2000)
        .map(|i| ImportRow {
            part_code: format!("P-{i:05}"),
            quantity: (i % 50) + 1,
            category: "Resistors".into(),
            description: format!("part {i}"),
            ..Default::default()
        })
        .collect();
    let t = std::time::Instant::now();
    let r = import(&core, ImportMode::Add, rows.clone());
    let first = t.elapsed();
    assert_eq!(r.created, 2000);
    let t = std::time::Instant::now();
    let r = import(&core, ImportMode::Add, rows);
    let second = t.elapsed();
    assert_eq!(r.updated, 2000);
    eprintln!("2000-line import: create {first:?}, update {second:?}");
    assert!(first.as_secs_f64() < 3.0 && second.as_secs_f64() < 3.0, "create {first:?}, update {second:?}");
}

#[test]
fn an_import_or_undo_that_is_refused_leaves_no_backup() {
    let (_d, core) = common::fresh();
    let done = import(&core, ImportMode::Add, vec![row("A", 1)]);
    api::undo_import(&core, IdArgs { id: done.batch_id }).unwrap();
    let backups = |core: &Core| api::list_backups(core, NoArgs {}).unwrap().len();
    let before = backups(&core);
    assert!(api::undo_import(&core, IdArgs { id: done.batch_id }).is_err(), "it was undone already");
    assert!(api::undo_import(&core, IdArgs { id: 99 }).is_err());
    // The database refuses the import after the lines were checked.
    core.read(|c| Ok(c.execute_batch("CREATE TEMP TRIGGER no BEFORE INSERT ON components BEGIN SELECT RAISE(ABORT, 'full'); END")?))
        .unwrap();
    let request = ImportRequest { source_label: "t".into(), source_kind: "file".into(), mode: ImportMode::Add, rows: vec![row("B", 1)] };
    assert!(api::apply_import(&core, ApplyImportArgs { request }).is_err());
    assert_eq!(backups(&core), before);
}

/// The number on the button of the review screen is the number in the result and in the history.
#[test]
fn the_pieces_of_an_import_are_the_counts_it_booked() {
    let (_d, core) = common::fresh();
    import(&core, ImportMode::Add, vec![row("A", 200), row("B", 7), row("C", 5)]);
    for mode in [ImportMode::Sync, ImportMode::Replace] {
        // A goes down, B stays, C goes up, D is new.
        let r = import(&core, mode, vec![row("A", 100), row("B", 7), row("C", 20), row("D", 3)]);
        assert_eq!(r.pieces, 130, "{mode:?}");
        assert_eq!(api::list_imports(&core, NoArgs {}).unwrap()[0].pieces, 130, "{mode:?}");
        import(&core, ImportMode::Sync, vec![row("A", 200), row("C", 5)]);
    }
    assert_eq!(import(&core, ImportMode::Add, vec![row("A", 5), row("B", 0)]).pieces, 5);
}

#[test]
fn replace_keeps_the_picture_of_a_part() {
    let (_d, core) = common::fresh();
    let input = ComponentInput { part_code: "LM358".into(), quantity: 5, image_path: "images/lm358.png".into(), ..Default::default() };
    api::save_component(&core, SaveComponentArgs { component: input }).unwrap();
    let done = import(&core, ImportMode::Replace, vec![row("lm358", 7), row("NE555", 1)]);
    let all = api::list_components(&core, NoArgs {}).unwrap();
    assert_eq!(all.iter().map(|c| c.image_path.as_str()).filter(|p| !p.is_empty()).collect::<Vec<_>>(), ["images/lm358.png"]);
    api::undo_import(&core, IdArgs { id: done.batch_id }).unwrap();
    let all = api::list_components(&core, NoArgs {}).unwrap();
    assert_eq!((all.len(), all[0].quantity, all[0].image_path.as_str()), (1, 5, "images/lm358.png"));
}

#[test]
fn codes_that_differ_only_in_case_stay_two_parts() {
    for mode in [ImportMode::Sync, ImportMode::Replace] {
        let (_d, core) = common::fresh();
        for (code, quantity) in [("10m", 5), ("10M", 3)] {
            let component = ComponentInput { part_code: code.into(), quantity, ..Default::default() };
            api::save_component(&core, SaveComponentArgs { component }).unwrap();
        }
        import(&core, mode, vec![row("10m", 6), row("10M", 4)]);
        assert_eq!((qty(&core, "10m"), qty(&core, "10M")), (Some(6), Some(4)), "{mode:?}");
    }
}

#[test]
fn a_subcategory_never_goes_under_another_category() {
    let (_d, core) = common::fresh();
    let component = ComponentInput { part_code: "BC547".into(), category: "Transistors".into(), ..Default::default() };
    api::save_component(&core, SaveComponentArgs { component }).unwrap();
    import(&core, ImportMode::Add, vec![ImportRow { category: "ICs".into(), subcategory: "Op-Amp".into(), ..row("BC547", 1) }]);
    let c = &api::list_components(&core, NoArgs {}).unwrap()[0];
    assert_eq!((c.category.as_str(), c.subcategory.as_str()), ("Transistors", ""));
}
