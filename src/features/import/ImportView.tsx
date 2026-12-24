/**
 * Import: pick or drop files (or arrive from the extension), review every line, choose how to
 * apply them, then write them in one step that can be undone. Past imports are listed with Undo.
 */
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Component } from '../../api/types';
import { Button } from '../../components/Button';
import { Select } from '../../components/Field';
import { Icon } from '../../components/Icon';
import { Badge, Note, Spinner, Tabs } from '../../components/Misc';
import { Checkbox } from '../../components/Switch';
import { chooseField, IMPORT_FIELDS, type ColumnTarget } from '../../domain/importCore';
import { parseUserQuantity } from '../../domain/number';
import { UNCATEGORIZED } from '../../domain/taxonomy';
import { formatDateTime, formatList, formatNumber, locale, parseDbDate, t } from '../../i18n';
import { confirm } from '../../state/dialogs';
import { components, customColumns } from '../../state/inventory';
import { categoryLabel, errorMessage, fieldLabel } from '../inventory/labels';
import { applyDraft, applying, findEarlier, lastImport, someCodes, type EarlierImport } from './apply';
import { isTooLong, isTooMany, MAX_CODE, MAX_PIECES, needsLook, pieces, totals, type Draft, type DraftRow, type Edit, type Issue, type Reason } from './draft';
import { partLookup, planImport, type RemovedPart, type Stock } from './plan';
import { Done, DoneStrip, History, UndoDialog } from './Result';
import { changeLines, closeReview, ImportReadError, importBusy, openFiles, pendingDraft, readErrors, remap, setMode, switchSheet, waitingCount } from './sources';

const ACCEPT = '.csv,.tsv,.txt,.xlsx,.xls,.ods,.pdf,.json';
/** Review lines drawn at a time; more come as the list is scrolled. Orders are far shorter. */
const REVIEW_STEP = 200;
/** Long lists beside the review (lines that gave no part, parts that go) are drawn up to here. */
const LIST_SHOWN = 100;
/** Column names in one sentence. */
const COLUMNS_NAMED = 8;

/** A column as the owner knows it; one without a header has its place as a name. */
function columnLabel(name: string): string {
  const n = /^Column (\d+)$/.exec(name);
  return n ? t('import.mapping.column', { n: n[1]! }) : name;
}

/** Names in a sentence, each in quotation marks. */
const quoted = (names: string[]) => formatList(names.map((n) => t('import.quoted', { name: n })));
const quotedColumns = (names: string[]) => someCodes(names.map((n) => t('import.quoted', { name: columnLabel(n) })), COLUMNS_NAMED);

function reasonText(r: Reason): string {
  switch (r.code) {
    case 'read-from': return t('import.reason.readFrom', { column: columnLabel(r.column) });
    case 'count-edited': return t('import.reason.countEdited');
    case 'pack-rule': return t('import.reason.packRule', { size: r.size });
    case 'pack-extension': return t('import.reason.packExtension', { size: r.size });
    case 'pack-edited': return t('import.reason.packEdited', { size: r.size });
    case 'per-piece': return t('import.reason.perPiece');
    case 'note': return r.text;
  }
}

function issueText(i: Issue): string {
  switch (i.code) {
    case 'assumed-count': return t('import.issue.noQuantity');
    case 'empty-count': return t('import.issue.emptyCount');
    case 'no-quantity': return t('import.issue.noQuantityRaw', { raw: i.raw });
    case 'not-whole': return t('import.issue.notWhole', { raw: i.raw });
    case 'no-code': return t('import.issue.noCode');
    case 'name-as-code': return t('import.issue.nameAsCode');
    case 'code-from-name': return t('import.issue.codeFromName');
    case 'code-from-field': return t('import.issue.codeFromField', { field: fieldLabel(i.field) });
    case 'shop-code': return t('import.issue.shopCode', { code: i.code_ });
    case 'filled-library': return i.source === 'library' ? t('import.issue.filledLibrary') : t('import.issue.filledRules');
    case 'duplicate': return t('import.issue.duplicate', { count: i.count });
    case 'on-sheets': return t('import.issue.onSheets', { sheets: quoted(i.sheets) });
    case 'other-count': return t('import.issue.otherCount', { sheet: i.sheet, count: i.count });
    case 'no-number': return t('import.issue.noNumber', { field: fieldLabel(i.field), raw: i.raw });
    case 'unsure': return t('import.issue.unsure');
  }
}

/** Everything there is to say about a line, first what keeps it out of the import. */
function remarks(r: DraftRow): string[] {
  return [
    ...(isTooLong(r) ? [t('import.issue.codeTooLong', { max: MAX_CODE })] : []),
    ...(isTooMany(r) ? [t('import.issue.tooMany', { max: MAX_PIECES })] : []),
    ...r.issues.map(issueText),
  ];
}

/** "10 units x 10-piece pack = 100 pieces", and where each number came from. */
export function whyText(r: DraftRow): string {
  const p = pieces(r);
  const head = p === null ? t('import.why.unknown') : r.pack > 1 ? t('import.why.pack', { count: r.units ?? 0, pack: r.pack, pieces: p }) : t('import.why.plain', { count: p });
  return [head, ...r.why.map(reasonText)].join('\n');
}

/** Files that could not be read, each with the reason. */
function ReadErrors() {
  return (
    <>
      {readErrors.value.map(({ name, error }, i) => (
        <Note key={i} tone="warn" icon="alert" title={name}>{error instanceof ImportReadError ? t(error.key, error.params) : errorMessage(error)}</Note>
      ))}
    </>
  );
}

function SourcePicker() {
  const input = useRef<HTMLInputElement>(null);
  const [drag, setDrag] = useState(false);
  const open = (files: FileList | null | undefined) => {
    if (files?.length) void openFiles([...files]);
  };
  return (
    <div class="import-start">
      <div
        class={drag ? 'dropzone is-over' : 'dropzone'}
        onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDrag(false);
          open(e.dataTransfer?.files);
        }}
      >
        <Icon name="import" size={32} />
        <h2>{t('import.dropTitle')}</h2>
        <p class="muted">{t('import.dropBody')}</p>
        <Button variant="primary" icon="folder" onClick={() => input.current?.click()} disabled={!!importBusy.value}>{t('import.choose')}</Button>
        <input ref={input} type="file" multiple accept={ACCEPT} class="sr-only" tabIndex={-1} aria-hidden="true"
          onChange={(e) => { const el = e.currentTarget as HTMLInputElement; open(el.files); el.value = ''; }} />
        {importBusy.value ? <p class="muted"><Spinner label={t('common.loading')} /> {t('import.reading', { name: importBusy.value })}</p> : null}
        <ReadErrors />
      </div>
      <div class="source-grid">
        <div class="source-card">
          <Icon name="globe" size={22} />
          <h3>{t('import.sources.extension.title')}</h3>
          <p class="muted">{t('import.sources.extension.body')}</p>
        </div>
        <div class="source-card">
          <Icon name="filePdf" size={22} />
          <h3>{t('import.sources.pdf.title')}</h3>
          <p class="muted">{t('import.sources.pdf.body')}</p>
        </div>
        <div class="source-card">
          <Icon name="file" size={22} />
          <h3>{t('import.sources.table.title')}</h3>
          <p class="muted">{t('import.sources.table.body')}</p>
        </div>
      </div>
    </div>
  );
}

/** The sheets of a workbook, each with a switch: a hidden one or a second list is read only if the owner says so. (added) */
function Sheets({ draft }: { draft: Draft }) {
  if (!draft.table) return null;
  const { tables, repeats } = draft.table;
  return (
    <>
      {tables.length > 1 ? (
        <fieldset class="review-sheets">
          <legend>{t('import.sheets.title')}</legend>
          <p class="muted">{t('import.sheets.body')}</p>
          {tables.map((s, i) => (
            <div class="review-sheet" key={i}>
              <Checkbox label={s.name} checked={s.on} onChange={(on) => void switchSheet(i, on)} />
              <span class="muted small">{t('import.review.lineCount', { count: s.rows.length })}{s.hidden ? ` · ${t('import.sheets.hidden')}` : ''}</span>
            </div>
          ))}
        </fieldset>
      ) : null}
      {repeats.length ? <Note icon="info">{t('import.sheets.repeats', { sheet: tables[0]!.name, others: quoted(repeats) })}</Note> : null}
    </>
  );
}

/** Which column gave the count when several could, and the columns that nothing was read from. */
function ColumnNotes({ draft }: { draft: Draft }) {
  if (!draft.table) return null;
  const { map, counts, unread } = draft.table;
  if (!Object.values(map).some((f) => f)) return <Note tone="warn" icon="alert">{t('import.mapping.unknown')}</Note>;
  const taken = counts.find((c) => map[c] === 'quantity');
  const others = counts.filter((c) => c !== taken);
  return (
    <>
      {taken && others.length ? <p class="muted">{t('import.mapping.counts', { column: columnLabel(taken), others: quotedColumns(others) })}</p> : null}
      {unread.length ? <p class="muted">{t('import.mapping.unread', { columns: quotedColumns(unread) })}</p> : null}
    </>
  );
}

function ColumnMapper({ draft }: { draft: Draft }) {
  if (!draft.table) return null;
  const { map, columns, tables } = draft.table;
  const raw = tables.flatMap((s) => (s.on ? s.rows : []));
  const sample = (c: string) => raw.find((r) => (r[c] ?? '').trim())?.[c] ?? '';
  return (
    <details class="details mapper" open={!Object.values(map).includes('quantity') || !Object.values(map).includes('part_code')}>
      <summary>{t('import.mapping.title', { count: columns.length })}</summary>
      <p class="muted">{t('import.mapping.body')}</p>
      <div class="mapper-grid">
        {columns.map((c) => (
          <div class="mapper-row" key={c}>
            <div class="mapper-source">
              <strong class="truncate" title={columnLabel(c)}>{columnLabel(c)}</strong>
              <span class="muted truncate mono small" title={sample(c)}>{sample(c) || '-'}</span>
            </div>
            <Select label={t('import.mapping.fieldFor', { column: columnLabel(c) })} hideLabel value={map[c] ?? ''}
              onValue={(v) => void remap(chooseField(raw, map, c, (v || null) as ColumnTarget | null))}
              options={[{ value: '', label: t('import.mapping.ignore') }, ...IMPORT_FIELDS.map((f) => ({ value: f, label: fieldLabel(f) })), ...customColumns.value.map((f) => ({ value: f.col_key, label: f.col_label }))]} />
          </div>
        ))}
      </div>
    </details>
  );
}

/** The lines of the source that gave no part, with their text: the owner sees whether a part is among them. */
function SkippedLines({ draft }: { draft: Draft }) {
  const count = draft.skipped.length + (draft.skippedCount ?? 0);
  if (!count) return null;
  const title = t('import.review.skipped', { count });
  if (!draft.skipped.length) return <p class="muted">{title}</p>;
  const more = count - Math.min(draft.skipped.length, LIST_SHOWN);
  return (
    <details class="details">
      <summary>{title}</summary>
      <ul class="review-list">
        {draft.skipped.slice(0, LIST_SHOWN).map((line, i) => <li key={i}>{line}</li>)}
        {more ? <li class="muted">{t('import.review.skippedMore', { count: more })}</li> : null}
      </ul>
    </details>
  );
}

/** The category that the part has after the import: its own, unless the list says another one. */
function shownCategory(r: DraftRow, part: Component | null, adding: boolean): string {
  const own = part?.category ?? '';
  return (own && own !== UNCATEGORIZED && (adding || !r.category || r.suggested.includes('category')) ? own : r.category) || UNCATEGORIZED;
}

function ReviewRow({ r, stock, idle, category }: { r: DraftRow; stock: Stock | undefined; idle: boolean; category: string }) {
  const [unitsText, setUnitsText] = useState(r.units === null ? '' : String(r.units));
  const [packText, setPackText] = useState(String(r.pack));
  useEffect(() => setUnitsText(r.units === null ? '' : String(r.units)), [r.units]);
  useEffect(() => setPackText(String(r.pack)), [r.pack]);
  const look = needsLook(r);
  const p = pieces(r);
  const said = idle ? [t('import.issue.addsNothing'), ...remarks(r)] : remarks(r);
  const change = (edit: Edit) => void changeLines([r.key], edit);
  const commitUnits = () => {
    const was = r.units === null ? '' : String(r.units);
    if (unitsText.trim() === was) return;
    const n = parseUserQuantity(unitsText, locale.value);
    if (n === null || n < 0) setUnitsText(was);
    else change({ units: n });
  };
  const commitPack = () => {
    const n = parseUserQuantity(packText, locale.value);
    if (n === null || n < 1 || n > 10000) {
      setPackText(String(r.pack));
      return;
    }
    if (n !== r.pack) change({ pack: n });
  };
  const counts = stock ? { now: formatNumber(stock.now ?? 0), after: formatNumber(stock.after) } : null;
  return (
    <tr class={[!r.include && 'is-excluded', look && r.include && 'needs-look'].filter(Boolean).join(' ')}>
      <td class="col-check"><Checkbox label={t('import.review.include', { name: r.part_code || r.name })} hideLabel checked={r.include} onChange={(on) => change({ include: on })} /></td>
      <td class="col-flag">
        {look ? (
          <span class="row-flag tone-warn" title={said.join('\n')}><Icon name="alert" size={15} /><span class="sr-only">{t('import.review.check')}</span></span>
        ) : (
          <span class="row-flag tone-ok" title={said.join('\n') || t('import.review.ok')}><Icon name="checkCircle" size={15} /><span class="sr-only">{t('import.review.ok')}</span></span>
        )}
      </td>
      <td class="col-code">
        <input class="bg-input cell-input mono" value={r.part_code} aria-label={t('import.review.codeFor', { name: r.name || r.part_code })} spellcheck={false}
          onChange={(e) => change({ part_code: (e.currentTarget as HTMLInputElement).value.trim() })} />
      </td>
      <td class="col-name">
        <div class="review-name">
          <span class="truncate" title={r.name}>{r.name || r.description}</span>
          {counts ? <span class="review-after num small">{t(stock!.now === null ? 'import.review.newAfter' : 'import.review.nowAfter', counts)}</span> : null}
          {said.length ? <span class="review-issues muted small">{said.join(' · ')}</span> : null}
        </div>
      </td>
      <td class="is-end col-units">
        <input class="bg-input cell-input num" inputMode="numeric" value={unitsText} aria-label={t('import.review.unitsFor', { name: r.part_code || r.name })}
          onInput={(e) => setUnitsText((e.currentTarget as HTMLInputElement).value)} onBlur={commitUnits} onKeyDown={(e) => { if (e.key === 'Enter') commitUnits(); }}
          aria-invalid={r.units === null ? true : undefined} />
      </td>
      <td class="is-end col-pack">
        <input class="bg-input cell-input num narrow" inputMode="numeric" value={packText} aria-label={t('import.review.packFor', { name: r.part_code || r.name })}
          onInput={(e) => setPackText((e.currentTarget as HTMLInputElement).value)} onBlur={commitPack} onKeyDown={(e) => { if (e.key === 'Enter') commitPack(); }} />
      </td>
      <td class="is-end num col-pieces">
        <span class="why" title={whyText(r)} tabIndex={0} aria-label={whyText(r)}>{p === null ? '?' : formatNumber(p)}</span>
      </td>
      <td class="muted truncate col-cat">{categoryLabel(category)}</td>
      <td class="is-end num muted col-stock">{!counts ? '-' : stock!.now === null ? <Badge tone="info">{t('import.review.new')}</Badge> : counts.now}</td>
      <td class="is-end num col-after">{counts?.after ?? '-'}</td>
    </tr>
  );
}

/** The parts that "Replace everything" takes out of the inventory, before the button is pressed. (added) */
function RemovedParts({ removed }: { removed: RemovedPart[] }) {
  if (!removed.length) return null;
  return (
    <section class="review-removed">
      <h3>{t('import.removed.title', { count: removed.length })}</h3>
      <ul class="review-list">
        {removed.slice(0, LIST_SHOWN).map((r) => (
          <li key={r.part_code}><span class="mono">{r.part_code}</span> <span class="muted">{t('status.pieces', { count: r.quantity })} · {t(`import.removed.${r.because}`)}</span></li>
        ))}
        {removed.length > LIST_SHOWN ? <li class="muted">{t('import.removed.more', { count: removed.length - LIST_SHOWN })}</li> : null}
      </ul>
    </section>
  );
}

/** Says when the same parts came in with the same counts before; the owner may have ordered them twice. (added) */
function Earlier({ draft }: { draft: Draft }) {
  const [found, setFound] = useState<EarlierImport | null>(null);
  useEffect(() => {
    let current = true;
    findEarlier(draft).then((e) => { if (current) setFound(e); }, () => {});
    return () => { current = false; };
  }, [draft.table?.map, draft.table?.tables]);
  if (!found) return null;
  const { batch, same, of } = found;
  return <Note icon="info">{t('import.review.earlier', { count: same, of, when: formatDateTime(parseDbDate(batch.created_at)), source: batch.source_label })}</Note>;
}

async function cancelReview(draft: Draft): Promise<void> {
  const changed = Object.keys(draft.edits).length;
  if (changed && !(await confirm({ title: t('import.discardTitle'), body: t('import.discardBody', { count: changed }), confirmLabel: t('import.discardConfirm'), cancelLabel: t('import.discardKeep'), danger: true }))) return;
  closeReview();
}

function Review({ draft }: { draft: Draft }) {
  const { rows, mode } = draft;
  const [filter, setFilter] = useState<'all' | 'check'>('all');
  const parts = components.value;
  const plan = useMemo(() => planImport(rows, mode, parts), [rows, mode, parts]);
  const partOf = useMemo(() => partLookup(parts), [parts]);
  const sum = totals(rows, plan);
  const writing = applying.value;
  const toCheck = rows.filter((r) => needsLook(r) || r.units === null);
  const shown = filter === 'check' ? toCheck : rows;
  const ticked = shown.filter((r) => r.include).length;
  // A long file (an old inventory sheet) is drawn in steps, so the review opens at once.
  const [limit, setLimit] = useState(REVIEW_STEP);
  useEffect(() => setLimit(REVIEW_STEP), [filter]);
  const visible = shown.length > limit ? shown.slice(0, limit) : shown;
  const moreRef = useRef<HTMLTableRowElement>(null);
  const hasMore = visible.length < shown.length;
  useEffect(() => {
    const el = moreRef.current;
    if (!el) return;
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) setLimit((n) => n + REVIEW_STEP);
    }, { root: el.closest('.review-table-wrap'), rootMargin: '600px 0px' });
    io.observe(el);
    return () => io.disconnect();
  }, [hasMore, limit]);

  return (
    <div class="review" inert={!!writing} aria-busy={!!writing}>
      <header class="review-head">
        <div>
          <h2>{t('import.review.title', { source: draft.label })}</h2>
          <p class="muted num">
            {t('import.review.lineCount', { count: sum.lines })} · {t('import.review.pieceCount', { count: sum.pieces })}
            {sum.check ? <> · <span class="tone-warn">{t('import.review.toCheck', { count: sum.check })}</span></> : null}
            {sum.unreadable ? <> · <span class="tone-warn">{t('import.review.unreadable', { count: sum.unreadable })}</span></> : null}
            {sum.excluded ? <> · {t('import.review.excluded', { count: sum.excluded })}</> : null}
          </p>
        </div>
        <span class="grow" />
        <Button variant="quiet" onClick={() => void cancelReview(draft)}>{t('common.cancel')}</Button>
      </header>
      {waitingCount.value ? <p class="muted">{t('import.waiting', { count: waitingCount.value })}</p> : null}
      <ReadErrors />
      {draft.scanned ? <Note tone="warn" icon="alert">{t('import.review.scanned')}</Note> : null}
      {draft.pictures?.read.length ? <Note tone="warn" icon="alert">{t('import.review.scannedPages', { pages: formatList(draft.pictures.read.map((n) => formatNumber(n))) })}</Note> : null}
      {draft.pictures?.unread.length ? <Note tone="warn" icon="alert">{t('import.review.unreadPages', { pages: formatList(draft.pictures.unread.map((n) => formatNumber(n))) })}</Note> : null}
      <Earlier draft={draft} />
      <Sheets draft={draft} />
      <ColumnNotes draft={draft} />
      <ColumnMapper draft={draft} />
      <SkippedLines draft={draft} />
      <Tabs value={filter} onChange={setFilter} label={t('import.review.filter')} tabs={[{ value: 'all', label: t('import.review.all'), count: rows.length }, { value: 'check', label: t('import.review.checkTab'), count: toCheck.length }]} />
      <div class="review-table-wrap">
        <table class="data-table review-table">
          <thead>
            <tr>
              <th scope="col" class="col-check"><Checkbox label={t('table.selectAll')} hideLabel checked={ticked > 0 && ticked === shown.length} indeterminate={ticked > 0 && ticked < shown.length} onChange={(on) => void changeLines(shown.map((r) => r.key), { include: on })} /></th>
              <th scope="col" class="col-flag"><span class="sr-only">{t('import.review.status')}</span></th>
              <th scope="col" class="col-code">{fieldLabel('part_code')}</th>
              <th scope="col" class="col-name">{t('import.review.name')}</th>
              <th scope="col" class="is-end col-units">{t('import.review.units')}</th>
              <th scope="col" class="is-end col-pack">{t('import.review.pack')}</th>
              <th scope="col" class="is-end col-pieces">{t('import.review.pieces')}</th>
              <th scope="col" class="col-cat">{fieldLabel('category')}</th>
              <th scope="col" class="is-end col-stock">{t('import.review.stock')}</th>
              <th scope="col" class="is-end col-after">{t('import.review.after')}</th>
            </tr>
          </thead>
          <tbody>
            {visible.map((r) => <ReviewRow key={r.key} r={r} stock={plan.stock.get(r.key)} idle={plan.idle.has(r.key)} category={shownCategory(r, partOf(r.part_code), mode === 'add')} />)}
            {hasMore ? (
              <tr ref={moreRef} class="review-more">
                <td colSpan={10} class="muted small">{t('import.review.showing', { shown: visible.length, total: shown.length })}</td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
      <RemovedParts removed={plan.removed} />
      <footer class="review-foot">
        <div class="mode-choice" role="radiogroup" aria-label={t('import.mode.label')}>
          {(['add', 'sync', 'replace'] as const).map((m) => (
            <label class="choice" key={m} title={t(`import.mode.${m}.body`)}>
              <input type="radio" name="import-mode" checked={mode === m} onChange={() => setMode(m)} />
              <span class="choice-text"><strong>{t(`import.mode.${m}.title`)}</strong></span>
            </label>
          ))}
        </div>
        <div class="review-apply">
          {writing ? <span class="muted"><Spinner label={t('import.writing', { count: writing })} /> {t('import.writing', { count: writing })}</span> : null}
          <Button variant="primary" icon="check" onClick={() => void applyDraft()} disabled={!!writing || !sum.lines}>
            {t('import.apply', { count: sum.lines })}
          </Button>
        </div>
        <p class="review-mode muted small">{t(`import.mode.${mode}.body`)} {t('import.backupNote')}</p>
      </footer>
    </div>
  );
}

export function ImportView() {
  const draft = pendingDraft.value;
  const done = lastImport.value;
  return (
    <div class="view import-view">
      <header class="toolbar">
        <h1 class="view-title">{t('nav.import')}</h1>
      </header>
      <div class="view-body">
        {draft ? (
          <>
            {done ? <DoneStrip done={done} /> : null}
            <Review key={draft.id} draft={draft} />
          </>
        ) : done ? <Done done={done} /> : (
          <>
            <SourcePicker />
            <History />
          </>
        )}
      </div>
      <UndoDialog />
    </div>
  );
}
