/**
 * The project's schematic: a PDF, an image, or a KiCad schematic drawn with each part marked by
 * whether there is enough stock for this project (a word in the legend and the tooltip, never
 * color alone).
 */
import { useEffect, useMemo, useState } from 'preact/hooks';
import { api } from '../../api/commands';
import type { BomRow, Project } from '../../api/types';
import { Button } from '../../components/Button';
import { EmptyState, Spinner } from '../../components/Misc';
import { buildOverlayModel, isReadable, type OverlayModel, type PlacementStatus } from '../../domain/kicad';
import { t } from '../../i18n';
import { components } from '../../state/inventory';
import { toast } from '../../state/toasts';
import { errorMessage } from '../inventory/labels';
import { PdfViewer } from './PdfViewer';
import { upsertProject } from './state';
import { ZoomView } from './ZoomView';

type Loaded =
  | { kind: 'pdf'; bytes: Uint8Array }
  | { kind: 'image'; url: string }
  | { kind: 'kicad'; text: string }
  | { kind: 'text'; text: string };

const IMAGE: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp', svg: 'image/svg+xml' };

export function classifySchematic(path: string, bytes: Uint8Array): Loaded {
  const ext = path.split('.').pop()?.toLowerCase() ?? '';
  if (ext === 'pdf' || (bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46)) return { kind: 'pdf', bytes };
  if (IMAGE[ext]) return { kind: 'image', url: URL.createObjectURL(new Blob([bytes as BlobPart], { type: IMAGE[ext] })) };
  const text = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  if (text.trimStart().startsWith('(kicad_sch')) return { kind: 'kicad', text };
  return { kind: 'text', text: text.slice(0, 50_000) };
}

const STATUS_ORDER: PlacementStatus[] = ['ok', 'short', 'extra', 'unknown', 'excluded'];

function KicadView({ model }: { model: OverlayModel }) {
  const legend = (
    <ul class="legend">
      {STATUS_ORDER.map((s) => (
        <li key={s}><span class={`legend-dot sch-${s}`} aria-hidden="true" />{t(`schematic.status.${s}`)}</li>
      ))}
    </ul>
  );
  return (
    <ZoomView width={model.width} height={model.height} label={t('schematic.kicadAlt', { count: model.markers.length })} legend={legend}>
      <g class="sch-sheets">
        {model.sheets.map((s, i) => (
          <g key={`p${i}`}>
            <rect x={s.x} y={s.y} width={s.width} height={s.height} />
            <text x={s.x} y={s.y - 4} font-size={model.refSize}>{s.name}</text>
          </g>
        ))}
      </g>
      <g class="sch-wires">{model.wires.map((w, i) => <line key={`w${i}`} x1={w.x1} y1={w.y1} x2={w.x2} y2={w.y2} />)}</g>
      <g class="sch-symbols">{model.symbols.map((w, i) => <line key={`s${i}`} x1={w.x1} y1={w.y1} x2={w.x2} y2={w.y2} />)}</g>
      <g class="sch-markers">
        {model.markers.map((m) => (
          <g key={`${m.reference}-${m.x}-${m.y}`} class={`sch-marker sch-${m.status}`}>
            <title>{`${m.reference} ${m.value}: ${t(`schematic.status.${m.status}`)}`}</title>
            <circle cx={m.x} cy={m.y} r={model.dotR} />
            <text x={m.x + model.dotR + 2} y={m.y - model.dotR} font-size={model.refSize}>{m.reference}</text>
          </g>
        ))}
      </g>
    </ZoomView>
  );
}

function PictureView({ url, label }: { url: string; label: string }) {
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const [broken, setBroken] = useState(false);
  if (broken) return <p class="muted">{t('schematic.imageError')}</p>;
  // An SVG without a size of its own has none; it is drawn as a square then and fits itself into it.
  if (!size) {
    return <img class="sr-only" src={url} alt="" onError={() => setBroken(true)}
      onLoad={(e) => { const i = e.currentTarget as HTMLImageElement; setSize({ width: i.naturalWidth || 1000, height: i.naturalHeight || 1000 }); }} />;
  }
  return <ZoomView {...size} label={label}><image href={url} {...size} /></ZoomView>;
}

export function Schematic({ project, bom, onImportBom }: { project: Project; bom: BomRow[]; onImportBom: (text: string) => void }) {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setLoaded(null);
    setError(null);
    if (!project.schematic_path) return;
    let cancelled = false;
    let url: string | null = null;
    api.readSchematic(project.id).then(
      (bytes) => {
        if (cancelled) return;
        const l = classifySchematic(project.schematic_path, bytes);
        if (l.kind === 'image') url = l.url;
        setLoaded(l);
      },
      (e) => { if (!cancelled) setError(errorMessage(e)); },
    );
    return () => { cancelled = true; if (url) URL.revokeObjectURL(url); };
  }, [project.id, project.schematic_path]);

  const model = useMemo(() => {
    if (loaded?.kind !== 'kicad') return null;
    return buildOverlayModel(loaded.text, components.value, new Map(bom.map((r) => [r.component_id, r])));
  }, [loaded, bom, components.value]);

  const pick = async () => {
    setBusy(true);
    try {
      const p = await api.pickSchematic(project.id);
      if (p) upsertProject({ ...project, ...p });
    } catch (e) {
      toast(errorMessage(e), { tone: 'warn' });
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    try {
      upsertProject(await api.updateProject({ id: project.id, schematic_path: '' }));
    } catch (e) {
      toast(errorMessage(e), { tone: 'warn' });
    }
  };

  if (!project.schematic_path) {
    return (
      <EmptyState icon="schematic" title={t('schematic.emptyTitle')} actions={<Button icon="folder" onClick={() => void pick()} disabled={busy}>{t('schematic.pick')}</Button>}>
        {t('schematic.emptyBody')}
      </EmptyState>
    );
  }
  return (
    <div class="schematic">
      <div class="schematic-head">
        <span class="mono truncate muted" title={project.schematic_path}>{project.schematic_path.split(/[\\/]/).pop()}</span>
        <span class="grow" />
        {loaded?.kind === 'kicad' && model ? <Button size="sm" icon="import" onClick={() => onImportBom(loaded.text)}>{t('schematic.importBom')}</Button> : null}
        <Button size="sm" variant="quiet" icon="folder" onClick={() => void pick()} disabled={busy}>{t('schematic.change')}</Button>
        <Button size="sm" variant="quiet" onClick={() => void remove()}>{t('schematic.remove')}</Button>
      </div>
      {error ? <p class="muted">{t('schematic.readError', { error })}</p> : !loaded ? <Spinner label={t('common.loading')} /> : null}
      {loaded?.kind === 'pdf' ? <PdfViewer bytes={loaded.bytes} /> : null}
      {loaded?.kind === 'image' ? <PictureView url={loaded.url} label={t('schematic.imageAlt', { name: project.name })} /> : null}
      {loaded?.kind === 'kicad' ? (model ? <KicadView model={model} /> : <p class="muted">{t(isReadable(loaded.text) ? 'schematic.kicadEmpty' : 'schematic.kicadBroken')}</p>) : null}
      {loaded?.kind === 'text' ? <pre class="schematic-text">{loaded.text}</pre> : null}
    </div>
  );
}
