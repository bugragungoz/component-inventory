//! The main window: how it opens, the size and place it had last, full screen, and the title bar that the
//! page draws (docs/adr/0011-own-title-bar.md).

use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::Duration;

use inventory_core::settings::{self, AppSettings};
use inventory_core::themes;
use serde::{Deserialize, Serialize};
use tauri::utils::config::WindowConfig;
use tauri::{AppHandle, Emitter, LogicalSize, Manager, PhysicalPosition, PhysicalSize, WebviewWindow};

use crate::{deeplink, frame, AppState};

/// The size after the window stops filling the screen, on a screen that has room for it.
const USUAL: (f64, f64) = (1440.0, 880.0);
/// The part of a smaller screen that it takes instead.
const SHARE: f64 = 0.85;

/// Size (inside the frame) and place of the window while it did not fill the screen, in pixels of the screen.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
struct Place {
    x: i32,
    y: i32,
    width: u32,
    height: u32,
}

static LAST: Mutex<Option<Place>> = Mutex::new(None);
/// The window filled the screen before it went to full screen.
static WAS_MAXIMIZED: AtomicBool = AtomicBool::new(false);
/// What the page heard last, so that it hears each change once.
static TOLD: Mutex<Option<WindowState>> = Mutex::new(None);

/// How often the page has heard that the window should close.
static HEARD: AtomicU64 = AtomicU64::new(0);
/// How long a page may be busy before it counts as broken.
const PATIENCE: Duration = Duration::from_secs(10);

/// Waits for the page to hear of a request; true when it did not. `before` is the count at the request.
fn unheard(heard: &AtomicU64, before: u64, patience: Duration) -> bool {
    std::thread::sleep(patience);
    heard.load(Ordering::Relaxed) == before
}

/// The page saves and asks before the window closes, and closes it by itself. A page that does not even
/// hear of it must not keep the window open.
pub fn closing(window: WebviewWindow) {
    let before = HEARD.load(Ordering::Relaxed);
    std::thread::spawn(move || {
        if unheard(&HEARD, before, PATIENCE) {
            let _ = window.destroy();
        }
    });
}

/// The page heard it. When it asks something first, the question has to be seen.
#[tauri::command]
pub fn closing_heard(window: WebviewWindow, asks: bool) {
    HEARD.fetch_add(1, Ordering::Relaxed);
    if asks {
        deeplink::bring_to_front(&window);
    }
}

/// What the title bar of the page shows.
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
pub struct WindowState {
    pub maximized: bool,
    pub fullscreen: bool,
    pub focused: bool,
}

fn state(window: &WebviewWindow) -> WindowState {
    WindowState {
        maximized: window.is_maximized().unwrap_or(false),
        fullscreen: window.is_fullscreen().unwrap_or(false),
        focused: window.is_focused().unwrap_or(true),
    }
}

/// The settings that the window needs before the page is there; a database that did not open has none.
pub fn saved(app: &AppHandle) -> AppSettings {
    app.state::<AppState>().core().ok().and_then(|core| core.read(settings::get).ok()).unwrap_or_default()
}

/// Next to the database but not in it: the place belongs to this computer, not to a backup or the Drive copy.
fn place_file(app: &AppHandle) -> Option<PathBuf> {
    app.path().app_local_data_dir().ok().map(|dir| dir.join("window.json"))
}

fn read_place(app: &AppHandle) -> Option<Place> {
    serde_json::from_slice(&std::fs::read(place_file(app)?).ok()?).ok()
}

/// A place is used while a good part of the title bar lies on one of the screens (x, y, width, height).
fn on_a_screen(place: Place, screens: &[(i32, i32, u32, u32)]) -> bool {
    let (left, right) = (i64::from(place.x), i64::from(place.x) + i64::from(place.width));
    place.width >= 200
        && place.height >= 150
        && screens.iter().any(|&(x, y, w, h)| {
            let (x, y) = (i64::from(x), i64::from(y));
            let shared = right.min(x + i64::from(w)) - left.max(x);
            let top = i64::from(place.y);
            shared >= 200 && top >= y - 8 && top <= y + i64::from(h) - 60
        })
}

fn usual_size(screen: (f64, f64)) -> (f64, f64) {
    if screen.0 >= USUAL.0 && screen.1 >= USUAL.1 {
        USUAL
    } else {
        (screen.0 * SHARE, screen.1 * SHARE)
    }
}

/// Tells the page its theme and whose title bar the window has before it draws anything, so no other theme
/// and no second row of window buttons flash by. Only ids of the list get into the script.
pub fn first_page_script(setting: &str, own_title_bar: bool) -> String {
    let choice = |t: &themes::Theme| format!("['{}','{}']", t.id, if t.dark { "dark" } else { "light" });
    let system = format!(
        "matchMedia('(prefers-color-scheme: light)').matches ? {} : {}",
        choice(themes::shown(themes::SYSTEM, false)),
        choice(themes::shown(themes::SYSTEM, true))
    );
    let theme = themes::find(setting).map_or(system, choice);
    let bar = if own_title_bar { "own" } else { "system" };
    format!(
        "(() => {{ const [id, base] = {theme}; const set = () => {{ const d = document.documentElement; if (!d) return false; \
         d.dataset.palette = id; d.dataset.theme = base; d.dataset.titleBar = '{bar}'; return true; }}; \
         if (!set()) {{ const o = new MutationObserver(() => {{ if (set()) o.disconnect(); }}); o.observe(document, {{ childList: true }}); }} }})();"
    )
}

/// Size, place and title bar, before the window is shown. The test build has a place of its own outside
/// the screens, so that it does not cover the work of whoever runs it.
pub fn arrange(window: &WebviewWindow, config: &WindowConfig, settings: &AppSettings) -> tauri::Result<()> {
    if let (Some(x), Some(y)) = (config.x, config.y) {
        // The window library ignores a place outside the screens when it makes a window.
        window.set_position(tauri::LogicalPosition::new(x, y))?;
    } else {
        let screens: Vec<_> =
            window.available_monitors()?.iter().map(|m| (m.position().x, m.position().y, m.size().width, m.size().height)).collect();
        match read_place(window.app_handle()).filter(|p| on_a_screen(*p, &screens)) {
            Some(p) => {
                window.set_position(PhysicalPosition::new(p.x, p.y))?;
                window.set_size(PhysicalSize::new(p.width, p.height))?;
                if let Ok(mut last) = LAST.lock() {
                    *last = Some(p);
                }
            }
            None => {
                if let Some(m) = window.primary_monitor()? {
                    let screen = m.size().to_logical::<f64>(m.scale_factor());
                    let (w, h) = usual_size((screen.width, screen.height));
                    window.set_size(LogicalSize::new(w, h))?;
                    window.center()?;
                }
            }
        }
    }
    window.set_zoom(settings.interface_size as f64 / 100.0)?;
    if config.maximized && settings.fill_screen {
        window.maximize()?;
    }
    Ok(())
}

/// After every change of the window: remember the place, and tell the page what its title bar shows.
pub fn changed(window: &WebviewWindow) {
    let now = state(window);
    if !now.maximized && !now.fullscreen && !window.is_minimized().unwrap_or(true) {
        if let (Ok(at), Ok(size), Ok(mut last)) = (window.outer_position(), window.inner_size(), LAST.lock()) {
            *last = Some(Place { x: at.x, y: at.y, width: size.width, height: size.height });
        }
    }
    if let Ok(mut told) = TOLD.lock() {
        if *told != Some(now) {
            *told = Some(now);
            let _ = window.emit("window-state", now);
        }
    }
}

/// Called when the app ends.
pub fn remember(app: &AppHandle) {
    let last = LAST.lock().ok().and_then(|l| *l);
    if let (Some(place), Some(file)) = (last, place_file(app)) {
        if let Ok(text) = serde_json::to_vec(&place) {
            let _ = std::fs::write(file, text);
        }
    }
}

#[tauri::command]
pub fn window_state(window: WebviewWindow) -> WindowState {
    state(&window)
}

/// The one way into full screen and out of it. Windows keeps the drawing area of a frameless window that
/// fills the screen above the taskbar, which left a black strip there: it stops filling the screen first.
#[tauri::command]
pub fn toggle_fullscreen(window: WebviewWindow) -> tauri::Result<()> {
    if window.is_fullscreen()? {
        window.set_fullscreen(false)?;
        if WAS_MAXIMIZED.swap(false, Ordering::Relaxed) {
            window.maximize()?;
        }
    } else {
        let maximized = window.is_maximized()?;
        WAS_MAXIMIZED.store(maximized, Ordering::Relaxed);
        if maximized {
            window.unmaximize()?;
        }
        window.set_fullscreen(true)?;
    }
    Ok(())
}

#[derive(Debug, Clone, Copy, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum WindowButton {
    Minimize,
    /// Fills the screen, or goes back to the size before; out of full screen when it is there.
    Maximize,
    Close,
}

#[tauri::command]
pub fn press_window_button(window: WebviewWindow, button: WindowButton) -> tauri::Result<()> {
    match button {
        WindowButton::Minimize => window.minimize(),
        WindowButton::Maximize if window.is_fullscreen()? => toggle_fullscreen(window),
        WindowButton::Maximize if window.is_maximized()? => window.unmaximize(),
        WindowButton::Maximize => window.maximize(),
        // Asks the page first, as the button of Windows does: it saves what is being typed.
        WindowButton::Close => window.close(),
    }
}

/// The settings of the window that show at once: the size of the interface and whose title bar it has.
#[tauri::command]
pub fn apply_window_settings(app: AppHandle, window: WebviewWindow) -> tauri::Result<()> {
    let s = saved(&app);
    window.set_zoom(s.interface_size as f64 / 100.0)?;
    if window.is_decorated()? == s.own_title_bar {
        window.set_decorations(!s.own_title_bar)?;
        frame::repaint(&window);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    const SCREEN: (i32, i32, u32, u32) = (0, 0, 1920, 1080);

    fn place(x: i32, y: i32) -> Place {
        Place { x, y, width: 1200, height: 800 }
    }

    #[test]
    fn a_place_on_a_screen_that_is_gone_is_not_used() {
        assert!(on_a_screen(place(100, 100), &[SCREEN]));
        assert!(on_a_screen(place(-900, 20), &[SCREEN]));
        assert!(!on_a_screen(place(-1100, 20), &[SCREEN]), "too little left to hold on to");
        assert!(!on_a_screen(place(2000, 100), &[SCREEN]));
        assert!(on_a_screen(place(2000, 100), &[SCREEN, (1920, 0, 1920, 1080)]));
        assert!(!on_a_screen(place(100, -400), &[SCREEN]), "the title bar is above the screen");
        assert!(!on_a_screen(Place { width: 10, ..place(100, 100) }, &[SCREEN]));
    }

    #[test]
    fn a_page_that_answers_keeps_its_window() {
        let heard = AtomicU64::new(3);
        assert!(unheard(&heard, 3, Duration::ZERO), "a page that is silent does not");
        heard.fetch_add(1, Ordering::Relaxed);
        assert!(!unheard(&heard, 3, Duration::ZERO));
        assert!(unheard(&heard, 4, Duration::ZERO), "a later request needs its own answer");
    }

    #[test]
    fn the_usual_size_leaves_a_small_screen_visible() {
        assert_eq!(usual_size((1920.0, 1080.0)), USUAL);
        assert_eq!(usual_size((1280.0, 720.0)), (1088.0, 612.0));
    }

    #[test]
    fn the_page_gets_a_theme_of_the_list_and_the_title_bar() {
        let script = first_page_script("latte", true);
        assert!(script.contains("['latte','light']") && script.contains("titleBar = 'own'"), "{script}");
        let script = first_page_script("');alert('", false);
        assert!(!script.contains("alert") && script.contains("? ['bugra-light','light'] : ['bugra','dark']"), "{script}");
        assert!(script.contains("titleBar = 'system'"), "{script}");
    }
}
