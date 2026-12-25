/**
 * Add or edit a part. Simple mode asks only what most parts need; detailed mode shows everything.
 * While the part code is typed, the parts library and the built-in rules offer what they know; the
 * owner decides whether to use it. Quantities are read in the UI language's number format.
 */
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { api } from '../../api/commands';
import type { AppError } from '../../api/invoke';
import type { Component, ComponentInput, LibraryPart } from '../../api/types';
import { Button } from '../../components/Button';
import { Dialog } from '../../components/Dialog';
import { Select, TextArea, TextField } from '../../components/Field';
import { Icon } from '../../components/Icon';
import { Note } from '../../components/Misc';
import { ATTRIBUTE_FIELDS, schemaFor } from '../../domain/attributes';
import { categorizeByDescription, lookupComponent } from '../../domain/classify/datasheetDb';
import type { PartHint } from '../../domain/classify/types';
import { hasTwoReadings, numberToStore, parseUserNumber, parseUserQuantity, storedNumber, userNumberText } from '../../domain/number';
import { CANONICAL_CATEGORIES, normalizeCategory, subcategoriesFor, UNCATEGORIZED } from '../../domain/taxonomy';
import { compareText, formatNumber, locale, t } from '../../i18n';
import { confirm } from '../../state/dialogs';
import { categoryTree, components, customColumns, showStoragePlace, storagePlaces } from '../../state/inventory';
import { saveSettings, settings } from '../../state/settings';
import { toast } from '../../state/toasts';
import { editing, newPartDraft, openPart } from '../../state/ui';
import { watchUnsaved } from '../../state/unsaved';
import { adjustQuantity, blankInput, findByCode, MAX_QUANTITY, savePart, toInput } from './actions';
import { attrLabel, categoryLabel, errorMessage, fieldLabel, isNumberParameter, storedCategory, storedSubcategory, optionLabel, subcategoryLabel } from './labels';
import { useImage } from './useImage';

type TextKeys = 'part_code' | 'category' | 'subcategory' | 'package' | 'manufacturer' | 'mpn' | 'location' | 'preferred_supplier' | 'resistance' |
  'tolerance' | 'description' | 'datasheet_url' | 'notes' | 'image_path';
type NumKeys = 'quantity' | 'voltage_max' | 'current_max' | 'power_rating' | 'unit_price';

export type Form = Record<TextKeys | NumKeys, string> & { attributes: Record<string, unknown>; custom_fields: Record<string, unknown> };

const NEW_CATEGORY = '\u0000new';

/** Without the mark that Arabic puts before a minus: it is not seen in a field, and what is typed behind it could not be read. */
function numText(n: number | null): string {
  return n === null ? '' : userNumberText(n, locale.value).replace(/\p{Cf}/gu, '');
}

const isNumberColumn = (key: string) => customColumns.value.find((cc) => cc.col_key === key)?.col_type === 'number';

/** Values that are stored as text, as the form shows them: the ones that are numbers in the notation of the language. */
function shown(values: Record<string, unknown>, isNumber: (key: string) => boolean): Record<string, unknown> {
  return Object.fromEntries(Object.entries(values).map(([k, v]) => {
    const n = isNumber(k) ? storedNumber(v) : null;
    return [k, n === null ? v : numText(n)];
  }));
}

/** Tells how a number was read when its mark could mean something else ("1.250": 1250 or 1,25). */
function readAs(text: string): string | undefined {
  const n = hasTwoReadings(text) ? parseUserNumber(text, locale.value) : null;
  return n === null ? undefined : t('edit.readAs', { value: userNumberText(n, locale.value) });
}

/** The subcategory is typed, so the form holds it by its label; the stored name is English. */
export function toForm(c: ComponentInput): Form {
  return {
    part_code: c.part_code, category: c.category === UNCATEGORIZED ? '' : c.category, subcategory: subcategoryLabel(c.subcategory), package: c.package,
    manufacturer: c.manufacturer, mpn: c.mpn, location: c.location, preferred_supplier: c.preferred_supplier, resistance: c.resistance,
    tolerance: c.tolerance, description: c.description, datasheet_url: c.datasheet_url, notes: c.notes, image_path: c.image_path,
    quantity: numText(c.quantity), voltage_max: numText(c.voltage_max), current_max: numText(c.current_max), power_rating: numText(c.power_rating),
    unit_price: numText(c.unit_price), attributes: shown(c.attributes, isNumberParameter), custom_fields: shown(c.custom_fields, isNumberColumn),
  };
}

/** Which electrical fields fit the category (resistors have ohms and watts, the rest volts and amps). */
export function typeOf(category: string): 'resistor' | 'capacitor' | 'inductor' | 'transistor' | 'diode' | 'generic' {
  const c = category.toLowerCase();
  if (['resistors', 'potentiometers', 'thermistors', 'varistors'].includes(c)) return 'resistor';
  if (c.includes('capacitor')) return 'capacitor';
  if (c.includes('inductor') || c.includes('transformer')) return 'inductor';
  if (c.includes('transistor') || c.includes('thyristor')) return 'transistor';
  if (c.includes('diode')) return 'diode';
  return 'generic';
}

/** A short description from the electrical values ("10kΩ 1% 0.25W Metal Film"). */
export function autoDescription(f: Form): string {
  const sub = f.subcategory.trim();
  const type = typeOf(f.category);
  const parts: string[] = [];
  const v = f.voltage_max.trim();
  const i = f.current_max.trim();
  if (type === 'resistor') {
    const r = f.resistance.trim();
    if (r) parts.push(/[a-zA-ZΩ]/.test(r) ? r : `${r}Ω`);
    if (f.tolerance.trim()) parts.push(f.tolerance.trim().endsWith('%') ? f.tolerance.trim() : `${f.tolerance.trim()}%`);
    if (f.power_rating.trim()) parts.push(`${f.power_rating.trim()}W`);
    parts.push(sub || (f.category === 'Resistors' ? t('edit.resistor') : categoryLabel(f.category)));
  } else {
    parts.push(sub || categoryLabel(f.category.trim()));
    if (v) parts.push(`${v}V`);
    if (i && type !== 'capacitor') parts.push(`${i}A`);
  }
  return parts.filter(Boolean).join(' ');
}

/** Fills only the empty fields from what the library or the rules know. */
export function fillEmpty(f: Form, hint: Partial<PartHint & LibraryPart>): Form {
  const out = { ...f, attributes: { ...f.attributes } };
  const set = (k: TextKeys, v: string | undefined) => { if (v && !out[k].trim()) out[k] = v; };
  if (hint.category && (!out.category || out.category === UNCATEGORIZED)) out.category = normalizeCategory(hint.category);
  // Only into its own category: a BC547B that the owner filed under diodes is no "BJT NPN" there.
  if (hint.category && out.category === normalizeCategory(hint.category)) set('subcategory', subcategoryLabel(hint.subcategory ?? ''));
  set('package', hint.package);
  set('manufacturer', hint.manufacturer);
  set('mpn', hint.mpn);
  set('description', hint.description);
  set('datasheet_url', hint.datasheet_url);
  set('resistance', hint.resistance);
  set('tolerance', hint.tolerance);
  set('preferred_supplier', hint.preferred_supplier);
  const setNum = (k: NumKeys, v: number | null | undefined) => { if (v !== null && v !== undefined && !out[k].trim()) out[k] = numText(v); };
  setNum('voltage_max', hint.voltage_max);
  setNum('current_max', hint.current_max);
  setNum('power_rating', hint.power_rating);
  if (hint.attributes) {
    for (const [k, v] of Object.entries(shown(hint.attributes, isNumberParameter))) if (out.attributes[k] === undefined || out.attributes[k] === '') out.attributes[k] = v;
  }
  return out;
}

/** One message per field; a parameter's name starts with "attr.", a column of the owner with "cc.". */
type Errors = Record<string, string>;

/** The fields that both forms show and that can be wrong; the simple form hides the others. */
const IN_BOTH_FORMS = new Set(['part_code', 'quantity', 'category']);

/** The electrical fields each kind of part has in the form. */
const ELECTRICAL: Record<ReturnType<typeof typeOf>, Array<'resistance' | 'tolerance' | NumKeys>> = {
  resistor: ['resistance', 'tolerance', 'power_rating'],
  capacitor: ['voltage_max', 'tolerance'],
  inductor: ['voltage_max', 'current_max', 'tolerance'],
  transistor: ['voltage_max', 'current_max'],
  diode: ['voltage_max', 'current_max'],
  generic: ['voltage_max', 'current_max'],
};
const UNITS: Partial<Record<TextKeys | NumKeys, string>> = { voltage_max: 'V', current_max: 'A', power_rating: 'W' };

/** `before` is the form as it was opened, `source` the part as it is stored now: what nobody touched stays as it is stored. */
function validate(f: Form, before: Form, source: ComponentInput, isNew: boolean, defaultQty: number, newCategory: boolean): { errors: Errors; input?: Omit<ComponentInput, 'id'> } {
  const errors: Errors = {};
  const kept = (k: TextKeys) => (f[k] === before[k] ? source[k] : f[k]);
  const number = (key: string, label: string, text: string): number | null => {
    const s = text.trim();
    const n = s ? parseUserNumber(s, locale.value) : null;
    if (s && n === null) errors[key] = t('edit.errNumber', { field: label });
    return n;
  };
  if (!f.part_code.trim()) errors.part_code = t('edit.errCodeRequired');
  if (newCategory && !f.category.trim()) errors.category = t('edit.errCategoryName');
  let quantity: number | null = !isNew && f.quantity === before.quantity ? source.quantity : f.quantity.trim() ? parseUserQuantity(f.quantity, locale.value) : isNew ? defaultQty : null;
  if (quantity === null || quantity < 0 || quantity > MAX_QUANTITY) {
    errors.quantity = t('edit.errQuantity');
    quantity = 0;
  }
  const url = kept('datasheet_url').trim();
  if (url && f.datasheet_url !== before.datasheet_url && !/^https?:\/\//i.test(url)) errors.datasheet_url = t('edit.errUrl');
  const nums: Partial<Record<NumKeys, number | null>> = {};
  for (const k of ['voltage_max', 'current_max', 'power_rating', 'unit_price'] as const) nums[k] = f[k] === before[k] ? source[k] : number(k, fieldLabel(k), f[k]);
  const texts = (kind: 'attributes' | 'custom_fields', prefix: string, isNumber: (key: string) => boolean, label: (key: string) => string) => {
    const out: Record<string, unknown> = {};
    for (const k of Object.keys({ ...source[kind], ...f[kind] })) {
      const untouched = f[kind][k] === before[kind][k];
      const v = untouched ? source[kind][k] : f[kind][k];
      if (v === '' || v === null || v === undefined) continue;
      if (untouched) out[k] = v;
      else if (!isNumber(k)) out[k] = v;
      else {
        const n = number(`${prefix}.${k}`, label(k), String(v));
        if (n !== null) out[k] = numberToStore(n);
      }
    }
    return out;
  };
  const attributes = texts('attributes', 'attr', isNumberParameter, attrLabel);
  const custom = texts('custom_fields', 'cc', isNumberColumn, (key) => customColumns.value.find((cc) => cc.col_key === key)?.col_label ?? key);
  if (Object.keys(errors).length) return { errors };
  const category = newCategory ? storedCategory(kept('category')) : normalizeCategory(kept('category'));
  return {
    errors,
    input: {
      part_code: kept('part_code').trim(), category, subcategory: f.subcategory === before.subcategory ? source.subcategory : storedSubcategory(f.subcategory, category), quantity: quantity!,
      package: kept('package'), manufacturer: kept('manufacturer'), mpn: kept('mpn'), location: kept('location'), preferred_supplier: kept('preferred_supplier'),
      voltage_max: nums.voltage_max ?? null, current_max: nums.current_max ?? null, resistance: kept('resistance'), tolerance: kept('tolerance'),
      power_rating: nums.power_rating ?? null, description: kept('description'), datasheet_url: url, unit_price: nums.unit_price ?? null,
      notes: kept('notes'), image_path: kept('image_path'), attributes, custom_fields: custom,
    },
  };
}

function Suggestions({ code, onUse }: { code: string; onUse: (hint: Partial<PartHint & LibraryPart>, label: string) => void }) {
  const [lib, setLib] = useState<LibraryPart[]>([]);
  const term = code.trim();
  useEffect(() => {
    if (term.length < 2) {
      setLib([]);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      api.searchLibrary(term, 3).then((r) => { if (!cancelled) setLib(r); }, () => { if (!cancelled) setLib([]); });
    }, 220);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [term]);
  const rule = useMemo(() => (term.length >= 2 ? lookupComponent(term) : null), [term]);
  if (!lib.length && !rule) return null;
  return (
    <div class="suggest" aria-live="polite">
      {rule ? (
        <div class="suggest-row">
          <Icon name="library" size={16} />
          <div class="suggest-text">
            <strong>{t('edit.rulesKnow')}</strong>
            <span class="muted">{[rule.category && categoryLabel(normalizeCategory(rule.category)), rule.subcategory && subcategoryLabel(rule.subcategory), rule.package, rule.description].filter(Boolean).join(' · ')}</span>
          </div>
          <Button size="sm" onClick={() => onUse(rule, t('edit.rulesKnow'))}>{t('edit.fillEmpty')}</Button>
        </div>
      ) : null}
      {lib.map((p) => (
        <div class="suggest-row" key={p.part_code}>
          <Icon name="library" size={16} />
          <div class="suggest-text">
            <strong class="mono">{p.part_code}</strong>
            <span class="muted">{[p.category && categoryLabel(normalizeCategory(p.category)), p.package, p.manufacturer, p.description].filter(Boolean).join(' · ')}</span>
          </div>
          <Button size="sm" onClick={() => onUse(p, p.part_code)}>{t('edit.fillEmpty')}</Button>
        </div>
      ))}
    </div>
  );
}

export function EditDialog({ target }: { target: Component | 'new' }) {
  const isNew = target === 'new';
  const defaultQty = settings.value?.default_quantity ?? 1;
  const { source, initial } = useMemo<{ source: ComponentInput; initial: Form }>(() => {
    if (!isNew) return { source: toInput(target), initial: toForm(toInput(target)) };
    const draft = newPartDraft.value;
    const base = { ...blankInput(defaultQty), ...(draft ?? {}) } as ComponentInput;
    return { source: base, initial: { ...toForm(base), quantity: draft?.quantity ? numText(draft.quantity) : '' } };
  }, []);
  const [form, setForm] = useState<Form>(initial);
  const [errors, setErrors] = useState<Errors>({});
  const [busy, setBusy] = useState(false);
  const [existing, setExisting] = useState<Component | null>(null);
  const [customCategory, setCustomCategory] = useState(false);
  /** The simple form opened up because a field it hides has to be corrected. */
  const [showAll, setShowAll] = useState(false);
  const detailed = showAll || (settings.value?.form_mode ?? 'detailed') === 'detailed';
  const image = useImage(form.image_path);

  useEffect(() => () => { newPartDraft.value = null; }, []);
  // After the render: the field may only now be in view.
  useEffect(() => {
    if (Object.keys(errors).length) document.querySelector<HTMLElement>('#edit-form [aria-invalid="true"]')?.focus();
  }, [errors]);

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => ({ ...f, [k]: v }));
  const dirty = JSON.stringify(form) !== JSON.stringify(initial);
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;
  useEffect(() => watchUnsaved(() => (dirtyRef.current ? t('unsaved.form') : null)), []);

  const close = async () => {
    if (busy) return;
    if (dirty) {
      const ok = await confirm({ title: t('edit.discardTitle'), body: t('edit.discardBody'), confirmLabel: t('edit.discard'), cancelLabel: t('edit.keepEditing'), danger: true });
      if (!ok) return;
    }
    editing.value = null;
  };

  const categories = useMemo(() => {
    const inUse = categoryTree.value.map((n) => n.name);
    const all = [...new Set([...CANONICAL_CATEGORIES, ...inUse])].filter((c) => c !== UNCATEGORIZED);
    return all.sort((a, b) => compareText(categoryLabel(a), categoryLabel(b)));
  }, [categoryTree.value]);
  const showCustomField = customCategory || (!!form.category && !categories.includes(form.category));
  const subs = useMemo(() => {
    const inUse = categoryTree.value.find((n) => n.name === form.category)?.subs.map((s) => s.name) ?? [];
    return [...new Set(subcategoriesFor(form.category, inUse, locale.value).map(subcategoryLabel))].sort(compareText);
  }, [form.category, categoryTree.value]);
  const schema = schemaFor(form.category, storedSubcategory(form.subcategory, form.category));
  // Parameters of another category stay with the part; one that is wrong has to be in view.
  const parameters = [...(schema?.fields ?? []), ...Object.values(ATTRIBUTE_FIELDS).filter((f) => errors[`attr.${f.key}`] && !schema?.fields.some((x) => x.key === f.key))];
  const type = typeOf(form.category);
  const showPlace = detailed || showStoragePlace.value;

  const submit = async (e?: Event) => {
    e?.preventDefault();
    // Behind the open form an Undo, the plus of the panel or an order from the browser may have changed the part.
    const now = isNew ? undefined : components.value.find((c) => c.id === target.id);
    const { errors: errs, input } = validate(form, initial, now ? toInput(now) : source, isNew, defaultQty, showCustomField);
    setErrors(errs);
    setExisting(null);
    if (!input) {
      if (Object.keys(errs).some((k) => !IN_BOTH_FORMS.has(k))) setShowAll(true);
      return;
    }
    const clash = findByCode(input.part_code);
    if (clash && (isNew || clash.id !== target.id)) {
      setErrors({ part_code: t('errors.duplicate_part_code') });
      setExisting(clash);
      return;
    }
    setBusy(true);
    try {
      const saved = await savePart({ ...input, id: isNew ? null : target.id });
      editing.value = null;
      toast(isNew ? t('edit.added', { code: saved.part_code }) : t('edit.saved', { code: saved.part_code }), {
        tone: 'ok',
        actionLabel: isNew ? t('edit.show') : undefined,
        onAction: isNew ? () => openPart(saved.id) : undefined,
      });
    } catch (err) {
      if ((err as AppError).code === 'duplicate_part_code') setErrors({ part_code: t('errors.duplicate_part_code') });
      else toast(errorMessage(err), { tone: 'warn' });
    } finally {
      setBusy(false);
    }
  };

  const addToExisting = async () => {
    if (!existing) return;
    const n = form.quantity.trim() ? parseUserQuantity(form.quantity, locale.value) : defaultQty;
    if (n === null || n <= 0 || existing.quantity + n > MAX_QUANTITY) {
      setErrors({ quantity: t('edit.errQuantity') });
      return;
    }
    setBusy(true);
    const added = await adjustQuantity(existing, n);
    setBusy(false);
    if (!added) return;
    editing.value = null;
    openPart(existing.id);
    toast(t('edit.addedToExisting', { count: n, code: existing.part_code }), { tone: 'ok' });
  };

  const fill = (hint: Partial<PartHint & LibraryPart>, label: string) => {
    const filled = fillEmpty(form, hint);
    if (filled.category !== form.category) setCustomCategory(false);
    setForm(filled);
    toast(t('edit.filledFrom', { source: label }), { tone: 'ok' });
  };

  const writeDescription = async () => {
    const text = autoDescription(form);
    const old = form.description.trim();
    if (old && old !== text) {
      const ok = await confirm({ title: t('edit.replaceTitle'), body: t('edit.replaceBody', { old: old.length > 200 ? `${old.slice(0, 200)}...` : old, new: text }), confirmLabel: t('edit.replace'), cancelLabel: t('common.cancel') });
      if (!ok) return;
    }
    set('description', text);
  };

  const setMode = (form_mode: 'simple' | 'detailed') => {
    setShowAll(false);
    void saveSettings({ form_mode }).catch((err) => toast(errorMessage(err), { tone: 'warn' }));
  };

  const pickImage = async () => {
    try {
      const path = await api.pickComponentImage(form.part_code.trim() || 'part');
      if (path) set('image_path', path);
    } catch (err) {
      toast(errorMessage(err), { tone: 'warn' });
    }
  };

  // A value typed before the category changed keeps its field for as long as it is wrong.
  const electrical = [...ELECTRICAL[type], ...(['voltage_max', 'current_max', 'power_rating'] as const).filter((k) => errors[k] && !ELECTRICAL[type].includes(k))];
  const field = (k: 'resistance' | 'tolerance' | NumKeys) => {
    const label = k === 'voltage_max' && type === 'capacitor' ? t('edit.ratedVoltage') : fieldLabel(k);
    const placeholder = type !== 'resistor' ? undefined : k === 'resistance' ? '10k' : k === 'tolerance' ? '1%' : k === 'power_rating' ? numText(0.25) : undefined;
    return (
      <TextField key={k} label={UNITS[k] ? `${label} (${UNITS[k]})` : label} value={form[k]} onValue={(v) => set(k, v)} mono placeholder={placeholder}
        inputMode={k === 'resistance' || k === 'tolerance' ? undefined : 'decimal'} error={errors[k]} hint={k === 'resistance' || k === 'tolerance' ? undefined : readAs(form[k])} />
    );
  };

  return (
    <Dialog
      title={isNew ? t('edit.addTitle') : t('edit.editTitle', { code: target.part_code })}
      onClose={() => void close()}
      busy={busy}
      size="form"
      initialFocus="#edit-part-code"
      actions={
        <>
          <div class="segmented" role="group" aria-label={t('edit.formMode')}>
            <button type="button" aria-pressed={!detailed} onClick={() => setMode('simple')}>{t('edit.simple')}</button>
            <button type="button" aria-pressed={detailed} onClick={() => setMode('detailed')}>{t('edit.detailed')}</button>
          </div>
          <span class="grow" />
          <Button onClick={() => void close()} disabled={busy}>{t('common.cancel')}</Button>
          <Button variant="primary" type="submit" form="edit-form" disabled={busy}>{isNew ? t('edit.add') : t('edit.save')}</Button>
        </>
      }
    >
      <form id="edit-form" class="form-grid" onSubmit={(e) => void submit(e)} noValidate>
        <div class="span-2">
          <TextField id="edit-part-code" label={fieldLabel('part_code')} value={form.part_code} onValue={(v) => { set('part_code', v); setExisting(null); }} mono required
            error={errors.part_code} autoComplete="off" spellcheck={false} hint={isNew ? t('edit.codeHint') : undefined} />
          {existing ? (
            <div class="inline-actions">
              <Button size="sm" variant="primary" icon="plus" onClick={() => void addToExisting()}>{t('edit.addToExisting', { count: existing.quantity })}</Button>
              <Button size="sm" onClick={() => { editing.value = null; openPart(existing.id); }}>{t('edit.openExisting')}</Button>
            </div>
          ) : null}
          {isNew || dirty ? <Suggestions code={form.part_code} onUse={fill} /> : null}
        </div>

        <TextField label={fieldLabel('quantity')} value={form.quantity} onValue={(v) => set('quantity', v)} inputMode="numeric" class="num"
          placeholder={isNew ? formatNumber(defaultQty) : undefined} error={errors.quantity} hint={isNew ? t('edit.qtyHint', { count: defaultQty }) : undefined} />

        <div class="field-stack">
          <Select
            label={fieldLabel('category')}
            value={showCustomField ? NEW_CATEGORY : form.category}
            onValue={(v) => {
              if (v === NEW_CATEGORY) { setCustomCategory(true); set('category', ''); return; }
              setCustomCategory(false);
              set('category', v);
            }}
            options={[
              { value: '', label: categoryLabel(UNCATEGORIZED) },
              ...categories.map((c) => ({ value: c, label: categoryLabel(c) })),
              { value: NEW_CATEGORY, label: t('edit.newCategory') },
            ]}
          />
          {showCustomField ? (
            <TextField label={t('edit.newCategoryName')} value={form.category} onValue={(v) => set('category', v)} hideLabel placeholder={t('edit.newCategoryName')} error={errors.category} />
          ) : null}
        </div>

        <div>
          <TextField label={fieldLabel('subcategory')} value={form.subcategory} onValue={(v) => set('subcategory', v)} list="edit-subs" autoComplete="off" />
          <datalist id="edit-subs">
            {subs.map((s) => <option value={s} key={s} />)}
          </datalist>
        </div>
        <TextField label={fieldLabel('package')} value={form.package} onValue={(v) => set('package', v)} mono autoComplete="off" />

        <div class="span-2">
          <TextArea label={fieldLabel('description')} value={form.description} onValue={(v) => set('description', v)} rows={2} />
          <div class="inline-actions">
            <Button size="sm" variant="quiet" onClick={() => void writeDescription()} disabled={!form.category && !form.subcategory}>{t('edit.autoDescription')}</Button>
            <Button size="sm" variant="quiet" disabled={!form.description.trim()}
              onClick={() => {
                const hit = categorizeByDescription(form.description);
                if (!hit) { toast(t('edit.noCategoryGuess'), { tone: 'info' }); return; }
                setCustomCategory(false);
                setForm((f) => ({ ...f, category: normalizeCategory(hit.category), subcategory: hit.subcategory ? subcategoryLabel(hit.subcategory) : f.subcategory }));
                toast(t('edit.categoryGuessed', { category: categoryLabel(normalizeCategory(hit.category)) }), { tone: 'ok' });
              }}>{t('edit.guessCategory')}</Button>
          </div>
        </div>

        {showPlace ? (
          <div class="span-2">
            <TextField label={fieldLabel('location')} value={form.location} onValue={(v) => set('location', v)} list="edit-places" autoComplete="off" hint={t('edit.placeHint')} />
            <datalist id="edit-places">{storagePlaces.value.map((p) => <option value={p.name} key={p.name} />)}</datalist>
          </div>
        ) : null}

        {detailed ? (
          <>
            <h3 class="form-section span-2">{t('edit.electrical')}</h3>
            {electrical.map(field)}

            {parameters.length ? (
              <>
                <h3 class="form-section span-2">{t('edit.parameters')}</h3>
                {parameters.map((f) => {
                  const value = String(form.attributes[f.key] ?? '');
                  const label = f.unit ? `${attrLabel(f.key)} (${f.unit})` : attrLabel(f.key);
                  const onValue = (v: string) => setForm((x) => ({ ...x, attributes: { ...x.attributes, [f.key]: v } }));
                  return f.type === 'select' ? (
                    <Select key={f.key} label={label} value={value} onValue={onValue} options={(f.options ?? []).map((o) => ({ value: o, label: optionLabel(o) || '-' }))} />
                  ) : (
                    <TextField key={f.key} label={label} value={value} onValue={onValue} mono={f.type === 'number'} inputMode={f.type === 'number' ? 'decimal' : undefined}
                      placeholder={f.type === 'number' ? numText(storedNumber(f.placeholder)) : f.placeholder} error={errors[`attr.${f.key}`]} hint={f.type === 'number' ? readAs(value) : undefined} />
                  );
                })}
              </>
            ) : null}

            <h3 class="form-section span-2">{t('edit.sourcing')}</h3>
            <TextField label={fieldLabel('manufacturer')} value={form.manufacturer} onValue={(v) => set('manufacturer', v)} />
            <TextField label={fieldLabel('mpn')} value={form.mpn} onValue={(v) => set('mpn', v)} mono />
            <TextField label={fieldLabel('preferred_supplier')} value={form.preferred_supplier} onValue={(v) => set('preferred_supplier', v)} />
            {field('unit_price')}
            <TextField fieldClass="span-2" label={fieldLabel('datasheet_url')} value={form.datasheet_url} onValue={(v) => set('datasheet_url', v)} type="url" error={errors.datasheet_url} placeholder="https://" />

            {customColumns.value.length ? (
              <>
                <h3 class="form-section span-2">{t('edit.customFields')}</h3>
                {customColumns.value.map((cc) => {
                  const value = String(form.custom_fields[cc.col_key] ?? '');
                  return (
                    <TextField key={cc.col_key} label={cc.col_label} value={value} error={errors[`cc.${cc.col_key}`]} hint={cc.col_type === 'number' ? readAs(value) : undefined}
                      onValue={(v) => setForm((x) => ({ ...x, custom_fields: { ...x.custom_fields, [cc.col_key]: v } }))}
                      inputMode={cc.col_type === 'number' ? 'decimal' : undefined} type={cc.col_type === 'url' ? 'url' : 'text'} />
                  );
                })}
              </>
            ) : null}

            <TextArea fieldClass="span-2" label={fieldLabel('notes')} value={form.notes} onValue={(v) => set('notes', v)} rows={3} />

            <div class="span-2 image-field">
              <span class="bg-field-label">{fieldLabel('image_path')}</span>
              <div class="image-row">
                {image.url ? <img src={image.url} alt="" class="image-thumb" /> : <div class="image-thumb is-empty"><Icon name="image" size={22} /></div>}
                <Button size="sm" icon="image" onClick={() => void pickImage()}>{form.image_path ? t('edit.changeImage') : t('edit.chooseImage')}</Button>
                {form.image_path ? <Button size="sm" variant="quiet" onClick={() => set('image_path', '')}>{t('edit.removeImage')}</Button> : null}
              </div>
            </div>
          </>
        ) : (
          <div class="span-2">
            <Note icon="info">{t('edit.simpleNote')}</Note>
          </div>
        )}
      </form>
    </Dialog>
  );
}
