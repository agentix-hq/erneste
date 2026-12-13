import { useState } from 'react';
import { Plus, X } from 'lucide-react';
import type { AgentProfile, Project, SessionFilterPreset } from '../../../lib/api';

/** Option D: Scrollable Preset Rail + Clear Active Pill + Right-Pinned '+' Edit Filter Popover */
export function SessionFiltersVariantD({
  presets,
  projects,
  agents,
}: {
  presets: SessionFilterPreset[];
  projects: Project[];
  agents: AgentProfile[];
}) {
  const [active, setActive] = useState<string | null>(presets[0]?.id ?? null);
  const [popoverOpen, setPopoverOpen] = useState(false);
  const [presetName, setPresetName] = useState('');
  const [selectedProject, setSelectedProject] = useState('');
  const [selectedAgent, setSelectedAgent] = useState('');
  const [selectedStatus, setSelectedStatus] = useState('waiting_approval');

  return (
    <div className="relative flex h-10 w-60 items-center border-b border-[var(--border)] bg-[var(--side)]">
      {/* Full-width scrollable preset rail, vertically centered */}
      <div className="absolute inset-0 flex items-center overflow-x-auto pl-2 pr-10 text-[11px] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        <div className="mx-auto flex items-center gap-1">
          <button
            type="button"
            onClick={() => setActive(null)}
            className={`shrink-0 rounded-full px-2.5 py-1 transition-colors ${
              active === null
                ? 'border border-[var(--accent)]/60 bg-[var(--card)] font-medium text-[var(--text)]'
                : 'border border-transparent text-[var(--muted)] hover:text-[var(--text)]'
            }`}
          >
            All
          </button>
          {presets.map((p) => {
            const isSelected = active === p.id;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => setActive(p.id)}
                className={`shrink-0 rounded-full px-2.5 py-1 transition-colors ${
                  isSelected
                    ? 'border border-[var(--accent)]/60 bg-[var(--card)] font-medium text-[var(--text)]'
                    : 'border border-transparent text-[var(--muted)] hover:text-[var(--text)]'
                }`}
              >
                {p.name}
              </button>
            );
          })}
        </div>
      </div>

      {/* Pinned '+' button on the right end with fade */}
      <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center bg-gradient-to-l from-[var(--side)] via-[var(--side)] to-transparent pl-4 pr-2">
        <button
          type="button"
          aria-label="Edit or add filter"
          aria-expanded={popoverOpen}
          onClick={() => setPopoverOpen((v) => !v)}
          className={`pointer-events-auto inline-flex h-6 w-6 items-center justify-center rounded-md border transition-colors ${
            popoverOpen
              ? 'border-[var(--accent)] bg-[var(--card)] text-[var(--text)]'
              : 'border-[var(--border)] bg-[var(--bg)] text-[var(--muted)] hover:text-[var(--text)]'
          }`}
          title="Edit filter"
        >
          <Plus size={13} />
        </button>
      </div>

      {popoverOpen && (
        <div className="absolute right-0 top-full z-20 mt-1.5 w-60 space-y-2.5 rounded-lg border border-[var(--border)] bg-[var(--card)] p-3 text-xs shadow-lg">
          <div className="flex items-center justify-between">
            <span className="font-medium text-[var(--text)]">Edit Filter</span>
            <button
              type="button"
              onClick={() => setPopoverOpen(false)}
              className="text-[var(--muted)] hover:text-[var(--text)]"
            >
              <X size={13} />
            </button>
          </div>

          <div className="space-y-2">
            <label className="block space-y-1">
              <span className="text-[10px] uppercase tracking-wider text-[var(--muted)]">
                Name
              </span>
              <input
                value={presetName}
                onChange={(e) => setPresetName(e.target.value)}
                placeholder="e.g. Urgent Core"
                className="w-full rounded border border-[var(--border)] bg-[var(--bg)] px-2 py-1 text-xs text-[var(--text)] outline-none"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-[10px] uppercase tracking-wider text-[var(--muted)]">
                Project
              </span>
              <select
                value={selectedProject}
                onChange={(e) => setSelectedProject(e.target.value)}
                className="w-full rounded border border-[var(--border)] bg-[var(--bg)] px-2 py-1 text-xs text-[var(--text)] outline-none"
              >
                <option value="">Any project</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>

            <label className="block space-y-1">
              <span className="text-[10px] uppercase tracking-wider text-[var(--muted)]">
                Agent
              </span>
              <select
                value={selectedAgent}
                onChange={(e) => setSelectedAgent(e.target.value)}
                className="w-full rounded border border-[var(--border)] bg-[var(--bg)] px-2 py-1 text-xs text-[var(--text)] outline-none"
              >
                <option value="">Any agent</option>
                {agents.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </label>

            <label className="block space-y-1">
              <span className="text-[10px] uppercase tracking-wider text-[var(--muted)]">
                Status
              </span>
              <select
                value={selectedStatus}
                onChange={(e) => setSelectedStatus(e.target.value)}
                className="w-full rounded border border-[var(--border)] bg-[var(--bg)] px-2 py-1 text-xs text-[var(--text)] outline-none"
              >
                <option value="">Any status</option>
                <option value="active">Active</option>
                <option value="waiting_approval">Waiting approval</option>
                <option value="idle">Idle</option>
                <option value="archived">Archived</option>
              </select>
            </label>
          </div>

          <div className="flex items-center justify-end gap-1.5 pt-1">
            <button
              type="button"
              onClick={() => setPopoverOpen(false)}
              className="rounded border border-[var(--border)] px-2.5 py-1 text-[11px] text-[var(--muted)] hover:text-[var(--text)]"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => setPopoverOpen(false)}
              className="rounded bg-[var(--accent)] px-2.5 py-1 text-[11px] font-medium text-white"
            >
              Apply
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
