//! The themes of the app, read from the owner's list (`docs/design/themes.json`). The page draws with the
//! generated `src/styles/themes.css`; the shell takes the colors of the window from here.

use std::collections::BTreeMap;
use std::sync::OnceLock;

use serde::Deserialize;

/// Follow Windows: `DARK` or `LIGHT`.
pub const SYSTEM: &str = "system";
pub const DARK: &str = "bugra";
pub const LIGHT: &str = "bugra-light";

#[derive(Debug, Clone, Deserialize)]
pub struct Theme {
    pub id: String,
    pub name: String,
    pub dark: bool,
    colors: BTreeMap<String, String>,
}

pub fn all() -> &'static [Theme] {
    static THEMES: OnceLock<Vec<Theme>> = OnceLock::new();
    THEMES.get_or_init(|| serde_json::from_str(include_str!("../../../docs/design/themes.json")).expect("docs/design/themes.json"))
}

pub fn find(id: &str) -> Option<&'static Theme> {
    all().iter().find(|t| t.id == id)
}

/// A stored theme as this version knows it. "dark" and "light" were the only two before there was a list.
pub fn stored(id: &str) -> String {
    match id {
        "dark" => DARK.into(),
        "light" => LIGHT.into(),
        known if find(known).is_some() => known.into(),
        _ => SYSTEM.into(),
    }
}

/// The theme that a setting shows, given what Windows uses.
pub fn shown(setting: &str, windows_dark: bool) -> &'static Theme {
    find(setting).or_else(|| find(if windows_dark { DARK } else { LIGHT })).unwrap_or(&all()[0])
}

impl Theme {
    /// A color as red, green, blue; one with transparency as it looks on `bg`.
    pub fn rgb(&self, name: &str) -> [u8; 3] {
        let bg = self.parse("bg").map_or([0.0; 3], |(c, _)| c);
        let (c, alpha) = self.parse(name).unwrap_or((bg, 1.0));
        std::array::from_fn(|i| (c[i] * alpha + bg[i] * (1.0 - alpha)).round() as u8)
    }

    fn parse(&self, name: &str) -> Option<([f64; 3], f64)> {
        let value = self.colors.get(name)?;
        if let Some(hex) = value.strip_prefix('#') {
            let n = u32::from_str_radix(hex, 16).ok()?;
            return Some(([f64::from(n >> 16 & 255), f64::from(n >> 8 & 255), f64::from(n & 255)], 1.0));
        }
        let parts: Vec<f64> = value.strip_prefix("rgba(")?.strip_suffix(')')?.split(',').filter_map(|p| p.trim().parse().ok()).collect();
        match parts[..] {
            [r, g, b, a] => Some(([r, g, b], a)),
            _ => None,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_theme_has_the_colors_of_the_window() {
        assert_eq!(all().len(), 33);
        for t in all() {
            for name in ["bg", "ink", "line-strong"] {
                assert!(t.parse(name).is_some(), "{} {name}", t.id);
            }
        }
        assert!(find(DARK).unwrap().dark && !find(LIGHT).unwrap().dark);
    }

    #[test]
    fn old_and_unknown_settings_still_show_a_theme() {
        assert_eq!((stored("dark"), stored("light")), (DARK.into(), LIGHT.into()));
        assert_eq!((stored("nord"), stored("gone"), stored("system")), ("nord".into(), SYSTEM.into(), SYSTEM.into()));
        assert_eq!((shown("system", true).id.as_str(), shown("system", false).id.as_str()), (DARK, LIGHT));
        assert_eq!(shown("nord", false).id, "nord");
    }

    #[test]
    fn a_line_is_mixed_with_the_ground_under_it() {
        assert_eq!(find(DARK).unwrap().rgb("bg"), [0x13, 0x11, 0x10]);
        assert_eq!(find(DARK).unwrap().rgb("line-strong"), [60, 57, 56]);
    }
}
