<p align="center"><img src="src-tauri/icons/128x128@2x.png" alt="Component Inventory icon" width="96"></p>

<h1 align="center">Component Inventory</h1>

<p align="center"><b>A Windows app that keeps an inventory of your electronic parts on your computer.</b></p>

<p align="center">English · <a href="README.tr.md">Türkçe</a></p>
<p align="center"><a href="https://github.com/bugragungoz/component-inventory/releases/latest">Download</a> · <a href="docs/GUIDE.md">Guide</a> · <a href="CHANGELOG.md">Changelog</a> · <a href="CONTRIBUTING.md">Contributing</a></p>

![Inventory, dark theme](docs/screenshots/inventory-dark.png)

## What it does

It keeps the parts you have, the boxes they are in and what your projects need. Orders from Turkish
electronics shops come in through a browser extension, files through the import screen; you see every line
before it is added. The data stays on your computer: no account, no telemetry.

## Features

- **Table:** no pages, also with 100,000 parts; `direnc` finds `DİRENÇ`; low stock is marked.
- **Import:** extension, Excel, CSV, PDF and scanned PDF; each count says where it comes from ("10 units x 10-piece pack = 100 pieces"); an import can be undone later.
- **Storage places:** the same names as the boxes and drawers on your desk.
- **Projects:** a parts list that shows what is missing, with the schematic beside it (PDF, picture or KiCad).
- **Labels and export:** QR labels; Excel, CSV, JSON and a PDF list.
- **Backups:** before every bulk change; a copy in a Google Drive folder if you want one, to look at from a phone.
- **33 themes:** the whole window follows the theme, title bar included; Ctrl+K finds commands and settings by name.
- **Updates:** from inside the app, when you ask for them.

![Changing the theme with Ctrl+K and taking back a deleted part](docs/demo-themes.gif)

| Import review | Parts list of a project |
|---|---|
| ![The lines of an order with their counts and the new stock](docs/screenshots/import-review-tr.png) | ![The parts of a project and what is missing](docs/screenshots/projects-dark.png) |

## Installation

Windows 10 and 11, 64 bit. The window and the installation were tried on Windows 11, not on Windows 10.

1. Download **one** file from the [latest release](https://github.com/bugragungoz/component-inventory/releases/latest):
   `Component.Inventory_<version>_x64-setup.exe` installs for your user only and needs no administrator
   (recommended); `Component.Inventory_<version>_x64_en-US.msi` installs for the whole computer.
2. Run it. The files are not signed: if SmartScreen asks, choose **More info** > **Run anyway**.
3. Over an older version, install the same kind on top. If the format of the database changes, a copy goes to the folder `backups` first.
4. For shop orders, show the extension to the browser once: **Settings** > **Browser extension**
   ([steps](docs/GUIDE.md#browser-extension)).

## How it was made

With Rust, [Tauri](https://tauri.app), [Preact](https://preactjs.com) and SQLite. An AI assistant wrote the code;
bugra decided what it does. The colors of some themes come from open source projects such as Nord, Catppuccin and
Gruvbox; all of them are named in the app under **Settings** > **About**. The app has no connection to the shops and
brands whose orders it reads.

## License

[MIT](LICENSE)

---

Coded with Opus 5.5.
