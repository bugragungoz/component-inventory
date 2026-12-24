//! The window frame in the colors of the app's theme. The frame stays the one of Windows, so snapping,
//! the window menu and screen readers work as everywhere; only its colors are set (Windows 11; Windows 10
//! takes the dark or light frame alone).

use std::sync::atomic::{AtomicBool, Ordering};

use inventory_core::settings;
use tauri::{Theme, WebviewWindow};

/// The theme that the frame shows, to draw it again after Windows changed its own.
static DARK: AtomicBool = AtomicBool::new(true);

/// Colors of the tokens (`src/styles/tokens.css`): `surface`, `ink`, `bg`, and `line-strong` on `surface`.
#[cfg_attr(not(windows), allow(dead_code))] // Only Windows can color its frame; the tests compare them everywhere.
struct Colors {
    caption: [u8; 3],
    text: [u8; 3],
    page: [u8; 3],
    border: [u8; 3],
}

const DARK_COLORS: Colors =
    Colors { caption: [0x1b, 0x19, 0x17], text: [0xf4, 0xf1, 0xec], page: [0x13, 0x11, 0x10], border: [0x42, 0x40, 0x3d] };
const LIGHT_COLORS: Colors =
    Colors { caption: [0xff, 0xff, 0xff], text: [0x13, 0x11, 0x10], page: [0xf6, 0xf3, 0xee], border: [0xd0, 0xcf, 0xcf] };

fn colors(dark: bool) -> &'static Colors {
    if dark {
        &DARK_COLORS
    } else {
        &LIGHT_COLORS
    }
}

/// The color behind the page until it has drawn itself.
pub fn page_color(dark: bool) -> tauri::webview::Color {
    let [r, g, b] = colors(dark).page;
    tauri::webview::Color(r, g, b, 255)
}

/// The saved theme; "system", and a database that did not open, follow Windows.
pub fn starts_dark(theme: Option<&str>, windows: Theme) -> bool {
    match theme {
        Some("dark") => true,
        Some("light") => false,
        _ => windows != Theme::Light,
    }
}

pub fn saved_theme(core: &inventory_core::Core) -> Option<String> {
    core.read(settings::get).ok().map(|s| s.theme)
}

pub fn paint(window: &WebviewWindow, dark: bool) {
    DARK.store(dark, Ordering::Relaxed);
    #[cfg(windows)]
    if let Ok(hwnd) = window.hwnd() {
        dwm::paint(hwnd, dark, colors(dark));
    }
    #[cfg(not(windows))]
    let _ = window;
}

/// Windows may have given the frame its own theme again: after any change of its settings, some without an event.
pub fn repaint(window: &WebviewWindow) {
    paint(window, DARK.load(Ordering::Relaxed));
}

/// The page tells its theme when it opens and whenever it changes.
#[tauri::command]
pub fn set_window_theme(window: WebviewWindow, dark: bool) {
    paint(&window, dark);
}

#[cfg(windows)]
mod dwm {
    use windows::Win32::Foundation::{HWND, LPARAM, WPARAM};
    use windows::Win32::Graphics::Dwm::{
        DwmSetWindowAttribute, DWMWA_BORDER_COLOR, DWMWA_CAPTION_COLOR, DWMWA_TEXT_COLOR, DWMWA_USE_IMMERSIVE_DARK_MODE, DWMWINDOWATTRIBUTE,
    };
    use windows::Win32::UI::Input::KeyboardAndMouse::GetActiveWindow;
    use windows::Win32::UI::WindowsAndMessaging::{DefWindowProcW, WM_NCACTIVATE};

    use super::Colors;

    /// The dark frame before Windows 10 2004, where it had another number.
    const DARK_MODE_BEFORE_2004: DWMWINDOWATTRIBUTE = DWMWINDOWATTRIBUTE(19);

    /// Whether this version of Windows knows the attribute.
    fn set(hwnd: HWND, attribute: DWMWINDOWATTRIBUTE, value: u32) -> bool {
        // SAFETY: the window lives as long as the app, and the value is the 4 bytes each of these attributes takes.
        unsafe { DwmSetWindowAttribute(hwnd, attribute, std::ptr::from_ref(&value).cast(), 4) }.is_ok()
    }

    fn colorref([r, g, b]: [u8; 3]) -> u32 {
        u32::from_le_bytes([r, g, b, 0])
    }

    pub fn paint(hwnd: HWND, dark: bool, c: &Colors) {
        if !set(hwnd, DWMWA_USE_IMMERSIVE_DARK_MODE, u32::from(dark)) {
            set(hwnd, DARK_MODE_BEFORE_2004, u32::from(dark));
        }
        if !set(hwnd, DWMWA_CAPTION_COLOR, colorref(c.caption)) {
            // Windows 10 has no frame colors, and draws the dark or light frame only when the window is
            // activated or left: play that, ending in the state it has.
            // SAFETY: called on the thread of the window, with messages that only draw its frame.
            unsafe {
                let active = GetActiveWindow() == hwnd;
                for on in [!active, active] {
                    DefWindowProcW(hwnd, WM_NCACTIVATE, WPARAM(usize::from(on)), LPARAM(0));
                }
            }
            return;
        }
        set(hwnd, DWMWA_TEXT_COLOR, colorref(c.text));
        set(hwnd, DWMWA_BORDER_COLOR, colorref(c.border));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The value of a token in the block of a theme.
    fn token(theme: &str, name: &str) -> String {
        let css = include_str!("../../src/styles/tokens.css");
        let block = css.split(&format!(":root[data-theme='{theme}']")).nth(1).unwrap().split('}').next().unwrap();
        block.split(&format!("--{name}:")).nth(1).unwrap().split(';').next().unwrap().trim().to_string()
    }

    fn rgb(hex: &str) -> [u8; 3] {
        let n = u32::from_str_radix(hex.trim_start_matches('#'), 16).unwrap();
        [(n >> 16) as u8, (n >> 8) as u8, n as u8]
    }

    #[test]
    fn the_frame_has_the_colors_of_the_tokens() {
        for (theme, c) in [("dark", &DARK_COLORS), ("light", &LIGHT_COLORS)] {
            assert_eq!(c.caption, rgb(&token(theme, "surface")), "{theme}");
            assert_eq!(c.text, rgb(&token(theme, "ink")), "{theme}");
            assert_eq!(c.page, rgb(&token(theme, "bg")), "{theme}");
            // A frame has no transparency: the line is mixed with the surface under it.
            let line = token(theme, "line-strong");
            let parts: Vec<f64> =
                line.trim_start_matches("rgba(").trim_end_matches(')').split(',').map(|n| n.trim().parse().unwrap()).collect();
            let mixed: Vec<u8> = (0..3).map(|i| (parts[i] * parts[3] + f64::from(c.caption[i]) * (1.0 - parts[3])).round() as u8).collect();
            assert_eq!(c.border.to_vec(), mixed, "{theme}");
        }
    }

    #[test]
    fn the_saved_theme_decides_and_system_follows_windows() {
        assert!(starts_dark(Some("dark"), Theme::Light));
        assert!(!starts_dark(Some("light"), Theme::Dark));
        assert!(!starts_dark(Some("system"), Theme::Light));
        assert!(starts_dark(None, Theme::Dark));
    }
}
