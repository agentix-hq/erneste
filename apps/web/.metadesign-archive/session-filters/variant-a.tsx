import { useState } from 'react';
import type { SessionFilterPreset } from '../../../lib/api';

/** Option A: Single-Row Scrollable Preset Rail (No Wrapping Pill Soup) */
export function SessionFiltersVariantA({ presets }: { presets: SessionFilterPreset[] }) {
  const [active, setActive] = useState<string | null>(presets[0]?.id ?? null);

  return (
    <div className="w-60 border-b border-[var(--border)] bg-[var(--side)] px-2 py-2">
      <div className="flex items-center gap-1 overflow-x-auto text-[11px]">
        <button
          type="button"
          onClick={() => setActive(null)}
          className={`shrink-0 rounded px-2 py-1 ${
            active === null
              ? 'bg-[var(--card)] font-medium text-[var(--text)]'
              : 'text-[var(--muted)] hover:text-[var(--text)]'
          }`}
        >
          All
        </button>
        {presets.map((p) => (
          <button
            key={p.id}
            type="button"
            onClick={() => setActive(p.id)}
            className={`shrink-0 rounded px-2 py-1 ${
              active === p.id
                ? 'bg-[var(--card)] font-medium text-[var(--text)]'
                : 'text-[var(--muted)] hover:text-[var(--text)]'
            }`}
          >
            {p.name}
          </button>
        ))}
      </div>
    </div>
  );
}
