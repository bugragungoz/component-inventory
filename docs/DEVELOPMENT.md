# Development

Node.js 22.22.2 or newer, Rust stable, and WebView2 on Windows.

```bash
npm ci                 # dependencies
npm run dev            # the app, live
npm run build          # installers: target/release/bundle
npm run ext:build      # extension: extension/dist
npm run verify         # versions, locales, lint, types, unit tests
npm run test:ui        # the interface on the real core
cargo test --workspace # the Rust core and the shell
```

| Part | What |
|---|---|
| `crates/inventory-core` | All data: SQLite schema and migrations, imports with undo, backups, export. |
| `src-tauri` | Tauri shell: the window, the update, the `component-inventory://` link, timers. |
| `src` | Interface: TypeScript, Preact, the [Bugra design system](design/bugra/README.md) and the [rules for desktop programs](design/desktop-ui/README.md). |
| `packages/cinv` | The format shared by the extension and the app, and each shop's pack rule. |
| `extension` | Manifest V3 browser extension. |

Decisions are in [adr](adr), releases in [RELEASING.md](RELEASING.md), the state of the work in [STATE.md](STATE.md).
