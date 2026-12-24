//! The frame of the window in the colors of the app's theme: the thin border always, and the title bar of
//! Windows when the owner chose it over the app's own (Windows 11; Windows 10 takes the dark or light frame alone).

use std::sync::Mutex;

use inventory_core::themes::{self, Theme};
use tauri::WebviewWindow;

/// The theme that the frame shows, to draw it again after Windows changed its own.
static SHOWN: Mutex<Option<&'static Theme>> = Mutex::new(None);

/// The color behind the page until it has drawn itself.
pub fn page_color(theme: &Theme) -> tauri::webview::Color {
    let [r, g, b] = theme.rgb("bg");
    tauri::webview::Color(r, g, b, 255)
}

pub fn paint(window: &WebviewWindow, theme: &'static Theme) {
    if let Ok(mut shown) = SHOWN.lock() {
        *shown = Some(theme);
    }
    #[cfg(windows)]
    if let Ok(hwnd) = window.hwnd() {
        dwm::paint(hwnd, theme, window.is_decorated().unwrap_or(false));
    }
    #[cfg(not(windows))]
    let _ = window;
}

/// Windows may have given the frame its own theme again: after any change of its settings, some without an event.
pub fn repaint(window: &WebviewWindow) {
    let shown = SHOWN.lock().ok().and_then(|s| *s);
    if let Some(theme) = shown {
        paint(window, theme);
    }
}

/// The page tells its theme when it opens and whenever it changes.
#[tauri::command]
pub fn set_window_theme(window: WebviewWindow, theme: String) {
    if let Some(theme) = themes::find(&theme) {
        let _ = window.set_background_color(Some(page_color(theme)));
        paint(&window, theme);
    }
}

#[cfg(windows)]
mod dwm {
    use windows::Win32::Foundation::{HWND, LPARAM, WPARAM};
    use windows::Win32::Graphics::Dwm::{
        DwmSetWindowAttribute, DWMWA_BORDER_COLOR, DWMWA_CAPTION_COLOR, DWMWA_TEXT_COLOR, DWMWA_USE_IMMERSIVE_DARK_MODE, DWMWINDOWATTRIBUTE,
    };
    use windows::Win32::UI::Input::KeyboardAndMouse::GetActiveWindow;
    use windows::Win32::UI::WindowsAndMessaging::{DefWindowProcW, WM_NCACTIVATE};

    use inventory_core::themes::Theme;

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

    pub fn paint(hwnd: HWND, theme: &Theme, has_bar: bool) {
        let dark = theme.dark;
        if !set(hwnd, DWMWA_USE_IMMERSIVE_DARK_MODE, u32::from(dark)) {
            set(hwnd, DARK_MODE_BEFORE_2004, u32::from(dark));
        }
        if !set(hwnd, DWMWA_CAPTION_COLOR, colorref(theme.rgb("bg"))) {
            // Without a title bar of Windows there is nothing more to draw.
            if !has_bar {
                return;
            }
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
        set(hwnd, DWMWA_TEXT_COLOR, colorref(theme.rgb("ink")));
        set(hwnd, DWMWA_BORDER_COLOR, colorref(theme.rgb("line-strong")));
    }
}
