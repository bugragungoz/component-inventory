/** A drawing or a picture to look at closely: the wheel and the buttons zoom, dragging and the arrow keys move it. */
import type { ComponentChildren } from 'preact';
import { useRef, useState } from 'preact/hooks';
import { IconButton } from '../../components/IconButton';
import { t } from '../../i18n';

const PAD = 30;
const ARROWS: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

export function ZoomView({ width, height, label, legend, children }: { width: number; height: number; label: string; legend?: ComponentChildren; children: ComponentChildren }) {
  const whole = { x: 0, y: 0, w: width, h: height };
  const [view, setView] = useState(whole);
  const drag = useRef<{ x: number; y: number; vx: number; vy: number } | null>(null);
  const svg = useRef<SVGSVGElement>(null);
  const fit = () => setView(whole);
  const zoom = (factor: number, cx = 0.5, cy = 0.5) =>
    setView((v) => {
      const w = Math.min(width * 4, Math.max(40, v.w / factor));
      const h = (w / v.w) * v.h;
      return { x: v.x + (v.w - w) * cx, y: v.y + (v.h - h) * cy, w, h };
    });
  return (
    <div class="viewer">
      <div class="viewer-bar" role="toolbar" aria-label={t('schematic.toolbar')}>
        <IconButton size="sm" icon="zoomOut" label={t('schematic.zoomOut')} onClick={() => zoom(1 / 1.25)} />
        <IconButton size="sm" icon="zoomIn" label={t('schematic.zoomIn')} onClick={() => zoom(1.25)} />
        <IconButton size="sm" icon="fit" label={t('schematic.fit')} onClick={fit} />
        {legend ? <><span class="sep" aria-hidden="true" />{legend}</> : null}
      </div>
      <div class="viewer-stage zoom-stage">
        <svg
          ref={svg}
          class="zoom-view"
          viewBox={`${view.x - PAD} ${view.y - PAD} ${view.w + PAD * 2} ${view.h + PAD * 2}`}
          role="img"
          tabindex={0}
          aria-label={label}
          onKeyDown={(e) => {
            const by = ARROWS[e.key];
            if (!by) return;
            e.preventDefault();
            setView((v) => ({ ...v, x: v.x + by[0] * v.w * 0.1, y: v.y + by[1] * v.h * 0.1 }));
          }}
          onWheel={(e) => {
            e.preventDefault();
            const r = svg.current!.getBoundingClientRect();
            zoom(e.deltaY < 0 ? 1.15 : 1 / 1.15, (e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
          }}
          onPointerDown={(e) => {
            (e.currentTarget as Element).setPointerCapture(e.pointerId);
            drag.current = { x: e.clientX, y: e.clientY, vx: view.x, vy: view.y };
          }}
          onPointerMove={(e) => {
            const d = drag.current;
            if (!d) return;
            const r = svg.current!.getBoundingClientRect();
            const k = Math.max((view.w + PAD * 2) / r.width, (view.h + PAD * 2) / r.height);
            setView((v) => ({ ...v, x: d.vx - (e.clientX - d.x) * k, y: d.vy - (e.clientY - d.y) * k }));
          }}
          onPointerUp={() => { drag.current = null; }}
          onDblClick={fit}
        >
          {children}
        </svg>
      </div>
      <p class="muted viewer-hint">{t('schematic.zoomHint')}</p>
    </div>
  );
}
