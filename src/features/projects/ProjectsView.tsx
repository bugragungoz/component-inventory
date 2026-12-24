/**
 * Projects: a list on the left; the open project's parts list (BOM) with shortages, and its
 * schematic, on the right. Name, description and notes store themselves while they are typed.
 * Deleting a project asks first and can be undone.
 */
import { useEffect, useRef, useState } from 'preact/hooks';
import { api } from '../../api/commands';
import type { BomRow, Project, ProjectPatch } from '../../api/types';
import { Button } from '../../components/Button';
import { TextArea, TextField } from '../../components/Field';
import { IconButton } from '../../components/IconButton';
import { Badge, EmptyState, Spinner, Tabs } from '../../components/Misc';
import { formatNumber, t } from '../../i18n';
import { confirm } from '../../state/dialogs';
import { components, refreshUsage } from '../../state/inventory';
import { toast } from '../../state/toasts';
import { errorMessage } from '../inventory/labels';
import { LoadFailed } from './LoadFailed';
import { AddLine, BomTable, CountInput } from './PartsList';
import { Schematic } from './Schematic';
import { SchematicBomDialog } from './SchematicBomDialog';
import { loadProjects, projects, projectsLoaded, selectedProject, toastUndo, upsertProject } from './state';
import { TakeStockDialog } from './TakeStockDialog';
import { useAutosave } from './useAutosave';

const MAX_BOARDS = 100_000;

function ProjectList() {
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const create = async (e: Event) => {
    e.preventDefault();
    const n = name.trim();
    if (!n || busy) return;
    setBusy(true);
    try {
      const p = await api.createProject(n);
      upsertProject(p);
      selectedProject.value = p.id;
      setName('');
    } catch (err) {
      toast(errorMessage(err), { tone: 'warn' });
    } finally {
      setBusy(false);
    }
  };
  const move = async (i: number, d: -1 | 1) => {
    const before = projects.value;
    const list = before.slice();
    const j = i + d;
    if (j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j]!, list[i]!];
    projects.value = list;
    await api.reorderProjects(list.map((p) => p.id)).catch((err) => {
      projects.value = before;
      toast(errorMessage(err), { tone: 'warn' });
    });
  };
  return (
    <nav class="project-list" aria-label={t('projects.list')}>
      <form class="inline-form" onSubmit={(e) => void create(e)}>
        <TextField label={t('projects.newName')} hideLabel placeholder={t('projects.newName')} value={name} onValue={setName} />
        <IconButton icon="plus" label={t('projects.create')} type="submit" disabled={!name.trim() || busy} />
      </form>
      <ul>
        {projects.value.map((p, i) => (
          <li key={p.id} class="project-item">
            <button type="button" class="project-row" aria-current={selectedProject.value === p.id ? 'true' : undefined} onClick={() => { selectedProject.value = p.id; }}>
              <span class="truncate">{p.name}</span>
              <span class="muted num">{t('projects.lines', { count: p.line_count })}</span>
              {p.shortage > 0 ? <Badge tone="warn">{t('projects.short', { count: p.shortage })}</Badge> : p.line_count ? <Badge tone="ok">{t('projects.ready')}</Badge> : null}
            </button>
            <span class="project-move">
              <IconButton size="sm" icon="chevronUp" label={t('projects.moveUp', { name: p.name })} onClick={() => void move(i, -1)} disabled={i === 0} />
              <IconButton size="sm" icon="chevronDown" label={t('projects.moveDown', { name: p.name })} onClick={() => void move(i, 1)} disabled={i === projects.value.length - 1} />
            </span>
          </li>
        ))}
      </ul>
    </nav>
  );
}

function ProjectDetail({ project }: { project: Project }) {
  const [bom, setBom] = useState<BomRow[] | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [tab, setTab] = useState<'bom' | 'schematic' | 'notes'>('bom');
  const [texts, setTexts] = useState({ name: project.name, description: project.description, notes: project.notes });
  const [schematicText, setSchematicText] = useState<string | null>(null);
  const [taking, setTaking] = useState(false);
  const stored = useRef(project);
  stored.current = project;
  const asked = useRef(0);

  const reload = async () => {
    const mine = ++asked.current;
    void loadProjects().catch(() => {});
    void refreshUsage().catch(() => {});
    try {
      const rows = await api.listBom(project.id);
      if (mine !== asked.current) return;
      setBom(rows);
      setFailed(null);
    } catch (e) {
      if (mine === asked.current) setFailed(errorMessage(e));
    }
  };
  // The stock on the list changes with the inventory, also through an Undo while the list is open.
  useEffect(() => void reload(), [components.value]);

  const save = useAutosave(project.id, async (typed: typeof texts) => {
    const now = stored.current;
    const patch: ProjectPatch = { id: now.id };
    if (typed.name.trim() && typed.name.trim() !== now.name) patch.name = typed.name;
    if (typed.description !== now.description) patch.description = typed.description;
    if (typed.notes !== now.notes) patch.notes = typed.notes;
    if (Object.keys(patch).length > 1) upsertProject(await api.updateProject(patch));
  });
  const edit = (patch: Partial<typeof texts>) => {
    const typed = { ...texts, ...patch };
    setTexts(typed);
    save.change(typed);
  };
  const leaveName = () => {
    if (!texts.name.trim()) edit({ name: project.name });
    void save.flush();
  };

  const remove = async () => {
    const ok = await confirm({
      title: t('projects.deleteTitle', { name: project.name }),
      body: t('projects.deleteBody', { count: project.line_count }),
      confirmLabel: t('projects.delete'),
      cancelLabel: t('common.cancel'),
      danger: true,
    });
    if (!ok) return;
    try {
      await save.flush();
      const snap = await api.deleteProject(project.id);
      await loadProjects();
      void refreshUsage().catch(() => {});
      toastUndo(t('projects.deleted', { name: project.name }), async () => {
        const p = await api.restoreProject(snap);
        await loadProjects();
        selectedProject.value = p.id;
        void refreshUsage().catch(() => {});
      });
    } catch (e) {
      toast(errorMessage(e), { tone: 'warn' });
    }
  };

  const shortage = bom?.reduce((a, r) => a + r.shortage, 0) ?? 0;
  const pieces = t('status.pieces', { count: bom?.reduce((a, r) => a + r.needed, 0) ?? 0 });
  return (
    <section class="project-detail" aria-label={project.name}>
      <header class="project-head">
        {/* A long name wraps, so that it can be read to its end; a line break is no part of it. */}
        <textarea class="title-input" aria-label={t('projects.name')} rows={1} value={texts.name} maxLength={200}
          onInput={(e) => edit({ name: (e.currentTarget as HTMLTextAreaElement).value.replace(/[\r\n]+/g, ' ') })} onBlur={leaveName}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void save.flush(); } }} />
        <Button variant="danger" size="sm" icon="trash" onClick={() => void remove()}>{t('projects.delete')}</Button>
      </header>
      <div class="project-summary num">
        <label>
          {t('projects.boards')}
          <CountInput value={project.boards} max={MAX_BOARDS} label={t('projects.boards')} refused={t('projects.boardsInvalid', { max: formatNumber(MAX_BOARDS) })}
            onSave={async (boards) => { upsertProject(await api.updateProject({ id: project.id, boards })); void reload(); }} />
        </label>
        {bom ? (
          <>
            <span class="muted">
              {project.boards > 1
                ? t('projects.summaryBoards', { count: bom.length, pieces, boards: t('projects.boardCount', { count: project.boards }) })
                : t('projects.summary', { count: bom.length, pieces })}
            </span>
            {shortage > 0 ? <Badge tone="warn">{t('projects.missingTotal', { count: shortage })}</Badge> : bom.length ? <Badge tone="ok">{t('projects.allInStock')}</Badge> : null}
          </>
        ) : null}
        <span class="grow" />
        {bom?.length ? <Button size="sm" icon="stock" onClick={() => setTaking(true)}>{t('projects.takeTitle')}</Button> : null}
      </div>
      <Tabs value={tab} onChange={setTab} label={t('projects.tabs')}
        tabs={[{ value: 'bom', label: t('projects.bom'), count: bom?.length }, { value: 'schematic', label: t('projects.schematic') }, { value: 'notes', label: t('projects.notes') }]} />
      <div class="tab-panel" role="tabpanel">
        {tab === 'bom' ? (
          failed ? <LoadFailed title={t('projects.listFailed')} error={failed} onRetry={() => void reload()} /> : (
            <>
              <AddLine project={project} onAdded={() => void reload()} />
              {bom ? (
                <BomTable boards={project.boards} rows={bom} onChange={() => void reload()}
                  onRow={(row) => setBom((rows) => rows?.map((r) => (r.id === row.id ? row : r)) ?? null)} />
              ) : <Spinner label={t('common.loading')} />}
            </>
          )
        ) : null}
        {tab === 'schematic' ? <Schematic project={project} bom={bom ?? []} onImportBom={setSchematicText} /> : null}
        {tab === 'notes' ? (
          <div class="stack">
            <TextArea label={t('projects.description')} value={texts.description} onValue={(description) => edit({ description })} rows={2} maxLength={4000} onBlur={() => void save.flush()} />
            <TextArea label={t('projects.notes')} value={texts.notes} onValue={(notes) => edit({ notes })} rows={10} maxLength={50000} onBlur={() => void save.flush()} />
          </div>
        ) : null}
      </div>
      {taking ? <TakeStockDialog project={project} onClose={() => setTaking(false)} /> : null}
      {schematicText !== null ? <SchematicBomDialog project={project} text={schematicText} onClose={() => setSchematicText(null)} onDone={() => void reload()} /> : null}
    </section>
  );
}

export function ProjectsView() {
  const [failed, setFailed] = useState<string | null>(null);
  const load = () => {
    setFailed(null);
    loadProjects().catch((e) => setFailed(errorMessage(e)));
  };
  useEffect(load, []);
  const current = projects.value.find((p) => p.id === selectedProject.value) ?? null;
  return (
    <div class="view projects-view">
      <header class="toolbar">
        <h1 class="view-title">{t('nav.projects')}</h1>
      </header>
      {failed ? (
        <LoadFailed title={t('projects.loadFailed')} error={failed} onRetry={load} />
      ) : !projectsLoaded.value ? (
        <Spinner label={t('common.loading')} />
      ) : (
        <div class="split">
          <ProjectList />
          {current ? (
            <ProjectDetail project={current} key={current.id} />
          ) : (
            <EmptyState icon="projects" title={t('projects.emptyTitle')}>{t('projects.emptyBody')}</EmptyState>
          )}
        </div>
      )}
    </div>
  );
}
