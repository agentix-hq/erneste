export type ThemeColors = Record<string, string>;
export type AppTheme = { id: string; name: string; appearance: 'light' | 'dark'; colors: ThemeColors; variants?: { light?: ThemeColors; dark?: ThemeColors } };
const key = 'erneste-themes';
const selectedKey = 'erneste-selected-theme';
const variables = ['--bg', '--side', '--card', '--border', '--text', '--muted', '--accent'] as const;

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
  const theme = themes.find((item) => item.id === themeId);
  if (!theme) return;
  const resolved = mode === 'system' ? (window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark') : mode;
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
  for (const [variable, color] of Object.entries(mapping)) if (typeof color === 'string' && CSS.supports('color', color)) root.style.setProperty(variable, color);
}
export function selectTheme(id: string) { localStorage.setItem(selectedKey, id); applyTheme(localStorage.getItem('theme') || 'Dark', id); }
