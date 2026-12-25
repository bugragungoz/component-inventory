# What the app adds to Bugra

Bugra was drawn for a website. A data-heavy desktop app needs pieces it does not have; each one below
is built from Bugra tokens and shapes, marked "(added)" in the code, and can be moved into the Bugra
artifact if the owner wants it there.

## Tokens (`docs/design/added-tokens.json`, generated into `src/styles/tokens.css`)

| Token | Value | Why |
|---|---|---|
| `--row-h` | 36px | Dense table rows; the table is virtual and needs a fixed height. |
| `--table-head-h` | 36px | Sticky table header. |
| `--toolbar-h` | 56px | The view toolbar. |
| `--statusbar-h` | 26px | Counts, last backup and Drive sync at the bottom. |
| `--sidebar-w` | 272px | The category tree beside the inventory. |
| `--panel-w` | 440px | The detail panel beside the table. |
| `--icon-ui` | 18px | Toolbar and row icons. |
| `--icon-category` | 20px | Category and subcategory icons. |
| `--dialog-w` | 560px | Form dialogs (Bugra's question dialog stays 440px). |
| `--dialog-w-wide` | 1080px | Labels, bulk suggestions, diffs. |
| `--z-panel` | 25 | The detail panel when it floats over the table. |
| `--z-tooltip` | 65 | Tooltips above dialogs and snackbars. |
| `--z-window` | 51 | The buttons of the window work over the scrim of a dialog. |
| `--titlebar-h`, `--winbtn-w`, `--control-h` | 46, 42, 28px | The title bar, from desktopUI. |
| `--nav-w`, `--nav-item-h`, `--settings-w`, `--settings-h` | 210, 34, 900, 640px | The settings window, from desktopUI. |
| `--logo-tile` | 56px | The logo in About, from desktopUI. |
| `--radius-window`, `-panel`, `-control`, `-button` | from Bugra's radii | Corners by what they belong to, so that a theme can have its own shape. |

The colors of the themes come from `docs/design/themes.json` and are generated into `src/styles/themes.css`.

## Components (`src/components`)

| Component | Notes |
|---|---|
| Button `quiet` and `danger` | Quiet has no outline until hovered; danger uses the `warn` outline and text. |
| Checkbox | Native input, 3:1 outline, accent fill with a check. |
| Dialog sizes | `question` (Bugra's), `form` and `wide`; focus moves in before paint, Escape answers the topmost dialog only. |
| Confirm host | Bugra's dialog for questions, answered through a Promise (B7, B8). Cancel has the focus. |
| Snackbars | One timed notice, with an Undo action; warnings stay beside it until closed. |
| Menu | A popover list with arrow keys and Escape. |
| Tabs | Pill tabs with a count. |
| Badge | A small pill with a word; status never by color alone. |
| Chip check | A chosen filter chip shows a check drawn by CSS with empty alternative text, so a screen reader hears the chip's name and "pressed", not "check mark". |
| Empty state | Says what is missing and offers the next action. |
| Progress, spinner | A thin line and an inline spinner. |
| Kbd | Keyboard keys in the shortcut list and the search hint. |
| Virtual table | Fixed rows, one scroller, sticky header, `role="grid"` with keyboard navigation. |
| Category icons | A 24 px, 1.6 stroke glyph for every category and subcategory: the IEC or IEEE symbol for circuit parts, a plain view for physical ones, checked at 18 px (`src/components/categoryIcons.ts`, gallery in `docs/design/category-icons.png` and `category-icons-light.png`). |
| Mode choice (added) | Three radio cards with a sentence each for add, set and replace, in a bar that stays in view with the import button. |
| Sheet switches (added) | Which sheets of a workbook the review reads. |
| Removal list (added) | The parts that "Replace everything" removes, before the button. |
| Result strip (added) | The last import above the next review, with its undo. |
| Undo dialog with preview (added) | What an undo will do and which parts it leaves alone. |
| Did you mean (added) | A line of suggestions when a search finds nothing. |
| Pinned table cells (added) | Code, count and row buttons stay in view when the columns do not fit. |
| Selection note (added) | Ticked parts that are not in the open list. |
| Boards field, take-out dialog (added) | How many boards a project is for, and booking its parts out. |
| Schematic changes dialog (added) | What a schematic adds to a parts list, with a choice of sheet files. |
| Picture zoom (added) | Zoom and move for a schematic that is a picture. |
| Progress bar with Cancel (added) | While labels or the PDF list are made. |
| Title bar (added) | One row with the menu, the pages, the tools and the buttons of the window (`docs/adr/0011-own-title-bar.md`). With the bar of Windows switched on, its frame is in `surface`, `ink` and `line-strong`. |
| Settings window (added) | Navigation on the left, one section at a time, "Saved as you go" and Done below. The size does not depend on the section. |
| Theme picker (added) | A radio group of small windows drawn in the colors and corners of each theme. |
| Command search (added) | A field over a list of commands; the keys or the place of each on the right. |
| Update panel, release notes (added) | One state at a time with one filled button for the step ahead. The notes are shown as text only. |
| Tips (added) | Three sentences on the empty inventory, closed once. |
| Browser extension section (added) | Numbered steps, the path of the folder and a switch in the settings. |
| Menu of the extension (added) | A switch for the panel and one for each shop, in the tokens of the app. |

## Print output

Labels and the PDF inventory list are black on white whatever the theme; they are drawn on a canvas so
every script prints (`docs/adr/0007-print-through-a-canvas.md`).
