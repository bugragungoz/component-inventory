/**
 * Bulk auto-categorize: lists suggestions with where each one comes from and how sure it is; the
 * owner ticks what to apply. "Apply" takes only the open list, so nothing changes that was not on
 * screen. A backup is taken before anything changes and Undo restores it.
 */
import { useEffect, useMemo, useState } from 'preact/hooks';
import { api } from '../../api/commands';
import type { ComponentPatch, LibraryPart } from '../../api/types';
import { Button } from '../../components/Button';
import { Dialog } from '../../components/Dialog';
import { Badge, EmptyState, Note, Spinner, Tabs } from '../../components/Misc';
import { Select } from '../../components/Field';
import { allSuggestions, type BulkPart, type Suggestion } from '../../domain/bulk';
import { UNCATEGORIZED } from '../../domain/taxonomy';
import { t } from '../../i18n';
import { categoryOf, components, loadInventory, selection } from '../../state/inventory';
import { toast } from '../../state/toasts';
import { bulkOpen } from '../../state/ui';
import { bulkDone } from '../inventory/actions';
import { categoryLabel, errorMessage, fieldLabel, storedCategory, subcategoryLabel } from '../inventory/labels';

type Scope = 'all' | 'uncategorized' | 'selected';
type Kind = Suggestion['kind'];

function keyOf(s: Suggestion): string {
  return s.kind === 'merge' ? `merge:${s.members[0]!.id}` : `${s.kind}:${s.part.id}`;
}

/** Everything the owner has to see before two parts become one: how many, and in which drawer. */
function memberDetails(m: BulkPart): string {
  return [t('status.pieces', { count: m.quantity }), m.package, m.location].filter(Boolean).join(', ');
}

function filledValue(key: string, value: string): string {
  if (key === 'category') return categoryLabel(value);
  if (key === 'subcategory') return subcategoryLabel(value);
  return key === 'datasheet_url' ? value.replace(/^https?:\/\/(www\.)?/, '').split('/')[0]! : value;
}

function Describe({ s }: { s: Suggestion }) {
  if (s.kind === 'merge') {
    return (
      <span>
        {s.members.map((m, i) => (
          <span key={m.id}>{i ? ' + ' : ''}<strong class="mono">{m.part_code}</strong> <span class="muted num">({memberDetails(m)})</span></span>
        ))}{' '}
        → <strong class="mono">{s.canonical}</strong> <span class="muted num">{t('bulk.mergeTotal', { count: s.total })}</span>
      </span>
    );
  }
  const from = categoryLabel(s.part.category || UNCATEGORIZED);
  if (s.kind === 'normalize') return <span><strong class="mono">{s.part.part_code}</strong> {from} → {categoryLabel(s.category)}</span>;
  if (s.kind === 'categorize') {
    return (
      <span>
        <strong class="mono">{s.part.part_code}</strong> {from} → {categoryLabel(s.category)}{s.subcategory ? ` / ${subcategoryLabel(s.subcategory)}` : ''}
        {s.misfiled ? <> <Badge tone="warn">{t('bulk.misfiled')}</Badge></> : null}
      </span>
    );
  }
  return (
    <span>
      <strong class="mono">{s.part.part_code}</strong>{' '}
      <span class="muted">{Object.entries(s.patch).map(([k, v]) => `${fieldLabel(k)}: ${filledValue(k, v)}`).join(' · ')}</span>
    </span>
  );
}

export function BulkDialog() {
  const [scope, setScope] = useState<Scope>(selection.value.size ? 'selected' : 'all');
  const [tab, setTab] = useState<Kind>('categorize');
  const [busy, setBusy] = useState(false);
  const parts = useMemo(() => {
    const all = components.value;
    if (scope === 'selected') return all.filter((c) => selection.value.has(c.id));
    if (scope === 'uncategorized') return all.filter((c) => categoryOf(c) === UNCATEGORIZED);
    return all;
  }, [scope, components.value]);
  // What the bundled library says to every code; null while it is asked, so that no list changes under the owner's hand.
  const [library, setLibrary] = useState<{ parts: BulkPart[]; answers: Array<LibraryPart | null>; failed: boolean } | null>(null);
  useEffect(() => {
    let gone = false;
    const done = (answers: Array<LibraryPart | null>, failed: boolean) => { if (!gone) setLibrary({ parts, answers, failed }); };
    api.lookupLibrary(parts.map((p) => p.part_code)).then((answers) => done(answers, false), () => done([], true));
    return () => { gone = true; };
  }, [parts]);
  const ready = library?.parts === parts;
  const suggestions = useMemo(() => (ready ? allSuggestions(parts, library.answers, storedCategory) : []), [parts, library]);
  const [chosen, setChosen] = useState<Set<string> | null>(null);
  // Two parts that become one, and a part that leaves its category, are always the owner's own tick.
  const picked = chosen ?? new Set(suggestions.filter((s) => s.confidence === 'high' && s.kind !== 'merge' && !(s.kind === 'categorize' && s.misfiled)).map(keyOf));
  const byKind = (k: Kind) => suggestions.filter((s) => s.kind === k);
  const shown = byKind(tab);
  const list = shown.filter((s) => picked.has(keyOf(s)));
  const close = () => { bulkOpen.value = false; };
  const toggle = (k: string, on: boolean) => {
    const s = new Set(picked);
    if (on) s.add(k);
    else s.delete(k);
    setChosen(s);
  };

  const apply = async () => {
    if (!list.length) return;
    setBusy(true);
    try {
      const merges = list.flatMap((s) => {
        if (s.kind !== 'merge') return [];
        const [keep, ...rest] = s.members;
        return [{ keep_id: keep!.id, merge_ids: rest.map((m) => m.id), part_code: s.canonical }];
      });
      const merged = new Set(list.flatMap((s) => (s.kind === 'merge' ? s.members.map((m) => m.id) : [])));
      const patches = new Map<number, ComponentPatch>();
      for (const s of list) {
        if (s.kind === 'merge' || merged.has(s.part.id)) continue;
        const p = patches.get(s.part.id) ?? { id: s.part.id };
        if (s.kind === 'normalize') p.category = s.category;
        if (s.kind === 'categorize') {
          p.category = s.category;
          if (s.subcategory) p.subcategory = s.subcategory;
        }
        if (s.kind === 'enrich') Object.assign(p, s.patch);
        patches.set(s.part.id, p);
      }
      const done = await api.applyBulk({ patches: [...patches.values()], merges, reason: 'auto-categorize' });
      await loadInventory();
      close();
      bulkDone(t('bulk.applied', { count: done.count }), done);
    } catch (e) {
      toast(errorMessage(e), { tone: 'warn' });
      await loadInventory().catch(() => {});
    } finally {
      setBusy(false);
    }
  };

  const kinds: Kind[] = ['categorize', 'normalize', 'enrich', 'merge'];
  return (
    <Dialog
      title={t('bulk.title')}
      onClose={close}
      busy={busy}
      size="wide"
      actions={
        <>
          <span class="muted num">{t('bulk.selected', { count: list.length })}</span>
          <span class="grow" />
          <Button onClick={close} disabled={busy}>{t('common.cancel')}</Button>
          <Button variant="primary" onClick={() => void apply()} disabled={busy || !list.length}>{t('bulk.apply', { count: list.length })}</Button>
        </>
      }
    >
      <div class="bulk-head">
        <Select label={t('bulk.scope')} value={scope} onValue={(v) => { setScope(v as Scope); setChosen(null); }}
          options={[
            { value: 'all', label: t('bulk.scopeAll', { count: components.value.length }) },
            { value: 'uncategorized', label: t('bulk.scopeUncategorized') },
            ...(selection.value.size ? [{ value: 'selected', label: t('bulk.scopeSelected', { count: selection.value.size }) }] : []),
          ]} />
        <p class="muted">{t('bulk.body')}</p>
      </div>
      {ready && library.failed ? <Note tone="warn">{t('bulk.libraryFailed')}</Note> : null}
      <Tabs value={tab} onChange={setTab} label={t('bulk.kinds')} tabs={kinds.map((k) => ({ value: k, label: t(`bulk.kind.${k}`), count: byKind(k).length }))} />
      {!ready ? <Spinner label={t('bulk.asking')} /> : shown.length ? (
        <>
          {tab === 'merge' ? <p class="muted">{t('bulk.mergeHint')}</p> : null}
          <div class="inline-actions">
            <Button size="sm" variant="quiet" onClick={() => setChosen(new Set([...picked, ...shown.map(keyOf)]))}>{t('bulk.selectAll')}</Button>
            <Button size="sm" variant="quiet" onClick={() => setChosen(new Set([...picked].filter((k) => !shown.some((s) => keyOf(s) === k))))}>{t('bulk.selectNone')}</Button>
          </div>
          <ul class="bulk-list">
            {shown.map((s) => {
              const k = keyOf(s);
              return (
                <li key={k}>
                  <label class="checkbox bulk-row">
                    <input type="checkbox" checked={picked.has(k)} onChange={(e) => toggle(k, (e.currentTarget as HTMLInputElement).checked)} />
                    <Describe s={s} />
                    <span class="grow" />
                    {s.kind === 'categorize' ? <span class="muted bulk-source">{t(`bulk.source.${s.source}`)}</span> : null}
                    <Badge tone={s.confidence === 'high' ? 'ok' : 'muted'}>{t(`bulk.confidence.${s.confidence}`)}</Badge>
                  </label>
                </li>
              );
            })}
          </ul>
        </>
      ) : (
        <EmptyState icon="checkCircle" title={t('bulk.noneTitle')}>{t('bulk.noneBody', { count: parts.length })}</EmptyState>
      )}
    </Dialog>
  );
}
