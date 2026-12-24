/**
 * Every command and every setting once: the command search lists them all, the menu of the app shows
 * some, and the shortcuts run them.
 */
import { api } from '../../api/commands';
import type { MenuItem } from '../../components/Menu';
import { fold } from '../../domain/search';
import { SYSTEM, THEMES } from '../../domain/themes';
import { locale, t } from '../../i18n';
import { saveSettings, settings, theme } from '../../state/settings';
import { toast } from '../../state/toasts';
import { bulkOpen, columnsOpen, commandsOpen, editing, exportOpen, settingsGroup, settingsOpen, shortcutsOpen, view, type SettingsSection } from '../../state/ui';
import { nextUndo, runUndo } from '../../state/undo';
import { stepInterfaceSize, toggleFullscreen } from '../../state/window';
import { errorMessage } from '../inventory/labels';
import { checkForUpdate } from './update';

export interface Command {
  id: string;
  label: string;
  icon: string;
  /** Other words that find it. */
  words?: string;
  keys?: string;
  /** Where it stands, for a command without keys. */
  where?: string;
  run: () => void;
}

export const PROJECT_URL = 'https://github.com/bugragungoz/component-inventory';
/** The guide is written in the owner's two languages. */
export const guideUrl = () => `${PROJECT_URL}/blob/master/docs/${locale.value === 'tr' ? 'GUIDE.tr.md' : 'GUIDE.md'}`;
export const AUTHOR_URL = 'https://github.com/bugragungoz';

const warn = (e: unknown) => toast(errorMessage(e), { tone: 'warn' });
export const openUrl = (url: string) => void api.openUrl(url).catch(warn);

export function focusSearch(): void {
  view.value = 'inventory';
  requestAnimationFrame(() => document.querySelector<HTMLInputElement>('#inventory-search')?.focus());
}

/** These dialogs belong to the inventory page. */
function onInventory(open: () => void): () => void {
  return () => {
    view.value = 'inventory';
    open();
  };
}

export const openExport = onInventory(() => { exportOpen.value = true; });
export const quit = () => void api.pressWindowButton('close').catch(warn);
export const findUpdate = () => {
  settingsOpen.value = 'about';
  void checkForUpdate(true);
};

/** The settings by name: label, section, icon and words that find it. */
const SETTINGS: Array<[label: string, section: SettingsSection, icon: string, words?: string | undefined, group?: string]> = [
  ['settings.theme.label', 'appearance', 'palette', 'commands.words.theme'],
  ['settings.window.size', 'appearance', 'zoomIn', 'commands.words.size', 'window'],
  ['settings.window.ownBar', 'appearance', 'monitor', 'commands.words.window', 'window'],
  ['settings.window.fill', 'appearance', 'monitor', 'commands.words.window', 'window'],
  ['settings.language.label', 'appearance', 'globe', 'commands.words.language', 'language'],
  ['settings.columns.title', 'appearance', 'columns', undefined, 'columns'],
  ['settings.parts.defaultQuantity', 'parts', 'stock'],
  ['settings.parts.lowStock', 'parts', 'alert'],
  ['settings.parts.formMode', 'parts', 'edit'],
  ['settings.parts.storagePlace', 'parts', 'storage'],
  ['settings.backups.interval', 'backups', 'backup'],
  ['settings.backups.retention', 'backups', 'backup'],
  ['settings.export.title', 'backups', 'folder', undefined, 'export'],
  ['settings.export.signature', 'backups', 'folder', undefined, 'export'],
  ['settings.drive.title', 'drive', 'cloud', 'commands.words.drive'],
  ['settings.drive.enable', 'drive', 'cloud', 'commands.words.drive'],
  ['settings.extension.title', 'extension', 'link', 'commands.words.extension'],
  ['settings.extension.links', 'extension', 'link', 'commands.words.extension'],
  ['settings.updates.auto', 'about', 'refresh'],
  ['settings.about.title', 'about', 'info', 'commands.words.about'],
];

export function allCommands(): Command[] {
  const inInventory = t('nav.inventory');
  const inSettings = t('nav.settings');
  const go = (page: typeof view.value) => () => { view.value = page; };
  const undo = nextUndo.value;
  return [
    { id: 'search', label: t('shortcuts.search'), icon: 'search', keys: 'Ctrl+F', run: focusSearch },
    { id: 'add', label: t('inventory.add'), icon: 'plus', keys: 'Ctrl+N', words: t('commands.words.add'), run: () => { editing.value = 'new'; } },
    { id: 'import', label: t('nav.import'), icon: 'import', keys: 'Ctrl+I', words: t('commands.words.import'), run: go('import') },
    { id: 'export', label: t('inventory.export'), icon: 'export', keys: 'Ctrl+E', words: t('commands.words.export'), run: openExport },
    ...(undo ? [{ id: 'undo', label: `${t('common.undo')}: ${undo.label}`, icon: 'undo', keys: 'Ctrl+Z', run: () => void runUndo() }] : []),
    { id: 'inventory', label: t('nav.inventory'), icon: 'inventory', where: t('commands.page'), run: go('inventory') },
    { id: 'projects', label: t('nav.projects'), icon: 'projects', where: t('commands.page'), words: t('commands.words.projects'), run: go('projects') },
    { id: 'backups', label: t('nav.backups'), icon: 'backup', where: t('commands.page'), words: t('commands.words.backups'), run: go('backups') },
    { id: 'columns', label: t('inventory.columns'), icon: 'columns', where: inInventory, run: onInventory(() => { columnsOpen.value = true; }) },
    { id: 'categorize', label: t('inventory.autoCategorize'), icon: 'groups', where: inInventory, run: onInventory(() => { bulkOpen.value = true; }) },
    { id: 'settings', label: t('nav.settings'), icon: 'settings', keys: 'Ctrl+,', run: () => { settingsOpen.value = 'appearance'; } },
    { id: 'shortcuts', label: t('shortcuts.title'), icon: 'keyboard', keys: 'F1', run: () => { shortcutsOpen.value = true; } },
    { id: 'fullscreen', label: t('window.fullscreen'), icon: 'fullscreen', keys: 'F11', run: () => void toggleFullscreen() },
    { id: 'larger', label: t('window.larger'), icon: 'zoomIn', keys: 'Ctrl++', run: () => void stepInterfaceSize(1).catch(warn) },
    { id: 'smaller', label: t('window.smaller'), icon: 'zoomOut', keys: 'Ctrl+-', run: () => void stepInterfaceSize(-1).catch(warn) },
    { id: 'data', label: t('settings.backups.openData'), icon: 'folder', where: t('app.name'), run: () => void api.openFolder('data').catch(warn) },
    { id: 'guide', label: t('menu.guide'), icon: 'external', where: t('app.name'), run: () => openUrl(guideUrl()) },
    { id: 'update', label: t('update.look'), icon: 'refresh', where: t('settings.about.title'), words: t('commands.words.update'), run: findUpdate },
    { id: 'quit', label: t('menu.quit'), icon: 'power', where: t('app.name'), run: quit },
    ...SETTINGS.map(([label, section, icon, words, group]) => ({
      id: label, label: t(label), icon, where: inSettings, ...(words ? { words: t(words) } : {}), run: () => {
        settingsGroup.value = group ?? null;
        settingsOpen.value = section;
      },
    })),
    ...[{ id: SYSTEM, name: t('settings.theme.system') }, ...THEMES].map((x) => ({
      id: `theme-${x.id}`, label: `${t('settings.theme.label')}: ${x.name}`, icon: 'palette', words: t('commands.words.theme'),
      where: settings.value?.theme === x.id || (settings.value?.theme !== SYSTEM && theme.value.id === x.id) ? t('commands.current') : inSettings,
      run: () => void saveSettings({ theme: x.id }).catch(warn),
    })),
  ];
}

/** Commands whose name starts with the text, then those with it elsewhere, then other words for them. */
export function findCommands(text: string, list = allCommands()): Command[] {
  const parts = fold(text.trim()).split(/\s+/).filter(Boolean);
  if (!parts.length) return list.filter((c) => !c.id.startsWith('theme-'));
  const rank = (c: Command) => {
    const label = fold(c.label);
    const all = `${label} ${fold(c.words ?? '')} ${fold(c.where ?? '')}`;
    if (!parts.every((p) => all.includes(p))) return -1;
    if (label.startsWith(parts[0]!)) return 0;
    return parts.every((p) => label.includes(p)) ? 1 : 2;
  };
  return list.map((c) => ({ c, r: rank(c) })).filter((x) => x.r >= 0).sort((a, b) => a.r - b.r).map((x) => x.c);
}

/** The menu of the app holds what has no button of its own; settings are the exception, people look for them here. */
export function appMenu(): Array<MenuItem | 'separator'> {
  const undo = nextUndo.value;
  return [
    { label: undo ? `${t('common.undo')}: ${undo.label}` : t('common.undo'), icon: 'undo', keys: 'Ctrl+Z', disabled: !undo, title: undo ? undefined : t('menu.nothingToUndo'), onSelect: () => void runUndo() },
    { label: t('settings.backups.openData'), icon: 'folder', onSelect: () => void api.openFolder('data').catch(warn) },
    'separator',
    { label: t('shortcuts.title'), icon: 'keyboard', keys: 'F1', onSelect: () => { shortcutsOpen.value = true; } },
    { label: t('menu.guide'), icon: 'external', onSelect: () => openUrl(guideUrl()) },
    'separator',
    { label: t('window.fullscreen'), icon: 'fullscreen', keys: 'F11', onSelect: () => void toggleFullscreen() },
    { label: t('nav.settings'), icon: 'settings', keys: 'Ctrl+,', onSelect: () => { settingsOpen.value = 'appearance'; } },
    { label: t('menu.quit'), icon: 'power', onSelect: quit },
  ];
}

export const openCommands = () => { commandsOpen.value = true; };
