/**
 * Takes the parts for all boards of a project out of stock. It shows what every count will be first;
 * no count goes below 0, and a part that is short is left alone unless the owner takes what is there.
 * It is one change with one Undo.
 */
import { useEffect, useState } from 'preact/hooks';
import { api } from '../../api/commands';
import type { BomRow, Project } from '../../api/types';
import { Button } from '../../components/Button';
import { Dialog } from '../../components/Dialog';
import { Badge, Note, Spinner } from '../../components/Misc';
import { Switch } from '../../components/Switch';
import { formatNumber, t } from '../../i18n';
import { loadInventory } from '../../state/inventory';
import { toast } from '../../state/toasts';
import { bulkDone } from '../inventory/actions';
import { errorMessage } from '../inventory/labels';
import { LoadFailed } from './LoadFailed';

export function TakeStockDialog({ project, onClose }: { project: Project; onClose: () => void }) {
  const [rows, setRows] = useState<BomRow[] | null>(null);
  const [partly, setPartly] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = () => {
    setError(null);
    api.listBom(project.id).then(setRows, (e) => setError(errorMessage(e)));
  };
  useEffect(load, [project.id, project.boards]);

  const lines = (rows ?? []).map((r) => ({ ...r, taken: r.shortage === 0 ? r.needed : partly ? r.stock : 0 }));
  const short = lines.filter((l) => l.shortage > 0);
  const total = lines.reduce((a, l) => a + l.taken, 0);

  const take = async () => {
    setBusy(true);
    setError(null);
    try {
      const done = await api.applyBulk({ patches: lines.filter((l) => l.taken > 0).map((l) => ({ id: l.component_id, quantity_delta: -l.taken })), reason: 'project-build' });
      // Done: whatever fails from here on must not invite a second try.
      bulkDone(t('projects.taken', { count: total, name: project.name }), done);
      onClose();
      void loadInventory().catch((e) => toast(errorMessage(e), { tone: 'warn' }));
    } catch (e) {
      // The stock may have changed since the counts were read, so they are read again.
      load();
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog title={t('projects.takeTitle')} onClose={onClose} busy={busy} size="wide"
      actions={<><Button onClick={onClose} disabled={busy}>{t('common.cancel')}</Button><Button variant="primary" onClick={() => void take()} disabled={busy || !total}>{t('projects.takeConfirm', { count: total })}</Button></>}>
      {!rows ? (error ? <LoadFailed title={t('projects.listFailed')} error={error} onRetry={load} /> : <Spinner label={t('common.loading')} />) : (
        <div class="stack">
          <p class="muted">{t('projects.takeBody', { boards: t('projects.boardCount', { count: project.boards }), name: project.name })}</p>
          {error ? <Note tone="warn" icon="alert">{error}</Note> : null}
          {short.length ? (
            <>
              <Note tone="warn" icon="alert" title={t('projects.takeShort', { count: short.length })}>{partly ? t('projects.takeShortPartly') : t('projects.takeShortLeft')}</Note>
              <Switch checked={partly} onChange={setPartly} disabled={busy} label={t('projects.takePartly')} />
            </>
          ) : null}
          <table class="data-table">
            <thead>
              <tr>
                <th scope="col">{t('field.part_code')}</th>
                <th scope="col" class="is-end">{t('projects.required')}</th>
                <th scope="col" class="is-end">{t('projects.stock')}</th>
                <th scope="col" class="is-end">{t('projects.takeCount')}</th>
                <th scope="col" class="is-end">{t('projects.takeLeft')}</th>
                <th scope="col">{t('projects.status')}</th>
              </tr>
            </thead>
            <tbody>
              {lines.map((l) => (
                <tr key={l.id}>
                  <td class="mono">{l.part_code}</td>
                  <td class="is-end num">{formatNumber(l.needed)}</td>
                  <td class="is-end num">{formatNumber(l.stock)}</td>
                  <td class="is-end num"><strong>{formatNumber(l.taken)}</strong></td>
                  <td class="is-end num">{formatNumber(l.stock - l.taken)}</td>
                  <td>{l.shortage > 0 ? <Badge tone="warn">{t('projects.missing', { count: l.shortage })}</Badge> : <Badge tone="ok">{t('projects.enough')}</Badge>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Dialog>
  );
}
