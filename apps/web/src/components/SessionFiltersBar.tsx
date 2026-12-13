import { useEffect, useState } from 'react';
import { Plus, Star, Trash2, X, Check } from 'lucide-react';
import { Popover, PopoverContent, PopoverPortal, PopoverTrigger } from './ui/popover';
import { Button } from './ui/button';
import { Input } from './ui/input';
import type {
  AgentProfile,
  Project,
  SessionFilterCriteria,
  SessionFilterPreset,
  SessionStatus,
} from '../lib/api';

const STATUS_OPTIONS: Array<{ value: SessionStatus; label: string }> = [
  { value: 'active', label: 'Active' },
  { value: 'idle', label: 'Idle' },
  { value: 'waiting_approval', label: 'Waiting approval' },
  { value: 'archived', label: 'Archived' },
];

function hasCriteria(criteria: SessionFilterCriteria): boolean {
  return Boolean(
    (criteria.projectIds && criteria.projectIds.length > 0) ||
      (criteria.agentProfileIds && criteria.agentProfileIds.length > 0) ||
      (criteria.statuses && criteria.statuses.length > 0),
  );
}

function toggleValue<T>(list: T[] | undefined, value: T): T[] {
  const current = list ?? [];
  return current.includes(value) ? current.filter((item) => item !== value) : [...current, value];
}

export interface SessionFiltersBarProps {
  open: boolean;
  presets: SessionFilterPreset[];
  activePresetId: string | null;
  activeCriteria: SessionFilterCriteria;
  projects: Project[];
  agents: AgentProfile[];
  hideProjectPicker?: boolean;
  onSelectPreset: (preset: SessionFilterPreset | null) => void;
  onApplyCustom: (criteria: SessionFilterCriteria) => void;
  onSavePreset: (input: {
    name: string;
    criteria: SessionFilterCriteria;
    isDefault: boolean;
  }) => Promise<void> | void;
  onDeletePreset: (id: string) => Promise<void> | void;
  onToggleDefaultPreset: (preset: SessionFilterPreset) => Promise<void> | void;
  onClear: () => void;
}

export function SessionFiltersBar({
  open,
  presets,
  activePresetId,
  activeCriteria,
  projects,
  agents,
  hideProjectPicker = false,
  onSelectPreset,
  onApplyCustom,
  onSavePreset,
  onDeletePreset,
  onToggleDefaultPreset,
  onClear,
}: SessionFiltersBarProps) {
  const [customOpen, setCustomOpen] = useState(false);
  const [draft, setDraft] = useState<SessionFilterCriteria>(activeCriteria);
  const [savingMode, setSavingMode] = useState(false);
  const [presetName, setPresetName] = useState('');
  const [setAsDefault, setSetAsDefault] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (customOpen) {
      setDraft({
        projectIds: hideProjectPicker ? undefined : [...(activeCriteria.projectIds ?? [])],
        agentProfileIds: [...(activeCriteria.agentProfileIds ?? [])],
        statuses: [...(activeCriteria.statuses ?? [])],
      });
      setSavingMode(false);
      setPresetName('');
      setSetAsDefault(false);
    }
  }, [customOpen, activeCriteria, hideProjectPicker]);

  if (!open) return null;

  const isCustomActive = !activePresetId && hasCriteria(activeCriteria);

  function cleanCriteria(c: SessionFilterCriteria): SessionFilterCriteria {
    const next: SessionFilterCriteria = {};
    if (!hideProjectPicker && c.projectIds && c.projectIds.length > 0) {
      next.projectIds = c.projectIds;
    }
    if (c.agentProfileIds && c.agentProfileIds.length > 0) {
      next.agentProfileIds = c.agentProfileIds;
    }
    if (c.statuses && c.statuses.length > 0) {
      next.statuses = c.statuses;
    }
    return next;
  }

  async function handleSavePreset() {
    const trimmed = presetName.trim();
    if (!trimmed) return;
    setBusy(true);
    try {
      await onSavePreset({
        name: trimmed,
        criteria: cleanCriteria(draft),
        isDefault: setAsDefault,
      });
      setSavingMode(false);
      setPresetName('');
      setSetAsDefault(false);
      setCustomOpen(false);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="relative flex h-10 items-center border-b border-[var(--border)] bg-[var(--side)]"
      role="region"
      aria-label="Session filters"
    >
      {/* Full-width scrollable preset rail, vertically & horizontally centered */}
      <div className="absolute inset-0 flex items-center overflow-x-auto pl-2 pr-10 text-[11px] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        <div className="mx-auto flex items-center gap-1">
          <button
            type="button"
            onClick={() => onClear()}
            aria-pressed={!activePresetId && !isCustomActive}
            className={
              'shrink-0 rounded-full px-2.5 py-1 transition-colors ' +
              (!activePresetId && !isCustomActive
                ? 'border border-[var(--accent)]/60 bg-[var(--card)] font-medium text-[var(--text)]'
                : 'border border-transparent text-[var(--muted)] hover:text-[var(--text)]')
            }
          >
            All
          </button>

          {presets.map((preset) => {
            const isActive = activePresetId === preset.id;
            return (
              <div
                key={preset.id}
                className={
                  'group inline-flex shrink-0 items-center rounded-full transition-colors ' +
                  (isActive
                    ? 'border border-[var(--accent)]/60 bg-[var(--card)] font-medium text-[var(--text)]'
                    : 'border border-transparent text-[var(--muted)] hover:text-[var(--text)]')
                }
              >
                <button
                  type="button"
                  onClick={() => onSelectPreset(isActive ? null : preset)}
                  aria-pressed={isActive}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-left"
                  title={preset.isDefault ? `${preset.name} (Default filter)` : preset.name}
                >
                  {preset.isDefault && (
                    <Star
                      size={10}
                      className="shrink-0 fill-[var(--accent)] text-[var(--accent)]"
                      aria-label="Default preset"
                    />
                  )}
                  <span className="max-w-[120px] truncate">{preset.name}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void onToggleDefaultPreset(preset)}
                  aria-label={
                    preset.isDefault
                      ? `Unset ${preset.name} as default`
                      : `Set ${preset.name} as default`
                  }
                  title={preset.isDefault ? 'Unset default' : 'Set as default'}
                  className="hidden px-1 py-0.5 text-[var(--muted)] hover:text-[var(--accent)] group-hover:inline-flex"
                >
                  <Star size={10} className={preset.isDefault ? 'fill-current text-[var(--accent)]' : ''} />
                </button>
                <button
                  type="button"
                  onClick={() => void onDeletePreset(preset.id)}
                  aria-label={`Delete preset ${preset.name}`}
                  title="Delete preset"
                  className="hidden pr-1.5 py-0.5 text-[var(--muted)] hover:text-red-400 group-hover:inline-flex"
                >
                  <Trash2 size={10} />
                </button>
              </div>
            );
          })}
        </div>
      </div>

      {/* Right-pinned '+' button with gradient fade opening Edit Filter popover */}
      <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center bg-gradient-to-l from-[var(--side)] via-[var(--side)] to-transparent pl-4 pr-2">
        <Popover open={customOpen} onOpenChange={setCustomOpen}>
          <PopoverTrigger asChild>
            <button
              type="button"
              aria-label="Edit or add filter"
              aria-pressed={isCustomActive}
              title="Edit filter"
              className={
                'pointer-events-auto inline-flex h-6 w-6 items-center justify-center rounded-md border transition-colors ' +
                (customOpen || isCustomActive
                  ? 'border-[var(--accent)] bg-[var(--card)] text-[var(--text)]'
                  : 'border-[var(--border)] bg-[var(--bg)] text-[var(--muted)] hover:text-[var(--text)]')
              }
            >
              <Plus size={13} />
            </button>
          </PopoverTrigger>
        <PopoverPortal>
          <PopoverContent
            side="bottom"
            align="start"
            sideOffset={6}
            className="z-50 w-72 rounded-lg border border-[var(--border)] bg-[var(--card)] p-3 text-xs text-[var(--text)] shadow-xl"
          >
            <div className="mb-2.5 flex items-center justify-between">
              <span className="font-semibold text-[var(--text)]">Filter sessions</span>
              <button
                type="button"
                onClick={() => setCustomOpen(false)}
                aria-label="Close filter builder"
                className="rounded p-0.5 text-[var(--muted)] hover:text-[var(--text)]"
              >
                <X size={14} />
              </button>
            </div>

            <div className="space-y-3">
              {!hideProjectPicker && (
                <div>
                  <div className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-[var(--muted)]">
                    Project
                  </div>
                  {projects.length === 0 ? (
                    <div className="text-[11px] text-[var(--muted)]">No projects yet</div>
                  ) : (
                    <div className="flex flex-wrap gap-1">
                      {projects.map((project) => {
                        const selected = draft.projectIds?.includes(project.id) ?? false;
                        return (
                          <button
                            key={project.id}
                            type="button"
                            aria-pressed={selected}
                            onClick={() =>
                              setDraft((prev) => ({
                                ...prev,
                                projectIds: toggleValue(prev.projectIds, project.id),
                              }))
                            }
                            className={
                              'inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] transition-colors ' +
                              (selected
                                ? 'border-[var(--accent)] bg-[var(--accent)]/15 text-[var(--text)]'
                                : 'border-[var(--border)] bg-[var(--bg)] text-[var(--muted)] hover:text-[var(--text)]')
                            }
                          >
                            {selected && <Check size={10} />}
                            <span className="max-w-[120px] truncate">{project.name}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              <div>
                <div className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-[var(--muted)]">
                  Agent
                </div>
                {agents.length === 0 ? (
                  <div className="text-[11px] text-[var(--muted)]">No agents available</div>
                ) : (
                  <div className="flex max-h-24 flex-wrap gap-1 overflow-y-auto">
                    {agents.map((agent) => {
                      const selected = draft.agentProfileIds?.includes(agent.id) ?? false;
                      return (
                        <button
                          key={agent.id}
                          type="button"
                          aria-pressed={selected}
                          onClick={() =>
                            setDraft((prev) => ({
                              ...prev,
                              agentProfileIds: toggleValue(prev.agentProfileIds, agent.id),
                            }))
                          }
                          className={
                            'inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] transition-colors ' +
                            (selected
                              ? 'border-[var(--accent)] bg-[var(--accent)]/15 text-[var(--text)]'
                              : 'border-[var(--border)] bg-[var(--bg)] text-[var(--muted)] hover:text-[var(--text)]')
                          }
                        >
                          {selected && <Check size={10} />}
                          <span className="max-w-[120px] truncate">{agent.name}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              <div>
                <div className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-[var(--muted)]">
                  Status
                </div>
                <div className="flex flex-wrap gap-1">
                  {STATUS_OPTIONS.map((opt) => {
                    const selected = draft.statuses?.includes(opt.value) ?? false;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        aria-pressed={selected}
                        onClick={() =>
                          setDraft((prev) => ({
                            ...prev,
                            statuses: toggleValue(prev.statuses, opt.value),
                          }))
                        }
                        className={
                          'inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] transition-colors ' +
                          (selected
                            ? 'border-[var(--accent)] bg-[var(--accent)]/15 text-[var(--text)]'
                            : 'border-[var(--border)] bg-[var(--bg)] text-[var(--muted)] hover:text-[var(--text)]')
                        }
                      >
                        {selected && <Check size={10} />}
                        <span>{opt.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {savingMode && (
                <div className="space-y-2 rounded-md border border-[var(--border)] bg-[var(--bg)] p-2">
                  <Input
                    value={presetName}
                    onChange={(e) => setPresetName(e.target.value)}
                    placeholder="Preset name..."
                    className="h-7 text-xs"
                    autoFocus
                  />
                  <label className="flex items-center gap-1.5 text-[11px] text-[var(--muted)]">
                    <input
                      type="checkbox"
                      checked={setAsDefault}
                      onChange={(e) => setSetAsDefault(e.target.checked)}
                      className="accent-[var(--accent)]"
                    />
                    <span>Set as default filter</span>
                  </label>
                  <div className="flex items-center justify-end gap-1.5">
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      disabled={busy}
                      onClick={() => setSavingMode(false)}
                    >
                      Cancel
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      disabled={busy || !presetName.trim()}
                      onClick={() => void handleSavePreset()}
                    >
                      Save
                    </Button>
                  </div>
                </div>
              )}

              <div className="flex items-center justify-between gap-1.5 border-t border-[var(--border)] pt-2">
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    setDraft({});
                    onClear();
                    setCustomOpen(false);
                  }}
                >
                  Clear
                </Button>
                <div className="flex items-center gap-1.5">
                  {!savingMode && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => setSavingMode(true)}
                    >
                      Save as Preset
                    </Button>
                  )}
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => {
                      onApplyCustom(cleanCriteria(draft));
                      setCustomOpen(false);
                    }}
                  >
                    Apply
                  </Button>
                </div>
              </div>
            </div>
            </PopoverContent>
          </PopoverPortal>
        </Popover>
      </div>
    </div>
  );
}
