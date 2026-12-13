import { useState } from 'react';
import { X } from 'lucide-react';
import type { SessionFilterPreset } from '../../../lib/api';

/** Option C: Tokenized Query Bar (Filter Syntax) */
export function SessionFiltersVariantC({ presets }: { presets: SessionFilterPreset[] }) {
  const [tokens, setTokens] = useState<string[]>(['status:waiting_approval']);

  return (
    <div className="w-60 space-y-1.5 border-b border-[var(--border)] bg-[var(--side)] p-2 text-xs">
      <div className="flex flex-wrap items-center gap-1 rounded border border-[var(--border)] bg-[var(--bg)] px-2 py-1">
        {tokens.map((t) => (
          <span
            key={t}
            className="inline-flex items-center gap-1 rounded bg-[var(--card)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text)]"
          >
            {t}
            <button
              type="button"
              onClick={() => setTokens((prev) => prev.filter((x) => x !== t))}
              className="text-[var(--muted)] hover:text-[var(--text)]"
            >
              <X size={10} />
            </button>
          </span>
        ))}
        {tokens.length === 0 && (
          <span className="text-[11px] text-[var(--muted)]">Filter: status:, project:…</span>
        )}
      </div>
      <div className="flex items-center justify-between text-[10px] text-[var(--muted)]">
        <span>{presets.length} presets</span>
        {tokens.length > 0 && (
          <button
            type="button"
            onClick={() => setTokens([])}
            className="hover:text-[var(--text)]"
          >
            Clear
          </button>
        )}
      </div>
    </div>
  );
}
