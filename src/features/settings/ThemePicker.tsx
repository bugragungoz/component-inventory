/** Every theme as a small window in its own colors; choosing one changes the app at once. */
import { useRef } from 'preact/hooks';
import { DARK, findTheme, LIGHT, SYSTEM, THEMES, type Theme } from '../../domain/themes';
import { t } from '../../i18n';
import { saveSettings, settings } from '../../state/settings';
import { toast } from '../../state/toasts';
import { errorMessage } from '../inventory/labels';

/** Drawn from the values of the theme, corners included. */
function Picture({ theme }: { theme: Theme }) {
  const c = theme.colors;
  const corner = (px: number, most: number) => Math.min(px / 2, most);
  const button = corner(theme.shape?.button ?? 99, 3.5);
  const panel = corner(theme.shape?.panel ?? 10, 6);
  return (
    <svg viewBox="0 0 120 72" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <rect width="120" height="72" fill={c.bg} />
      <path d="M0 13.5H120" stroke={c['line-strong']} />
      <circle cx="8" cy="7" r="2.2" fill={c['accent-ink']} />
      <rect x="13" y="5.5" width="24" height="3" rx="1.5" fill={c.ink} />
      <rect x="0" y="14" width="32" height="58" fill={c.surface} />
      <rect x="4" y="19" width="24" height="7" rx={corner(theme.shape?.control ?? 7, 3)} fill={c.selected} />
      <rect x="8" y="21.5" width="14" height="2" rx="1" fill={c.ink} />
      <rect x="8" y="31" width="16" height="2" rx="1" fill={c.muted} />
      <rect x="8" y="38" width="12" height="2" rx="1" fill={c.muted} />
      <rect x="38.5" y="19.5" width="75" height="33" rx={panel} fill={c.surface} stroke={c['line-strong']} />
      <rect x="44" y="26" width="34" height="3" rx="1.5" fill={c.ink} />
      <rect x="44" y="33" width="50" height="2" rx="1" fill={c.muted} />
      <circle cx="46" cy="42.5" r="2" fill={c.ok} /><circle cx="53" cy="42.5" r="2" fill={c.caution} /><circle cx="60" cy="42.5" r="2" fill={c.warn} /><circle cx="67" cy="42.5" r="2" fill={c.info} />
      <rect x="86" y="58" width="28" height="8" rx={button} fill={c.accent} />
      <rect x="93" y="61" width="14" height="2" rx="1" fill={c['on-accent']} />
    </svg>
  );
}

export function ThemePicker() {
  const box = useRef<HTMLDivElement>(null);
  const chosen = settings.value?.theme ?? SYSTEM;
  const ids = [SYSTEM, ...THEMES.map((x) => x.id)];
  const choose = (id: string) => void saveSettings({ theme: id }).catch((e: unknown) => toast(errorMessage(e), { tone: 'warn' }));
  // The arrow keys of a radio group: they move and choose. Up and down go by the lines on the screen.
  const onKey = (e: KeyboardEvent) => {
    const tiles = [...(box.current?.querySelectorAll<HTMLElement>('[role=radio]') ?? [])];
    const from = tiles.indexOf(document.activeElement as HTMLElement);
    if (from < 0) return;
    const perLine = tiles.findIndex((x) => x.offsetTop > tiles[0]!.offsetTop);
    const line = perLine > 0 ? perLine : tiles.length;
    const side = getComputedStyle(box.current!).direction === 'rtl' ? -1 : 1;
    const to = { ArrowRight: from + side, ArrowLeft: from - side, ArrowDown: from + line, ArrowUp: from - line, Home: 0, End: tiles.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    if (!tiles[to]) return;
    tiles[to].focus();
    choose(ids[to]!);
  };
  return (
    <div class="themes" role="radiogroup" aria-label={t('settings.theme.label')} ref={box} onKeyDown={onKey}>
      {ids.map((id) => {
        const theme = findTheme(id);
        const name = theme?.name ?? t('settings.theme.system');
        return (
          <button type="button" key={id} role="radio" class="theme" data-id={id} aria-checked={chosen === id} tabIndex={chosen === id ? 0 : -1} onClick={() => choose(id)} title={name}>
            <span class={theme ? 'theme-picture' : 'theme-picture is-split'}>
              {theme ? <Picture theme={theme} /> : <><Picture theme={findTheme(LIGHT)!} /><Picture theme={findTheme(DARK)!} /></>}
            </span>
            <span class="theme-name">{name}</span>
          </button>
        );
      })}
    </div>
  );
}
