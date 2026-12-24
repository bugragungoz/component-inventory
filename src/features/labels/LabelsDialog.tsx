/** Print labels: choose a sheet, what goes on the label and how many copies; preview; save a PDF. */
import { useEffect, useRef, useState } from 'preact/hooks';
import { api } from '../../api/commands';
import type { Component } from '../../api/types';
import { Button } from '../../components/Button';
import { Dialog } from '../../components/Dialog';
import { Select, TextField } from '../../components/Field';
import { ProgressBar, Spinner } from '../../components/Misc';
import { Checkbox } from '../../components/Switch';
import { parseUserQuantity } from '../../domain/number';
import { formatNumber, intlLocale, t } from '../../i18n';
import { showStoragePlace } from '../../state/inventory';
import { toast } from '../../state/toasts';
import { labelsFor } from '../../state/ui';
import { errorMessage, fieldLabel } from '../inventory/labels';
import { localDay } from '../print/text';
import { pageCount, SHEETS } from './layout';
import { buildLabelPdf, drawLabel, type LabelOptions } from './render';

const MAX_COPIES = 500;

/** What a number field prints, or null while it holds something else. */
function inRange(text: string, min: number, max: number): number | null {
  const n = parseUserQuantity(text, intlLocale.value);
  return n !== null && n >= min && n <= max ? n : null;
}

export function LabelsDialog({ parts }: { parts: Component[] }) {
  const [look, setOpt] = useState<Omit<LabelOptions, 'copies' | 'skip'>>({
    sheet: SHEETS[0]!, showCategory: true, showPlace: showStoragePlace.value, showQuantity: false, showPackage: true,
    showDescription: true, qr: true,
  });
  const [copiesText, setCopiesText] = useState('1');
  const [skipText, setSkipText] = useState('0');
  const [preview, setPreview] = useState<string | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const stop = useRef<AbortController | null>(null);
  const busy = progress !== null;
  const words = { qty: fieldLabel('quantity'), place: fieldLabel('location'), pkg: fieldLabel('package') };
  const perPage = look.sheet.cols * look.sheet.rows;
  const copies = inRange(copiesText, 1, MAX_COPIES);
  const skip = perPage > 1 ? inRange(skipText || '0', 0, perPage - 1) : 0;
  // The fields say what is printed: with a number that does not fit nothing is.
  const opt: LabelOptions | null = copies !== null && skip !== null ? { ...look, copies, skip } : null;
  const total = parts.length * (copies ?? 0);

  useEffect(() => {
    let cancelled = false;
    if (!parts[0]) return;
    void drawLabel(parts[0], { ...look, copies: 1, skip: 0 }, words).then((c) => { if (!cancelled) setPreview(c.toDataURL('image/png')); });
    return () => { cancelled = true; };
  }, [look]);
  useEffect(() => () => stop.current?.abort(), []);

  const close = () => { labelsFor.value = null; };
  const save = async () => {
    if (!opt) return;
    const job = new AbortController();
    stop.current = job;
    setProgress(0);
    try {
      const bytes = await buildLabelPdf(parts, opt, words, { signal: job.signal, onProgress: (done, all) => setProgress(Math.round((done / all) * 100)) });
      if (!bytes) return;
      const name = parts.length === 1 ? `label-${parts[0]!.part_code.replace(/[^\w.-]+/g, '_')}.pdf` : `labels-${localDay()}.pdf`;
      const path = await api.saveGeneratedFile(bytes, name, 'pdf');
      if (path) {
        toast(t('labels.saved', { path }), { tone: 'ok' });
        close();
      }
    } catch (e) {
      toast(errorMessage(e), { tone: 'warn' });
    } finally {
      stop.current = null;
      setProgress(null);
    }
  };
  const flag = (k: keyof LabelOptions, label: string) => (
    <Checkbox label={label} checked={look[k as keyof typeof look] as boolean} onChange={(on) => setOpt({ ...look, [k]: on })} disabled={busy} />
  );

  return (
    <Dialog
      title={t('labels.title', { count: parts.length })}
      onClose={close}
      busy={busy}
      size="wide"
      actions={
        <>
          <span class="muted num">{opt ? t('labels.summary', { count: total, pages: t('labels.pages', { count: pageCount(opt.sheet, total, opt.skip) }) }) : null}</span>
          <span class="grow" />
          <Button onClick={() => (busy ? stop.current?.abort() : close())}>{t('common.cancel')}</Button>
          <Button variant="primary" icon="download" onClick={() => void save()} disabled={busy || !opt || !parts.length}>{t('labels.save')}</Button>
        </>
      }
    >
      <div class="labels-layout">
        <div class="stack">
          <Select label={t('labels.sheet')} value={look.sheet.id} disabled={busy} onValue={(v) => setOpt({ ...look, sheet: SHEETS.find((s) => s.id === v)! })}
            options={SHEETS.map((s) => ({ value: s.id, label: t(`labels.sheets.${s.id}`) }))} />
          <div class="form-grid">
            <TextField label={t('labels.copies')} value={copiesText} inputMode="numeric" class="num" disabled={busy} onValue={setCopiesText}
              error={copies === null ? t('labels.range', { min: formatNumber(1), max: formatNumber(MAX_COPIES) }) : undefined} />
            {perPage > 1 ? (
              <TextField label={t('labels.skip')} value={skipText} inputMode="numeric" class="num" hint={t('labels.skipHint')} disabled={busy} onValue={setSkipText}
                error={skip === null ? t('labels.range', { min: formatNumber(0), max: formatNumber(perPage - 1) }) : undefined} />
            ) : null}
          </div>
          <fieldset class="fieldset">
            <legend class="bg-field-label">{t('labels.show')}</legend>
            {flag('qr', t('labels.qr'))}
            {flag('showCategory', fieldLabel('category'))}
            {flag('showDescription', fieldLabel('description'))}
            {flag('showPackage', fieldLabel('package'))}
            {flag('showPlace', fieldLabel('location'))}
            {flag('showQuantity', fieldLabel('quantity'))}
          </fieldset>
        </div>
        <figure class="label-preview">
          {preview ? <img src={preview} alt={t('labels.previewAlt', { code: parts[0]?.part_code ?? '' })} style={{ aspectRatio: `${look.sheet.labelW} / ${look.sheet.labelH}` }} /> : <Spinner label={t('common.loading')} />}
          <figcaption class="muted num">{`${formatNumber(look.sheet.labelW)} × ${formatNumber(look.sheet.labelH)} mm`}</figcaption>
        </figure>
      </div>
      {progress !== null ? <ProgressBar value={progress} label={t('labels.progress')} /> : null}
    </Dialog>
  );
}
