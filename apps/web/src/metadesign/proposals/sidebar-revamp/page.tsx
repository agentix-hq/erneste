import { useMemo, useState } from 'react';
import {
  Archive,
  ArchiveRestore,
  Bell,
  Bot as BotIcon,
  CalendarClock,
  Check,
  ChevronDown,
  ChevronRight,
  Filter,
  FolderKanban,
  FolderOpen,
  MoreHorizontal,
  PanelLeftClose,
  Plus,
  RotateCcw,
  Search,
  Settings,
  Star,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import { Sidebar } from '../../../components/Sidebar';
import { HatIcon } from '../../../components/HatIcon';
import { Marker, type MarkerStatus } from '../../../components/ui/marker';
import { Popover, PopoverContent, PopoverPortal, PopoverTrigger } from '../../../components/ui/popover';
import type {
  Agent,
  Project,
  ResolvedProjectAgent,
  Session,
  SessionFilterPreset,
} from '../../../lib/api';
import type { Bot } from '../../../components/BotWorkspace';

type FilterScope = 'bots' | 'agents' | 'sessions';

type SessionSortOrder = 'updated_desc' | 'created_desc' | 'created_asc' | 'title_asc';

interface SessionLabel {
  id: string;
  name: string;
  color: string;
}

const LABEL_COLOR_SWATCHES = [
  '#e5993e',
  '#3b82f6',
  '#10b981',
  '#a855f7',
  '#ef4444',
  '#ec4899',
  '#64748b',
];

const INITIAL_LABELS: SessionLabel[] = [
  { id: 'lbl-feature', name: 'Feature', color: '#3b82f6' },
  { id: 'lbl-blocked', name: 'Blocked', color: '#e5993e' },
  { id: 'lbl-bug', name: 'Bug', color: '#ef4444' },
  { id: 'lbl-followup', name: 'Follow-up', color: '#10b981' },
];

const INITIAL_SESSION_LABELS: Record<string, string[]> = {
  'sess-1': ['lbl-feature'],
  'sess-2': ['lbl-blocked'],
  'sess-3': ['lbl-followup'],
  'sess-4': ['lbl-feature'],
  'sess-5': ['lbl-bug'],
};

const INITIAL_PROJECT_LABELS: Record<string, string[]> = {
  'proj-erneste': ['lbl-feature'],
  'proj-homelab': ['lbl-followup'],
  'proj-mobile': ['lbl-feature'],
};

const INITIAL_BOT_LABELS: Record<string, string[]> = {
  'bot-triage': ['lbl-bug'],
  'bot-release': ['lbl-feature'],
  'bot-uptime': ['lbl-followup'],
};

const INITIAL_AGENT_LABELS: Record<string, string[]> = {
  'agent-architect': ['lbl-feature'],
  'agent-builder': ['lbl-feature'],
  'agent-ops': ['lbl-followup'],
  'agent-reviewer': ['lbl-bug'],
};

function LabelDots({
  labels,
  assignedIds,
}: {
  labels: SessionLabel[];
  assignedIds: string[] | undefined;
}) {
  const assigned = labels.filter((l) => (assignedIds ?? []).includes(l.id));
  if (assigned.length === 0) return null;
  return (
    <span className="ml-1.5 inline-flex shrink-0 items-center gap-0.5">
      {assigned.slice(0, 3).map((l) => (
        <span
          key={l.id}
          title={l.name}
          className="size-1.5 rounded-full"
          style={{ backgroundColor: l.color }}
        />
      ))}
    </span>
  );
}

function LabelPickerPopover({
  entityTitle,
  itemName,
  labels,
  assignedIds,
  onToggle,
}: {
  entityTitle: string;
  itemName: string;
  labels: SessionLabel[];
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
          className="hidden h-5 w-5 items-center justify-center rounded text-[var(--muted)] hover:bg-[var(--card)] hover:text-[var(--text)] group-hover:inline-flex"
        >
          <Tag size={10} />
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
        </PopoverContent>
      </PopoverPortal>
    </Popover>
  );
}

interface LocalFilterCriteria {
  projectIds?: string[];
  agentProfileIds?: string[];
  statuses?: Array<'active' | 'idle' | 'waiting_approval' | 'archived'>;
  labelIds?: string[];
  keyword?: string;
  sortOrder?: SessionSortOrder;
}

interface ScopedPreset {
  id: string;
  scope: FilterScope;
  name: string;
  isDefault?: boolean;
  tag: string;
  criteria?: LocalFilterCriteria;
}

const SESSION_STATUS_OPTIONS: Array<{
  value: 'active' | 'idle' | 'waiting_approval' | 'archived';
  label: string;
}> = [
  { value: 'active', label: 'Active' },
  { value: 'idle', label: 'Idle' },
  { value: 'waiting_approval', label: 'Waiting approval' },
  { value: 'archived', label: 'Archived' },
];

const SORT_ORDER_OPTIONS: Array<{ value: SessionSortOrder; label: string }> = [
  { value: 'updated_desc', label: 'Recently updated' },
  { value: 'created_desc', label: 'Newest created' },
  { value: 'created_asc', label: 'Oldest created' },
  { value: 'title_asc', label: 'Title (A–Z)' },
];

function toggleArrayItem<T>(list: T[] | undefined, value: T): T[] {
  const current = list ?? [];
  return current.includes(value) ? current.filter((item) => item !== value) : [...current, value];
}

function hasLocalCriteria(criteria: LocalFilterCriteria): boolean {
  return Boolean(
    (criteria.projectIds && criteria.projectIds.length > 0) ||
      (criteria.agentProfileIds && criteria.agentProfileIds.length > 0) ||
      (criteria.statuses && criteria.statuses.length > 0) ||
      (criteria.labelIds && criteria.labelIds.length > 0) ||
      (criteria.keyword && criteria.keyword.trim().length > 0) ||
      (criteria.sortOrder && criteria.sortOrder !== 'updated_desc'),
  );
}

const MOCK_PROJECTS: Project[] = [
  {
    id: 'proj-erneste',
    name: 'Erneste',
    description: 'AI agent orchestration platform',
    color: '#e5993e',
    pinned: true,
    archived: false,
    createdAt: '2026-12-01T10:00:00Z',
    updatedAt: '2026-12-18T10:00:00Z',
  },
  {
    id: 'proj-homelab',
    name: 'Homelab',
    description: 'Docker stacks & Caddy ops',
    color: '#3b82f6',
    pinned: true,
    archived: false,
    createdAt: '2026-12-02T10:00:00Z',
    updatedAt: '2026-12-18T09:00:00Z',
  },
  {
    id: 'proj-mobile',
    name: 'Mobile App',
    description: 'Expo React Native client',
    color: '#10b981',
    pinned: true,
    archived: false,
    createdAt: '2026-12-03T10:00:00Z',
    updatedAt: '2026-12-17T18:00:00Z',
  },
];

const MOCK_BOTS: Bot[] = [
  {
    id: 'bot-triage',
    name: 'PR Triage Bot',
    projectId: 'proj-erneste',
    hatColor: '#e5993e',
  } as Bot,
  {
    id: 'bot-release',
    name: 'Release Watcher',
    projectId: 'proj-erneste',
    hatColor: '#f59e0b',
  } as Bot,
  {
    id: 'bot-uptime',
    name: 'Stack Monitor',
    projectId: 'proj-homelab',
    hatColor: '#3b82f6',
  } as Bot,
  {
    id: 'bot-eas',
    name: 'EAS Build Bot',
    projectId: 'proj-mobile',
    hatColor: '#10b981',
  } as Bot,
];

const MOCK_AGENTS: Agent[] = [
  {
    id: 'agent-architect',
    name: 'Architect',
    description: 'System design & specs',
    hatColor: '#e5993e',
    hatGlyph: 'compass',
    defaultHarness: 'claude-code',
    defaultModel: 'claude-sonnet-4-5',
    contextTier: 'full',
    instructions: '',
    pinned: true,
  },
  {
    id: 'agent-builder',
    name: 'Builder',
    description: 'Full-stack implementation',
    hatColor: '#3b82f6',
    hatGlyph: 'hammer',
    defaultHarness: 'codex',
    defaultModel: 'gpt-5',
    contextTier: 'standard',
    instructions: '',
    pinned: true,
  },
  {
    id: 'agent-ops',
    name: 'Homelab Ops',
    description: 'Docker & Caddy operations',
    hatColor: '#10b981',
    hatGlyph: 'server',
    defaultHarness: 'claude-code',
    defaultModel: 'claude-sonnet-4-5',
    contextTier: 'compact',
    instructions: '',
    pinned: true,
  },
  {
    id: 'agent-reviewer',
    name: 'Code Reviewer',
    description: 'PR & standards review',
    hatColor: '#a855f7',
    hatGlyph: 'shield',
    defaultHarness: 'claude-code',
    defaultModel: 'claude-sonnet-4-5',
    contextTier: 'standard',
    instructions: '',
    pinned: true,
  },
];

const PROJECT_AGENT_OVERRIDES: Record<string, Record<string, { isOverridden?: boolean; removed?: boolean }>> = {
  'proj-erneste': {
    'agent-architect': { isOverridden: true },
    'agent-ops': { removed: true },
  },
  'proj-homelab': {
    'agent-ops': { isOverridden: true },
    'agent-reviewer': { removed: true },
  },
  'proj-mobile': {
    'agent-builder': { isOverridden: true },
    'agent-ops': { removed: true },
  },
};

const MOCK_SESSIONS: Session[] = [
  {
    id: 'sess-1',
    agentProfileId: 'agent-architect',
    projectId: 'proj-erneste',
    status: 'active',
    title: 'Sidebar revamp & project scoping',
    harness: 'claude-code',
    model: 'claude-sonnet-4-5',
    thinkingLevel: 'medium',
    contextTier: 'standard',
    createdAt: '2026-12-18T21:00:00Z',
    updatedAt: '2026-12-18T22:10:00Z',
  },
  {
    id: 'sess-2',
    agentProfileId: 'agent-builder',
    projectId: 'proj-erneste',
    status: 'waiting_approval',
    title: 'Add get_skill MCP tool',
    harness: 'codex',
    model: 'gpt-5',
    thinkingLevel: 'low',
    contextTier: 'standard',
    createdAt: '2026-12-18T19:00:00Z',
    updatedAt: '2026-12-18T20:15:00Z',
  },
  {
    id: 'sess-3',
    agentProfileId: 'agent-ops',
    projectId: 'proj-homelab',
    status: 'idle',
    title: 'Caddy reverse proxy TLS check',
    harness: 'claude-code',
    model: 'claude-sonnet-4-5',
    thinkingLevel: 'low',
    contextTier: 'compact',
    createdAt: '2026-12-18T16:00:00Z',
    updatedAt: '2026-12-18T17:00:00Z',
  },
  {
    id: 'sess-4',
    agentProfileId: 'agent-builder',
    projectId: 'proj-mobile',
    status: 'active',
    title: 'Expo Router native tabs',
    harness: 'codex',
    model: 'gpt-5',
    thinkingLevel: 'medium',
    contextTier: 'standard',
    createdAt: '2026-12-18T14:00:00Z',
    updatedAt: '2026-12-18T15:30:00Z',
  },
  {
    id: 'sess-5',
    agentProfileId: 'agent-reviewer',
    projectId: 'proj-erneste',
    status: 'archived',
    archived: true,
    title: 'Audit MCP gateway permissions',
    harness: 'claude-code',
    model: 'claude-sonnet-4-5',
    thinkingLevel: 'medium',
    contextTier: 'full',
    createdAt: '2026-12-15T12:00:00Z',
    updatedAt: '2026-12-15T14:00:00Z',
  },
];

const MOCK_SESSION_STATUSES: Record<string, MarkerStatus> = {
  'sess-1': 'streaming',
  'sess-2': 'waiting',
  'sess-3': 'idle',
  'sess-4': 'streaming',
  'sess-5': 'idle',
};

const INITIAL_PRESETS: ScopedPreset[] = [
  {
    id: 'p-sess-active',
    scope: 'sessions',
    name: 'Active',
    isDefault: true,
    tag: 'active',
    criteria: { statuses: ['active'], sortOrder: 'updated_desc' },
  },
  {
    id: 'p-sess-waiting',
    scope: 'sessions',
    name: 'Needs approval',
    tag: 'waiting_approval',
    criteria: { statuses: ['waiting_approval'], sortOrder: 'updated_desc' },
  },
  {
    id: 'p-sess-archived',
    scope: 'sessions',
    name: 'Archived',
    tag: 'archived',
    criteria: { statuses: ['archived'], sortOrder: 'updated_desc' },
  },
  { id: 'p-agent-overridden', scope: 'agents', name: 'Overridden', tag: 'overridden' },
  { id: 'p-agent-claude', scope: 'agents', name: 'Claude', tag: 'claude-code' },
  { id: 'p-bot-triage', scope: 'bots', name: 'CI / PR', tag: 'triage' },
];

const BEFORE_FILTER_PRESETS: SessionFilterPreset[] = [
  {
    id: 'before-active',
    userId: 'u1',
    name: 'Active',
    criteria: { statuses: ['active'] },
    isDefault: true,
    sortOrder: 0,
    createdAt: '2026-12-18T00:00:00Z',
    updatedAt: '2026-12-18T00:00:00Z',
  },
  {
    id: 'before-waiting',
    userId: 'u1',
    name: 'Needs approval',
    criteria: { statuses: ['waiting_approval'] },
    isDefault: false,
    sortOrder: 1,
    createdAt: '2026-12-18T00:00:00Z',
    updatedAt: '2026-12-18T00:00:00Z',
  },
];

function SectionFilterBadgeRow({
  presets,
  activePresetId,
  onSelect,
  onClear,
  onDelete,
}: {
  presets: ScopedPreset[];
  activePresetId: string | null;
  onSelect: (id: string) => void;
  onClear: () => void;
  onDelete: (id: string) => void;
}) {
  return (
    <div className="mb-1 flex items-center gap-1 overflow-x-auto px-1 py-0.5 text-[10px] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      <button
        type="button"
        onClick={onClear}
        aria-pressed={!activePresetId}
        className={
          'shrink-0 rounded-full border px-2 py-0.5 transition-colors ' +
          (!activePresetId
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
              onClick={() => onSelect(preset.id)}
              aria-pressed={isActive}
              className="inline-flex items-center gap-1 px-2 py-0.5"
            >
              {preset.isDefault && (
                <Star size={9} className="shrink-0 fill-[var(--accent)] text-[var(--accent)]" />
              )}
              <span className="max-w-[96px] truncate">{preset.name}</span>
            </button>
            <button
              type="button"
              onClick={() => onDelete(preset.id)}
              title="Delete preset"
              className="hidden pr-1.5 text-[var(--muted)] hover:text-red-400 group-hover:inline-flex"
            >
              <Trash2 size={9} />
            </button>
          </div>
        );
      })}
    </div>
  );
}

function QuickFilterPopover({
  scopeLabel,
  hasActive,
  presets,
  criteria,
  projects,
  agents,
  labels,
  scopedProjectId,
  onChangeCriteria,
  onClearCriteria,
  onAddPreset,
  onOverwritePreset,
  onCreateLabel,
  onUpdateLabel,
  onDeleteLabel,
}: {
  scopeLabel: string;
  hasActive: boolean;
  presets: ScopedPreset[];
  criteria?: LocalFilterCriteria;
  projects?: Project[];
  agents?: Agent[];
  labels?: SessionLabel[];
  scopedProjectId?: string | null;
  onChangeCriteria?: (next: LocalFilterCriteria) => void;
  onClearCriteria?: () => void;
  onAddPreset: (name: string, options?: { isDefault?: boolean; criteria?: LocalFilterCriteria }) => void;
  onOverwritePreset?: (presetId: string, criteria: LocalFilterCriteria) => void;
  onCreateLabel?: (name: string, color: string) => void;
  onUpdateLabel?: (id: string, patch: Partial<Pick<SessionLabel, 'name' | 'color'>>) => void;
  onDeleteLabel?: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [saveOpen, setSaveOpen] = useState(false);
  const [overwriteOpen, setOverwriteOpen] = useState(false);
  const [labelsDropdownOpen, setLabelsDropdownOpen] = useState(false);
  const [configureLabelsOpen, setConfigureLabelsOpen] = useState(false);
  const [newLabelName, setNewLabelName] = useState('');
  const [newLabelColor, setNewLabelColor] = useState(LABEL_COLOR_SWATCHES[0]);
  const [name, setName] = useState('');
  const [setAsDefault, setSetAsDefault] = useState(false);
  const [overwriteTargetId, setOverwriteTargetId] = useState('');

  const isSessionScope = scopeLabel === 'sessions' && Boolean(criteria && onChangeCriteria);
  const current = criteria ?? {};

  function update(patch: Partial<LocalFilterCriteria>) {
    if (!onChangeCriteria) return;
    onChangeCriteria({ ...current, ...patch });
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
          title={`Filter ${scopeLabel}`}
          className={
            'relative inline-flex size-6 items-center justify-center rounded transition-colors ' +
            (open || hasActive
              ? 'bg-[var(--accent)]/15 text-[var(--accent)]'
              : 'text-[var(--muted-foreground)] hover:bg-white/5 hover:text-[var(--text)]')
          }
        >
          <Filter size={11} />
          {hasActive && (
            <span className="absolute -right-0.5 -top-0.5 size-1.5 rounded-full bg-[var(--accent)]" />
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
              <span className="font-semibold capitalize">Filter {scopeLabel}</span>
              {isSessionScope && (
                <p className="text-[10px] text-[var(--muted)]">
                  Applies locally while editing
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label={`Close ${scopeLabel} filter popover`}
              className="rounded p-0.5 text-[var(--muted)] hover:text-[var(--text)]"
            >
              <X size={13} />
            </button>
          </div>

          {isSessionScope ? (
            <div className="space-y-3">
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
                    value={current.keyword ?? ''}
                    onChange={(e) => update({ keyword: e.target.value })}
                    placeholder="Filter session titles..."
                    className="w-full rounded-md border border-[var(--border)] bg-[var(--bg)] py-1 pl-7 pr-6 text-[11px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
                  />
                  {current.keyword && (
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
                      {projects?.find((p) => p.id === scopedProjectId)?.name ?? 'selected project'}
                    </span>
                  </div>
                ) : (
                  <div className="flex flex-wrap gap-1">
                    {(projects ?? []).map((project) => {
                      const selected = current.projectIds?.includes(project.id) ?? false;
                      return (
                        <button
                          key={project.id}
                          type="button"
                          aria-pressed={selected}
                          onClick={() =>
                            update({ projectIds: toggleArrayItem(current.projectIds, project.id) })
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
                    })}
                  </div>
                )}
              </div>

              {/* Agents multi-select */}
              <div>
                <div className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-[var(--muted)]">
                  Agents
                </div>
                <div className="flex flex-wrap gap-1">
                  {(agents ?? []).map((agent) => {
                    const selected = current.agentProfileIds?.includes(agent.id) ?? false;
                    return (
                      <button
                        key={agent.id}
                        type="button"
                        aria-pressed={selected}
                        onClick={() =>
                          update({
                            agentProfileIds: toggleArrayItem(current.agentProfileIds, agent.id),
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
                    const selected = current.statuses?.includes(opt.value) ?? false;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        aria-pressed={selected}
                        onClick={() =>
                          update({ statuses: toggleArrayItem(current.statuses, opt.value) })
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

              {/* Labels dropdown (filter + add/configure) */}
              <div>
                <div className="mb-1 flex items-center justify-between">
                  <span className="text-[10px] font-semibold uppercase tracking-wide text-[var(--muted)]">
                    Labels
                  </span>
                  {(current.labelIds?.length ?? 0) > 0 && (
                    <button
                      type="button"
                      onClick={() => update({ labelIds: [] })}
                      className="text-[9px] text-[var(--muted)] hover:text-[var(--text)]"
                    >
                      Clear ({current.labelIds!.length})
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
                    {(current.labelIds?.length ?? 0) === 0 ? (
                      <span className="text-[var(--muted)]">Filter or configure labels...</span>
                    ) : (
                      <span className="flex flex-wrap items-center gap-1">
                        {(labels ?? [])
                          .filter((l) => current.labelIds?.includes(l.id))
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
                      {(labels ?? []).length === 0 ? (
                        <div className="py-1 text-[10px] text-[var(--muted)]">
                          No labels yet. Add one below.
                        </div>
                      ) : (
                        (labels ?? []).map((label) => {
                          const selected = current.labelIds?.includes(label.id) ?? false;
                          return (
                            <div
                              key={label.id}
                              className="flex items-center justify-between gap-1.5 rounded px-1 py-0.5 hover:bg-[var(--card)]"
                            >
                              <button
                                type="button"
                                aria-pressed={selected}
                                onClick={() =>
                                  update({ labelIds: toggleArrayItem(current.labelIds, label.id) })
                                }
                                className="flex min-w-0 flex-1 items-center gap-1.5 text-left text-[11px]"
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
                            </div>
                          );
                        })
                      )}
                    </div>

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
                          className={configureLabelsOpen ? 'rotate-90 transition-transform' : 'transition-transform'}
                        />
                      </button>

                      {configureLabelsOpen && (
                        <div className="mt-2 space-y-2">
                          {/* Existing labels editor */}
                          <div className="space-y-1">
                            {(labels ?? []).map((label) => (
                              <div key={label.id} className="flex items-center gap-1">
                                <button
                                  type="button"
                                  title="Cycle color"
                                  onClick={() => {
                                    const idx = LABEL_COLOR_SWATCHES.indexOf(label.color);
                                    const nextColor =
                                      LABEL_COLOR_SWATCHES[(idx + 1) % LABEL_COLOR_SWATCHES.length];
                                    onUpdateLabel?.(label.id, { color: nextColor });
                                  }}
                                  className="size-3.5 shrink-0 rounded-full border border-white/20"
                                  style={{ backgroundColor: label.color }}
                                />
                                <input
                                  value={label.name}
                                  onChange={(e) => onUpdateLabel?.(label.id, { name: e.target.value })}
                                  aria-label={`Rename label ${label.name}`}
                                  className="min-w-0 flex-1 rounded border border-[var(--border)] bg-[var(--card)] px-1.5 py-0.5 text-[10px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
                                />
                                <button
                                  type="button"
                                  onClick={() => onDeleteLabel?.(label.id)}
                                  title={`Delete label ${label.name}`}
                                  className="rounded p-0.5 text-[var(--muted)] hover:text-red-400"
                                >
                                  <Trash2 size={10} />
                                </button>
                              </div>
                            ))}
                          </div>

                          {/* Create new label */}
                          <div className="space-y-1.5 border-t border-[var(--border)]/60 pt-1.5">
                            <div className="flex items-center gap-1">
                              <input
                                value={newLabelName}
                                onChange={(e) => setNewLabelName(e.target.value)}
                                placeholder="New label name..."
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter' && newLabelName.trim()) {
                                    e.preventDefault();
                                    onCreateLabel?.(newLabelName.trim(), newLabelColor);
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
                                  onCreateLabel?.(newLabelName.trim(), newLabelColor);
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
                  </div>
                )}
              </div>

              {/* Sort order */}
              <div>
                <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-[var(--muted)]">
                  Sort order
                </label>
                <select
                  value={current.sortOrder ?? 'updated_desc'}
                  onChange={(e) => update({ sortOrder: e.target.value as SessionSortOrder })}
                  className="w-full rounded-md border border-[var(--border)] bg-[var(--bg)] px-2 py-1 text-[11px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
                >
                  {SORT_ORDER_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              {/* Inline Save as Preset form */}
              {saveOpen && (
                <form
                  className="space-y-2 rounded-md border border-[var(--border)] bg-[var(--bg)] p-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!name.trim()) return;
                    onAddPreset(name.trim(), { isDefault: setAsDefault, criteria: { ...current } });
                    setName('');
                    setSetAsDefault(false);
                    setSaveOpen(false);
                  }}
                >
                  <input
                    value={name}
                    onChange={(e) => setName(e.target.value)}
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
                      disabled={!name.trim()}
                      className="rounded bg-[var(--accent)] px-2 py-1 text-[10px] font-medium text-black disabled:opacity-40"
                    >
                      Save
                    </button>
                  </div>
                </form>
              )}

              {/* Inline Overwrite Existing Preset form */}
              {overwriteOpen && (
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
                        if (overwriteTargetId && onOverwritePreset) {
                          onOverwritePreset(overwriteTargetId, { ...current });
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

              {/* Actions */}
              <div className="space-y-1.5 border-t border-[var(--border)] pt-2">
                <div className="flex items-center gap-1.5">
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
                </div>
                {hasActive && onClearCriteria && (
                  <button
                    type="button"
                    onClick={() => onClearCriteria()}
                    className="inline-flex w-full items-center justify-center gap-1 rounded px-2 py-1 text-[10px] text-[var(--muted)] hover:bg-white/5 hover:text-[var(--text)]"
                  >
                    <RotateCcw size={10} />
                    <span>Clear local filter</span>
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              {/* Labels multi-select filter */}
              <div>
                <div className="mb-1 flex items-center justify-between">
                  <span className="text-[10px] font-semibold uppercase tracking-wide text-[var(--muted)]">
                    Labels
                  </span>
                  {(current.labelIds?.length ?? 0) > 0 && onChangeCriteria && (
                    <button
                      type="button"
                      onClick={() => update({ labelIds: [] })}
                      className="text-[9px] text-[var(--muted)] hover:text-[var(--text)]"
                    >
                      Clear ({current.labelIds!.length})
                    </button>
                  )}
                </div>
                <div className="flex flex-wrap gap-1">
                  {(labels ?? []).map((label) => {
                    const selected = current.labelIds?.includes(label.id) ?? false;
                    return (
                      <button
                        key={label.id}
                        type="button"
                        aria-pressed={selected}
                        onClick={() =>
                          update({ labelIds: toggleArrayItem(current.labelIds, label.id) })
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
                          style={{ backgroundColor: label.color }}
                        />
                        <span>{label.name}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <form
                className="space-y-2 border-t border-[var(--border)] pt-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!name.trim()) return;
                  onAddPreset(name.trim());
                  setName('');
                  setOpen(false);
                }}
              >
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={`e.g. My ${scopeLabel}`}
                  className="w-full rounded border border-[var(--border)] bg-[var(--bg)] px-2 py-1 text-xs text-[var(--text)] outline-none focus:border-[var(--accent)]"
                />
                <button
                  type="submit"
                  disabled={!name.trim()}
                  className="w-full rounded bg-[var(--accent)] px-2 py-1 text-[11px] font-medium text-black disabled:opacity-40"
                >
                  Save preset badge
                </button>
              </form>
            </div>
          )}
        </PopoverContent>
      </PopoverPortal>
    </Popover>
  );
}

function SectionCollapseCaret({
  collapsed,
  label,
  onClick,
}: {
  collapsed: boolean;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-expanded={!collapsed}
      aria-label={collapsed ? `Expand ${label}` : `Collapse ${label}`}
      className={
        'inline-flex size-4 shrink-0 items-center justify-center rounded-full! border border-[var(--border)] bg-[var(--card)] text-[var(--muted)] transition-opacity duration-150 hover:text-[var(--text)] ' +
        (collapsed ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 focus-visible:opacity-100')
      }
    >
      <ChevronDown
        size={10}
        className={'transition-transform duration-150 ' + (collapsed ? '-rotate-90' : 'rotate-0')}
      />
    </button>
  );
}

function SessionsListTab({
  mode,
  sessions,
  projects,
  agents,
  onArchive,
  onRestore,
  onDelete,
  onClose,
}: {
  mode: 'all' | 'archived';
  sessions: Session[];
  projects: Project[];
  agents: Agent[];
  onArchive: (id: string) => void;
  onRestore: (id: string) => void;
  onDelete: (id: string) => void;
  onClose: () => void;
}) {
  const [keyword, setKeyword] = useState('');
  const [projectId, setProjectId] = useState<string>('all');
  const [agentId, setAgentId] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [sortOrder, setSortOrder] = useState<SessionSortOrder>('updated_desc');

  const isArchivedView = mode === 'archived';

  const baseList = useMemo(
    () =>
      isArchivedView
        ? sessions.filter((s) => s.archived || s.status === 'archived')
        : sessions,
    [sessions, isArchivedView],
  );

  const filtered = useMemo(() => {
    let list = [...baseList];
    if (projectId !== 'all') {
      list = list.filter((s) => s.projectId === projectId);
    }
    if (agentId !== 'all') {
      list = list.filter((s) => s.agentProfileId === agentId);
    }
    if (!isArchivedView && statusFilter !== 'all') {
      list = list.filter((s) => s.status === statusFilter);
    }
    const kw = keyword.trim().toLowerCase();
    if (kw) {
      list = list.filter((s) => (s.title ?? '').toLowerCase().includes(kw));
    }
    list.sort((a, b) => {
      if (sortOrder === 'title_asc') return (a.title ?? '').localeCompare(b.title ?? '');
      if (sortOrder === 'created_desc') return (b.createdAt ?? '').localeCompare(a.createdAt ?? '');
      if (sortOrder === 'created_asc') return (a.createdAt ?? '').localeCompare(b.createdAt ?? '');
      return (b.updatedAt ?? '').localeCompare(a.updatedAt ?? '');
    });
    return list;
  }, [baseList, isArchivedView, projectId, agentId, statusFilter, keyword, sortOrder]);

  return (
    <div className="flex h-full w-[420px] flex-col border-l border-[var(--border)] bg-[var(--bg)] text-[var(--text)]">
      <div className="flex items-center justify-between border-b border-[var(--border)] px-4 py-3">
        <div className="flex items-center gap-2">
          {isArchivedView ? (
            <Archive size={15} className="text-[var(--muted)]" />
          ) : (
            <FolderOpen size={15} className="text-[var(--muted)]" />
          )}
          <h3 className="text-sm font-semibold">
            {isArchivedView ? 'Archived sessions' : 'All sessions'}
          </h3>
          <span className="rounded-full border border-[var(--border)] bg-[var(--card)] px-1.5 py-0.5 text-[10px] text-[var(--muted)]">
            {baseList.length}
          </span>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label={`Close ${isArchivedView ? 'archived' : 'all'} sessions tab`}
          className="rounded p-1 text-[var(--muted)] hover:bg-[var(--card)] hover:text-[var(--text)]"
        >
          <X size={14} />
        </button>
      </div>

      {/* Filter & sort toolbar */}
      <div className="space-y-2 border-b border-[var(--border)] bg-[var(--card)]/40 p-3 text-[11px]">
        <div className="relative">
          <Search
            size={12}
            className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--muted)]"
          />
          <input
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            placeholder={isArchivedView ? 'Search archived sessions...' : 'Search all sessions...'}
            className="w-full rounded-md border border-[var(--border)] bg-[var(--bg)] py-1.5 pl-7 pr-6 text-[11px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
          />
          {keyword && (
            <button
              type="button"
              onClick={() => setKeyword('')}
              aria-label="Clear search"
              className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--muted)] hover:text-[var(--text)]"
            >
              <X size={11} />
            </button>
          )}
        </div>
        <div className={isArchivedView ? 'grid grid-cols-3 gap-1.5' : 'grid grid-cols-4 gap-1.5'}>
          <select
            value={projectId}
            onChange={(e) => setProjectId(e.target.value)}
            aria-label="Filter sessions by project"
            className="rounded-md border border-[var(--border)] bg-[var(--bg)] px-1.5 py-1 text-[10px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
          >
            <option value="all">All projects</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <select
            value={agentId}
            onChange={(e) => setAgentId(e.target.value)}
            aria-label="Filter sessions by agent"
            className="rounded-md border border-[var(--border)] bg-[var(--bg)] px-1.5 py-1 text-[10px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
          >
            <option value="all">All agents</option>
            {agents.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
          {!isArchivedView && (
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              aria-label="Filter sessions by status"
              className="rounded-md border border-[var(--border)] bg-[var(--bg)] px-1.5 py-1 text-[10px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
            >
              <option value="all">All statuses</option>
              {SESSION_STATUS_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          )}
          <select
            value={sortOrder}
            onChange={(e) => setSortOrder(e.target.value as SessionSortOrder)}
            aria-label="Sort sessions"
            className="rounded-md border border-[var(--border)] bg-[var(--bg)] px-1.5 py-1 text-[10px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
          >
            {SORT_ORDER_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Sessions list */}
      <div className="flex-1 space-y-1.5 overflow-y-auto p-3">
        {filtered.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-1.5 text-center text-xs text-[var(--muted)]">
            {isArchivedView ? (
              <Archive size={20} className="opacity-40" />
            ) : (
              <FolderOpen size={20} className="opacity-40" />
            )}
            <p>{isArchivedView ? 'No archived sessions match' : 'No sessions match'}</p>
          </div>
        ) : (
          filtered.map((s) => {
            const proj = projects.find((p) => p.id === s.projectId);
            const agent = agents.find((a) => a.id === s.agentProfileId);
            const isArchived = Boolean(s.archived || s.status === 'archived');
            return (
              <div
                key={s.id}
                className="group flex items-start justify-between gap-2 rounded-lg border border-[var(--border)] bg-[var(--card)]/70 p-2.5 transition-colors hover:border-[var(--accent)]/40"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="truncate text-xs font-medium text-[var(--text)]">{s.title}</span>
                    {!isArchivedView && s.status && (
                      <span className="shrink-0 rounded border border-[var(--border)] bg-[var(--bg)] px-1 py-0.2 text-[9px] capitalize text-[var(--muted)]">
                        {s.status.replace('_', ' ')}
                      </span>
                    )}
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10px] text-[var(--muted)]">
                    {proj && (
                      <span className="inline-flex items-center gap-1">
                        <span
                          className="size-1.5 rounded-full"
                          style={{ backgroundColor: proj.color || 'var(--accent)' }}
                        />
                        {proj.name}
                      </span>
                    )}
                    {agent && <span>· {agent.name}</span>}
                    <span>· {s.harness}</span>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  {isArchived ? (
                    <button
                      type="button"
                      onClick={() => onRestore(s.id)}
                      title="Unarchive session"
                      aria-label={`Unarchive ${s.title}`}
                      className="inline-flex size-6 items-center justify-center rounded border border-[var(--border)] bg-[var(--bg)] text-[var(--muted)] hover:border-[var(--accent)]/60 hover:text-[var(--text)]"
                    >
                      <ArchiveRestore size={12} />
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onArchive(s.id)}
                      title="Archive session"
                      aria-label={`Archive ${s.title}`}
                      className="inline-flex size-6 items-center justify-center rounded border border-[var(--border)] bg-[var(--bg)] text-[var(--muted)] hover:border-[var(--accent)]/60 hover:text-[var(--text)]"
                    >
                      <Archive size={12} />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onDelete(s.id)}
                    title="Delete session"
                    aria-label={`Delete ${s.title}`}
                    className="inline-flex size-6 items-center justify-center rounded border border-[var(--border)] bg-[var(--bg)] text-[var(--muted)] hover:border-red-500/40 hover:text-red-400"
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}

function AfterSidebarProposal({
  simulateEmptyPresets,
  showCreateButtons,
  sessions,
  sidePanelTab,
  onToggleAllSessionsTab,
  onToggleArchiveTab,
  onArchiveSession,
}: {
  simulateEmptyPresets: boolean;
  showCreateButtons: boolean;
  sessions: Session[];
  sidePanelTab: 'none' | 'all-sessions' | 'archived-sessions';
  onToggleAllSessionsTab: () => void;
  onToggleArchiveTab: () => void;
  onArchiveSession: (id: string) => void;
}) {
  const [scopedProjectId, setScopedProjectId] = useState<string | null>('proj-erneste');
  const [activeSessionId, setActiveSessionId] = useState<string>('sess-1');
  const [presets, setPresets] = useState<ScopedPreset[]>(INITIAL_PRESETS);
  const [activePresetByScope, setActivePresetByScope] = useState<Record<FilterScope, string | null>>({
    bots: null,
    agents: null,
    sessions: null,
  });
  const [sessionCriteria, setSessionCriteria] = useState<LocalFilterCriteria>({
    sortOrder: 'updated_desc',
  });
  const [projectFilterLabelIds, setProjectFilterLabelIds] = useState<string[]>([]);
  const [botFilterLabelIds, setBotFilterLabelIds] = useState<string[]>([]);
  const [agentFilterLabelIds, setAgentFilterLabelIds] = useState<string[]>([]);
  const [labels, setLabels] = useState<SessionLabel[]>(INITIAL_LABELS);
  const [sessionLabelMap, setSessionLabelMap] = useState<Record<string, string[]>>(
    INITIAL_SESSION_LABELS,
  );
  const [projectLabelMap, setProjectLabelMap] = useState<Record<string, string[]>>(
    INITIAL_PROJECT_LABELS,
  );
  const [botLabelMap, setBotLabelMap] = useState<Record<string, string[]>>(INITIAL_BOT_LABELS);
  const [agentLabelMap, setAgentLabelMap] = useState<Record<string, string[]>>(
    INITIAL_AGENT_LABELS,
  );
  const [collapsedSections, setCollapsedSections] = useState<Record<'projects' | FilterScope, boolean>>({
    projects: false,
    bots: false,
    agents: false,
    sessions: false,
  });

  function toggleSection(section: 'projects' | FilterScope) {
    setCollapsedSections((prev) => ({ ...prev, [section]: !prev[section] }));
  }

  const effectivePresets = simulateEmptyPresets ? [] : presets;
  const botPresets = effectivePresets.filter((p) => p.scope === 'bots');
  const agentPresets = effectivePresets.filter((p) => p.scope === 'agents');
  const sessionPresets = effectivePresets.filter((p) => p.scope === 'sessions');

  const filteredProjects = useMemo(() => {
    if (projectFilterLabelIds.length === 0) return MOCK_PROJECTS;
    return MOCK_PROJECTS.filter((p) => {
      const assigned = projectLabelMap[p.id] ?? [];
      return projectFilterLabelIds.some((id) => assigned.includes(id));
    });
  }, [projectFilterLabelIds, projectLabelMap]);

  const filteredBots = useMemo(() => {
    let list = MOCK_BOTS;
    if (scopedProjectId) list = list.filter((b) => b.projectId === scopedProjectId);
    if (botFilterLabelIds.length > 0) {
      list = list.filter((b) => {
        const assigned = botLabelMap[b.id] ?? [];
        return botFilterLabelIds.some((id) => assigned.includes(id));
      });
    }
    const active = botPresets.find((p) => p.id === activePresetByScope.bots);
    if (active?.tag === 'triage') list = list.filter((b) => b.name.toLowerCase().includes('triage'));
    return list;
  }, [scopedProjectId, botFilterLabelIds, botLabelMap, botPresets, activePresetByScope.bots]);

  const filteredAgents = useMemo<ResolvedProjectAgent[]>(() => {
    const overrides = scopedProjectId ? PROJECT_AGENT_OVERRIDES[scopedProjectId] ?? {} : {};
    let list: ResolvedProjectAgent[] = MOCK_AGENTS.filter((a) => a.pinned)
      .map((a) => ({
        ...a,
        isOverridden: Boolean(overrides[a.id]?.isOverridden),
        overriddenFields: overrides[a.id]?.isOverridden ? ['instructions'] : [],
        removed: Boolean(overrides[a.id]?.removed),
      }))
      .filter((a) => !a.removed);

    if (agentFilterLabelIds.length > 0) {
      list = list.filter((a) => {
        const assigned = agentLabelMap[a.id] ?? [];
        return agentFilterLabelIds.some((id) => assigned.includes(id));
      });
    }
    const active = agentPresets.find((p) => p.id === activePresetByScope.agents);
    if (active?.tag === 'overridden') list = list.filter((a) => a.isOverridden);
    if (active?.tag === 'claude-code') list = list.filter((a) => a.defaultHarness === 'claude-code');
    return list;
  }, [scopedProjectId, agentFilterLabelIds, agentLabelMap, agentPresets, activePresetByScope.agents]);

  const archivedCount = useMemo(
    () => sessions.filter((s) => s.archived || s.status === 'archived').length,
    [sessions],
  );

  const filteredSessions = useMemo(() => {
    let list = [...sessions];
    const explicitlyIncludesArchived = sessionCriteria.statuses?.includes('archived') ?? false;
    if (!explicitlyIncludesArchived) {
      list = list.filter((s) => !s.archived && s.status !== 'archived');
    }

    if (scopedProjectId) {
      list = list.filter((s) => s.projectId === scopedProjectId);
    } else if (sessionCriteria.projectIds && sessionCriteria.projectIds.length > 0) {
      list = list.filter((s) => s.projectId && sessionCriteria.projectIds!.includes(s.projectId));
    }

    if (sessionCriteria.agentProfileIds && sessionCriteria.agentProfileIds.length > 0) {
      list = list.filter((s) => sessionCriteria.agentProfileIds!.includes(s.agentProfileId));
    }

    if (sessionCriteria.statuses && sessionCriteria.statuses.length > 0) {
      list = list.filter((s) => sessionCriteria.statuses!.includes(s.status as 'active' | 'idle' | 'waiting_approval' | 'archived'));
    }

    if (sessionCriteria.labelIds && sessionCriteria.labelIds.length > 0) {
      list = list.filter((s) => {
        const assigned = sessionLabelMap[s.id] ?? [];
        return sessionCriteria.labelIds!.some((id) => assigned.includes(id));
      });
    }

    const kw = sessionCriteria.keyword?.trim().toLowerCase();
    if (kw) {
      list = list.filter((s) => (s.title ?? '').toLowerCase().includes(kw));
    }

    const sortOrder = sessionCriteria.sortOrder ?? 'updated_desc';
    list.sort((a, b) => {
      if (sortOrder === 'title_asc') return (a.title ?? '').localeCompare(b.title ?? '');
      if (sortOrder === 'created_desc') return (b.createdAt ?? '').localeCompare(a.createdAt ?? '');
      if (sortOrder === 'created_asc') return (a.createdAt ?? '').localeCompare(b.createdAt ?? '');
      return (b.updatedAt ?? '').localeCompare(a.updatedAt ?? '');
    });

    return list;
  }, [sessions, scopedProjectId, sessionCriteria, sessionLabelMap]);

  function handleCreateLabel(name: string, color: string) {
    const id = `lbl-${Date.now()}`;
    setLabels((prev) => [...prev, { id, name, color }]);
  }

  function handleUpdateLabel(id: string, patch: Partial<Pick<SessionLabel, 'name' | 'color'>>) {
    setLabels((prev) => prev.map((l) => (l.id === id ? { ...l, ...patch } : l)));
  }

  function handleDeleteLabel(id: string) {
    const strip = (prev: Record<string, string[]>) => {
      const next: Record<string, string[]> = {};
      for (const [key, list] of Object.entries(prev)) {
        next[key] = list.filter((lid) => lid !== id);
      }
      return next;
    };
    setLabels((prev) => prev.filter((l) => l.id !== id));
    setSessionLabelMap(strip);
    setProjectLabelMap(strip);
    setBotLabelMap(strip);
    setAgentLabelMap(strip);
    setSessionCriteria((prev) => ({
      ...prev,
      labelIds: (prev.labelIds ?? []).filter((lid) => lid !== id),
    }));
    setProjectFilterLabelIds((prev) => prev.filter((lid) => lid !== id));
    setBotFilterLabelIds((prev) => prev.filter((lid) => lid !== id));
    setAgentFilterLabelIds((prev) => prev.filter((lid) => lid !== id));
  }

  function handleToggleEntityLabel(
    setter: React.Dispatch<React.SetStateAction<Record<string, string[]>>>,
    entityId: string,
    labelId: string,
  ) {
    setter((prev) => ({
      ...prev,
      [entityId]: toggleArrayItem(prev[entityId], labelId),
    }));
  }

  function handleToggleSessionLabel(sessionId: string, labelId: string) {
    handleToggleEntityLabel(setSessionLabelMap, sessionId, labelId);
  }

  function togglePreset(scope: FilterScope, id: string) {
    setActivePresetByScope((prev) => {
      const nextId = prev[scope] === id ? null : id;
      if (scope === 'sessions') {
        if (!nextId) {
          setSessionCriteria({ sortOrder: 'updated_desc' });
        } else {
          const preset = presets.find((p) => p.id === nextId);
          setSessionCriteria({ sortOrder: 'updated_desc', ...(preset?.criteria ?? {}) });
        }
      }
      return { ...prev, [scope]: nextId };
    });
  }

  function addPreset(
    scope: FilterScope,
    name: string,
    options?: { isDefault?: boolean; criteria?: LocalFilterCriteria },
  ) {
    const id = `custom-${scope}-${Date.now()}`;
    setPresets((prev) => [
      ...prev.map((p) =>
        options?.isDefault && p.scope === scope ? { ...p, isDefault: false } : p,
      ),
      {
        id,
        scope,
        name,
        tag: 'custom',
        isDefault: Boolean(options?.isDefault),
        criteria: options?.criteria,
      },
    ]);
    if (scope === 'sessions') {
      setActivePresetByScope((prev) => ({ ...prev, sessions: id }));
    }
  }

  function overwritePreset(presetId: string, nextCriteria: LocalFilterCriteria) {
    setPresets((prev) =>
      prev.map((p) => (p.id === presetId ? { ...p, criteria: { ...nextCriteria } } : p)),
    );
    setActivePresetByScope((prev) => ({ ...prev, sessions: presetId }));
  }

  function deletePreset(id: string) {
    setPresets((prev) => prev.filter((p) => p.id !== id));
    setActivePresetByScope((prev) => ({
      bots: prev.bots === id ? null : prev.bots,
      agents: prev.agents === id ? null : prev.agents,
      sessions: prev.sessions === id ? null : prev.sessions,
    }));
  }

  return (
    <aside
      aria-label="Proposed workspace sidebar"
      className="min-[651px]:w-64! overflow-hidden transition-[width] duration-150 [&_button]:rounded-md [&_button]:focus-visible:ring-2 [&_button]:focus-visible:ring-[var(--accent)]"
    >
      <div className="brand h-[52px]! justify-between">
        <div className="flex cursor-pointer items-center gap-2.5 overflow-hidden">
          <HatIcon />
          <span className="truncate">Erneste</span>
        </div>
        <button
          type="button"
          aria-label="Collapse sidebar"
          className="flex size-7 shrink-0 items-center justify-center rounded-md text-[var(--muted-foreground)] hover:bg-white/5 hover:text-[var(--text)]"
        >
          <PanelLeftClose size={16} />
        </button>
      </div>

      <div className="sidecontent pt-0! pb-2!">
        {/* Projects moved to top */}
        <div className="label group mx-0! mt-0! flex items-center justify-between px-1.5! py-1!" title="Pinned projects">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              title="View all projects"
              className="cursor-pointer text-left tracking-inherit transition-colors hover:text-[var(--text)]"
            >
              Projects
            </button>
            <SectionCollapseCaret
              collapsed={collapsedSections.projects}
              label="Projects"
              onClick={() => toggleSection('projects')}
            />
          </div>
          <div className="flex items-center gap-0.5">
            <QuickFilterPopover
              scopeLabel="projects"
              hasActive={projectFilterLabelIds.length > 0}
              presets={[]}
              criteria={{ labelIds: projectFilterLabelIds }}
              labels={labels}
              onChangeCriteria={(next) => setProjectFilterLabelIds(next.labelIds ?? [])}
              onAddPreset={() => {}}
            />
            {showCreateButtons && (
              <button
                type="button"
                aria-label="New project"
                title="New project"
                className="rounded p-0.5 text-[var(--muted)] hover:bg-[var(--card)] hover:text-[var(--text)]"
              >
                <Plus size={13} />
              </button>
            )}
          </div>
        </div>
        {!collapsedSections.projects &&
          (filteredProjects.length === 0 ? (
            <div className="px-2 py-1.5 text-[11px] text-[var(--muted)] opacity-70">
              No projects match label
            </div>
          ) : (
            filteredProjects.map((p) => {
              const isSelected = scopedProjectId === p.id;
              return (
                <div
                  key={p.id}
                  className={'sessionrow group' + (isSelected ? ' sessionrow-selected' : '')}
                >
                  <button
                    type="button"
                    className={'sideitem ' + (isSelected ? 'active ' : '')}
                    aria-current={isSelected ? 'page' : undefined}
                    onClick={() => setScopedProjectId(isSelected ? null : p.id)}
                  >
                    <span className="inline-flex w-6 shrink-0 items-center justify-center">
                      <span
                        className="size-2.5 rounded-full"
                        style={{ backgroundColor: p.color || 'var(--accent)' }}
                      />
                    </span>
                    <span className="truncate">{p.name}</span>
                  </button>
                  <div className="flex shrink-0 items-center justify-end gap-0.5 pr-1.5">
                    <LabelPickerPopover
                      entityTitle="Project"
                      itemName={p.name}
                      labels={labels}
                      assignedIds={projectLabelMap[p.id]}
                      onToggle={(labelId) => handleToggleEntityLabel(setProjectLabelMap, p.id, labelId)}
                    />
                    {isSelected && (
                      <button
                        type="button"
                        onClick={() => setScopedProjectId(null)}
                        title="Clear project scope"
                        aria-label={`Clear project scope (${p.name})`}
                        className="inline-flex size-6 items-center justify-center rounded text-[var(--muted)] hover:bg-[var(--card)] hover:text-[var(--text)]"
                      >
                        <X size={12} />
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          ))}
        {/* Bots */}
        <div className="label group mx-0! mt-2! flex items-center justify-between px-1.5! py-1!" title="Persistent Assistants">
          <div className="flex items-center gap-1.5">
            <span>Bots</span>
            <SectionCollapseCaret
              collapsed={collapsedSections.bots}
              label="Bots"
              onClick={() => toggleSection('bots')}
            />
          </div>
          <div className="flex items-center gap-0.5">
            <QuickFilterPopover
              scopeLabel="bots"
              hasActive={Boolean(activePresetByScope.bots) || botFilterLabelIds.length > 0}
              presets={botPresets}
              criteria={{ labelIds: botFilterLabelIds }}
              labels={labels}
              onChangeCriteria={(next) => setBotFilterLabelIds(next.labelIds ?? [])}
              onAddPreset={(n) => addPreset('bots', n)}
            />
            {showCreateButtons && (
              <button
                type="button"
                aria-label="New bot"
                className="rounded p-0.5 text-[var(--muted)] hover:bg-[var(--card)] hover:text-[var(--text)]"
              >
                <Plus size={13} />
              </button>
            )}
          </div>
        </div>
        {!collapsedSections.bots && (
          <>
            <SectionFilterBadgeRow
              presets={botPresets}
              activePresetId={activePresetByScope.bots}
              onSelect={(id) => togglePreset('bots', id)}
              onClear={() => setActivePresetByScope((p) => ({ ...p, bots: null }))}
              onDelete={deletePreset}
            />
            {filteredBots.length === 0 ? (
              <div className="px-2 py-2 text-center text-[11px] text-[var(--muted)] opacity-70">
                No bots match filter
              </div>
            ) : (
              filteredBots.map((b) => (
                <div key={b.id} className="sessionrow group">
                  <button type="button" className="sideitem">
                    <span className="inline-flex w-6 shrink-0 items-center justify-center">
                      <BotIcon size={16} style={{ color: b.hatColor || 'var(--accent)' }} />
                    </span>
                    <span className="truncate text-left">{b.name}</span>
                  </button>
                  <div className="flex shrink-0 items-center justify-end pr-1.5">
                    <LabelPickerPopover
                      entityTitle="Bot"
                      itemName={b.name}
                      labels={labels}
                      assignedIds={botLabelMap[b.id]}
                      onToggle={(labelId) => handleToggleEntityLabel(setBotLabelMap, b.id, labelId)}
                    />
                  </div>
                </div>
              ))
            )}
          </>
        )}

        {/* Agents */}
        <div className="label group mx-0! mt-2! flex items-center justify-between px-1.5! py-1!" title="Pinned agents">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              title="View all agents"
              className="cursor-pointer text-left tracking-inherit transition-colors hover:text-[var(--text)]"
            >
              Agents
            </button>
            <SectionCollapseCaret
              collapsed={collapsedSections.agents}
              label="Agents"
              onClick={() => toggleSection('agents')}
            />
          </div>
          <div className="flex items-center gap-0.5">
            <QuickFilterPopover
              scopeLabel="agents"
              hasActive={Boolean(activePresetByScope.agents) || agentFilterLabelIds.length > 0}
              presets={agentPresets}
              criteria={{ labelIds: agentFilterLabelIds }}
              labels={labels}
              onChangeCriteria={(next) => setAgentFilterLabelIds(next.labelIds ?? [])}
              onAddPreset={(n) => addPreset('agents', n)}
            />
            {showCreateButtons && (
              <button
                type="button"
                aria-label="New agent"
                className="rounded p-0.5 text-[var(--muted)] hover:bg-[var(--card)] hover:text-[var(--text)]"
              >
                <Plus size={13} />
              </button>
            )}
          </div>
        </div>
        {!collapsedSections.agents && (
          <>
            <SectionFilterBadgeRow
              presets={agentPresets}
              activePresetId={activePresetByScope.agents}
              onSelect={(id) => togglePreset('agents', id)}
              onClear={() => setActivePresetByScope((p) => ({ ...p, agents: null }))}
              onDelete={deletePreset}
            />
            {filteredAgents.length === 0 ? (
              <div className="px-2 py-2 text-center text-[11px] text-[var(--muted)] opacity-70">
                No agents match filter
              </div>
            ) : (
              filteredAgents.map((a) => (
                <div className="sessionrow group" key={a.id}>
                  <button type="button" className="sideitem">
                    <span className="inline-flex w-6 shrink-0 items-center justify-center">
                      <HatIcon color={a.hatColor} glyph={a.hatGlyph} size={23} />
                    </span>
                    <span className="truncate">{a.name}</span>
                  </button>
                  <div className="relative flex shrink-0 items-center justify-end gap-0.5 pr-1.5">
                    <LabelPickerPopover
                      entityTitle="Agent"
                      itemName={a.name}
                      labels={labels}
                      assignedIds={agentLabelMap[a.id]}
                      onToggle={(labelId) => handleToggleEntityLabel(setAgentLabelMap, a.id, labelId)}
                    />
                    <button
                      type="button"
                      className="session-menu-trigger h-6! w-6! flex-none!"
                      aria-label={`Actions for ${a.name}`}
                    >
                      <MoreHorizontal size={14} />
                    </button>
                  </div>
                </div>
              ))
            )}
          </>
        )}
        {/* Recent sessions */}
        <div>
          <div className="label group mx-0! mt-2! flex items-center justify-between px-1.5! py-1!">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={onToggleAllSessionsTab}
                title="View all sessions"
                aria-pressed={sidePanelTab === 'all-sessions'}
                className={
                  'cursor-pointer text-left tracking-inherit transition-colors hover:text-[var(--text)] ' +
                  (sidePanelTab === 'all-sessions' ? 'text-[var(--text)]' : '')
                }
              >
                Recent sessions
              </button>
              <SectionCollapseCaret
                collapsed={collapsedSections.sessions}
                label="Recent sessions"
                onClick={() => toggleSection('sessions')}
              />
            </div>
            <div className="flex items-center gap-0.5">
              <button
                type="button"
                onClick={onToggleArchiveTab}
                aria-pressed={sidePanelTab === 'archived-sessions'}
                title={`Archived sessions (${archivedCount})`}
                className={
                  'relative inline-flex size-6 items-center justify-center rounded transition-colors ' +
                  (sidePanelTab === 'archived-sessions'
                    ? 'bg-[var(--accent)]/15 text-[var(--accent)]'
                    : 'text-[var(--muted-foreground)] hover:bg-white/5 hover:text-[var(--text)]')
                }
              >
                <Archive size={11} />
                {archivedCount > 0 && (
                  <span className="sr-only"> ({archivedCount})</span>
                )}
              </button>
              <QuickFilterPopover
                scopeLabel="sessions"
                hasActive={Boolean(activePresetByScope.sessions) || hasLocalCriteria(sessionCriteria)}
                presets={sessionPresets}
                criteria={sessionCriteria}
                projects={MOCK_PROJECTS}
                agents={MOCK_AGENTS}
                labels={labels}
                scopedProjectId={scopedProjectId}
                onChangeCriteria={(next) => {
                  setSessionCriteria(next);
                  setActivePresetByScope((prev) => ({ ...prev, sessions: null }));
                }}
                onClearCriteria={() => {
                  setSessionCriteria({ sortOrder: 'updated_desc' });
                  setActivePresetByScope((prev) => ({ ...prev, sessions: null }));
                }}
                onAddPreset={(n, opts) => addPreset('sessions', n, opts)}
                onOverwritePreset={overwritePreset}
                onCreateLabel={handleCreateLabel}
                onUpdateLabel={handleUpdateLabel}
                onDeleteLabel={handleDeleteLabel}
              />
            </div>
          </div>
          {!collapsedSections.sessions && (
            <>
              <SectionFilterBadgeRow
                presets={sessionPresets}
                activePresetId={activePresetByScope.sessions}
                onSelect={(id) => togglePreset('sessions', id)}
                onClear={() => {
                  setActivePresetByScope((p) => ({ ...p, sessions: null }));
                  setSessionCriteria({ sortOrder: 'updated_desc' });
                }}
                onDelete={deletePreset}
              />
              {filteredSessions.length === 0 ? (
                <div className="px-2 py-2 text-xs text-[var(--muted-foreground)]">
                  No sessions match filter
                </div>
              ) : (
                filteredSessions.map((s) => (
                    <div
                      className={'sessionrow group' + (activeSessionId === s.id ? ' sessionrow-selected' : '')}
                      key={s.id}
                    >
                      <button
                        type="button"
                        className={'session min-w-0 flex-1 overflow-hidden ' + (activeSessionId === s.id ? 'chosen' : '')}
                        onClick={() => setActiveSessionId(s.id)}
                      >
                        <span className="truncate">{s.title}</span>
                        {s.archived && (
                          <span className="ml-1.5 shrink-0 rounded border border-[var(--border)] px-1 py-0.2 text-[9px] text-[var(--muted-foreground)]">
                            Archived
                          </span>
                        )}
                      </button>
                      <div className="relative flex shrink-0 items-center justify-end gap-0.5 pr-1.5">
                        <Popover>
                          <PopoverTrigger asChild>
                            <button
                              type="button"
                              title="Assign labels"
                              aria-label={`Assign labels to ${s.title}`}
                              className="hidden h-5 w-5 items-center justify-center rounded text-[var(--muted)] hover:bg-[var(--card)] hover:text-[var(--text)] group-hover:inline-flex"
                            >
                              <Tag size={10} />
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
                                Session labels
                              </div>
                              <div className="space-y-1">
                                {labels.map((label) => {
                                  const selected = (sessionLabelMap[s.id] ?? []).includes(label.id);
                                  return (
                                    <button
                                      key={label.id}
                                      type="button"
                                      aria-pressed={selected}
                                      onClick={() => handleToggleSessionLabel(s.id, label.id)}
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
                            </PopoverContent>
                          </PopoverPortal>
                        </Popover>
                        {!s.archived && s.status !== 'archived' && (
                          <button
                            type="button"
                            onClick={() => onArchiveSession(s.id)}
                            title="Archive session"
                            aria-label={`Archive ${s.title}`}
                            className="hidden size-6 items-center justify-center rounded text-[var(--muted)] hover:bg-[var(--card)] hover:text-[var(--text)] group-hover:inline-flex"
                          >
                            <Archive size={11} />
                          </button>
                        )}
                        <span className="inline-flex size-6 shrink-0 items-center justify-center group-hover:hidden">
                          <Marker compact status={MOCK_SESSION_STATUSES[s.id] ?? 'idle'} />
                        </span>
                      </div>
                    </div>
                ))
              )}
              <button type="button" className="sideitem muted">
                <span className="inline-flex w-6 shrink-0 items-center justify-center">
                  <ChevronDown size={15} />
                </span>
                <span>More sessions</span>
              </button>
            </>
          )}
        </div>
      </div>

      <div className="sidebottom flex items-center justify-between px-2.5! py-2!">
        <div className="flex items-center gap-1">
          <button
            type="button"
            aria-label="Open settings"
            className="inline-flex h-8 w-8 items-center justify-center rounded-md text-[var(--muted)] hover:bg-[var(--card)] hover:text-[var(--text)]"
          >
            <Settings size={15} />
          </button>
          <button
            type="button"
            aria-label="Scheduled Tasks"
            className="inline-flex h-8 w-8 items-center justify-center rounded-md text-[var(--muted)] hover:bg-[var(--card)] hover:text-[var(--text)]"
          >
            <CalendarClock size={15} />
          </button>
          <button
            type="button"
            aria-label="Library"
            className="inline-flex h-8 w-8 items-center justify-center rounded-md text-[var(--muted)] hover:bg-[var(--card)] hover:text-[var(--text)]"
          >
            <FolderOpen size={15} />
          </button>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            aria-label="Search"
            className="inline-flex h-8 w-8 items-center justify-center rounded-md text-[var(--muted)] hover:bg-[var(--card)] hover:text-[var(--text)]"
          >
            <Search size={15} />
          </button>
          <button
            type="button"
            aria-label="Notifications"
            className="relative inline-flex h-8 w-8 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--card)] text-[var(--text)]"
          >
            <Bell size={14} />
          </button>
        </div>
      </div>
    </aside>
  );
}

export function SidebarRevampProposalPage() {
  const [simulateEmptyPresets, setSimulateEmptyPresets] = useState(false);
  const [showCreateButtons, setShowCreateButtons] = useState(false);
  const [sessions, setSessions] = useState<Session[]>(MOCK_SESSIONS);
  const [sidePanelTab, setSidePanelTab] = useState<'none' | 'all-sessions' | 'archived-sessions'>(
    'none',
  );

  function handleArchiveSession(id: string) {
    setSessions((prev) =>
      prev.map((s) => (s.id === id ? { ...s, archived: true, status: 'archived' } : s)),
    );
  }

  function handleRestoreSession(id: string) {
    setSessions((prev) =>
      prev.map((s) => (s.id === id ? { ...s, archived: false, status: 'idle' } : s)),
    );
  }

  function handleDeleteSession(id: string) {
    setSessions((prev) => prev.filter((s) => s.id !== id));
  }

  return (
    <div className="space-y-8">
      <header className="h-auto flex-col items-start gap-2 border-b border-[var(--border)] px-0 pb-6">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-xl font-semibold tracking-tight text-[var(--text)]">
            Sidebar Revamp — Top-Level Projects &amp; Preset Badges
          </h1>
          <span className="rounded border border-[var(--border)] bg-[var(--card)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--muted)]">
            Sidebar · SessionFiltersBar · Before / After
          </span>
        </div>
        <p className="max-w-2xl text-xs text-[var(--muted)]">
          Keeps the existing sidebar styling intact: moves <strong>Projects</strong> to the top with persistent
          project scoping across <strong>Bots</strong>, <strong>Agents</strong>, and <strong>Recent sessions</strong>,
          and keeps filter preset badge rows <strong>always visible</strong> below each section sub-headline
          (the filter icon only opens and closes the filter popover).
        </p>

        <div className="mt-2 flex flex-wrap items-center gap-3">
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-md border border-[var(--border)] bg-[var(--card)] px-2.5 py-1.5 text-xs text-[var(--text)]">
            <input
              type="checkbox"
              checked={simulateEmptyPresets}
              onChange={(e) => setSimulateEmptyPresets(e.target.checked)}
              className="accent-[var(--accent)]"
            />
            <span>Simulate 0 user presets (All badge remains visible)</span>
          </label>
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-md border border-[var(--border)] bg-[var(--card)] px-2.5 py-1.5 text-xs text-[var(--text)]">
            <input
              type="checkbox"
              checked={showCreateButtons}
              onChange={(e) => setShowCreateButtons(e.target.checked)}
              className="accent-[var(--accent)]"
            />
            <span>Settings → Sidebar: Show + create buttons (default off)</span>
          </label>
        </div>
      </header>

      <div className="grid grid-cols-[max-content_max-content] items-start gap-8 overflow-x-auto pb-2">
        {/* Before */}
        <div className="space-y-2.5">
          <div>
            <h2 className="text-xs font-semibold text-[var(--text)]">Before (Current)</h2>
            <p className="text-[11px] text-[var(--muted)]">
              Projects below Bots &amp; Agents; session filter bar hidden behind toggle.
            </p>
          </div>
          <div className="inline-flex h-[620px] overflow-hidden rounded-xl border border-[var(--border)] shadow-lg">
            <Sidebar
              agents={MOCK_AGENTS}
              bots={MOCK_BOTS}
              projects={MOCK_PROJECTS}
              sessions={MOCK_SESSIONS}
              sessionStatuses={MOCK_SESSION_STATUSES}
              agentId=""
              sessionId="sess-1"
              filterPresets={BEFORE_FILTER_PRESETS}
              activePresetId={null}
              activeFilterCriteria={{}}
              onAgent={() => {}}
              onBot={() => {}}
              onBotNew={() => {}}
              onProject={() => {}}
              onAllProjects={() => {}}
              onSession={() => {}}
              onDelete={() => {}}
              onRename={() => {}}
              onFork={() => {}}
              onNew={() => {}}
              onAgentNew={() => {}}
              onMoreAgents={() => {}}
              moreAgentsActive={false}
              onAgentEdit={() => {}}
              onAgentDelete={() => {}}
              onAgentUnpin={() => {}}
              onSettings={() => {}}
              onSearch={() => {}}
              onSelectFilterPreset={() => {}}
              onApplyCustomFilter={() => {}}
              onSaveFilterPreset={() => {}}
              onDeleteFilterPreset={() => {}}
              onToggleDefaultFilterPreset={() => {}}
              onClearFilter={() => {}}
            />
          </div>
        </div>

        {/* After */}
        <div className="space-y-2.5">
          <div>
            <h2 className="text-xs font-semibold text-[var(--text)]">After (Proposed)</h2>
            <p className="text-[11px] text-[var(--muted)]">
              Same sidebar styling; Projects at top (click to scope/clear) + preset badge rows below each section.
            </p>
          </div>
          <div className="inline-flex h-[620px] overflow-hidden rounded-xl border border-[var(--border)] shadow-lg">
            <AfterSidebarProposal
              simulateEmptyPresets={simulateEmptyPresets}
              showCreateButtons={showCreateButtons}
              sessions={sessions}
              sidePanelTab={sidePanelTab}
              onToggleAllSessionsTab={() =>
                setSidePanelTab((prev) => (prev === 'all-sessions' ? 'none' : 'all-sessions'))
              }
              onToggleArchiveTab={() =>
                setSidePanelTab((prev) =>
                  prev === 'archived-sessions' ? 'none' : 'archived-sessions',
                )
              }
              onArchiveSession={handleArchiveSession}
            />
            {sidePanelTab !== 'none' && (
              <SessionsListTab
                mode={sidePanelTab === 'archived-sessions' ? 'archived' : 'all'}
                sessions={sessions}
                projects={MOCK_PROJECTS}
                agents={MOCK_AGENTS}
                onArchive={handleArchiveSession}
                onRestore={handleRestoreSession}
                onDelete={handleDeleteSession}
                onClose={() => setSidePanelTab('none')}
              />
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
