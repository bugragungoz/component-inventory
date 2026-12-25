# Changelog

Versions follow `1.0.0-beta.N` until 1.0.0 (docs/adr/0006-versions-and-releases.md). Dates are when a
version was tagged.

## 1.0.0-beta.9 (not released)

### Added

- 33 themes, dark and light. The settings show each one as a small window; choosing it changes the app at
  once. The foreign ones are named with their source in About. The dark and light theme of before are the
  first two.
- The window has one bar of its own: the menu with the name, the pages, the search, the settings and the
  buttons of the window. Double click, dragging and the arrow keys with Win work as before. A setting brings the
  title bar of Windows back.
- Ctrl+K finds commands, settings and themes by name or by a related word.
- The interface can be made larger or smaller, from 90 to 150 percent (settings, Ctrl with + and -).
- F11 covers the whole screen.
- A new version is downloaded, checked against the checksum of GitHub and installed from inside the app. It
  is only looked for at the start; nothing is downloaded without a click.
- The PDF list names the app at the top and its author at the foot; the second can be switched off in the
  settings.
- About: version, license, what the app does, links, keys and where the themes come from.

### Changed

- The settings are a window over the page, in six sections, and keep their size.
- Deleting parts or a project happens at once. Undo is in the notice, and Ctrl+Z works after the notice is
  gone, for every step since the start. A question comes only when ticked parts are not in the open list.
- Closing the window with a half-filled part form or a corrected import review asks first.
- One notice at a time, for 5 seconds; it stays while the pointer is on it. Warnings stay until closed.
- A new version is named in the status bar and no longer in a notice.
- The window comes back with the size and place it had when it does not fill the screen.
- The READMEs are shorter; the steps for the browser extension are in the guide.

### Fixed

- Undoing a restore no longer throws away what was done since; the app says so and leads to the backups.
- An undo that did not work can be tried again.
- Undoing a removed line of a parts list no longer doubles its count when the part was added again.
- The shortcuts work on Russian and Arabic keyboards, and beside a ticked box.
- A settings field keeps what was typed when the window closes, and says so when a value cannot be kept.
- The start screen for a database that does not open can be scrolled in a small window.
- The gray text in the search fields is readable in every theme.

## 1.0.0-beta.8 (2026-12-24)

### Added

- The browser extension is installed with the app and updated with it. The settings show the steps and
  the path for loading it into the browser once.
- The button of the extension in the browser switches its panel off, everywhere or in one shop; open pages
  follow at once. The settings of the app can refuse lists from the extension.

### Changed

- The app opens maximized. On Windows 11 the frame of the window has the colors of the theme, on Windows 10
  it is dark or light with it.
- The icons of the menus, buttons, categories and subcategories are redrawn as one set: standard circuit
  symbols and plain views of the parts that stay clear at a small size. Linear potentiometers, SPDT relays
  and PNP Darlingtons have icons of their own.
- The extension has the same id from every folder and runs on https pages only. It removes the panel of an
  older copy that is still loaded.

## 1.0.0-beta.7 (2026-12-24)

The first start brings the database to schema 2 and keeps a copy of the old one in `backups`. An older
version of the app cannot open the database afterwards.

### Added

- Scanned orders: the text of a PDF without a text layer is recognized by Windows, on the computer and
  without internet. Every line is marked to be compared with the paper. Pages that are pictures in an
  otherwise readable PDF are recognized too, and a long reading can be stopped.
- Projects can be planned for several boards, and their parts taken out of stock in one step.
- A parts list from a KiCad schematic shows its changes first and can be undone. Several sheets, chips
  with several units and parts marked as not populated are counted right.
- The import review shows the stock now and afterwards, names the parts that "Replace everything"
  removes, and says which columns, sheets and lines were not read. Several files open one after another.
- Undoing an import shows first what will happen, in any order of imports.
- Every bulk change is one step with one backup and one Undo.
- When the database does not open, the start screen offers to try again or to restore a backup.
- Search finds everything the table shows, puts matching part codes first and suggests names.
- The kind of part is read from the shop link of an order where the link names it.

### Fixed: counts and data

- Numbers typed with a decimal comma are read as what they are. An unclear count is refused.
- An order can no longer be booked twice from the same review.
- A count of 0 is imported as 0, an empty count is pointed out, and a count that was not found in a
  printed table is never taken as 1.
- The app's own CSV, Excel and JSON files come back without doubled counts or second parts, with places,
  prices and own columns.
- "Set counts" leaves descriptions, packages and links alone. Excel numbers and barcodes are read exactly.
- Undoing an import no longer takes back what was changed by hand or by a later import, and says which
  parts were merged into another one since.
- "Replace everything" keeps the picture of a part and what the list has no column for.
- Two parts whose codes differ only in case, such as 10m and 10M, keep their own counts in an import.
- The part form saves only what was changed in it, so a count that changed meanwhile stays.
- A count larger than the app can store is refused in the part form and the detail panel.
- Merging duplicates keeps the place, price and notes of the other part in the notes.
- Auto-categorize no longer joins different parts, and never ticks duplicates by itself. It does not
  fill in the package and maker of another version of a part.
- Printed lines that are marked as cancelled or returned are pointed out.
- The own columns of the old app show their values again and can be imported.
- 4.7k in a schematic is no longer taken for 47K.
- Bulk changes can be undone one after another, the last one first.
- Restoring a backup can itself be undone, and the Drive copy of another computer is not replaced
  without a question.

### Fixed: everything else

- Printed orders are read by the places of their texts, so tables without lines, cards, grids and
  e-invoices are read. What cannot be read is reported.
- Failed reads and writes are reported as failed, and forms keep what was typed.
- A double click on a button no longer closes the dialog it opened. Escape closes only the topmost thing.
- The table keeps its place and the keyboard focus. The code and the count stay in view in a small window.
- Categories and parameter choices are shown in the language of the screen; sorting goes by size.
- Labels show the whole code and place, and the sheet with 2 x 7 labels has the usual measures.
- The PDF list shows long texts completely and reads correctly in Arabic.
- The Excel export and the Drive workbook no longer stop at unusual names or very long texts.
- Projects and wide dialogs fit into a small or enlarged window.
- The extension no longer offers removed or refunded parts, emptied carts or cancelled orders,
  and names the lines it could not read.

### Security

- Rust and npm packages with published faults are updated; `npm audit` finds none.

### Behind the scenes

- A release is published only after its checks pass, with the installers that were tested.
- Building needs Node 22.22.2 and Rust 1.89.

## 1.0.0-beta.6 (not released)

Built on the owner's computer only, on top of beta.4; both changes are part of beta.7.

- A plain JSON list of parts is read like a spreadsheet, not only the extension's files.
- Import lines with a count of 0 are kept.

## 1.0.0-beta.5 (2026-10-23)

### Fixed

- Backup retention could delete any other `.db` file in the backups folder, such as a copy put
  there by hand or a backup of the old app, once thirty newer backups existed. It now deletes only
  the automatic backups this app writes.
- An import that had a part code in different case from the one in the inventory ("ne555" for
  NE555) made a second part instead of adding to the first, although the review showed the lines
  summed and the existing stock. Codes now match regardless of case, as the review shows.
- A PDF that pdf.js never finished reading left "Reading..." on screen with no message. After 45
  seconds the read is stopped and the screen says what to do.
- In windows under 1100 px, sidebar names broke in the middle of a word, and notices covered the
  import button; the same notice no longer stacks. The review's "Birimdeki adet" header was cut
  in a 960 px window; review headers now wrap between words.
- Screen readers no longer read "check mark" as part of a chosen filter chip's name.
- PDF schematics stayed blank in the Projects page in some WebView2 versions: pdf.js's modern
  build uses a JavaScript function they lack. PDFs are now drawn and read with its legacy build.

### Security

- pdf.js is updated to 6.4.299. Versions from 5.6.83 to 6.2.107 could run a script hidden in a
  PDF when it was opened (GHSA-hq66-cqwq-w95j).
- SheetJS, which reads Excel files for the import, is updated from 0.18.5 to 0.20.3. A crafted
  file could change the page's built-in objects (GHSA-4r6h-8v6p-xvw6) or freeze the window
  (GHSA-5pgg-2g8v-p4x9). SheetJS no longer publishes to npm, so it comes from its own CDN.
- DOMPurify, which jsPDF brings along, is updated to 3.4.17 (GHSA-cg2g-xh64-v4q7). The app never
  used the part of jsPDF that loads it.

## 1.0.0-beta.4 (2026-10-03)

### Fixed

- The table sort chosen last time is restored at start (it was saved but never read back).

## 1.0.0-beta.3 (not released)

### Fixed

- After the column order was saved, the part code and the count moved to the far end of the table, off
  screen once columns fit their text. Fixed columns keep their place, and the description is the one
  flexible column, so nothing important needs sideways scrolling.
- Sidebar names break only between words; the sidebar is a little wider.
- One send from the extension could reach the app two or three times and then open the same review
  again after Cancel; repeats within 15 seconds are ignored.

## 1.0.0-beta.2 (not released)

The first round of the owner's checks on their laptop.

### Fixed

- A list sent from the extension could vanish without a word: an error while opening it was
  swallowed, and a second list replaced the open review. Errors now show with the file fallback, lists
  wait their turn, and the window comes to the front.
- The status bar said "Drive synced -" before anything was written; the Drive copy is now written once
  at start, so the phone's sheet matches the database.
- Names are no longer cut with "...": table columns fit their header and longest value, and the
  sidebar, review notes and paths wrap. Notices sit at the start so they do not cover the main buttons.
- The owner's own categories (kept from the old app) had a tag icon; they and their subcategories now
  have fitting icons, several redrawn (soldering iron, toroid core, pliers, screwdriver, PCB, solder
  spool, jar, gear, ASIC, shield, fuses, a four-diode bridge, LED arrows, relay).
- The shop is spelled Özdisan. The public README and changelog no longer name the shops.
- `npm run verify` and `clippy -D warnings` failed on a Windows checkout; the extension e2e failed on
  Windows paths; the real-app test deleted the data folder wherever it ran (now CI only).

### Added

- Move chosen parts to a storage place, and rename a place for all its parts (both with a backup).

### Changed

- No wand icons on the guess buttons and on auto-categorize; the schematic tab shows a page icon.
- Turkish is no longer marked "not reviewed" (the owner reads it).

## 1.0.0-beta.1 (not released)

A rebuild from scratch on the owner's brief (docs/REBUILD_BRIEF.md). Your database is opened, copied to
`backups/pre-migration-v0-*.db` and moved to the new format on the first start.

### Added

- A Rust core (`crates/inventory-core`) that owns all data: schema migrations with a copy kept before
  each one, atomic imports, Undo for imports, deletes, bulk changes and restores, backups with a diff
  against the current inventory, Excel/CSV/JSON export, and the Drive copy written atomically.
- Import review for every source: per-line confidence, editable count and pack size, "why this number",
  column mapping, exclusion, add / set / replace, and an import history with Undo.
- PDF import that reads printed order and cart pages by their quantities (verified on real order
  pages of three supported shops printed to PDF).
- A third order page extractor in the extension (30 lines, 114 pieces on the real page), with cancelled
  lines left out and count x unit price checked against the line total.
- A part library lookup in the add dialog and the import, mapped into the app's own categories.
- Projects with a KiCad, PDF or image schematic, and a parts list built from a KiCad schematic.
- Label sheets with QR codes and a PDF inventory list, both correct in every language.
- Storage place (TR "Saklama yeri"): optional, hidden until a part has one (B10).
- German, Russian, Simplified Chinese and Arabic (right to left), marked unreviewed.
- An icon for every category and subcategory; a new app icon that reads on light and dark taskbars (B9);
  installer images.
- UI checks on the real core (`npm run test:ui`), the extension in Chromium (`npm run test:ext`), and the
  built app in WebView2 on Windows CI.

### Changed

- The interface is rebuilt in TypeScript with Preact on the Bugra design system; the table renders only
  the rows in view.
- Quantities typed by hand are read in the interface language; shop numbers keep the shop rule
  (`1.000` is a thousand).
- A product without a part number from a shop that sells packs is kept under its name without "- N Adet", so packs of
  10 and of 50 of the same resistor end up on one part.
- A long file (an old inventory sheet) opens in the review at once; its lines are drawn as the list
  is scrolled.
- The update check only shows a notice; it never opens Settings (B6).

### Removed

- The Ollama / AI features, as the owner decided.

### Fixed

- B6: an unreadable app version announced every release as an update.
- B7, B8: deleting a project and restoring a backup ran before the question was answered. Every question
  is now an in-app dialog that waits for the answer; `window.confirm` is a lint error.
- B11: "8'li DIP Switch" and "16'lı Entegre Soketi" were read as packs of 8 and 16. Only "- N Adet" names at
  the shop that sells packs are packs.
