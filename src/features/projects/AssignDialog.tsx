/** Add the chosen parts to a project's parts list (or to a new project). */
import { useEffect, useState } from 'preact/hooks';
import { api } from '../../api/commands';
import type { Component } from '../../api/types';
import { Button } from '../../components/Button';
import { Dialog } from '../../components/Dialog';
import { Select, TextField } from '../../components/Field';
import { Note, Spinner } from '../../components/Misc';
import { parseUserQuantity } from '../../domain/number';
import { locale, t } from '../../i18n';
import { refreshUsage } from '../../state/inventory';
import { toast } from '../../state/toasts';
import { assignTo, view } from '../../state/ui';
import { errorMessage } from '../inventory/labels';
import { LoadFailed } from './LoadFailed';
import { loadProjects, projects, selectedProject, upsertProject } from './state';

const NEW = 'new';

export function AssignDialog({ parts }: { parts: Component[] }) {
  const [target, setTarget] = useState<string | null>(null);
  const [newName, setNewName] = useState('');
  const [qty, setQty] = useState('1');
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<{ load?: string; name?: string; qty?: string; save?: string }>({});

  const load = () => {
    setErrors({});
    loadProjects().then((list) => setTarget(String(selectedProject.value ?? list[0]?.id ?? NEW)), (e) => setErrors({ load: errorMessage(e) }));
  };
  useEffect(load, []);

  const close = () => { assignTo.value = null; };
  const apply = async (e: Event) => {
    e.preventDefault();
    if (busy) return;
    const n = parseUserQuantity(qty, locale.value);
    const noName = target === NEW && !newName.trim();
    const noCount = n === null || n < 1;
    setErrors({ ...(noName ? { name: t('projects.nameRequired') } : {}), ...(noCount ? { qty: t('projects.countInvalid') } : {}) });
    if (noName || noCount) return;
    setBusy(true);
    try {
      let projectId = Number(target);
      if (target === NEW) {
        const p = await api.createProject(newName.trim());
        upsertProject(p);
        projectId = p.id;
        // When the parts cannot be added, the next try goes into this project instead of making another one.
        setTarget(String(p.id));
      }
      const name = projects.value.find((p) => p.id === projectId)?.name ?? '';
      await api.addBomLines(parts.map((c) => ({ project_id: projectId, component_id: c.id, required_qty: n, note: '', add_to_existing: true })));
      close();
      toast(t('assign.done', { count: parts.length, name }), {
        tone: 'ok', actionLabel: t('assign.open'),
        onAction: () => { selectedProject.value = projectId; view.value = 'projects'; },
      });
      void refreshUsage().catch(() => {});
      void loadProjects().catch(() => {});
    } catch (err) {
      setErrors({ save: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  };

  const boards = projects.value.find((p) => String(p.id) === target)?.boards ?? 1;
  return (
    <Dialog title={t('assign.title', { count: parts.length })} onClose={close} busy={busy}
      actions={<><Button onClick={close} disabled={busy}>{t('common.cancel')}</Button><Button variant="primary" type="submit" form="assign-form" disabled={busy || !target}>{t('assign.confirm')}</Button></>}>
      {errors.load ? <LoadFailed title={t('projects.loadFailed')} error={errors.load} onRetry={load} /> : !target ? <Spinner label={t('common.loading')} /> : (
        <form id="assign-form" class="stack" onSubmit={(e) => void apply(e)}>
          <p class="muted mono truncate">{parts.slice(0, 6).map((p) => p.part_code).join(', ')}{parts.length > 6 ? ` +${parts.length - 6}` : ''}</p>
          {errors.save ? <Note tone="warn" icon="alert">{errors.save}</Note> : null}
          <Select label={t('assign.project')} value={target} onValue={setTarget}
            options={[...projects.value.map((p) => ({ value: String(p.id), label: p.name })), { value: NEW, label: t('assign.newProject') }]} />
          {target === NEW ? <TextField label={t('projects.name')} value={newName} onValue={(v) => { setNewName(v); setErrors({}); }} error={errors.name} maxLength={200} /> : null}
          <TextField label={t('assign.qty')} value={qty} onValue={(v) => { setQty(v); setErrors({}); }} inputMode="numeric" class="num" error={errors.qty}
            hint={boards > 1 ? t('assign.qtyHintBoards') : t('assign.qtyHint')} />
        </form>
      )}
    </Dialog>
  );
}
