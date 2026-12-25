import { batch, useSignal, useSignalEffect } from '@preact/signals';
import { Icon } from '../../components/Icon';
import { IconButton } from '../../components/IconButton';
import { DidYouMean } from '../../components/Misc';
import { categoryIcon, subcategoryIcon } from '../../domain/taxonomy';
import { fold, rankCandidates } from '../../domain/search';
import { formatNumber, t } from '../../i18n';
import {
  categoryTree, filterCategory, filterLocation, filterSubcategory, showStoragePlace, stats, storagePlaces,
} from '../../state/inventory';
import { placeTarget, renameTarget, view } from '../../state/ui';
import { categoryLabel, subcategoryLabel } from '../inventory/labels';

function selectCategory(cat: string | null, sub: string | null = null) {
  batch(() => {
    filterCategory.value = cat;
    filterSubcategory.value = sub;
    filterLocation.value = null;
    view.value = 'inventory';
  });
}

export function Sidebar() {
  const query = useSignal('');
  const open = useSignal<Set<string>>(new Set());
  /** Groups that were closed while a search held them open. */
  const shut = useSignal<Set<string>>(new Set());
  const q = fold(query.value.trim());
  const tree = categoryTree.value.filter((n) => !q || fold(n.name).includes(q) || fold(categoryLabel(n.name)).includes(q) || n.subs.some((s) => fold(s.name).includes(q) || fold(subcategoryLabel(s.name)).includes(q)));
  const toggle = (name: string) => {
    const set = q ? shut : open;
    const s = new Set(set.value);
    if (s.has(name)) s.delete(name);
    else s.add(name);
    set.value = s;
  };
  // Choosing a category opens it; after that the arrow decides.
  useSignalEffect(() => {
    const chosen = filterCategory.value;
    if (chosen !== null && !open.peek().has(chosen)) open.value = new Set(open.peek()).add(chosen);
  });
  const search = (text: string) => batch(() => { query.value = text; shut.value = new Set(); });
  return (
    <aside class="sidebar" aria-label={t('sidebar.label')}>
      <div class="sidebar-section sidebar-scroll">
        <div class="sidebar-head">
          <h2 class="sidebar-title">{t('sidebar.categories')}</h2>
        </div>
        <label class="sidebar-search">
          <Icon name="search" size={16} />
          <span class="sr-only">{t('sidebar.filterCategories')}</span>
          <input id="category-search" type="search" placeholder={t('sidebar.filterCategories')} value={query.value} onInput={(e) => { search((e.currentTarget as HTMLInputElement).value); }} />
        </label>
        <ul class="tree" aria-label={t('sidebar.categories')}>
          <li>
            <button type="button" class="tree-row" aria-current={filterCategory.value === null && filterLocation.value === null ? 'true' : undefined} onClick={() => selectCategory(null)}>
              <Icon name="all" size={20} class="cat-icon" />
              <span class="tree-label">{t('sidebar.allParts')}</span>
              <span class="tree-count num">{formatNumber(stats.value.parts)}</span>
            </button>
          </li>
          {tree.map((node) => {
            const expanded = q ? !shut.value.has(node.name) : open.value.has(node.name);
            return (
              <li key={node.name}>
                <div class="tree-line">
                  <button
                    type="button"
                    
                    aria-expanded={node.subs.length ? expanded : undefined}
                    class="tree-row"
                    aria-current={filterCategory.value === node.name && filterSubcategory.value === null ? 'true' : undefined}
                    onClick={() => selectCategory(node.name)}
                    onKeyDown={(e) => {
                      if (e.key === 'ArrowRight' && !expanded) toggle(node.name);
                      if (e.key === 'ArrowLeft' && expanded) toggle(node.name);
                    }}
                  >
                    <Icon name={categoryIcon(node.name)} size={20} class="cat-icon" />
                    <span class="tree-label">{categoryLabel(node.name)}</span>
                    <span class="tree-count num">{formatNumber(node.count)}</span>
                  </button>
                  {node.subs.length ? (
                    <IconButton size="sm" class="tree-toggle" label={t(expanded ? 'sidebar.collapse' : 'sidebar.expand', { name: categoryLabel(node.name) })} icon={expanded ? 'chevronDown' : 'chevronRight'} onClick={() => toggle(node.name)} />
                  ) : null}
                  <IconButton size="sm" class="tree-rename" label={t('sidebar.rename', { name: categoryLabel(node.name) })} icon="edit" onClick={() => { renameTarget.value = { category: node.name, subcategory: null }; }} />
                </div>
                {expanded && node.subs.length ? (
                  <ul class="tree-group">
                    {node.subs.map((s) => (
                      <li key={s.name}>
                        <div class="tree-line">
                          <button type="button" class="tree-row tree-sub" aria-current={filterCategory.value === node.name && filterSubcategory.value === s.name ? 'true' : undefined} onClick={() => selectCategory(node.name, s.name)}>
                            <Icon name={subcategoryIcon(node.name, s.name)} size={18} class="cat-icon" />
                            <span class="tree-label">{subcategoryLabel(s.name)}</span>
                            <span class="tree-count num">{formatNumber(s.count)}</span>
                          </button>
                          <IconButton size="sm" class="tree-rename" label={t('sidebar.rename', { name: subcategoryLabel(s.name) })} icon="edit" onClick={() => { renameTarget.value = { category: node.name, subcategory: s.name }; }} />
                        </div>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </li>
            );
          })}
        </ul>
        {q && !tree.length ? (
          <div class="tree-none" role="status">
            {t('sidebar.noMatch')}
            <DidYouMean words={rankCandidates(q, categoryTree.value.flatMap((n) => [categoryLabel(n.name), ...n.subs.map((s) => subcategoryLabel(s.name))]), 3)}
              onPick={(word) => { search(word); document.getElementById('category-search')?.focus(); }} />
          </div>
        ) : null}

        {showStoragePlace.value && storagePlaces.value.length ? (
          <>
            <div class="sidebar-head">
              <h2 class="sidebar-title">{t('sidebar.storagePlaces')}</h2>
            </div>
            <ul class="tree" aria-label={t('sidebar.storagePlaces')}>
              {storagePlaces.value.map((p) => (
                <li key={p.name}>
                  <div class="tree-line">
                    <button
                      type="button"
                      class="tree-row"
                      aria-current={filterLocation.value === p.name ? 'true' : undefined}
                      onClick={() => batch(() => { filterLocation.value = filterLocation.value === p.name ? null : p.name; filterCategory.value = null; filterSubcategory.value = null; })}
                    >
                      <Icon name="storage" size={18} class="cat-icon" />
                      <span class="tree-label">{p.name}</span>
                      <span class="tree-count num">{formatNumber(p.count)}</span>
                    </button>
                    <IconButton size="sm" class="tree-rename" label={t('place.renameTitle', { name: p.name })} icon="edit" onClick={() => { placeTarget.value = { kind: 'rename', from: p.name }; }} />
                  </div>
                </li>
              ))}
            </ul>
          </>
        ) : null}
      </div>
    </aside>
  );
}
