/**
 * The themes, from the owner's list (docs/design/themes.json). The page is drawn with the generated
 * src/styles/themes.css; the values here only draw the small pictures of the picker.
 */
import list from '../../docs/design/themes.json';

export interface Theme {
  id: string;
  name: string;
  dark: boolean;
  colors: Record<string, string>;
  shape?: { window: number; panel: number; control: number; button: number };
  /** Set for a theme that someone else made. */
  credit?: string;
}

/** Follow Windows: its dark or its light theme. */
export const SYSTEM = 'system';
export const DARK = 'bugra';
export const LIGHT = 'bugra-light';

/** Whose colors a theme uses. The list names the source of some; these are the others. */
const PROJECTS: Record<string, string> = {
  nord: 'Nord, Arctic Ice Studio and Sven Greb. MIT.',
  dracula: 'Dracula Theme. MIT.',
  mocha: 'Catppuccin. MIT.',
  latte: 'Catppuccin. MIT.',
  'tokyo-night': 'Tokyo Night, enkia. MIT.',
  'gruvbox-dark': 'Gruvbox, Pavel Pertsev. MIT.',
  'gruvbox-light': 'Gruvbox, Pavel Pertsev. MIT.',
  'rose-pine': 'Rosé Pine. MIT.',
  'rose-pine-dawn': 'Rosé Pine. MIT.',
  everforest: 'Everforest, Sainnhe Park. MIT.',
  'everforest-light': 'Everforest, Sainnhe Park. MIT.',
  kanagawa: 'Kanagawa, Tommaso Laurenzi. MIT.',
  'one-dark': 'One Dark Pro, binaryify. MIT.',
  'night-owl': 'Night Owl, Sarah Drasner. MIT.',
  'ayu-dark': 'Ayu, Ike Ku. MIT.',
  'solarized-light': 'Solarized, Ethan Schoonover. MIT.',
};

/** Drawn for this app's owner; nobody else to name. */
const OWN = new Set(['murekkep', 'ozalit']);

interface Entry extends Theme { from: string; source?: string }

export const THEMES: Theme[] = (list as unknown as Entry[]).map(({ from, source, ...t }) => {
  const credit = from === 'kendi' || OWN.has(t.id) ? undefined : (PROJECTS[t.id] ?? source);
  return { id: t.id, name: t.name, dark: t.dark, colors: t.colors, ...(t.shape ? { shape: t.shape } : {}), ...(credit ? { credit } : {}) };
});

export function findTheme(id: string): Theme | undefined {
  return THEMES.find((t) => t.id === id);
}

/** The theme that a setting shows, given what Windows uses. */
export function shownTheme(setting: string, systemDark: boolean): Theme {
  return findTheme(setting) ?? findTheme(systemDark ? DARK : LIGHT)!;
}
