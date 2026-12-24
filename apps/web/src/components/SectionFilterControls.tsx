import { useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronRight,
  Filter,
  RotateCcw,
  Search,
  Settings,
  Star,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import { Popover, PopoverContent, PopoverPortal, PopoverTrigger } from './ui/popover';
import type {
  Agent,
  FilterPresetScope,
  Project,
  SessionFilterCriteria,
  SessionFilterPreset,
  SessionSortOrder,
  SessionStatus,
  SidebarLabel,
} from '../lib/api';

export const LABEL_COLOR_SWATCHES = [
  '#e5993e',
  '#3b82f6',
  '#10b981',
  '#a855f7',
  '#ef4444',
  '#ec4899',
  '#64748b',
];

export const SESSION_STATUS_OPTIONS: Array<{ value: SessionStatus; label: string }> = [
  { value: 'active', label: 'Active' },
  { value: 'idle', label: 'Idle' },
  { value: 'waiting_approval', label: 'Waiting approval' },
  { value: 'archived', label: 'Archived' },
];

export const SESSION_SORT_ORDER_OPTIONS: Array<{ value: SessionSortOrder; label: string }> = [
  { value: 'updated_desc', label: 'Recently updated' },
  { value: 'created_desc', label: 'Newest created' },
  { value: 'created_asc', label: 'Oldest created' },
  { value: 'title_asc', label: 'Title (A–Z)' },
];

function toggleArrayItem<T>(list: T[] | undefined, value: T): T[] {
  const current = list ?? [];
  return current.includes(value) ? current.filter((item) => item !== value) : [...current, value];
}

export function SectionFilterBadgeRow({
  presets,
  activePresetId,
  hasActiveCustom,
  onSelect,
  onClear,
  onToggleDefault,
  onDelete,
}: {
  presets: SessionFilterPreset[];
  activePresetId: string | null;
  hasActiveCustom?: boolean;
  onSelect: (preset: SessionFilterPreset) => void;
  onClear: () => void;
  onToggleDefault?: (preset: SessionFilterPreset) => void;
  onDelete?: (id: string) => void;
}) {
  if (presets.length === 0 && !hasActiveCustom) return null;
  const allActive = !activePresetId && !hasActiveCustom;
  return (
    <div className="mb-1 flex items-center gap-1 overflow-x-auto px-1.5 py-0.5 text-[10px] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      <button
        type="button"
        onClick={onClear}
        aria-pressed={allActive}
        className={
          'shrink-0 rounded-full border px-2 py-0.5 transition-colors ' +
          (allActive
            ? 'border-[var(--accent)]/60 bg-[var(--card)] font-medium text-[var(--text)]'
            : 'border-transparent text-[var(--muted)] hover:text-[var(--text)]')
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
              'group inline-flex shrink-0 items-center rounded-full border transition-colors ' +
              (isActive
                ? 'border-[var(--accent)]/60 bg-[var(--card)] font-medium text-[var(--text)]'
                : 'border-[var(--border)]/60 bg-[var(--bg)]/40 text-[var(--muted)] hover:border-[var(--border)] hover:text-[var(--text)]')
            }
          >
            <button
              type="button"
              onClick={() => onSelect(preset)}
              aria-pressed={isActive}
              title={preset.isDefault ? `${preset.name} (Default filter)` : preset.name}
              className="inline-flex items-center gap-1 px-2 py-0.5"
            >
              {preset.isDefault && (
                <Star size={9} className="shrink-0 fill-[var(--accent)] text-[var(--accent)]" />
              )}
              <span className="max-w-[96px] truncate">{preset.name}</span>
            </button>
            {onToggleDefault && (
              <button
                type="button"
                onClick={() => onToggleDefault(preset)}
                title={preset.isDefault ? 'Unset default' : 'Set as default'}
                aria-label={
                  preset.isDefault
                    ? `Unset ${preset.name} as default`
                    : `Set ${preset.name} as default`
                }
                className="hidden pr-1 text-[var(--muted)] hover:text-[var(--accent)] group-hover:inline-flex"
              >
                <Star size={9} className={preset.isDefault ? 'fill-current text-[var(--accent)]' : ''} />
              </button>
            )}
            {onDelete && (
              <button
                type="button"
                onClick={() => onDelete(preset.id)}
                title="Delete preset"
                aria-label={`Delete preset ${preset.name}`}
                className="hidden pr-1.5 text-[var(--muted)] hover:text-red-400 group-hover:inline-flex"
              >
                <Trash2 size={9} />
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}

export function LabelPickerPopover({
  entityTitle,
  itemName,
  labels,
  assignedIds,
  onToggle,
}: {
  entityTitle: string;
  itemName: string;
  labels: SidebarLabel[];
  assignedIds: string[] | undefined;
  onToggle: (labelId: string) => void;
}) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          title="Assign labels"
          aria-label={`Assign labels to ${itemName}`}
          className="hidden size-6 items-center justify-center rounded text-[var(--muted)] hover:bg-[var(--card)] hover:text-[var(--text)] group-hover:inline-flex focus-visible:inline-flex"
        >
          <Tag size={11} />
        </button>
      </PopoverTrigger>
      <PopoverPortal>
        <PopoverContent
          side="right"
          align="start"
          sideOffset={10}
          className="z-50 w-44 rounded-lg border border-[var(--border)] bg-[var(--card)] p-2 text-[11px] text-[var(--text)] shadow-xl"
        >
          <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-wide text-[var(--muted)]">
            {entityTitle} labels
          </div>
          {labels.length === 0 ? (
            <div className="py-1 text-[10px] text-[var(--muted)]">
              No labels yet. Add one in the filter popover.
            </div>
          ) : (
            <div className="space-y-1">
              {labels.map((label) => {
                const selected = (assignedIds ?? []).includes(label.id);
                return (
                  <button
                    key={label.id}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => onToggle(label.id)}
                    className="flex w-full items-center gap-1.5 rounded px-1.5 py-1 text-left hover:bg-[var(--bg)]"
                  >
                    <span
                      className={
                        'inline-flex size-3.5 shrink-0 items-center justify-center rounded border ' +
                        (selected
                          ? 'border-[var(--accent)] bg-[var(--accent)] text-black'
                          : 'border-[var(--border)] bg-[var(--bg)]')
                      }
                    >
                      {selected && <Check size={9} />}
                    </span>
                    <span
                      className="size-2 shrink-0 rounded-full"
                      style={{ backgroundColor: label.color }}
                    />
                    <span className="truncate">{label.name}</span>
                  </button>
                );
              })}
            </div>
          )}
        </PopoverContent>
      </PopoverPortal>
    </Popover>
  );
}

export function SectionFilterPopover({
  scope,
  hasActive,
  presets,
  criteria,
  projects = [],
  agents = [],
  labels = [],
  scopedProjectId = null,
  onChangeCriteria,
  onClearCriteria,
  onSavePreset,
  onOverwritePreset,
  onCreateLabel,
  onUpdateLabel,
  onDeleteLabel,
}: {
  scope: FilterPresetScope;
  hasActive: boolean;
  presets: SessionFilterPreset[];
  criteria: SessionFilterCriteria;
  projects?: Project[];
  agents?: Agent[];
  labels?: SidebarLabel[];
  scopedProjectId?: string | null;
  onChangeCriteria: (next: SessionFilterCriteria) => void;
  onClearCriteria: () => void;
  onSavePreset?: (input: {
    name: string;
    criteria: SessionFilterCriteria;
    isDefault: boolean;
  }) => Promise<void> | void;
  onOverwritePreset?: (presetId: string, criteria: SessionFilterCriteria) => Promise<void> | void;
  onCreateLabel?: (name: string, color: string) => Promise<void> | void;
  onUpdateLabel?: (id: string, patch: { name?: string; color?: string }) => Promise<void> | void;
  onDeleteLabel?: (id: string) => Promise<void> | void;
}) {
  const [open, setOpen] = useState(false);
  const [saveOpen, setSaveOpen] = useState(false);
  const [overwriteOpen, setOverwriteOpen] = useState(false);
  const [labelsDropdownOpen, setLabelsDropdownOpen] = useState(false);
  const [configureLabelsOpen, setConfigureLabelsOpen] = useState(false);
  const [newLabelName, setNewLabelName] = useState('');
  const [newLabelColor, setNewLabelColor] = useState(LABEL_COLOR_SWATCHES[0]);
  const [presetName, setPresetName] = useState('');
  const [setAsDefault, setSetAsDefault] = useState(false);
  const [overwriteTargetId, setOverwriteTargetId] = useState('');

  const isSessionScope = scope === 'sessions';

  function update(patch: Partial<SessionFilterCriteria>) {
    onChangeCriteria({ ...criteria, ...patch });
  }

  return (
    <Popover
      open={open}
      onOpenChange={(nextOpen) => {
        setOpen(nextOpen);
        if (!nextOpen) {
          setSaveOpen(false);
          setOverwriteOpen(false);
        } else if (presets.length > 0 && !overwriteTargetId) {
          setOverwriteTargetId(presets[0].id);
        }
      }}
    >
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-expanded={open}
          aria-label={`Filter ${scope}`}
          title={`Filter ${scope}`}
          className={
            'relative inline-flex size-6 items-center justify-center rounded transition-colors ' +
            (open || hasActive
              ? 'bg-[var(--accent)]/15 text-[var(--accent)]'
              : 'text-[var(--muted-foreground)] hover:bg-white/5 hover:text-[var(--text)]')
          }
        >
          <Filter size={11} />
          {hasActive && (
            <span className="absolute right-0.5 top-0.5 size-1.5 rounded-full bg-[var(--accent)]" />
          )}
        </button>
      </PopoverTrigger>
      <PopoverPortal>
        <PopoverContent
          side="right"
          align="start"
          sideOffset={14}
          collisionPadding={16}
          className={
            'z-50 rounded-lg border border-[var(--border)] bg-[var(--card)] p-3 text-xs text-[var(--text)] shadow-xl ' +
            (isSessionScope ? 'w-72' : 'w-60')
          }
        >
          <div className="mb-2.5 flex items-center justify-between">
            <div>
              <span className="font-semibold capitalize">Filter {scope}</span>
              {isSessionScope && (
                <p className="text-[10px] text-[var(--muted)]">Applies locally while editing</p>
              )}
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label={`Close ${scope} filter popover`}
              className="rounded p-0.5 text-[var(--muted)] hover:text-[var(--text)]"
            >
              <X size={13} />
            </button>
          </div>

          <div className="space-y-3">
            {isSessionScope && (
              <>
                {/* Keyword */}
                <div>
                  <div className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-[var(--muted)]">
                    Keyword
                  </div>
                  <div className="relative">
                    <Search
                      size={12}
                      className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-[var(--muted)]"
                    />
                    <input
                      value={criteria.keyword ?? ''}
                      onChange={(e) => update({ keyword: e.target.value })}
                      placeholder="Filter session titles..."
                      className="w-full rounded-md border border-[var(--border)] bg-[var(--bg)] py-1 pl-7 pr-6 text-[11px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
                    />
                    {criteria.keyword && (
                      <button
                        type="button"
                        onClick={() => update({ keyword: '' })}
                        aria-label="Clear keyword"
                        className="absolute right-1.5 top-1/2 -translate-y-1/2 text-[var(--muted)] hover:text-[var(--text)]"
                      >
                        <X size={11} />
                      </button>
                    )}
                  </div>
                </div>

                {/* Projects multi-select */}
                <div>
                  <div className="mb-1 flex items-center justify-between">
                    <span className="text-[10px] font-semibold uppercase tracking-wide text-[var(--muted)]">
                      Projects
                    </span>
                    {scopedProjectId && (
                      <span className="text-[9px] text-[var(--muted)]">Scoped in sidebar</span>
                    )}
                  </div>
                  {scopedProjectId ? (
                    <div className="rounded-md border border-[var(--border)]/70 bg-[var(--bg)]/50 px-2 py-1 text-[10px] text-[var(--muted)]">
                      Filtering within{' '}
                      <span className="font-medium text-[var(--text)]">
                        {projects.find((p) => p.id === scopedProjectId)?.name ?? 'selected project'}
                      </span>
                    </div>
                  ) : (
                    <div className="flex flex-wrap gap-1">
                      {projects.length === 0 ? (
                        <span className="text-[10px] text-[var(--muted)]">No projects yet</span>
                      ) : (
                        projects.map((project) => {
                          const selected = criteria.projectIds?.includes(project.id) ?? false;
                          return (
                            <button
                              key={project.id}
                              type="button"
                              aria-pressed={selected}
                              onClick={() =>
                                update({
                                  projectIds: toggleArrayItem(criteria.projectIds, project.id),
                                })
                              }
                              className={
                                'inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] transition-colors ' +
                                (selected
                                  ? 'border-[var(--accent)] bg-[var(--accent)]/15 text-[var(--text)]'
                                  : 'border-[var(--border)] bg-[var(--bg)] text-[var(--muted)] hover:text-[var(--text)]')
                              }
                            >
                              {selected && <Check size={10} />}
                              <span
                                className="size-1.5 shrink-0 rounded-full"
                                style={{ backgroundColor: project.color || 'var(--accent)' }}
                              />
                              <span className="max-w-[110px] truncate">{project.name}</span>
                            </button>
                          );
                        })
                      )}
                    </div>
                  )}
                </div>

                {/* Agents multi-select */}
                <div>
                  <div className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-[var(--muted)]">
                    Agents
                  </div>
                  <div className="flex max-h-24 flex-wrap gap-1 overflow-y-auto">
                    {agents.map((agent) => {
                      const selected = criteria.agentProfileIds?.includes(agent.id) ?? false;
                      return (
                        <button
                          key={agent.id}
                          type="button"
                          aria-pressed={selected}
                          onClick={() =>
                            update({
                              agentProfileIds: toggleArrayItem(criteria.agentProfileIds, agent.id),
                            })
                          }
                          className={
                            'inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] transition-colors ' +
                            (selected
                              ? 'border-[var(--accent)] bg-[var(--accent)]/15 text-[var(--text)]'
                              : 'border-[var(--border)] bg-[var(--bg)] text-[var(--muted)] hover:text-[var(--text)]')
                          }
                        >
                          {selected && <Check size={10} />}
                          <span className="max-w-[110px] truncate">{agent.name}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Status multi-select */}
                <div>
                  <div className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-[var(--muted)]">
                    Status
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {SESSION_STATUS_OPTIONS.map((opt) => {
                      const selected = criteria.statuses?.includes(opt.value) ?? false;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          aria-pressed={selected}
                          onClick={() =>
                            update({ statuses: toggleArrayItem(criteria.statuses, opt.value) })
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
              </>
            )}

            {/* Labels dropdown (shared across all scopes) */}
            <div>
              <div className="mb-1 flex items-center justify-between">
                <span className="text-[10px] font-semibold uppercase tracking-wide text-[var(--muted)]">
                  Labels
                </span>
                {(criteria.labelIds?.length ?? 0) > 0 && (
                  <button
                    type="button"
                    onClick={() => update({ labelIds: [] })}
                    className="text-[9px] text-[var(--muted)] hover:text-[var(--text)]"
                  >
                    Clear ({criteria.labelIds!.length})
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={() => setLabelsDropdownOpen((prev) => !prev)}
                aria-expanded={labelsDropdownOpen}
                className="flex w-full items-center justify-between rounded-md border border-[var(--border)] bg-[var(--bg)] px-2 py-1 text-[11px] text-[var(--text)] hover:border-[var(--accent)]/60"
              >
                <span className="flex min-w-0 items-center gap-1.5 truncate">
                  <Tag size={11} className="shrink-0 text-[var(--muted)]" />
                  {(criteria.labelIds?.length ?? 0) === 0 ? (
                    <span className="text-[var(--muted)]">Filter or configure labels...</span>
                  ) : (
                    <span className="flex flex-wrap items-center gap-1">
                      {labels
                        .filter((l) => criteria.labelIds?.includes(l.id))
                        .map((l) => (
                          <span
                            key={l.id}
                            className="inline-flex items-center gap-1 rounded-full border border-[var(--border)] bg-[var(--card)] px-1.5 py-0.2 text-[10px]"
                          >
                            <span
                              className="size-1.5 rounded-full"
                              style={{ backgroundColor: l.color }}
                            />
                            {l.name}
                          </span>
                        ))}
                    </span>
                  )}
                </span>
                <ChevronDown
                  size={12}
                  className={
                    'shrink-0 text-[var(--muted)] transition-transform ' +
                    (labelsDropdownOpen ? 'rotate-180' : '')
                  }
                />
              </button>

              {labelsDropdownOpen && (
                <div className="mt-1.5 space-y-2 rounded-md border border-[var(--border)] bg-[var(--bg)] p-2">
                  <div className="max-h-28 space-y-1 overflow-y-auto">
                    {labels.length === 0 ? (
                      <div className="py-1 text-[10px] text-[var(--muted)]">
                        No labels yet. Add one below.
                      </div>
                    ) : (
                      labels.map((label) => {
                        const selected = criteria.labelIds?.includes(label.id) ?? false;
                        return (
                          <button
                            key={label.id}
                            type="button"
                            aria-pressed={selected}
                            onClick={() =>
                              update({ labelIds: toggleArrayItem(criteria.labelIds, label.id) })
                            }
                            className="flex w-full items-center gap-1.5 rounded px-1 py-0.5 text-left text-[11px] hover:bg-[var(--card)]"
                          >
                            <span
                              className={
                                'inline-flex size-3.5 shrink-0 items-center justify-center rounded border ' +
                                (selected
                                  ? 'border-[var(--accent)] bg-[var(--accent)] text-black'
                                  : 'border-[var(--border)] bg-[var(--card)]')
                              }
                            >
                              {selected && <Check size={9} />}
                            </span>
                            <span
                              className="size-2 shrink-0 rounded-full"
                              style={{ backgroundColor: label.color }}
                            />
                            <span className="truncate text-[var(--text)]">{label.name}</span>
                          </button>
                        );
                      })
                    )}
                  </div>

                  {onCreateLabel && (
                    <div className="border-t border-[var(--border)] pt-1.5">
                      <button
                        type="button"
                        onClick={() => setConfigureLabelsOpen((prev) => !prev)}
                        className="flex w-full items-center justify-between rounded px-1 py-0.5 text-[10px] font-medium text-[var(--muted)] hover:bg-[var(--card)] hover:text-[var(--text)]"
                      >
                        <span className="inline-flex items-center gap-1">
                          <Settings size={10} />
                          Add / configure labels
                        </span>
                        <ChevronRight
                          size={10}
                          className={
                            configureLabelsOpen
                              ? 'rotate-90 transition-transform'
                              : 'transition-transform'
                          }
                        />
                      </button>

                      {configureLabelsOpen && (
                        <div className="mt-2 space-y-2">
                          <div className="space-y-1">
                            {labels.map((label) => (
                              <div key={label.id} className="flex items-center gap-1">
                                <button
                                  type="button"
                                  title="Cycle color"
                                  onClick={() => {
                                    const idx = LABEL_COLOR_SWATCHES.indexOf(label.color);
                                    const nextColor =
                                      LABEL_COLOR_SWATCHES[(idx + 1) % LABEL_COLOR_SWATCHES.length];
                                    void onUpdateLabel?.(label.id, { color: nextColor });
                                  }}
                                  className="size-3.5 shrink-0 rounded-full border border-white/20"
                                  style={{ backgroundColor: label.color }}
                                />
                                <input
                                  defaultValue={label.name}
                                  onBlur={(e) => {
                                    const trimmed = e.target.value.trim();
                                    if (trimmed && trimmed !== label.name) {
                                      void onUpdateLabel?.(label.id, { name: trimmed });
                                    }
                                  }}
                                  aria-label={`Rename label ${label.name}`}
                                  className="min-w-0 flex-1 rounded border border-[var(--border)] bg-[var(--card)] px-1.5 py-0.5 text-[10px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
                                />
                                {onDeleteLabel && (
                                  <button
                                    type="button"
                                    onClick={() => void onDeleteLabel(label.id)}
                                    title={`Delete label ${label.name}`}
                                    className="rounded p-0.5 text-[var(--muted)] hover:text-red-400"
                                  >
                                    <Trash2 size={10} />
                                  </button>
                                )}
                              </div>
                            ))}
                          </div>
                          <div className="space-y-1.5 border-t border-[var(--border)]/60 pt-1.5">
                            <div className="flex items-center gap-1">
                              <input
                                value={newLabelName}
                                onChange={(e) => setNewLabelName(e.target.value)}
                                placeholder="New label name..."
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter' && newLabelName.trim()) {
                                    e.preventDefault();
                                    void onCreateLabel(newLabelName.trim(), newLabelColor);
                                    setNewLabelName('');
                                  }
                                }}
                                className="min-w-0 flex-1 rounded border border-[var(--border)] bg-[var(--card)] px-1.5 py-0.5 text-[10px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
                              />
                              <button
                                type="button"
                                disabled={!newLabelName.trim()}
                                onClick={() => {
                                  if (!newLabelName.trim()) return;
                                  void onCreateLabel(newLabelName.trim(), newLabelColor);
                                  setNewLabelName('');
                                }}
                                className="rounded bg-[var(--accent)] px-2 py-0.5 text-[10px] font-medium text-black disabled:opacity-40"
                              >
                                Add
                              </button>
                            </div>
                            <div className="flex items-center gap-1">
                              {LABEL_COLOR_SWATCHES.map((swatch) => (
                                <button
                                  key={swatch}
                                  type="button"
                                  onClick={() => setNewLabelColor(swatch)}
                                  aria-label={`Select color ${swatch}`}
                                  className={
                                    'size-3.5 rounded-full border transition-transform ' +
                                    (newLabelColor === swatch
                                      ? 'scale-110 border-white ring-1 ring-[var(--accent)]'
                                      : 'border-white/20 opacity-75 hover:opacity-100')
                                  }
                                  style={{ backgroundColor: swatch }}
                                />
                              ))}
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>

            {isSessionScope && (
              <div>
                <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-[var(--muted)]">
                  Sort order
                </label>
                <select
                  value={criteria.sortOrder ?? 'updated_desc'}
                  onChange={(e) => update({ sortOrder: e.target.value as SessionSortOrder })}
                  className="w-full rounded-md border border-[var(--border)] bg-[var(--bg)] px-2 py-1 text-[11px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
                >
                  {SESSION_SORT_ORDER_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Save as preset inline form */}
            {saveOpen && onSavePreset && (
              <form
                className="space-y-2 rounded-md border border-[var(--border)] bg-[var(--bg)] p-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!presetName.trim()) return;
                  void onSavePreset({
                    name: presetName.trim(),
                    criteria: { ...criteria },
                    isDefault: setAsDefault,
                  });
                  setPresetName('');
                  setSetAsDefault(false);
                  setSaveOpen(false);
                }}
              >
                <input
                  value={presetName}
                  onChange={(e) => setPresetName(e.target.value)}
                  placeholder="New preset name..."
                  className="w-full rounded border border-[var(--border)] bg-[var(--card)] px-2 py-1 text-[11px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
                  autoFocus
                />
                <label className="flex items-center gap-1.5 text-[10px] text-[var(--muted)]">
                  <input
                    type="checkbox"
                    checked={setAsDefault}
                    onChange={(e) => setSetAsDefault(e.target.checked)}
                    className="accent-[var(--accent)]"
                  />
                  <span>Set as default preset</span>
                </label>
                <div className="flex justify-end gap-1.5">
                  <button
                    type="button"
                    onClick={() => setSaveOpen(false)}
                    className="rounded px-2 py-1 text-[10px] text-[var(--muted)] hover:text-[var(--text)]"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={!presetName.trim()}
                    className="rounded bg-[var(--accent)] px-2 py-1 text-[10px] font-medium text-black disabled:opacity-40"
                  >
                    Save
                  </button>
                </div>
              </form>
            )}

            {/* Overwrite existing preset inline form */}
            {overwriteOpen && onOverwritePreset && (
              <div className="space-y-2 rounded-md border border-[var(--border)] bg-[var(--bg)] p-2">
                <label className="block text-[10px] font-semibold uppercase tracking-wide text-[var(--muted)]">
                  Select preset to overwrite
                </label>
                <select
                  value={overwriteTargetId}
                  onChange={(e) => setOverwriteTargetId(e.target.value)}
                  className="w-full rounded border border-[var(--border)] bg-[var(--card)] px-2 py-1 text-[11px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
                >
                  {presets.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
                <div className="flex justify-end gap-1.5">
                  <button
                    type="button"
                    onClick={() => setOverwriteOpen(false)}
                    className="rounded px-2 py-1 text-[10px] text-[var(--muted)] hover:text-[var(--text)]"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={!overwriteTargetId}
                    onClick={() => {
                      if (overwriteTargetId) {
                        void onOverwritePreset(overwriteTargetId, { ...criteria });
                      }
                      setOverwriteOpen(false);
                    }}
                    className="rounded bg-[var(--accent)] px-2 py-1 text-[10px] font-medium text-black disabled:opacity-40"
                  >
                    Overwrite
                  </button>
                </div>
              </div>
            )}

            {/* Preset actions */}
            {(onSavePreset || onOverwritePreset || hasActive) && (
              <div className="space-y-1.5 border-t border-[var(--border)] pt-2">
                {(onSavePreset || onOverwritePreset) && (
                  <div className="flex items-center gap-1.5">
                    {onSavePreset && (
                      <button
                        type="button"
                        onClick={() => {
                          setSaveOpen((prev) => !prev);
                          setOverwriteOpen(false);
                        }}
                        className="flex-1 rounded-md border border-[var(--border)] bg-[var(--bg)] px-2 py-1 text-[11px] font-medium text-[var(--text)] hover:border-[var(--accent)]/60"
                      >
                        Save as preset
                      </button>
                    )}
                    {onOverwritePreset && (
                      <button
                        type="button"
                        disabled={presets.length === 0}
                        onClick={() => {
                          if (!overwriteTargetId && presets.length > 0) {
                            setOverwriteTargetId(presets[0].id);
                          }
                          setOverwriteOpen((prev) => !prev);
                          setSaveOpen(false);
                        }}
                        className="flex-1 rounded-md border border-[var(--border)] bg-[var(--bg)] px-2 py-1 text-[11px] font-medium text-[var(--text)] hover:border-[var(--accent)]/60 disabled:opacity-40"
                      >
                        Overwrite preset
                      </button>
                    )}
                  </div>
                )}
                {hasActive && (
                  <button
                    type="button"
                    onClick={onClearCriteria}
                    className="inline-flex w-full items-center justify-center gap-1 rounded px-2 py-1 text-[10px] text-[var(--muted)] hover:bg-white/5 hover:text-[var(--text)]"
                  >
                    <RotateCcw size={10} />
                    <span>Clear filter</span>
                  </button>
                )}
              </div>
            )}
          </div>
        </PopoverContent>
      </PopoverPortal>
    </Popover>
  );
}
