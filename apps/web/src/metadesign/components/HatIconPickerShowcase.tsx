import { useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Code2,
  Home,
  Palette,
  Search,
  Sparkles,
  Terminal,
  Upload,
  X,
  icons,
  type LucideIcon,
} from 'lucide-react';
import { HatIcon, allHatIconNames } from '../../components/HatIcon';
import { Input } from '../../components/ui/input';
import {
  Popover,
  PopoverContent,
  PopoverPortal,
  PopoverTrigger,
} from '../../components/ui/popover';

export type IconPickerHatMode = 'required' | 'optional' | 'none';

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
  'Folder',
];

const LEGACY_GLYPHS: Record<string, LucideIcon> = {
  search: Search,
  home: Home,
  book: BookOpen,
  code: Code2,
  terminal: Terminal,
  sparkles: Sparkles,
};

export function isImageIconUrl(value: string): boolean {
  return /^(https?:\/\/|data:image\/)/i.test(value.trim());
}

export function isRawSvgMarkup(value: string): boolean {
  const trimmed = value.trim();
  return /^<svg[\s>]/i.test(trimmed) && /<\/svg>$/i.test(trimmed);
}

export function svgMarkupToDataUrl(svg: string): string {
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg.trim())}`;
}

export function PlainLucideGlyph({
  glyph,
  size = 16,
}: {
  glyph: string;
  size?: number;
}) {
  if (isImageIconUrl(glyph)) {
    return (
      <img
        src={glyph}
        alt=""
        className="shrink-0 rounded-sm object-contain"
        style={{ width: size, height: size }}
      />
    );
  }
  const Icon =
    LEGACY_GLYPHS[glyph] ??
    (Object.hasOwn(icons, glyph) ? icons[glyph as keyof typeof icons] : undefined);
  if (!Icon) return null;
  return <Icon size={size} strokeWidth={1.9} />;
}

export function IconPickerPopover({
  hatMode = 'required',
  useHat = true,
  onUseHatChange,
  color = '#d9622b',
  onColorChange,
  glyph,
  onGlyphChange,
  allowClear = false,
  fallbackInitials = '?',
  defaultOpen = false,
}: {
  hatMode?: IconPickerHatMode;
  useHat?: boolean;
  onUseHatChange?: (next: boolean) => void;
  color?: string;
  onColorChange?: (next: string) => void;
  glyph: string;
  onGlyphChange: (next: string) => void;
  allowClear?: boolean;
  fallbackInitials?: string;
  defaultOpen?: boolean;
}) {
  const [iconQuery, setIconQuery] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const effectiveUseHat =
    hatMode === 'required' ? true : hatMode === 'none' ? false : useHat;

  const readImageFile = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        onGlyphChange(reader.result);
        setIconQuery('');
      }
    };
    reader.readAsDataURL(file);
  };

  const filteredIcons = useMemo(() => {
    const query = iconQuery.trim().toLowerCase();
    if (!query) {
      const seen = new Set<string>(DEFAULT_ICONS);
      const list = [...DEFAULT_ICONS];
      for (const iconName of allHatIconNames) {
        if (!seen.has(iconName)) {
          seen.add(iconName);
          list.push(iconName);
          if (list.length >= 120) break;
        }
      }
      return list;
    }
    const matches: string[] = [];
    for (const iconName of allHatIconNames) {
      if (iconName.toLowerCase().includes(query)) {
        matches.push(iconName);
        if (matches.length >= 120) break;
      }
    }
    return matches;
  }, [iconQuery]);

  return (
    <Popover defaultOpen={defaultOpen}>
      <PopoverTrigger asChild>
        {effectiveUseHat ? (
          <button
            type="button"
            className="hat-picker-trigger"
            aria-label="Customize icon"
          >
            <HatIcon color={color} glyph={glyph || 'mustache'} size={40} />
          </button>
        ) : (
          <button
            type="button"
            aria-label="Customize icon"
            className="inline-flex size-9 shrink-0 items-center justify-center rounded-md border border-[var(--border)] bg-[var(--bg)] text-[var(--text)] transition-colors hover:border-[var(--accent)]/60"
          >
            {glyph ? (
              <PlainLucideGlyph glyph={glyph} size={17} />
            ) : (
              <span className="text-xs font-semibold tracking-tight text-[var(--muted-foreground)]">
                {fallbackInitials}
              </span>
            )}
          </button>
        )}
      </PopoverTrigger>
      <PopoverPortal>
        <PopoverContent
          align="start"
          sideOffset={8}
          className="hat-editor-popover z-[200]"
        >
          {hatMode === 'optional' && onUseHatChange && (
            <div className="mb-2.5 flex items-center justify-between gap-2 border-b border-[var(--border)] pb-2">
              <span className="text-[11px] font-medium text-[var(--muted-foreground)]">
                Display
              </span>
              <div className="inline-flex gap-0.5 rounded-md border border-[var(--border)] bg-[var(--bg)] p-0.5">
                <button
                  type="button"
                  onClick={() => onUseHatChange(true)}
                  className={`rounded px-2 py-0.5 text-[11px] transition-colors ${
                    useHat
                      ? 'bg-white/15 font-medium text-[var(--text)] ring-1 ring-white/15'
                      : 'text-[var(--muted-foreground)] hover:text-[var(--text)]'
                  }`}
                >
                  On hat
                </button>
                <button
                  type="button"
                  onClick={() => onUseHatChange(false)}
                  className={`rounded px-2 py-0.5 text-[11px] transition-colors ${
                    !useHat
                      ? 'bg-white/15 font-medium text-[var(--text)] ring-1 ring-white/15'
                      : 'text-[var(--muted-foreground)] hover:text-[var(--text)]'
                  }`}
                >
                  Icon only
                </button>
              </div>
            </div>
          )}

          {effectiveUseHat && onColorChange && (
            <>
              <div className="hat-editor-heading flex items-center justify-between">
                <span>Color</span>
                {!PRESET_COLORS.includes(color.toLowerCase()) && (
                  <span className="font-mono text-[10px] text-[var(--muted-foreground)]">
                    {color}
                  </span>
                )}
              </div>
              <div className="mb-2 flex flex-wrap items-center gap-1.5">
                {PRESET_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    aria-label={`Color ${c}`}
                    onClick={() => onColorChange(c)}
                    className="size-5 rounded-full border transition-transform hover:scale-110"
                    style={{
                      background: c,
                      borderColor: color.toLowerCase() === c ? '#fff' : 'transparent',
                    }}
                  />
                ))}
                <label
                  title="Pick custom color"
                  className="relative flex size-5 cursor-pointer items-center justify-center rounded-full border transition-transform hover:scale-110"
                  style={{
                    background: !PRESET_COLORS.includes(color.toLowerCase())
                      ? color
                      : 'var(--bg)',
                    borderColor: !PRESET_COLORS.includes(color.toLowerCase())
                      ? '#fff'
                      : 'var(--border)',
                  }}
                >
                  <Palette
                    size={11}
                    className={
                      !PRESET_COLORS.includes(color.toLowerCase())
                        ? 'text-white drop-shadow'
                        : 'text-[var(--muted-foreground)]'
                    }
                  />
                  <input
                    type="color"
                    aria-label="Custom hat color"
                    value={/^#[0-9a-fA-F]{6}$/.test(color) ? color : '#d9622b'}
                    onChange={(e) => onColorChange(e.target.value)}
                    className="sr-only"
                  />
                </label>
              </div>
            </>
          )}

          <div
            className="hat-editor-heading flex items-center justify-between"
            id="icon-picker-label"
          >
            <span>Icon</span>
            <div className="flex items-center gap-2">
              {allowClear && glyph && (
                <button
                  type="button"
                  onClick={() => onGlyphChange('')}
                  className="inline-flex items-center gap-0.5 text-[11px] text-[var(--muted-foreground)] hover:text-[var(--text)]"
                >
                  <X size={11} />
                  <span>Use initials</span>
                </button>
              )}
              <span className="text-[11px] text-[var(--muted-foreground)]">
                {iconQuery.trim()
                  ? `${filteredIcons.length}${filteredIcons.length === 120 ? '+' : ''} matches`
                  : `${allHatIconNames.length} icons`}
              </span>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/svg+xml,image/webp,image/jpeg,image/x-icon"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) readImageFile(file);
                  e.target.value = '';
                }}
              />
              <button
                type="button"
                aria-label="Upload custom icon"
                title="Upload PNG or SVG icon"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex size-5 items-center justify-center rounded text-[var(--muted-foreground)] hover:bg-white/10 hover:text-[var(--text)]"
              >
                <Upload size={12} />
              </button>
            </div>
          </div>

          {isImageIconUrl(glyph) ? (
            <div className="mb-2 flex items-center justify-between gap-2 rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5">
              <div className="flex items-center gap-2">
                <PlainLucideGlyph glyph={glyph} size={22} />
                <span className="text-xs text-[var(--muted-foreground)]">Custom icon</span>
              </div>
              <button
                type="button"
                onClick={() => onGlyphChange('')}
                className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] text-[var(--muted-foreground)] hover:bg-white/10 hover:text-[var(--text)]"
              >
                <X size={12} />
                <span>Remove</span>
              </button>
            </div>
          ) : (
            <div className="relative mb-2">
              <Search
                size={13}
                className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--muted-foreground)]"
              />
              <Input
                aria-label="Search icons, paste SVG, image URL, or image file"
                value={iconQuery}
                onChange={(e) => {
                  const val = e.target.value;
                  if (isRawSvgMarkup(val)) {
                    onGlyphChange(svgMarkupToDataUrl(val));
                    setIconQuery('');
                  } else {
                    setIconQuery(val);
                  }
                }}
                onPaste={(e) => {
                  const imageItem = Array.from(e.clipboardData.items).find((item) =>
                    item.type.startsWith('image/'),
                  );
                  const file = imageItem?.getAsFile();
                  if (file) {
                    e.preventDefault();
                    readImageFile(file);
                    return;
                  }
                  const pastedText = e.clipboardData.getData('text/plain');
                  if (isRawSvgMarkup(pastedText)) {
                    e.preventDefault();
                    onGlyphChange(svgMarkupToDataUrl(pastedText));
                    setIconQuery('');
                  }
                }}
                placeholder="Search icons or paste SVG / URL / image..."
                className="h-8 pl-7 text-xs"
              />
            </div>
          )}

          {isImageIconUrl(iconQuery) ? (
            <button
              type="button"
              onClick={() => {
                onGlyphChange(iconQuery.trim());
                setIconQuery('');
              }}
              className="flex w-full items-center gap-2.5 rounded-md border border-[var(--accent)]/60 bg-[var(--accent)]/10 px-2.5 py-2 text-left text-xs text-[var(--text)] hover:bg-[var(--accent)]/15"
            >
              <img
                src={iconQuery.trim()}
                alt=""
                className="size-6 shrink-0 rounded object-contain bg-[var(--bg)] p-0.5"
              />
              <div className="min-w-0 flex-1">
                <div className="font-medium">Use image URL</div>
                <div className="truncate font-mono text-[10px] text-[var(--muted-foreground)]">
                  {iconQuery.trim()}
                </div>
              </div>
            </button>
          ) : (
            /* Always render plain icons in the grid (applied onto the hat in the trigger when hat mode is active) */
            <div
              role="group"
              aria-labelledby="icon-picker-label"
              className="grid max-h-48 grid-cols-6 gap-1 overflow-y-auto pr-1"
            >
              {filteredIcons.map((name) => {
                const selected = glyph === name;
                return (
                  <button
                    key={name}
                    type="button"
                    aria-label={`Icon ${name}`}
                    title={name}
                    aria-pressed={selected}
                    onClick={() => onGlyphChange(name)}
                    className={`flex h-9 items-center justify-center rounded-md border transition-colors ${
                      selected
                        ? 'border-[var(--accent)] bg-[var(--accent)]/15 text-[var(--text)]'
                        : 'border-transparent text-[var(--muted-foreground)] hover:bg-white/5 hover:text-[var(--text)]'
                    }`}
                  >
                    <PlainLucideGlyph glyph={name} size={16} />
                  </button>
                );
              })}
              {filteredIcons.length === 0 && (
                <div className="col-span-6 py-4 text-center text-xs text-[var(--muted-foreground)]">
                  No icons match &ldquo;{iconQuery}&rdquo;
                </div>
              )}
            </div>
          )}
        </PopoverContent>
      </PopoverPortal>
    </Popover>
  );
}

export function HatIconPickerShowcase() {
  const [hatMode, setHatMode] = useState<IconPickerHatMode>('optional');
  const [useHat, setUseHat] = useState(true);
  const [hatColor, setHatColor] = useState('#d9622b');
  const [hatGlyph, setHatGlyph] = useState('Bot');

  return (
    <div className="space-y-6">
      <header className="h-auto flex-col items-start gap-1 border-b border-[var(--border)] px-0 pb-5">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-xl font-semibold tracking-tight text-[var(--text)]">
            IconPickerPopover
          </h1>
          <span className="rounded border border-[var(--border)] bg-[var(--card)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--muted)]">
            src/components/AgentProfileModal.tsx
          </span>
        </div>
        <p className="text-xs leading-relaxed text-[var(--muted)]">
          Reusable searchable Lucide icon picker with 3 hat modes (<code>required</code>,{' '}
          <code>optional</code>, <code>none</code>). The grid always renders plain icons and morphs
          the selected icon onto the Hat when hat mode is active.
        </p>
      </header>

      <div className="flex flex-col items-center gap-4 rounded-xl border border-[var(--border)] bg-[var(--bg)] p-8">
        <div className="inline-flex gap-0.5 rounded-md border border-[var(--border)] bg-[var(--side)] p-0.5">
          {(['required', 'optional', 'none'] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setHatMode(m)}
              className={`rounded px-2.5 py-1 text-[11px] capitalize transition-colors ${
                hatMode === m
                  ? 'bg-white/15 font-medium text-[var(--text)] ring-1 ring-white/15'
                  : 'text-[var(--muted-foreground)] hover:text-[var(--text)]'
              }`}
            >
              hatMode: {m}
            </button>
          ))}
        </div>

        <IconPickerPopover
          hatMode={hatMode}
          useHat={useHat}
          onUseHatChange={setUseHat}
          color={hatColor}
          onColorChange={setHatColor}
          glyph={hatGlyph}
          onGlyphChange={setHatGlyph}
          allowClear={hatMode === 'none'}
          fallbackInitials="LI"
        />

        <div className="text-[11px] text-[var(--muted-foreground)]">
          Selected: <span className="font-mono text-[var(--text)]">{hatGlyph || '(initials)'}</span>
        </div>
      </div>
    </div>
  );
}
