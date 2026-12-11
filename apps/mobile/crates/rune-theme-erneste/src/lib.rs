//! Erneste semantic colors, matching the web's built-in theme variants.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Tokens {
    pub canvas: u32,
    pub sidebar: u32,
    pub surface: u32,
    pub border: u32,
    pub text: u32,
    pub muted: u32,
    pub accent: u32,
}
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Appearance {
    System,
    Light,
    Dark,
}
#[derive(Clone, Copy, Debug)]
pub struct Theme {
    pub id: &'static str,
    pub name: &'static str,
    pub dark: Tokens,
    pub light: Tokens,
}
pub const TITLE_FONT: &str = "Instrument Serif";
pub const BODY_FONT: &str = "Inter";
pub const CODE_FONT: &str = "JetBrains Mono";
impl Theme {
    pub fn resolve(&self, appearance: Appearance, system_dark: bool) -> Tokens {
        match appearance {
            Appearance::Light => self.light,
            Appearance::Dark => self.dark,
            Appearance::System => {
                if system_dark {
                    self.dark
                } else {
                    self.light
                }
            }
        }
    }
}
pub const THEMES: &[Theme] = &[
    Theme {
        id: "erneste",
        name: "Erneste",
        dark: Tokens {
            canvas: 0x141413,
            sidebar: 0x1b1a18,
            surface: 0x22211e,
            border: 0x2e2c28,
            text: 0xf5f0e8,
            muted: 0x89867f,
            accent: 0xd9622b,
        },
        light: Tokens {
            canvas: 0xf8f6f1,
            sidebar: 0xeeeae2,
            surface: 0xffffff,
            border: 0xddd6ca,
            text: 0x28241f,
            muted: 0x716d65,
            accent: 0xd9622b,
        },
    },
    Theme {
        id: "tokyo-night",
        name: "Tokyo Night",
        dark: Tokens {
            canvas: 0x1a1b26,
            sidebar: 0x16161e,
            surface: 0x24283b,
            border: 0x2f3549,
            text: 0xc0caf5,
            muted: 0x787c99,
            accent: 0x7aa2f7,
        },
        light: Tokens {
            canvas: 0xe1e2e7,
            sidebar: 0xd5d6db,
            surface: 0xe9e9ec,
            border: 0xc4c6cd,
            text: 0x3760bf,
            muted: 0x6172b0,
            accent: 0x2e7de9,
        },
    },
    Theme {
        id: "catppuccin",
        name: "Catppuccin",
        dark: Tokens {
            canvas: 0x1e1e2e,
            sidebar: 0x181825,
            surface: 0x313244,
            border: 0x45475a,
            text: 0xcdd6f4,
            muted: 0xa6adc8,
            accent: 0xcba6f7,
        },
        light: Tokens {
            canvas: 0xeff1f5,
            sidebar: 0xe6e9ef,
            surface: 0xdce0e8,
            border: 0xccd0da,
            text: 0x4c4f69,
            muted: 0x6c6f85,
            accent: 0x8839ef,
        },
    },
    Theme {
        id: "gruvbox",
        name: "Gruvbox",
        dark: Tokens {
            canvas: 0x282828,
            sidebar: 0x1d2021,
            surface: 0x3c3836,
            border: 0x504945,
            text: 0xebdbb2,
            muted: 0xa89984,
            accent: 0xfe8019,
        },
        light: Tokens {
            canvas: 0xfbf1c7,
            sidebar: 0xf2e5bc,
            surface: 0xebdbb2,
            border: 0xd5c4a1,
            text: 0x3c3836,
            muted: 0x665c54,
            accent: 0xd65d0e,
        },
    },
    Theme {
        id: "nord",
        name: "Nord",
        dark: Tokens {
            canvas: 0x2e3440,
            sidebar: 0x242933,
            surface: 0x3b4252,
            border: 0x4c566a,
            text: 0xeceff4,
            muted: 0x9aa5b8,
            accent: 0x88c0d0,
        },
        light: Tokens {
            canvas: 0xeceff4,
            sidebar: 0xe5e9f0,
            surface: 0xd8dee9,
            border: 0xc3ccd9,
            text: 0x2e3440,
            muted: 0x4c566a,
            accent: 0x5e81ac,
        },
    },
    Theme {
        id: "dracula",
        name: "Dracula",
        dark: Tokens {
            canvas: 0x282a36,
            sidebar: 0x21222c,
            surface: 0x343746,
            border: 0x44475a,
            text: 0xf8f8f2,
            muted: 0x959dc0,
            accent: 0xbd93f9,
        },
        light: Tokens {
            canvas: 0xfffbeb,
            sidebar: 0xf5f0dc,
            surface: 0xebe5cf,
            border: 0xd6cfba,
            text: 0x1f1f1f,
            muted: 0x6c664b,
            accent: 0x644ac9,
        },
    },
    Theme {
        id: "rose-pine",
        name: "Rosé Pine",
        dark: Tokens {
            canvas: 0x191724,
            sidebar: 0x1f1d2e,
            surface: 0x26233a,
            border: 0x403d52,
            text: 0xe0def4,
            muted: 0x908caa,
            accent: 0xebbcba,
        },
        light: Tokens {
            canvas: 0xfaf4ed,
            sidebar: 0xfffaf3,
            surface: 0xf2e9e1,
            border: 0xdfdad9,
            text: 0x575279,
            muted: 0x797593,
            accent: 0xd7827e,
        },
    },
    Theme {
        id: "one-dark",
        name: "One Dark",
        dark: Tokens {
            canvas: 0x282c34,
            sidebar: 0x21252b,
            surface: 0x2c313c,
            border: 0x3e4451,
            text: 0xabb2bf,
            muted: 0x7f848e,
            accent: 0x61afef,
        },
        light: Tokens {
            canvas: 0xfafafa,
            sidebar: 0xf0f0f1,
            surface: 0xe5e5e6,
            border: 0xd4d4d6,
            text: 0x383a42,
            muted: 0x696c77,
            accent: 0x4078f2,
        },
    },
    Theme {
        id: "solarized",
        name: "Solarized",
        dark: Tokens {
            canvas: 0x002b36,
            sidebar: 0x073642,
            surface: 0x0a3f4d,
            border: 0x1c5362,
            text: 0xeee8d5,
            muted: 0x93a1a1,
            accent: 0x2aa198,
        },
        light: Tokens {
            canvas: 0xfdf6e3,
            sidebar: 0xeee8d5,
            surface: 0xe6dfc9,
            border: 0xd3cbb8,
            text: 0x073642,
            muted: 0x657b83,
            accent: 0x2aa198,
        },
    },
    Theme {
        id: "kanagawa",
        name: "Kanagawa",
        dark: Tokens {
            canvas: 0x1f1f28,
            sidebar: 0x16161d,
            surface: 0x2a2a37,
            border: 0x363646,
            text: 0xdcd7ba,
            muted: 0x727169,
            accent: 0x7e9cd8,
        },
        light: Tokens {
            canvas: 0xf2ecbc,
            sidebar: 0xe7dba0,
            surface: 0xe5ddb0,
            border: 0xd5cea3,
            text: 0x545464,
            muted: 0x716e61,
            accent: 0x4d699b,
        },
    },
    Theme {
        id: "everforest",
        name: "Everforest",
        dark: Tokens {
            canvas: 0x2d353b,
            sidebar: 0x232a2e,
            surface: 0x343f44,
            border: 0x475258,
            text: 0xd3c6aa,
            muted: 0x859289,
            accent: 0xa7c080,
        },
        light: Tokens {
            canvas: 0xfdf6e3,
            sidebar: 0xf4f0d9,
            surface: 0xefebd4,
            border: 0xddd8be,
            text: 0x5c6a72,
            muted: 0x829181,
            accent: 0x8da101,
        },
    },
];
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn variants_and_system_resolution() {
        assert_eq!(THEMES.len(), 11);
        for theme in THEMES {
            assert_eq!(theme.resolve(Appearance::System, true), theme.dark);
            assert_eq!(theme.resolve(Appearance::System, false), theme.light);
            assert_eq!(theme.resolve(Appearance::Dark, false), theme.dark);
            assert_eq!(theme.resolve(Appearance::Light, true), theme.light);
        }
        assert_eq!(THEMES[0].dark.canvas, 0x141413);
        assert_eq!(THEMES[0].light.accent, 0xd9622b);
    }
}

pub fn color(value: u32) -> rune::Color {
    rune::color::hex(&format!("#{value:06x}")).expect("valid RGB token")
}

/// Construct Rune Kit's derived component palette while preserving Erneste's semantic colors.
pub fn kit(tokens: Tokens) -> rune_kit::Kit {
    let mut kit = rune_kit::Kit::from_palette(rune_kit::PaletteSeed {
        bg: color(tokens.canvas),
        fg: color(tokens.text),
        accent: color(tokens.accent),
    });
    kit.c.bg_base = color(tokens.canvas);
    kit.c.bg_deep = color(tokens.sidebar);
    kit.c.layer_01 = color(tokens.surface);
    kit.c.border_base = color(tokens.border);
    kit.c.text_base = color(tokens.text);
    kit.c.text_weak = color(tokens.muted);
    kit.c.text_muted = color(tokens.muted);
    kit.ty.ui = kit.ty.ui.family(rune::tok::Family::Named(BODY_FONT));
    kit.ty.mono = kit.ty.mono.family(rune::tok::Family::Named(CODE_FONT));
    kit
}
