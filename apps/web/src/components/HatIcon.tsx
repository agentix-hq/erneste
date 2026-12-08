import { useId } from 'react';
import {
  BookOpen,
  Code2,
  Home,
  icons,
  Search,
  Sparkles,
  Terminal,
  type LucideIcon,
} from 'lucide-react';

const legacyGlyphs: Record<string, LucideIcon> = {
  search: Search,
  home: Home,
  book: BookOpen,
  code: Code2,
  terminal: Terminal,
  sparkles: Sparkles,
  spark: Sparkles,
};

export const allHatIconNames = Object.keys(icons) as Array<keyof typeof icons>;

export function HatIcon({
  color = '#d9622b',
  glyph = 'mustache',
  size = 28,
}: {
  color?: string;
  glyph?: string;
  size?: number;
}) {
  const shadingId = useId();
  const Glyph =
    glyph === 'mustache'
      ? undefined
      : (legacyGlyphs[glyph] ??
        (Object.hasOwn(icons, glyph)
          ? icons[glyph as keyof typeof icons]
          : undefined));

  return (
    <span
      className="relative inline-flex shrink-0"
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      <svg width={size} height={size} viewBox="0 0 40 40" focusable="false">
        <defs>
          <linearGradient id={shadingId}>
            <stop stopColor="#fff" stopOpacity=".23" />
            <stop offset=".45" stopColor="#fff" stopOpacity=".03" />
            <stop offset="1" stopColor="#000" stopOpacity=".27" />
          </linearGradient>
        </defs>
        <ellipse cx="20" cy="31" rx="17" ry="5" fill={color} />
        <ellipse cx="20" cy="31" rx="17" ry="5" fill="#000" opacity=".23" />
        <ellipse cx="20" cy="29" rx="17" ry="5" fill={color} />
        <path d="M8 11 Q20 6 32 11 L30 28 Q20 33 10 28Z" fill={color} />
        <path
          d="M8 11 Q20 6 32 11 L30 28 Q20 33 10 28Z"
          fill={`url(#${shadingId})`}
        />
        <ellipse cx="20" cy="11" rx="12" ry="4" fill="#fff" opacity=".22" />
        <path
          d="M10 24 Q20 28 30 24 L30 28 Q20 32 10 28Z"
          fill="#000"
          opacity=".2"
        />
        {!Glyph && (
          <path
            d="M20 24c-2-4-4 0-7-1 1 4 5 4 7 1 2 3 6 3 7-1-3 1-5-3-7 1"
            fill="#f5f0e8"
          />
        )}
      </svg>
      {Glyph && (
        <Glyph
          size={size * 0.3}
          color="white"
          strokeWidth={2.2}
          className="absolute left-1/2 top-[49%] -translate-x-1/2 -translate-y-1/2"
        />
      )}
    </span>
  );
}
