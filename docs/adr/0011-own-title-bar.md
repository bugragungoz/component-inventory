# 0011. The app draws its own title bar

- Status: accepted
- Date: 2026-12-24

## Context

The owner wrote down how their desktop programs look and behave (`docs/design/desktop-ui`) and a list of 33
themes (`docs/design/themes.json`). The first version of the frame kept the title bar of Windows and only
colored it (1.0.0-beta.8). That left a row with nothing but a name above a row with everything, and the
navigation took a whole column of its own.

## Decision

- The window has no system title bar. One row of 46 px carries the name with the menu, the pages, the
  command search, the settings and the buttons of the window. It is drawn by the page, in the colors of the
  theme. A setting brings the title bar of Windows back, for whoever needs it.
- The shell owns the window: `src-tauri/src/window.rs` arranges it at the start, remembers its place, enters
  and leaves the full screen in the right order, and tells the page what changed. The page only asks.
- A theme is an id from the list. The page has it as `data-palette`; `data-theme` still says dark or light
  for what depends only on that. The colors of the themes are generated into `src/styles/themes.css` by
  `npm run tokens`; nobody writes them by hand. The settings of earlier versions, dark and light, become the
  two Bugra themes.
- The settings are a window over the page, not a page. The categories stand only beside the inventory.
- What can be taken back happens at once and offers Undo, also with Ctrl+Z after the notice is gone. A
  question comes when parts would go that are not on the screen, when a custom column goes with its values,
  when typed input would be thrown away, and before anything that replaces the whole inventory.

## Where the app differs from the rules

- A warning stays until it is closed, beside the one notice that goes by itself: it can say that something
  was not saved.
- About names the author with the bare name at its top, not with "Made by" (owner, 2026-12-24).
- There is no save command (everything is stored as it is typed) and no redo. Two things wait for a button
  instead: the part form and the corrections of an import review. Closing the window or updating asks once
  before it loses them.
- A chosen line has text in the color `ink`, not `accent-ink`: in several themes the accent on that ground
  is below a contrast of 4.5.

## Consequences

- Windows 11 shows its layout menu when the pointer rests on a system maximize button. An own button does not
  bring it up; Win with an arrow key and dragging to an edge still work.
- Every new view has to be looked at in more than two themes. `tests/ui/areas/themes.mjs` measures the
  contrast in all of them, `src/domain/themes.test.ts` that of the values.
