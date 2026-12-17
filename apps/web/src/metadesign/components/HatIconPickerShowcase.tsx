import { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { HatIcon, allHatIconNames } from '../../components/HatIcon';
import { Input } from '../../components/ui/input';
import {
  Popover,
  PopoverContent,
  PopoverPortal,
  PopoverTrigger,
} from '../../components/ui/popover';

const PRESET_COLORS = [
  '#d9622b',
  '#3b82f6',
  '#10b981',
  '#8b5cf6',
  '#ec4899',
  '#f59e0b',
  '#06b6d4',
  '#ef4444',
];

const DEFAULT_ICONS = [
  'mustache',
  'search',
  'home',
  'book',
  'code',
  'terminal',
  'sparkles',
  'Bot',
  'Cpu',
  'Rocket',
  'Globe',
  'Shield',
  'Database',
  'Wrench',
  'Brain',
  'Zap',
  'Layers',
  'Compass',
];

export function HatIconPickerShowcase() {
  const [hatColor, setHatColor] = useState('#d9622b');
  const [hatGlyph, setHatGlyph] = useState('Bot');
  const [iconQuery, setIconQuery] = useState('');

  const filteredIcons = useMemo(() => {
    const query = iconQuery.trim().toLowerCase();
    if (!query) return DEFAULT_ICONS;
    const matches: string[] = [];
    if ('mustache'.includes(query)) matches.push('mustache');
    for (const iconName of allHatIconNames) {
      if (iconName.toLowerCase().includes(query)) {
        matches.push(iconName);
        if (matches.length >= 60) break;
      }
    }
    return matches;
  }, [iconQuery]);

  return (
    <div className="space-y-6">
      <header className="h-auto flex-col items-start gap-1 border-b border-[var(--border)] px-0 pb-5">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-xl font-semibold tracking-tight text-[var(--text)]">
            HatIconPicker
          </h1>
          <span className="rounded border border-[var(--border)] bg-[var(--card)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--muted)]">
            src/components/AgentProfileModal.tsx
          </span>
        </div>
        <p className="text-xs leading-relaxed text-[var(--muted)]">
          Color and searchable Lucide icon picker popover used for agent Hat icons in the Create /
          Edit Agent Profile modal.
        </p>
      </header>

      <div className="flex flex-col items-center gap-3 rounded-xl border border-[var(--border)] bg-[var(--bg)] p-8">
        <Popover defaultOpen>
          <PopoverTrigger asChild>
            <button
              type="button"
              className="hat-picker-trigger"
              aria-label="Customize agent hat color and icon"
            >
              <HatIcon color={hatColor} glyph={hatGlyph} size={40} />
            </button>
          </PopoverTrigger>
          <PopoverPortal>
            <PopoverContent align="center" sideOffset={8} className="hat-editor-popover z-[200]">
              <div className="hat-editor-heading">Color</div>
              <div className="mb-2 flex flex-wrap items-center gap-1.5">
                {PRESET_COLORS.map((color) => (
                  <button
                    key={color}
                    type="button"
                    aria-label={`Color ${color}`}
                    onClick={() => setHatColor(color)}
                    className="size-5 rounded-full border transition-transform hover:scale-110"
                    style={{
                      background: color,
                      borderColor: hatColor === color ? '#fff' : 'transparent',
                    }}
                  />
                ))}
                <Input
                  aria-label="Custom hat color hex"
                  value={hatColor}
                  onChange={(e) => setHatColor(e.target.value)}
                  placeholder="#d9622b"
                  className="h-7 w-24 font-mono text-xs"
                />
              </div>

              <div className="hat-editor-heading flex items-center justify-between" id="showcase-hat-icon-label">
                <span>Icon</span>
                <span className="text-[11px] text-[var(--muted-foreground)]">
                  {iconQuery.trim()
                    ? `${filteredIcons.length}${filteredIcons.length === 60 ? '+' : ''} matches`
                    : `${allHatIconNames.length + 1} icons`}
                </span>
              </div>
              <div className="relative mb-2">
                <Search
                  size={13}
                  className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--muted-foreground)]"
                />
                <Input
                  aria-label="Search icons"
                  value={iconQuery}
                  onChange={(e) => setIconQuery(e.target.value)}
                  placeholder="Search icons (e.g. bot, rocket, cloud)..."
                  className="h-8 pl-7 text-xs"
                />
              </div>
              <div
                role="group"
                aria-labelledby="showcase-hat-icon-label"
                className="grid max-h-48 grid-cols-6 gap-1 overflow-y-auto pr-1"
              >
                {filteredIcons.map((glyph) => (
                  <button
                    key={glyph}
                    type="button"
                    aria-label={`Hat icon ${glyph}`}
                    title={glyph}
                    aria-pressed={hatGlyph === glyph}
                    onClick={() => setHatGlyph(glyph)}
                    className="hat-icon-option justify-center"
                  >
                    <HatIcon color={hatColor} glyph={glyph} size={30} />
                  </button>
                ))}
                {filteredIcons.length === 0 && (
                  <div className="col-span-6 py-4 text-center text-xs text-[var(--muted-foreground)]">
                    No icons match &ldquo;{iconQuery}&rdquo;
                  </div>
                )}
              </div>
            </PopoverContent>
          </PopoverPortal>
        </Popover>

        <div className="text-[11px] text-[var(--muted-foreground)]">
          Selected: <span className="font-mono text-[var(--text)]">{hatGlyph}</span> ·{' '}
          <span className="font-mono text-[var(--text)]">{hatColor}</span>
        </div>
      </div>
    </div>
  );
}
