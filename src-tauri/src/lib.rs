//! The desktop shell: thin typed commands over `inventory_core`, plus what only a desktop app does
//! (native dialogs, deep links, single instance, the backup and Drive timers, updates).

mod commands;
mod deeplink;
mod desktop;
mod frame;
mod ocr;
mod timers;
mod update;

use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, PoisonError, RwLock};

use inventory_core::{ApiError, Core, CoreError};
use tauri::{AppHandle, Manager};

pub struct AppState {
    /// The open database, or why it could not be opened.
    core: RwLock<Result<Arc<Core>, ApiError>>,
    pub(crate) deep_links: Mutex<Vec<String>>,
}

impl AppState {
    pub fn core(&self) -> Result<Arc<Core>, ApiError> {
        self.core.read().unwrap_or_else(PoisonError::into_inner).clone()
    }

    /// Opens the database with `open` (given the data folder and the parts library) and starts the
    /// timers. Does nothing while a database is open. The error stays for `core()` to tell.
    pub(crate) fn open(&self, app: &AppHandle, open: impl FnOnce(&Path, Option<PathBuf>) -> Result<Core, CoreError>) -> tauri::Result<()> {
        let data_dir = app.path().app_data_dir()?;
        let mut current = self.core.write().unwrap_or_else(PoisonError::into_inner);
        if current.is_err() {
            *current = open(&data_dir, library_path(app)).map(Arc::new).map_err(ApiError::from);
            if let Ok(core) = &*current {
                timers::start(app.clone(), Arc::clone(core));
            }
        }
        Ok(())
    }
}

/// Where the bundled reference library ends up: next to the resources in an installed app, in
/// `target/` during `tauri dev`, or at the repository root.
fn library_path(app: &AppHandle) -> Option<PathBuf> {
    let mut candidates = Vec::new();
    if let Ok(res) = app.path().resource_dir() {
        candidates.push(res.join("patched.db"));
        candidates.push(res.join("_up_").join("patched.db"));
    }
    candidates.push(PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("..").join("patched.db"));
    candidates.into_iter().find(|p| p.is_file())
}

/// wry's own WebView2 arguments, which it drops when the app passes any.
const WEBVIEW2_DEFAULT_ARGS: &str = "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection";

/// Opens the main window from `tauri.conf.json` (where it has `create: false`). WebView2 documents
/// `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS`, but it ignores the variable once the app passes
/// arguments of its own, and wry always does. The variable is added here so it works as
/// documented; the Windows CI run uses it to reach the built app over its DevTools port.
fn open_main_window(app: &tauri::App) -> tauri::Result<()> {
    let Some(mut config) = app.config().app.windows.iter().find(|w| w.label == "main").cloned() else {
        return Ok(());
    };
    if let Ok(extra) = std::env::var("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS") {
        if !extra.trim().is_empty() {
            config.additional_browser_args = Some(format!("{WEBVIEW2_DEFAULT_ARGS} {}", extra.trim()));
        }
    }
    // Shown only with its colors on, so no frame in the other theme flashes by.
    let shown = config.visible;
    config.visible = false;
    let window = tauri::WebviewWindowBuilder::from_config(app.handle(), &config)?.build()?;
    let saved = app.state::<AppState>().core().ok().and_then(|core| frame::saved_theme(&core));
    let dark = frame::starts_dark(saved.as_deref(), window.theme().unwrap_or(tauri::Theme::Dark));
    let _ = window.set_background_color(Some(frame::page_color(dark)));
    frame::paint(&window, dark);
    // The window library ignores a place outside the screens when it makes a window; the test build has one,
    // so that it does not cover the work of whoever runs it.
    if let (Some(x), Some(y)) = (config.x, config.y) {
        window.set_position(tauri::LogicalPosition::new(x, y))?;
    }
    if shown {
        window.show()?;
    }
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // This exe also finishes an update once the app has closed; then no part of the app may start.
    if update::run_helper() {
        return;
    }
    tauri::Builder::default()
        // Must be the first plugin: a second launch (or a deep link while running) focuses the
        // first window; the deep-link feature forwards the URL to the deep-link plugin.
        .plugin(tauri_plugin_single_instance::init(|app, _argv, _cwd| {
            if let Some(w) = app.get_webview_window("main") {
                deeplink::bring_to_front(&w);
            }
        }))
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let closed = ApiError::new("startup", "the database is not open");
            app.manage(AppState { core: RwLock::new(Err(closed)), deep_links: Mutex::new(Vec::new()) });
            app.manage(update::UpdateState::default());
            app.state::<AppState>().open(app.handle(), Core::open)?;
            update::clean_up_after_start(app.handle());
            deeplink::setup(app);
            // After the state is managed: the page calls commands as soon as it loads.
            open_main_window(app)?;
            Ok(())
        })
        .invoke_handler(commands::handler())
        .build(tauri::generate_context!())
        .expect("error while starting Component Inventory")
        .run(|app, event| {
            // The window is gone by now; the last changes still go into a backup and the Drive copy.
            if let tauri::RunEvent::Exit = event {
                if let Ok(core) = app.state::<AppState>().core() {
                    core.finish();
                }
            } else if let tauri::RunEvent::WindowEvent {
                event: tauri::WindowEvent::ThemeChanged(_) | tauri::WindowEvent::Focused(true),
                ..
            } = event
            {
                if let Some(w) = app.get_webview_window("main") {
                    frame::repaint(&w);
                }
            }
        });
}
