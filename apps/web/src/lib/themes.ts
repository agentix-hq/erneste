export type ThemeColors = Record<string, string>;
export type AppTheme = {
  id: string;
  name: string;
  appearance: 'light' | 'dark';
  colors: ThemeColors;
  variants?: { light?: ThemeColors; dark?: ThemeColors };
  builtIn?: boolean;
};

const key = 'erneste-themes';
const selectedKey = 'erneste-selected-theme';
const variables = ['--bg', '--side', '--card', '--border', '--text', '--muted', '--accent'] as const;

export const builtInThemes: AppTheme[] = [
  {
    id: 'tokyo-night',
    name: 'Tokyo Night',
    appearance: 'dark',
    builtIn: true,
    colors: { canvas: '#1a1b26', sidebar: '#16161e', surface: '#24283b', border: '#2f3549', text: '#c0caf5', textMuted: '#787c99', accent: '#7aa2f7' },
    variants: {
      dark: { canvas: '#1a1b26', sidebar: '#16161e', surface: '#24283b', border: '#2f3549', text: '#c0caf5', textMuted: '#787c99', accent: '#7aa2f7' },
      light: { canvas: '#e1e2e7', sidebar: '#d5d6db', surface: '#e9e9ec', border: '#c4c6cd', text: '#3760bf', textMuted: '#6172b0', accent: '#2e7de9' },
    },
  },
  {
    id: 'catppuccin',
    name: 'Catppuccin',
    appearance: 'dark',
    builtIn: true,
    colors: { canvas: '#1e1e2e', sidebar: '#181825', surface: '#313244', border: '#45475a', text: '#cdd6f4', textMuted: '#a6adc8', accent: '#cba6f7' },
    variants: {
      dark: { canvas: '#1e1e2e', sidebar: '#181825', surface: '#313244', border: '#45475a', text: '#cdd6f4', textMuted: '#a6adc8', accent: '#cba6f7' },
      light: { canvas: '#eff1f5', sidebar: '#e6e9ef', surface: '#dce0e8', border: '#ccd0da', text: '#4c4f69', textMuted: '#6c6f85', accent: '#8839ef' },
    },
  },
  {
    id: 'gruvbox',
    name: 'Gruvbox',
    appearance: 'dark',
    builtIn: true,
    colors: { canvas: '#282828', sidebar: '#1d2021', surface: '#3c3836', border: '#504945', text: '#ebdbb2', textMuted: '#a89984', accent: '#fe8019' },
    variants: {
      dark: { canvas: '#282828', sidebar: '#1d2021', surface: '#3c3836', border: '#504945', text: '#ebdbb2', textMuted: '#a89984', accent: '#fe8019' },
      light: { canvas: '#fbf1c7', sidebar: '#f2e5bc', surface: '#ebdbb2', border: '#d5c4a1', text: '#3c3836', textMuted: '#665c54', accent: '#d65d0e' },
    },
  },
  {
    id: 'nord',
    name: 'Nord',
    appearance: 'dark',
    builtIn: true,
    colors: { canvas: '#2e3440', sidebar: '#242933', surface: '#3b4252', border: '#4c566a', text: '#eceff4', textMuted: '#9aa5b8', accent: '#88c0d0' },
    variants: {
      dark: { canvas: '#2e3440', sidebar: '#242933', surface: '#3b4252', border: '#4c566a', text: '#eceff4', textMuted: '#9aa5b8', accent: '#88c0d0' },
      light: { canvas: '#eceff4', sidebar: '#e5e9f0', surface: '#d8dee9', border: '#c3ccd9', text: '#2e3440', textMuted: '#4c566a', accent: '#5e81ac' },
    },
  },
  {
    id: 'dracula',
    name: 'Dracula',
    appearance: 'dark',
    builtIn: true,
    colors: { canvas: '#282a36', sidebar: '#21222c', surface: '#343746', border: '#44475a', text: '#f8f8f2', textMuted: '#959dc0', accent: '#bd93f9' },
    variants: {
      dark: { canvas: '#282a36', sidebar: '#21222c', surface: '#343746', border: '#44475a', text: '#f8f8f2', textMuted: '#959dc0', accent: '#bd93f9' },
      light: { canvas: '#fffbeb', sidebar: '#f5f0dc', surface: '#ebe5cf', border: '#d6cfba', text: '#1f1f1f', textMuted: '#6c664b', accent: '#644ac9' },
    },
  },
  {
    id: 'rose-pine',
    name: 'Rosé Pine',
    appearance: 'dark',
    builtIn: true,
    colors: { canvas: '#191724', sidebar: '#1f1d2e', surface: '#26233a', border: '#403d52', text: '#e0def4', textMuted: '#908caa', accent: '#ebbcba' },
    variants: {
      dark: { canvas: '#191724', sidebar: '#1f1d2e', surface: '#26233a', border: '#403d52', text: '#e0def4', textMuted: '#908caa', accent: '#ebbcba' },
      light: { canvas: '#faf4ed', sidebar: '#fffaf3', surface: '#f2e9e1', border: '#dfdad9', text: '#575279', textMuted: '#797593', accent: '#d7827e' },
    },
  },
  {
    id: 'one-dark',
    name: 'One Dark',
    appearance: 'dark',
    builtIn: true,
    colors: { canvas: '#282c34', sidebar: '#21252b', surface: '#2c313c', border: '#3e4451', text: '#abb2bf', textMuted: '#7f848e', accent: '#61afef' },
    variants: {
      dark: { canvas: '#282c34', sidebar: '#21252b', surface: '#2c313c', border: '#3e4451', text: '#abb2bf', textMuted: '#7f848e', accent: '#61afef' },
      light: { canvas: '#fafafa', sidebar: '#f0f0f1', surface: '#e5e5e6', border: '#d4d4d6', text: '#383a42', textMuted: '#696c77', accent: '#4078f2' },
    },
  },
  {
    id: 'solarized',
    name: 'Solarized',
    appearance: 'dark',
    builtIn: true,
    colors: { canvas: '#002b36', sidebar: '#073642', surface: '#0a3f4d', border: '#1c5362', text: '#eee8d5', textMuted: '#93a1a1', accent: '#2aa198' },
    variants: {
      dark: { canvas: '#002b36', sidebar: '#073642', surface: '#0a3f4d', border: '#1c5362', text: '#eee8d5', textMuted: '#93a1a1', accent: '#2aa198' },
      light: { canvas: '#fdf6e3', sidebar: '#eee8d5', surface: '#e6dfc9', border: '#d3cbb8', text: '#073642', textMuted: '#657b83', accent: '#2aa198' },
    },
  },
  {
    id: 'kanagawa',
    name: 'Kanagawa',
    appearance: 'dark',
    builtIn: true,
    colors: { canvas: '#1f1f28', sidebar: '#16161d', surface: '#2a2a37', border: '#363646', text: '#dcd7ba', textMuted: '#727169', accent: '#7e9cd8' },
    variants: {
      dark: { canvas: '#1f1f28', sidebar: '#16161d', surface: '#2a2a37', border: '#363646', text: '#dcd7ba', textMuted: '#727169', accent: '#7e9cd8' },
      light: { canvas: '#f2ecbc', sidebar: '#e7dba0', surface: '#e5ddb0', border: '#d5cea3', text: '#545464', textMuted: '#716e61', accent: '#4d699b' },
    },
  },
  {
    id: 'everforest',
    name: 'Everforest',
    appearance: 'dark',
    builtIn: true,
    colors: { canvas: '#2d353b', sidebar: '#232a2e', surface: '#343f44', border: '#475258', text: '#d3c6aa', textMuted: '#859289', accent: '#a7c080' },
    variants: {
      dark: { canvas: '#2d353b', sidebar: '#232a2e', surface: '#343f44', border: '#475258', text: '#d3c6aa', textMuted: '#859289', accent: '#a7c080' },
      light: { canvas: '#fdf6e3', sidebar: '#f4f0d9', surface: '#efebd4', border: '#ddd8be', text: '#5c6a72', textMuted: '#829181', accent: '#8da101' },
    },
  },
];

export function storedThemes(): AppTheme[] {
  try { const value = JSON.parse(localStorage.getItem(key) || '[]'); return Array.isArray(value) ? value : []; } catch { return []; }
}
export function selectedTheme() { return localStorage.getItem(selectedKey) || 'erneste'; }
export function saveThemes(themes: AppTheme[]) { localStorage.setItem(key, JSON.stringify(themes)); }
export function parseTheme(text: string): AppTheme {
  const data = JSON.parse(text);
  if (!data || typeof data !== 'object' || !data.colors || typeof data.colors !== 'object' || Array.isArray(data.colors)) throw new Error('Theme must contain a colors object.');
  const colors = data.colors as ThemeColors;
  if (!Object.values(colors).some((value) => typeof value === 'string')) throw new Error('Theme contains no color values.');
  const appearance = data.appearance === 'light' || data.type === 'light' || data.type === 'hcLight' ? 'light' : 'dark';
  return { id: crypto.randomUUID(), name: String(data.name || 'Imported theme'), appearance, colors, variants: data.variants && typeof data.variants === 'object' ? data.variants : undefined };
}
export function applyTheme(scheme: string, themeId: string, themes = storedThemes()) {
  const root = document.documentElement;
  const mode = scheme.toLowerCase();
  root.dataset.theme = mode;
  variables.forEach((variable) => root.style.removeProperty(variable));
  const resolved =
    mode === 'system'
      ? window.matchMedia('(prefers-color-scheme: light)').matches
        ? 'light'
        : 'dark'
      : mode;
  root.dataset.resolvedTheme = resolved;
  root.style.colorScheme = resolved === 'light' ? 'light' : 'dark';
  const theme = [...builtInThemes, ...themes].find((item) => item.id === themeId);
  if (!theme) return;
  const colors = theme.variants?.[resolved as 'light' | 'dark'] ?? theme.colors;
  const mapping: Record<(typeof variables)[number], string | undefined> = {
    '--bg': colors.canvas ?? colors['editor.background'],
    '--side': colors.sidebar ?? colors.chrome ?? colors['sideBar.background'],
    '--card': colors.surfaceRaised ?? colors.surface ?? colors['editorWidget.background'],
    '--border': colors.border ?? colors['panel.border'] ?? colors['contrastBorder'],
    '--text': colors.text ?? colors['editor.foreground'] ?? colors.foreground,
    '--muted': colors.textMuted ?? colors['descriptionForeground'],
    '--accent': colors.accent ?? colors['focusBorder'] ?? colors['button.background'],
  };
  for (const [variable, color] of Object.entries(mapping)) {
    if (typeof color === 'string' && CSS.supports('color', color)) {
      root.style.setProperty(variable, color);
    }
  }
}
export function selectTheme(id: string) { localStorage.setItem(selectedKey, id); applyTheme(localStorage.getItem('theme') || 'Dark', id); }
