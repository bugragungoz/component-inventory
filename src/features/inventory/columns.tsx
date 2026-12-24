/**
 * Table columns. The owner chooses which ones show and their order (Columns dialog, stored in
 * settings.table_columns). Filtering one category adds that category's parameters (MOSFET R_DS(on),
 * BJT h_FE ...) as columns, as the old app did.
 */
import type { JSX } from 'preact';
import type { Component, CustomColumn } from '../../api/types';
import { Badge } from '../../components/Misc';
import { Icon } from '../../components/Icon';
import { detectSchemaKey, ATTRIBUTE_SCHEMAS } from '../../domain/attributes';
import { subcategoryIcon } from '../../domain/taxonomy';
import { formatDateTime, formatNumber, formatValue, parseDbDate, t } from '../../i18n';
import { categoryOf, isLowStock, usage } from '../../state/inventory';
import { attrLabel, categoryLabel, fieldLabel, optionLabel, subcategoryLabel, valueText } from './labels';

export interface ColumnDef {
  key: string;
  label: () => string;
  /** CSS grid track. */
  width: string;
  align?: 'end';
  sortable: boolean;
  mono?: boolean;
  render: (c: Component) => JSX.Element | string | null;
  defaultVisible: boolean;
  /** Not in the Columns dialog (always shown). */
  fixed?: boolean;
  /** The text a cell shows, for fitting the column to its longest value (Table.tsx). */
  text?: (c: Component) => string;
  /** Extra width a cell needs besides its text (an icon, a badge's padding). */
  extra?: number;
}

const num = (v: number | null | undefined, unit: string) => (v === null || v === undefined ? null : `${formatValue(v)} ${unit}`);
/** A text that keeps to its cell: when it is cut, the tooltip has all of it. */
const text = (v: string | null, tone = '') => (v ? <span class={`truncate${tone}`} title={v}>{v}</span> : null);
/** A column that shows a text and nothing else. */
const plain = (shown: (c: Component) => string | null) => ({ text: (c: Component) => shown(c) ?? '', render: (c: Component) => text(shown(c)) });

function quantityCell(c: Component) {
  const u = usage.value.get(c.id);
  const low = isLowStock(c);
  return (
    <span class="qty-cell">
      <span class={low ? 'qty low' : 'qty'} title={low ? t('table.lowStockTitle') : undefined}>
        {low ? <Icon name="alert" size={14} /> : null}
        {formatNumber(c.quantity)}
      </span>
      {u ? <span class="usage" title={t('table.usageTitle', { count: u.project_count, pieces: t('status.pieces', { count: u.total_required }) })}>{t('table.usage', { count: u.project_count })}</span> : null}
    </span>
  );
}

export const BASE_COLUMNS: ColumnDef[] = [
  {
    key: 'part_code', label: () => fieldLabel('part_code'), width: 'minmax(170px, 1.1fr)', sortable: true, mono: true, defaultVisible: true, fixed: true, text: (c) => c.part_code, extra: 26,
    render: (c) => (
      <span class="code-cell">
        <Icon name={subcategoryIcon(categoryOf(c), c.subcategory)} size={18} class="cat-icon" />
        <span class="truncate" title={c.part_code}>{c.part_code}</span>
      </span>
    ),
  },
  { key: 'category', label: () => fieldLabel('category'), width: 'minmax(140px, 0.8fr)', sortable: true, defaultVisible: true, text: (c) => categoryLabel(categoryOf(c)), extra: 26, render: (c) => <Badge title={categoryLabel(categoryOf(c))}>{categoryLabel(categoryOf(c))}</Badge> },
  { key: 'subcategory', label: () => fieldLabel('subcategory'), width: 'minmax(150px, 1fr)', sortable: true, defaultVisible: true, text: (c) => (c.subcategory ? subcategoryLabel(c.subcategory) : ''), render: (c) => text(c.subcategory && subcategoryLabel(c.subcategory), ' muted') },
  { key: 'quantity', label: () => fieldLabel('quantity'), width: '112px', align: 'end', sortable: true, defaultVisible: true, fixed: true, render: quantityCell },
  { key: 'description', label: () => fieldLabel('description'), width: 'minmax(220px, 2.4fr)', sortable: true, defaultVisible: true, text: (c) => c.description, render: (c) => text(c.description, ' muted') },
  { key: 'package', label: () => fieldLabel('package'), width: '110px', sortable: true, mono: true, defaultVisible: true, ...plain((c) => c.package) },
  { key: 'location', label: () => fieldLabel('location'), width: 'minmax(130px, 0.7fr)', sortable: true, defaultVisible: true, ...plain((c) => c.location) },
  { key: 'manufacturer', label: () => fieldLabel('manufacturer'), width: 'minmax(110px, 0.7fr)', sortable: true, defaultVisible: false, ...plain((c) => c.manufacturer) },
  { key: 'mpn', label: () => fieldLabel('mpn'), width: 'minmax(120px, 0.8fr)', sortable: true, mono: true, defaultVisible: false, ...plain((c) => c.mpn) },
  { key: 'preferred_supplier', label: () => fieldLabel('preferred_supplier'), width: '120px', sortable: true, defaultVisible: false, ...plain((c) => c.preferred_supplier) },
  { key: 'resistance', label: () => fieldLabel('resistance'), width: '96px', sortable: true, mono: true, defaultVisible: false, ...plain((c) => c.resistance) },
  { key: 'tolerance', label: () => fieldLabel('tolerance'), width: '88px', sortable: true, mono: true, defaultVisible: false, ...plain((c) => c.tolerance) },
  { key: 'voltage_max', label: () => fieldLabel('voltage_max'), width: '96px', align: 'end', sortable: true, mono: true, defaultVisible: false, ...plain((c) => num(c.voltage_max, 'V')) },
  { key: 'current_max', label: () => fieldLabel('current_max'), width: '96px', align: 'end', sortable: true, mono: true, defaultVisible: false, ...plain((c) => num(c.current_max, 'A')) },
  { key: 'power_rating', label: () => fieldLabel('power_rating'), width: '96px', align: 'end', sortable: true, mono: true, defaultVisible: false, ...plain((c) => num(c.power_rating, 'W')) },
  { key: 'unit_price', label: () => fieldLabel('unit_price'), width: '96px', align: 'end', sortable: true, mono: true, defaultVisible: false, ...plain((c) => (c.unit_price === null ? null : formatValue(c.unit_price))) },
  { key: 'updated_at', label: () => fieldLabel('updated_at'), width: '150px', sortable: true, defaultVisible: false, render: (c) => text(formatDateTime(parseDbDate(c.updated_at)), ' muted') },
];

export function customColumnDefs(custom: CustomColumn[]): ColumnDef[] {
  return custom.map((cc) => ({
    key: cc.col_key,
    label: () => cc.col_label,
    width: cc.col_type === 'number' ? '100px' : 'minmax(110px, 0.8fr)',
    align: cc.col_type === 'number' ? 'end' : undefined,
    sortable: true,
    defaultVisible: cc.is_visible,
    ...plain((c) => valueText(c.custom_fields[cc.col_key], cc.col_type === 'number')),
  }));
}

/** Parameter columns for the category (and subcategory) being filtered. */
export function attributeColumnDefs(category: string | null, subcategory: string | null): ColumnDef[] {
  if (!category) return [];
  const key = detectSchemaKey(category, subcategory ?? '');
  const schema = key ? ATTRIBUTE_SCHEMAS[key] : null;
  if (!schema) return [];
  return schema.fields.slice(0, 4).map((f) => ({
    key: `attr:${f.key}`,
    label: () => (f.unit ? `${attrLabel(f.key)} (${f.unit})` : attrLabel(f.key)),
    width: '104px',
    align: f.type === 'number' ? 'end' : undefined,
    sortable: true,
    mono: f.type === 'number',
    defaultVisible: true,
    ...plain((c) => (f.type === 'select' ? optionLabel(String(c.attributes[f.key] ?? '')) : valueText(c.attributes[f.key], f.type === 'number'))),
  }));
}
