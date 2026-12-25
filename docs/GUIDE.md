# Guide

[Türkçe](GUIDE.tr.md)

## First steps

- **Add part** (Ctrl+N) adds one part. **Import** (Ctrl+I) reads an order or a list: Excel, CSV, PDF or the file
  that the browser extension saves. Every line can be changed on the review screen before it is added.
- Ctrl+K finds commands and settings by name. F1 lists the keys.
- What was deleted comes back with **Undo** or Ctrl+Z. Imports are undone from the import page, whole
  inventories from the page **Backups**.

## Browser extension

For Brave, Chrome and Edge. The extension is installed with the app; the browser has to be told once.
**Settings** > **Browser extension** shows the steps and the path of the folder.

1. Open `brave://extensions` (or `chrome://extensions`, `edge://extensions`) and turn on **Developer mode**.
   Remove an older copy of the extension if one is listed.
2. Choose **Load unpacked**, paste the path copied from the settings and select the folder.
3. Open an order page of a supported shop. The panel at the bottom right says how many lines it found. **Send
   to the app** opens the review in the app; if the browser asks whether to open the app, allow it.

The button of the extension in the browser switches the panel off everywhere or in one shop. The settings of
the app can refuse lists from the extension. If the app does not open, use **Save as file** in the panel and
drop the `.cinv.json` file on the import page. An update of the app brings the new extension along; the
browser takes it at its next start.

## Scanned orders

The text of scanned PDFs is recognized by Windows, on your computer. It can miss lines and mix up characters
such as 0 and O: compare every line with the paper on the review screen.

## Updates

The app asks GitHub at its start whether there is a new version; a switch in **Settings** > **About** turns that
off. A newer version is named in the status bar. It is downloaded and installed only when you say so, and the file is
compared with the checksum that GitHub gives for it. A copy that no installer set up cannot update itself; the app
then shows the way to the page of the version.

## Data and privacy

Your parts, projects, settings and backups are in `%APPDATA%\com.bugragungoz.component-inventory` (also shown in
**Settings** > **About**). The folder of the same name in `%LOCALAPPDATA%` holds only the place of the window, a
downloaded update and the files of the page view. The app goes online only to ask GitHub for a new version and to
download it; it tells GitHub its name, not its version. If you turn on the Drive copy, it writes files
into a folder that the Google Drive program on your computer syncs. The extension reads product names, codes and
counts from the page and sends them, with the name of the shop and the address of the page, only to the app on this
computer.

## Languages

Turkish and English are complete. German, Russian, Simplified Chinese and Arabic are translated but not yet read
by a native speaker; the app marks them "not reviewed yet". How to correct one: [CONTRIBUTING.md](../CONTRIBUTING.md#translations).
