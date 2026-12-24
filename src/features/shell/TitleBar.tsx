/**
 * The title bar of the app (docs/design/desktop-ui/titlebar.md): the app and its menu, the pages, room to
 * move the window, tools, and the buttons of the window. With the bar of Windows it stays as the toolbar,
 * without the three buttons.
 */
import { api } from '../../api/commands';
import { Icon } from '../../components/Icon';
import { Menu } from '../../components/Menu';
import { formatNumber, t } from '../../i18n';
import { components } from '../../state/inventory';
import { settings } from '../../state/settings';
import { commandsOpen, settingsOpen, view, type View } from '../../state/ui';
import { windowState } from '../../state/window';
import { appMenu } from './commands';
import { Logo } from './Logo';

export const PAGES: Array<{ view: View; icon: string; key: string }> = [
  { view: 'inventory', icon: 'inventory', key: 'nav.inventory' },
  { view: 'projects', icon: 'projects', key: 'nav.projects' },
  { view: 'import', icon: 'import', key: 'nav.import' },
  { view: 'backups', icon: 'backup', key: 'nav.backups' },
];

function WindowButtons() {
  const { maximized, fullscreen } = windowState.value;
  const filled = maximized || fullscreen;
  const press = (button: 'minimize' | 'maximize' | 'close') => void api.pressWindowButton(button).catch(() => {});
  const buttons = [
    { button: 'minimize', icon: 'winMinimize', label: t('window.minimize') },
    { button: 'maximize', icon: filled ? 'winRestore' : 'winMaximize', label: t(filled ? 'window.restore' : 'window.maximize') },
    { button: 'close', icon: 'close', label: t('window.close') },
  ] as const;
  return (
    // A click leaves the focus where it is: in the open dialog, or in the field being typed in.
    <div class="win-buttons" onMouseDown={(e) => e.preventDefault()}>
      {buttons.map((b) => (
        <button type="button" key={b.button} class={`win-button win-${b.button}`} aria-label={b.label} title={b.label} onClick={() => press(b.button)}>
          <Icon name={b.icon} size={17} />
        </button>
      ))}
    </div>
  );
}

/** `ready` is false while the inventory loads or cannot be opened: then only the window can be used. */
export function TitleBar({ ready = true }: { ready?: boolean }) {
  // Until the settings are read, the shell has said which one it is (`first_page_script`).
  const own = settings.value?.own_title_bar ?? document.documentElement.dataset.titleBar !== 'system';
  // A window in full screen is not moved, and Tauri's double click would fill the screen past `toggle_fullscreen`.
  const { focused, fullscreen } = windowState.value;
  const drag = fullscreen ? {} : { 'data-tauri-drag-region': true };
  const leaveFullscreen = (e: MouseEvent) => {
    if (fullscreen && !(e.target as Element).closest('button, [role="menu"]')) void api.pressWindowButton('maximize').catch(() => {});
  };
  return (
    <header class={['titlebar', focused ? '' : 'is-behind'].filter(Boolean).join(' ')} {...drag} onDblClick={leaveFullscreen}>
      {ready ? (
        <Menu
          label={t('app.name')}
          align="start"
          items={appMenu()}
          trigger={(p) => (
            <button type="button" class="titlebar-app" title={t('menu.open')} {...p}>
              <Logo />
              <span class="titlebar-name">{t('app.name')}</span>
              <Icon name="chevronDown" size={14} />
            </button>
          )}
        />
      ) : <span class="titlebar-app" {...drag}><Logo /><span class="titlebar-name">{t('app.name')}</span></span>}
      {ready ? (
        <>
          <span class="titlebar-sep" aria-hidden="true" />
          <nav class="nav" aria-label={t('sidebar.navLabel')}>
            {PAGES.map((p) => (
              <button type="button" key={p.view} class="nav-item" title={t(p.key)} aria-current={view.value === p.view ? 'page' : undefined} onClick={() => { view.value = p.view; }}>
                <Icon name={p.icon} size={17} />
                <span class="nav-label">{t(p.key)}</span>
                {p.view === 'inventory' ? <span class="nav-count num">{formatNumber(components.value.length)}</span> : null}
              </button>
            ))}
          </nav>
        </>
      ) : null}
      <span class="titlebar-room" {...drag} />
      {ready ? (
        <div class="titlebar-tools">
          <button type="button" class="titlebar-tool titlebar-search" aria-label={t('commands.title')} title={`${t('commands.title')} (Ctrl+K)`} onClick={() => { commandsOpen.value = true; }}>
            <Icon name="search" size={17} />
          </button>
          <button type="button" class="titlebar-tool titlebar-settings" aria-label={t('nav.settings')} title={`${t('nav.settings')} (Ctrl+,)`} onClick={() => { settingsOpen.value = 'appearance'; }}>
            <Icon name="settings" size={17} />
          </button>
        </div>
      ) : null}
      {own ? <WindowButtons /> : null}
    </header>
  );
}
