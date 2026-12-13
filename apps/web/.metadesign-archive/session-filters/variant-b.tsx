import { useState } from 'react';
import type { Project, SessionFilterPreset } from '../../../lib/api';

/** Option B: Compact Select + Quick Status Toggle */
export function SessionFiltersVariantB({
  presets,
  projects,
}: {
  presets: SessionFilterPreset[];
  projects: Project[];
}) {
  const [selected, setSelected] = useState(presets[0]?.id ?? 'all');
  const [onlyWaiting, setOnlyWaiting] = useState(true);

  return (
    <div className="w-60 space-y-2 border-b border-[var(--border)] bg-[var(--side)] p-2.5 text-xs">
      <select
        aria-label="Filter view"
        value={selected}
        onChange={(e) => setSelected(e.target.value)}
        className="w-full rounded border border-[var(--border)] bg-[var(--bg)] px-2 py-1 text-xs text-[var(--text)] outline-none"
      >
        <option value="all">All sessions</option>
        <optgroup label="Saved Presets">
          {presets.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </optgroup>
        <optgroup label="Projects">
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </optgroup>
      </select>

      <label className="flex cursor-pointer items-center justify-between text-[11px] text-[var(--muted)]">
        <span>Waiting approval only</span>
        <input
          type="checkbox"
          checked={onlyWaiting}
          onChange={(e) => setOnlyWaiting(e.target.checked)}
          className="accent-[var(--accent)]"
        />
      </label>
    </div>
  );
}
