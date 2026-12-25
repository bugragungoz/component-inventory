/**
 * The inventory: toolbar (search, filters, columns, export, import, add), the selection bar, the
 * table and the detail panel beside it.
 */
import { batch } from '@preact/signals';
import { useRef } from 'preact/hooks';
import { Button } from '../../components/Button';
import { Chip } from '../../components/Chip';
import { tableRow, useFocusBack } from '../../components/focus';
import { Icon } from '../../components/Icon';
import { IconButton } from '../../components/IconButton';
import { Menu } from '../../components/Menu';
import { DidYouMean, EmptyState, Kbd } from '../../components/Misc';
import { t } from '../../i18n';
import {
  clearFilters, components, filterCategory, filterLocation, filterSubcategory, filtered, foundWithoutFilters, lowStockOnly, search, selectedElsewhere, selection, stats, suggestions,
} from '../../state/inventory';
import { saveSettings, settings } from '../../state/settings';
import { toast } from '../../state/toasts';
import { assignTo, bulkOpen, columnsOpen, detailId, editing, exportOpen, labelsFor, placeTarget, view } from '../../state/ui';
import { askDelete } from './actions';
import { DetailPanel } from './DetailPanel';
import { categoryLabel, codesOf, errorMessage, subcategoryLabel } from './labels';
import { Table } from './Table';

const focusSearch = () => document.getElementById('inventory-search')?.focus();

/** Nothing in the table: a word that is not in the inventory, or a filter that hides what is. */
function NoMatch() {
  const unknown = !!search.value.trim() && !foundWithoutFilters.value;
  return (
    <EmptyState icon="search" title={t('inventory.noMatchTitle')} actions={
      <>
        <DidYouMean words={suggestions.value} onPick={(word) => { search.value = word; focusSearch(); }} />
        <Button onClick={() => { clearFilters(); focusSearch(); }}>{t('inventory.clearFilters')}</Button>
      </>
    }>
      {unknown ? t('inventory.noMatchSearch', { query: search.value }) : t('inventory.noMatchFilter')}
    </EmptyState>
  );
}

function SearchBox() {
  return (
    <label class="search-box">
      <Icon name="search" size={16} />
      <span class="sr-only">{t('inventory.search')}</span>
      <input
        id="inventory-search"
        type="search"
        placeholder={t('inventory.searchPlaceholder')}
        value={search.value}
        autoComplete="off"
        spellcheck={false}
        onInput={(e) => { search.value = (e.currentTarget as HTMLInputElement).value; }}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && search.value) {
            e.stopPropagation();
            search.value = '';
          } else if (e.key === 'ArrowDown') {
            e.preventDefault();
            tableRow()?.focus();
          }
        }}
      />
      {search.value ? (
        <IconButton size="sm" class="search-clear" icon="close" label={t('inventory.clearSearch')} onClick={() => { search.value = ''; focusSearch(); }} />
      ) : (
        <span class="search-hint" aria-hidden="true"><Kbd>Ctrl</Kbd><Kbd>F</Kbd></span>
      )}
    </label>
  );
}

function ActiveFilters() {
  const cat = filterCategory.value;
  const sub = filterSubcategory.value;
  const loc = filterLocation.value;
  if (!cat && !loc) return null;
  return (
    <div class="active-filters">
      {cat ? (
        <Chip selected onClick={() => batch(() => { filterCategory.value = null; filterSubcategory.value = null; })} title={t('inventory.removeFilter')}>
          <span>{sub ? `${categoryLabel(cat)} / ${subcategoryLabel(sub)}` : categoryLabel(cat)}</span>
          <Icon name="close" size={14} />
        </Chip>
      ) : null}
      {loc ? (
        <Chip selected onClick={() => { filterLocation.value = null; }} title={t('inventory.removeFilter')}>
          <Icon name="storage" size={14} />
          <span>{loc}</span>
          <Icon name="close" size={14} />
        </Chip>
      ) : null}
    </div>
  );
}

function SelectionBar() {
  const box = useRef<HTMLDivElement>(null);
  useFocusBack(box);
  const ids = selection.value;
  if (!ids.size) return null;
  const chosen = components.value.filter((c) => ids.has(c.id));
  const hidden = selectedElsewhere.value;
  return (
    <div class="selection-bar" role="region" aria-label={t('selection.label')} ref={box}>
      <strong class="num">{t('selection.count', { count: chosen.length })}</strong>
      {hidden.length ? <span class="selection-hidden" title={codesOf(hidden, 20)}>{t('selection.hidden', { count: hidden.length })}</span> : null}
      <Button size="sm" variant="quiet" icon="projects" onClick={() => { assignTo.value = chosen; }}>{t('selection.assign')}</Button>
      <Button size="sm" variant="quiet" icon="label" onClick={() => { labelsFor.value = chosen; }}>{t('selection.labels')}</Button>
      <Button size="sm" variant="quiet" icon="storage" onClick={() => { placeTarget.value = { kind: 'move', parts: chosen }; }}>{t('selection.moveToPlace')}</Button>
      <Button size="sm" variant="quiet" icon="groups" onClick={() => { bulkOpen.value = true; }}>{t('selection.autoCategorize')}</Button>
      <Button size="sm" variant="danger" icon="trash" onClick={() => void askDelete(chosen)}>{t('selection.delete')}</Button>
      <span class="grow" />
      <Button size="sm" variant="quiet" icon="close" onClick={() => { selection.value = new Set(); }}>{t('selection.clear')}</Button>
    </div>
  );
}

/** What helps on the first day, on the empty inventory only; closed once, it does not come back. */
function Tips() {
  return (
    <section class="tips" aria-labelledby="tips-title">
      <h3 id="tips-title">{t('tips.title')}</h3>
      <ul>{['tips.commands', 'tips.import', 'tips.undo'].map((k) => <li key={k}>{t(k)}</li>)}</ul>
      <Button size="sm" onClick={() => void saveSettings({ tips_seen: true }).catch((e: unknown) => toast(errorMessage(e), { tone: 'warn' }))}>{t('tips.done')}</Button>
    </section>
  );
}

export function InventoryView() {
  const total = components.value.length;
  const shown = filtered.value.length;
  const s = stats.value;
  const filteredOut = shown !== total;
  return (
    <div class="view inventory-view">
      <header class="toolbar">
        <h1 class="sr-only">{t('nav.inventory')}</h1>
        <SearchBox />
        <Chip selected={lowStockOnly.value} onClick={() => { lowStockOnly.value = !lowStockOnly.value; }} disabled={!s.low && !lowStockOnly.value}>
          {lowStockOnly.value ? <Icon name="check" size={14} /> : <Icon name="alert" size={14} />}
          <span>{t('inventory.lowStock', { count: s.low })}</span>
        </Chip>
        <ActiveFilters />
        <span class="grow" />
        {filteredOut ? <span class="toolbar-count muted num" aria-live="polite">{t('inventory.showing', { shown, count: total })}</span> : null}
        <IconButton icon="columns" label={t('inventory.columns')} onClick={() => { columnsOpen.value = true; }} />
        <Menu
          label={t('inventory.more')}
          trigger={(p) => <IconButton icon="more" label={t('inventory.more')} {...p} />}
          items={[
            { label: t('inventory.labelsAll'), icon: 'label', onSelect: () => { labelsFor.value = filtered.value; }, disabled: !shown },
            { label: t('inventory.autoCategorize'), icon: 'groups', onSelect: () => { bulkOpen.value = true; }, disabled: !total },
            'separator',
            { label: t('inventory.export'), icon: 'export', onSelect: () => { exportOpen.value = true; }, disabled: !total },
          ]}
        />
        <Button icon="import" onClick={() => { view.value = 'import'; }}>{t('inventory.import')}</Button>
        <Button variant="primary" icon="plus" onClick={() => { editing.value = 'new'; }}>{t('inventory.add')}</Button>
      </header>
      <SelectionBar />
      <div class={detailId.value !== null ? 'inventory-body has-panel' : 'inventory-body'}>
        {total === 0 ? (
          <div class="inventory-empty">
            <EmptyState
              icon="inventory"
              title={t('inventory.emptyTitle')}
              actions={
                <>
                  <Button variant="primary" icon="plus" onClick={() => { editing.value = 'new'; }}>{t('inventory.add')}</Button>
                  <Button icon="import" onClick={() => { view.value = 'import'; }}>{t('inventory.import')}</Button>
                </>
              }
            >
              {t('inventory.emptyBody')}
            </EmptyState>
            {settings.value?.tips_seen === false ? <Tips /> : null}
          </div>
        ) : shown === 0 ? (
          <NoMatch />
        ) : (
          <Table />
        )}
        {detailId.value !== null ? <DetailPanel key={detailId.value} id={detailId.value} /> : null}
      </div>
    </div>
  );
}
