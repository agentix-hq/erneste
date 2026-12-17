import { useMemo, useState } from 'react';
import {
  Ban,
  CheckIcon,
  ChevronDown,
  ChevronRight,
  Database,
  Eye,
  Folder,
  GitBranch,
  GitFork,
  Globe,
  HelpCircle,
  Home,
  MoreVertical,
  Paperclip,
  Pencil,
  Search,
  Send,
  ShieldCheck,
  Star,
  Terminal,
  Trash2,
  XCircle,
  XIcon,
} from 'lucide-react';
import { Badge } from '../../../components/ui/badge';
import { Button } from '../../../components/ui/button';
import { MultiSelect } from '../../../components/ui/multi-select';
import {
  Popover,
  PopoverContent,
  PopoverPortal,
  PopoverTrigger,
} from '../../../components/ui/popover';
import { ProposalShell, type ProposalVariant } from '../../components/ProposalShell';
import {
  IconPickerPopover,
  PlainLucideGlyph,
  type IconPickerHatMode,
} from '../../components/HatIconPickerShowcase';
import { HatIcon } from '../../../components/HatIcon';
import {
  getProviderInitials,
  MOCK_PERMISSION_SELECT_GROUPS,
  MOCK_TOOL_CATALOG_SOURCES,
  parseToolPattern,
  reconcilePatternSelection,
  stripProviderPrefix,
  type MockToolCatalogSource,
  type ProviderIconKey,
  type ToolAccessKind,
} from './mock-data';

type PermissionAction = 'allow' | 'ask' | 'deny';

const PERMISSION_ACTIONS: PermissionAction[] = ['allow', 'ask', 'deny'];

function PickerFrame({
  children,
  selectedPatterns,
  pickerAction,
  onActionChange,
  onClear,
}: {
  children: React.ReactNode;
  selectedPatterns: string[];
  pickerAction: PermissionAction;
  onActionChange: (action: PermissionAction) => void;
  onClear: () => void;
}) {
  return (
    <div className="space-y-2.5">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">{children}</div>
        <select
          aria-label="New rule action"
          className="!mt-0 h-10 !w-auto rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 text-xs text-[var(--text)]"
          value={pickerAction}
          onChange={(e) => onActionChange(e.target.value as PermissionAction)}
        >
          {PERMISSION_ACTIONS.map((action) => (
            <option key={action} value={action}>
              {action}
            </option>
          ))}
        </select>
      </div>
      <div className="flex items-center justify-between pt-0.5">
        <Button type="button" variant="ghost" size="sm">
          + Custom pattern
        </Button>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          disabled={selectedPatterns.length === 0}
          onClick={onClear}
        >
          Add selected ({selectedPatterns.length})
        </Button>
      </div>
    </div>
  );
}

function SelectionTriggerPreview({
  value,
  onRemove,
  onClear,
  open,
  onToggleOpen,
}: {
  value: string[];
  onRemove: (val: string) => void;
  onClear: () => void;
  open: boolean;
  onToggleOpen: () => void;
}) {
  const maxCount = 3;
  return (
    <button
      type="button"
      onClick={onToggleOpen}
      className="flex min-h-10 w-full items-center justify-between rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 text-left text-xs text-[var(--text)] hover:border-[var(--accent)]/60"
    >
      {value.length > 0 ? (
        <div className="flex flex-1 flex-wrap items-center gap-1.5 pr-2">
          {value.slice(0, maxCount).map((val) => (
            <Badge
              key={val}
              className="inline-flex items-center gap-1 rounded-md border border-[var(--border)] bg-[var(--card)] px-2 py-0.5 text-[11px] font-normal text-[var(--text)]"
            >
              <span className="max-w-[160px] truncate">{val}</span>
              <XCircle
                size={13}
                className="shrink-0 cursor-pointer text-[var(--muted-foreground)] hover:text-[var(--text)]"
                onClick={(e) => {
                  e.stopPropagation();
                  onRemove(val);
                }}
              />
            </Badge>
          ))}
          {value.length > maxCount && (
            <Badge className="rounded-md border border-[var(--border)] bg-transparent px-2 py-0.5 text-[11px] text-[var(--muted-foreground)]">
              + {value.length - maxCount} more
            </Badge>
          )}
        </div>
      ) : (
        <span className="text-[var(--muted-foreground)]">
          Select MCP servers, plugins, or specific tools...
        </span>
      )}
      <div className="flex shrink-0 items-center gap-1.5">
        {value.length > 0 && (
          <>
            <XIcon
              size={14}
              className="cursor-pointer text-[var(--muted-foreground)] hover:text-[var(--text)]"
              onClick={(e) => {
                e.stopPropagation();
                onClear();
              }}
            />
            <span className="h-4 w-px bg-[var(--border)]" />
          </>
        )}
        <ChevronDown
          size={14}
          className={`text-[var(--muted-foreground)] transition-transform ${open ? 'rotate-180' : ''}`}
        />
      </div>
    </button>
  );
}

function CheckboxBox({
  checked,
  indeterminate,
}: {
  checked: boolean;
  indeterminate?: boolean;
}) {
  return (
    <div
      className={`flex size-4 shrink-0 items-center justify-center rounded border transition-colors ${
        checked || indeterminate
          ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
          : 'border-[var(--border)] opacity-60'
      }`}
    >
      {checked ? (
        <CheckIcon size={12} />
      ) : indeterminate ? (
        <span className="h-0.5 w-2 rounded-full bg-white" />
      ) : null}
    </div>
  );
}

function AccessKindIcon({ access }: { access: ToolAccessKind }) {
  if (access === 'read') {
    return (
      <span
        title="Read-only"
        className="flex shrink-0 items-center text-[var(--muted-foreground)]/80"
      >
        <Eye size={12} />
      </span>
    );
  }
  if (access === 'write') {
    return (
      <span
        title="Modifies state"
        className="flex shrink-0 items-center text-amber-400/80"
      >
        <Pencil size={12} />
      </span>
    );
  }
  return (
    <span
      title="Destructive"
      className="flex shrink-0 items-center text-rose-400/85"
    >
      <Trash2 size={12} />
    </span>
  );
}

function getProviderSelectionState(
  source: MockToolCatalogSource,
  selected: string[],
) {
  const allSelected = selected.includes(source.wildcard);
  const selectedTools = source.tools.filter((t) => selected.includes(t.name));
  return {
    allSelected,
    selectedCount: selectedTools.length,
    hasAny: allSelected || selectedTools.length > 0,
  };
}

function filterSources(sources: MockToolCatalogSource[], query: string) {
  const q = query.trim().toLowerCase();
  if (!q) return sources;
  return sources
    .map((src) => {
      const providerMatch =
        src.name.toLowerCase().includes(q) || src.kind.toLowerCase().includes(q);
      if (providerMatch) return src;
      const matchingTools = src.tools.filter(
        (t) =>
          t.name.toLowerCase().includes(q) ||
          t.description.toLowerCase().includes(q),
      );
      if (matchingTools.length === 0) return null;
      return { ...src, tools: matchingTools };
    })
    .filter((s): s is MockToolCatalogSource => s !== null);
}

/* -------------------------------------------------------------------------- */
/*  Before (Production)                                                       */
/* -------------------------------------------------------------------------- */

function BeforeProductionPicker() {
  const [selectedPatterns, setSelectedPatterns] = useState<string[]>([]);
  const [pickerAction, setPickerAction] = useState<PermissionAction>('allow');

  return (
    <div className="space-y-3">
      <div className="text-[11px] text-[var(--muted)]">
        Click the combobox below to open the current production <code className="font-mono">MultiSelect</code> popover. Notice how all 12 Home Assistant tools fill the viewport before you can even see GitHub, Linear, Web Search, or Filesystem.
      </div>
      <PickerFrame
        selectedPatterns={selectedPatterns}
        pickerAction={pickerAction}
        onActionChange={setPickerAction}
        onClear={() => setSelectedPatterns([])}
      >
        <MultiSelect
          groups={MOCK_PERMISSION_SELECT_GROUPS}
          value={selectedPatterns}
          onValueChange={(next) =>
            setSelectedPatterns(reconcilePatternSelection(selectedPatterns, next))
          }
          placeholder="Select MCP servers, plugins, or specific tools..."
        />
      </PickerFrame>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  Variant A: Collapsible Accordion (Collapsed by Default + Header Toggle)   */
/* -------------------------------------------------------------------------- */

function AnimatedCollapse({
  open,
  allowOverflowWhenOpen = false,
  children,
}: {
  open: boolean;
  allowOverflowWhenOpen?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div
      className={`grid transition-[grid-template-rows,opacity] duration-200 ease-out ${
        open ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'
      }`}
    >
      <div className={open && allowOverflowWhenOpen ? 'overflow-visible' : 'overflow-hidden'}>
        {children}
      </div>
    </div>
  );
}

function ProviderAvatar({
  name,
  icon,
  size = 'sm',
}: {
  name: string;
  icon?: ProviderIconKey;
  size?: 'xs' | 'sm' | 'md';
}) {
  const boxClass =
    size === 'xs'
      ? 'size-4 text-[8px]'
      : size === 'md'
        ? 'size-7 text-[11px]'
        : 'size-5 text-[9px]';
  const iconPx = size === 'xs' ? 10 : size === 'md' ? 14 : 11;

  const renderIcon = () => {
    switch (icon) {
      case 'home':
        return <Home size={iconPx} />;
      case 'github':
        return <GitBranch size={iconPx} />;
      case 'globe':
        return <Globe size={iconPx} />;
      case 'folder':
        return <Folder size={iconPx} />;
      case 'terminal':
        return <Terminal size={iconPx} />;
      case 'database':
        return <Database size={iconPx} />;
      default:
        return (
          <span className="font-semibold leading-none tracking-tight">
            {getProviderInitials(name)}
          </span>
        );
    }
  };

  return (
    <span
      title={name}
      className={`inline-flex shrink-0 items-center justify-center rounded border border-[var(--border)] bg-[var(--card)] text-[var(--muted-foreground)] ${boxClass}`}
    >
      {renderIcon()}
    </span>
  );
}

function PermissionActionIcon({
  action,
  size = 11,
}: {
  action: PermissionAction;
  size?: number;
}) {
  if (action === 'allow') {
    return <ShieldCheck size={size} className="shrink-0 opacity-80" />;
  }
  if (action === 'ask') {
    return <HelpCircle size={size} className="shrink-0 opacity-80" />;
  }
  return <Ban size={size} className="shrink-0 opacity-80" />;
}

function PolicyIcon({
  icon,
  fallbackAction,
  size = 12,
}: {
  icon?: string;
  fallbackAction: PermissionAction;
  size?: number;
}) {
  if (icon) {
    return <PlainLucideGlyph glyph={icon} size={size} />;
  }
  return <PermissionActionIcon action={fallbackAction} size={size} />;
}

interface MockPolicy {
  id: string;
  name: string;
  icon?: string;
  parentPolicyId?: string;
  isDefault?: boolean;
  patterns: string[];
  fallbackAction: PermissionAction;
  overrides: Record<string, PermissionAction>;
}

const INITIAL_VARIANT_A_POLICIES: MockPolicy[] = [
  {
    id: 'p-1',
    name: 'Read-Only Safe',
    isDefault: true,
    patterns: ['Web Search.*', 'GitHub.list_issues', 'GitHub.get_pull_request'],
    fallbackAction: 'allow',
    overrides: {
      'GitHub.get_pull_request': 'ask',
    },
  },
  {
    id: 'p-2',
    name: 'GitHub Contributor',
    parentPolicyId: 'p-1',
    patterns: ['GitHub.create_issue', 'GitHub.create_pull_request', 'GitHub.merge_pull_request'],
    fallbackAction: 'ask',
    overrides: {
      'GitHub.merge_pull_request': 'deny',
    },
  },
];

function VariantACollapsibleAccordion() {
  const [policies, setPolicies] = useState<MockPolicy[]>(INITIAL_VARIANT_A_POLICIES);
  const [savedSnapshot, setSavedSnapshot] = useState<string>(() =>
    JSON.stringify(INITIAL_VARIANT_A_POLICIES),
  );
  const [editingPolicyId, setEditingPolicyId] = useState<string | 'new' | null>('p-2');
  const [policyName, setPolicyName] = useState<string>('GitHub Contributor');
  const [policyIcon, setPolicyIcon] = useState<string>('');
  const [parentPolicyId, setParentPolicyId] = useState<string | undefined>('p-1');
  const [selectedPatterns, setSelectedPatterns] = useState<string[]>([
    'GitHub.create_issue',
    'GitHub.create_pull_request',
    'GitHub.merge_pull_request',
  ]);
  const [focusedPatterns, setFocusedPatterns] = useState<string[]>([
    'GitHub.merge_pull_request',
  ]);
  const [fallbackAction, setFallbackAction] = useState<PermissionAction>('ask');
  const [overrides, setOverrides] = useState<Record<string, PermissionAction>>({
    'GitHub.merge_pull_request': 'deny',
  });
  const [query, setQuery] = useState('');
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set());
  const [openMenuPolicyId, setOpenMenuPolicyId] = useState<string | null>(null);
  const [forkMenuOpen, setForkMenuOpen] = useState(false);

  const hasUnsavedModalChanges = JSON.stringify(policies) !== savedSnapshot;

  const filtered = useMemo(
    () => filterSources(MOCK_TOOL_CATALOG_SOURCES, query),
    [query],
  );
  const isSearching = query.trim().length > 0;

  const toggleValue = (val: string) => {
    const next = selectedPatterns.includes(val)
      ? selectedPatterns.filter((v) => v !== val)
      : [...selectedPatterns, val];
    const reconciled = reconcilePatternSelection(selectedPatterns, next);
    setSelectedPatterns(reconciled);
    setFocusedPatterns((prev) => prev.filter((p) => reconciled.includes(p)));
  };

  const toggleFocusPattern = (pat: string) => {
    setFocusedPatterns((prev) =>
      prev.includes(pat) ? prev.filter((p) => p !== pat) : [...prev, pat],
    );
  };

  const handlePermissionActionClick = (action: PermissionAction) => {
    if (focusedPatterns.length > 0) {
      setOverrides((prev) => {
        const next = { ...prev };
        for (const pat of focusedPatterns) {
          if (action === fallbackAction) {
            delete next[pat];
          } else {
            next[pat] = action;
          }
        }
        return next;
      });
    } else {
      setFallbackAction(action);
    }
  };

  const activePermissionDisplay: PermissionAction | null = useMemo(() => {
    if (focusedPatterns.length === 0) return fallbackAction;
    const actions = new Set(
      focusedPatterns.map((pat) => overrides[pat] ?? fallbackAction),
    );
    return actions.size === 1 ? [...actions][0] : null;
  }, [focusedPatterns, overrides, fallbackAction]);

  const toggleSection = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const openEditorForPolicy = (policy: MockPolicy) => {
    setOpenMenuPolicyId(null);
    setEditingPolicyId(policy.id);
    setPolicyName(policy.name);
    setPolicyIcon(policy.icon ?? '');
    setParentPolicyId(policy.parentPolicyId);
    setSelectedPatterns([...policy.patterns]);
    setFocusedPatterns([]);
    setFallbackAction(policy.fallbackAction);
    setOverrides({ ...policy.overrides });
    setQuery('');
  };

  const openEditorForNew = () => {
    setEditingPolicyId('new');
    setPolicyName('');
    setPolicyIcon('');
    setParentPolicyId(undefined);
    setSelectedPatterns([]);
    setFocusedPatterns([]);
    setFallbackAction('allow');
    setOverrides({});
    setQuery('');
  };

  const closeEditor = () => {
    setEditingPolicyId(null);
    setPolicyName('');
    setPolicyIcon('');
    setParentPolicyId(undefined);
    setForkMenuOpen(false);
    setSelectedPatterns([]);
    setFocusedPatterns([]);
    setOverrides({});
    setQuery('');
  };

  const handleSaveToolPolicy = () => {
    if (selectedPatterns.length === 0 && !parentPolicyId) return;
    const trimmedName = policyName.trim() || 'Untitled policy';
    const trimmedIcon = policyIcon.trim() || undefined;
    const cleanedOverrides: Record<string, PermissionAction> = {};
    for (const pat of selectedPatterns) {
      if (overrides[pat] && overrides[pat] !== fallbackAction) {
        cleanedOverrides[pat] = overrides[pat];
      }
    }
    setPolicies((current) => {
      let nextPolicies: MockPolicy[];
      if (editingPolicyId && editingPolicyId !== 'new') {
        nextPolicies = current.map((p) =>
          p.id === editingPolicyId
            ? {
                ...p,
                name: trimmedName,
                icon: trimmedIcon,
                parentPolicyId,
                patterns: [...selectedPatterns],
                fallbackAction,
                overrides: cleanedOverrides,
              }
            : p,
        );
      } else {
        nextPolicies = [
          ...current,
          {
            id: `p-${Date.now()}`,
            name: trimmedName,
            icon: trimmedIcon,
            parentPolicyId,
            patterns: [...selectedPatterns],
            fallbackAction,
            overrides: cleanedOverrides,
          },
        ];
      }
      setSavedSnapshot(JSON.stringify(nextPolicies));
      return nextPolicies;
    });
    closeEditor();
  };

  const availableParents = policies.filter((p) => p.id !== editingPolicyId);

  const selectedParentName =
    availableParents.find((p) => p.id === parentPolicyId)?.name ?? 'None';

  const renderNameAndForkHeader = () => (
    <div className="flex items-center justify-between gap-2 px-2.5 py-2">
      <div className="flex min-w-0 flex-1 items-center gap-2">
        <IconPickerPopover
          hatMode="none"
          glyph={policyIcon}
          onGlyphChange={setPolicyIcon}
          allowClear
          fallbackInitials={getProviderInitials(policyName || 'TP')}
        />
        <input
          type="text"
          value={policyName}
          onChange={(e) => setPolicyName(e.target.value)}
          placeholder="Policy name..."
          className="min-w-0 flex-1 bg-transparent text-xs font-semibold text-[var(--text)] outline-none placeholder:font-normal placeholder:text-[var(--muted-foreground)]"
        />
      </div>
      <div className="relative flex shrink-0 items-center gap-1 text-[11px] text-[var(--muted-foreground)]">
        <GitFork size={12} className="shrink-0" />
        <span>Forked from</span>
        <button
          type="button"
          onClick={() => setForkMenuOpen((o) => !o)}
          aria-expanded={forkMenuOpen}
          className="inline-flex items-center gap-0.5 rounded px-1 py-0.5 font-semibold text-[var(--text)] hover:bg-white/5"
        >
          <span className="max-w-[130px] truncate">{selectedParentName}</span>
          <ChevronDown size={12} className="shrink-0 text-[var(--muted-foreground)]" />
        </button>

        {forkMenuOpen && (
          <div className="absolute right-0 top-7 z-30 min-w-[170px] overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--side)] p-1 shadow-xl">
            <button
              type="button"
              onClick={() => {
                setParentPolicyId(undefined);
                setForkMenuOpen(false);
              }}
              className={`flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-xs ${
                !parentPolicyId
                  ? 'bg-[var(--card)] font-medium text-[var(--text)]'
                  : 'text-[var(--muted-foreground)] hover:bg-white/5 hover:text-[var(--text)]'
              }`}
            >
              <span>None</span>
              {!parentPolicyId && <CheckIcon size={12} className="text-[var(--accent)]" />}
            </button>
            {availableParents.map((p) => {
              const active = p.id === parentPolicyId;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => {
                    setParentPolicyId(p.id);
                    setForkMenuOpen(false);
                  }}
                  className={`flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-xs ${
                    active
                      ? 'bg-[var(--card)] font-medium text-[var(--text)]'
                      : 'text-[var(--muted-foreground)] hover:bg-white/5 hover:text-[var(--text)]'
                  }`}
                >
                  <span className="truncate">{p.name}</span>
                  {active && <CheckIcon size={12} className="shrink-0 text-[var(--accent)]" />}
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );

  const renderEditCardBody = () => (
    <div className="border-t border-[var(--border)]">
      {/* Unified selected badges (clickable to focus for override) + search input */}
      <div className="space-y-1.5 border-b border-[var(--border)] px-2.5 py-2">
        {selectedPatterns.length > 0 && (
          <div className="flex flex-wrap items-center gap-1">
            {selectedPatterns.map((pat) => {
              const isFocused = focusedPatterns.includes(pat);
              const localOverride = overrides[pat];
              const parsed = parseToolPattern(pat);
              return (
                <span
                  key={pat}
                  role="button"
                  tabIndex={0}
                  onClick={() => toggleFocusPattern(pat)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      toggleFocusPattern(pat);
                    }
                  }}
                  title={
                    isFocused
                      ? `${pat} · Selected for permission override (click to unselect)`
                      : `${pat} · Click to set a per-tool permission override`
                  }
                  className={`inline-flex max-w-[210px] cursor-pointer items-center gap-1 rounded border py-0.5 pl-1 pr-1.5 font-mono text-[10px] transition-colors ${
                    isFocused
                      ? 'border-[var(--accent)] bg-[var(--accent)]/10 text-[var(--text)]'
                      : 'border-[var(--border)] bg-[var(--bg)] text-[var(--text)] hover:border-[var(--muted-foreground)]'
                  }`}
                >
                  <ProviderAvatar name={parsed.providerName} icon={parsed.icon} size="xs" />
                  <span className="truncate">{parsed.shortLabel}</span>
                  {localOverride && (
                    <span title={`Override: ${localOverride}`}>
                      <PermissionActionIcon action={localOverride} size={11} />
                    </span>
                  )}
                  <XCircle
                    size={11}
                    className="shrink-0 cursor-pointer text-[var(--muted-foreground)] hover:text-[var(--text)]"
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleValue(pat);
                    }}
                  />
                </span>
              );
            })}
          </div>
        )}
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Backspace' && query === '' && selectedPatterns.length > 0) {
              setSelectedPatterns((prev) => prev.slice(0, -1));
            }
          }}
          placeholder="Search servers, plugins, or tools..."
          className="w-full bg-transparent text-xs text-[var(--text)] outline-none placeholder:text-[var(--muted-foreground)]"
        />
      </div>

      <div className="max-h-72 overflow-y-auto px-1.5 pb-1.5 pt-0 space-y-0.5">
        {filtered.length === 0 ? (
          <div className="py-6 text-center text-xs text-[var(--muted-foreground)]">
            No matching servers or tools.
          </div>
        ) : (
          filtered.map((src) => {
            const isExpanded = isSearching || expandedIds.has(src.id);
            const { allSelected, selectedCount } = getProviderSelectionState(
              src,
              selectedPatterns,
            );

            const selectedDisplayCount = allSelected
              ? src.tools.length
              : selectedCount;
            const hasSelection = selectedDisplayCount > 0;

            const handleSelectOrDeselectAll = (e: React.MouseEvent) => {
              e.stopPropagation();
              if (hasSelection) {
                const toolSet = new Set(src.tools.map((t) => t.name));
                setSelectedPatterns((prev) =>
                  prev.filter((v) => v !== src.wildcard && !toolSet.has(v)),
                );
              } else {
                toggleValue(src.wildcard);
              }
            };

            return (
              <div key={src.id}>
                <div className="group sticky top-0 z-10 flex items-center gap-1.5 bg-[var(--side)] px-1.5 py-1.5 hover:bg-white/5">
                  <button
                    type="button"
                    onClick={() => toggleSection(src.id)}
                    aria-expanded={isExpanded}
                    className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
                  >
                    <span className="flex size-4 shrink-0 items-center justify-center text-[var(--muted-foreground)] group-hover:text-[var(--text)]">
                      <ChevronRight
                        size={13}
                        className={`transition-transform duration-200 ${
                          isExpanded ? 'rotate-90' : ''
                        }`}
                      />
                    </span>
                    <ProviderAvatar name={src.name} icon={src.icon} size="xs" />
                    <span className="truncate text-xs font-medium text-[var(--text)]">
                      {src.name}
                    </span>
                    <span
                      className={`shrink-0 text-[11px] tabular-nums ${
                        hasSelection
                          ? 'font-medium text-[var(--accent)]'
                          : 'text-[var(--muted-foreground)]'
                      }`}
                    >
                      ({selectedDisplayCount}/{src.tools.length})
                    </span>
                    <span className="shrink-0 rounded border border-[var(--border)] px-1 py-0 text-[9px] font-semibold uppercase tracking-wide text-[var(--muted-foreground)]">
                      {src.kind}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={handleSelectOrDeselectAll}
                    className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium text-[var(--muted-foreground)] transition-opacity hover:bg-white/10 hover:text-[var(--text)] focus-visible:opacity-100 ${
                      hasSelection
                        ? 'opacity-100'
                        : 'opacity-0 group-hover:opacity-100'
                    }`}
                  >
                    {hasSelection ? 'Deselect all' : 'Select all'}
                  </button>
                </div>

                <AnimatedCollapse open={isExpanded}>
                  <div className="py-0.5 space-y-0.5">
                    {src.tools.map((tool) => {
                      const isSelected = selectedPatterns.includes(tool.name);
                      const shortName = stripProviderPrefix(tool.name, src.name);
                      return (
                        <button
                          key={tool.name}
                          type="button"
                          onClick={() => toggleValue(tool.name)}
                          className="flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs text-[var(--text)] hover:bg-white/10"
                        >
                          <CheckboxBox checked={isSelected || allSelected} />
                          <div className="flex min-w-0 flex-1 flex-col gap-0.5 overflow-hidden">
                            <span
                              className={`truncate font-mono text-[11px] leading-tight ${
                                allSelected ? 'text-[var(--muted-foreground)]' : 'text-[var(--text)]'
                              }`}
                            >
                              {shortName}
                            </span>
                            <span className="truncate font-sans text-[11px] leading-tight text-[var(--muted-foreground)]">
                              {tool.description}
                            </span>
                          </div>
                          <AccessKindIcon access={tool.access} />
                        </button>
                      );
                    })}
                  </div>
                </AnimatedCollapse>
              </div>
            );
          })
        )}
      </div>

      {/* Permission action section: Fallback permission vs Selected tools permission */}
      <div className="flex items-center justify-between gap-3 border-t border-[var(--border)] bg-[var(--bg)]/40 px-3 py-2">
        <div className="min-w-0">
          <span className="text-[11px] font-medium text-[var(--muted-foreground)]">
            {focusedPatterns.length > 0
              ? `Selected tools permission (${focusedPatterns.length})`
              : 'Fallback permission'}
          </span>
        </div>
        <div className="inline-flex gap-0.5 rounded-md border border-[var(--border)] bg-[var(--bg)] p-0.5">
          {PERMISSION_ACTIONS.map((action) => {
            const active = activePermissionDisplay === action;
            return (
              <button
                key={action}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => handlePermissionActionClick(action)}
                className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-[11px] capitalize transition-all ${
                  active
                    ? 'bg-white/15 font-medium text-[var(--text)] shadow-sm ring-1 ring-white/15'
                    : 'text-[var(--muted-foreground)] hover:bg-white/5 hover:text-[var(--text)]'
                }`}
              >
                <PermissionActionIcon action={action} size={11} />
                <span>{action}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Footer: Cancel / Clear + Save tool policy */}
      <div className="flex items-center justify-between gap-2 border-t border-[var(--border)] px-2.5 py-2 text-xs">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={closeEditor}
            className="rounded px-2 py-1 text-[11px] text-[var(--muted-foreground)] hover:bg-white/5 hover:text-[var(--text)]"
          >
            Cancel
          </button>
          {selectedPatterns.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setSelectedPatterns([]);
                setFocusedPatterns([]);
              }}
              className="rounded px-2 py-1 text-[11px] text-[var(--muted-foreground)] hover:bg-white/5 hover:text-[var(--text)]"
            >
              Clear ({selectedPatterns.length})
            </button>
          )}
        </div>
        <Button
          type="button"
          size="sm"
          disabled={selectedPatterns.length === 0 && !parentPolicyId}
          onClick={handleSaveToolPolicy}
        >
          Save tool policy
        </Button>
      </div>
    </div>
  );

  return (
    <div className="space-y-4">
      <div className="space-y-2.5">
        {/* Unified policy cards — top row stays pinned, body expands downwards only */}
        {policies.map((policy) => {
          const isEditing = editingPolicyId === policy.id;
          const parentPolicy = policy.parentPolicyId
            ? policies.find((p) => p.id === policy.parentPolicyId)
            : undefined;
          return (
            <div
              key={policy.id}
              className={`rounded-lg border transition-colors duration-200 ${
                isEditing
                  ? 'border-[var(--accent)]/50 bg-[var(--side)]'
                  : 'border-[var(--border)] bg-[var(--card)] hover:border-[var(--accent)]/60'
              }`}
            >
              {/* Pinned card header: bold name + fork icon + badges when closed, name + Forked from when expanded */}
              {isEditing ? (
                renderNameAndForkHeader()
              ) : (
                <div
                  onClick={() => openEditorForPolicy(policy)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      openEditorForPolicy(policy);
                    }
                  }}
                  className="flex cursor-pointer items-center justify-between gap-2 px-2.5 py-2 text-xs"
                >
                  <div className="flex min-w-0 flex-1 items-center gap-1.5">
                    {policy.icon && (
                      <span className="inline-flex shrink-0 items-center text-[var(--muted-foreground)]">
                        <PolicyIcon
                          icon={policy.icon}
                          fallbackAction={policy.fallbackAction}
                          size={13}
                        />
                      </span>
                    )}
                    <span className="shrink-0 font-semibold text-[var(--text)]">
                      {policy.name}
                    </span>
                    {policy.isDefault && (
                      <span
                        title="Default tool policy for this agent"
                        className="inline-flex shrink-0 items-center text-[var(--accent)]"
                      >
                        <Star size={11} fill="currentColor" />
                      </span>
                    )}
                    {parentPolicy && (
                      <span
                        title={`Forked from ${parentPolicy.name}`}
                        className="inline-flex shrink-0 items-center text-[var(--muted-foreground)]"
                      >
                        <GitFork size={12} />
                      </span>
                    )}
                    <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto whitespace-nowrap [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                      {policy.patterns.map((pat) => {
                        const ov = policy.overrides[pat];
                        const parsed = parseToolPattern(pat);
                        return (
                          <span
                            key={pat}
                            title={pat}
                            className="inline-flex shrink-0 items-center gap-1 rounded border border-[var(--border)] bg-[var(--bg)] py-0.5 pl-1 pr-1.5 font-mono text-[10px] text-[var(--text)]"
                          >
                            <ProviderAvatar name={parsed.providerName} icon={parsed.icon} size="xs" />
                            <span>{parsed.shortLabel}</span>
                            {ov && (
                              <span title={`Override: ${ov}`}>
                                <PermissionActionIcon action={ov} size={11} />
                              </span>
                            )}
                          </span>
                        );
                      })}
                    </div>
                  </div>

                  <span
                    title={`Fallback permission: ${policy.fallbackAction}`}
                    className="inline-flex shrink-0 items-center text-[var(--muted-foreground)]"
                  >
                    <PermissionActionIcon action={policy.fallbackAction} size={13} />
                  </span>
                  <div
                    className="relative flex shrink-0 items-center gap-0.5"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      aria-label="Edit tool policy"
                      title="Edit"
                      onClick={() => openEditorForPolicy(policy)}
                      className="flex size-6 items-center justify-center rounded text-[var(--muted-foreground)] hover:bg-white/10 hover:text-[var(--text)]"
                    >
                      <Pencil size={12} />
                    </button>
                    <button
                      type="button"
                      aria-label="More actions"
                      aria-expanded={openMenuPolicyId === policy.id}
                      onClick={() =>
                        setOpenMenuPolicyId((prev) =>
                          prev === policy.id ? null : policy.id,
                        )
                      }
                      className="flex size-6 items-center justify-center rounded text-[var(--muted-foreground)] hover:bg-white/10 hover:text-[var(--text)]"
                    >
                      <MoreVertical size={13} />
                    </button>

                    {openMenuPolicyId === policy.id && (
                      <div className="absolute right-0 top-7 z-20 min-w-[140px] overflow-hidden rounded-md border border-[var(--border)] bg-[var(--side)] p-1 shadow-xl">
                        <button
                          type="button"
                          onClick={() => openEditorForPolicy(policy)}
                          className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-xs text-[var(--text)] hover:bg-white/10"
                        >
                          <Pencil size={12} className="text-[var(--muted-foreground)]" />
                          <span>Edit</span>
                        </button>
                        <button
                          type="button"
                          disabled={Boolean(policy.isDefault)}
                          onClick={() => {
                            setOpenMenuPolicyId(null);
                            setPolicies((prev) =>
                              prev.map((p) => ({
                                ...p,
                                isDefault: p.id === policy.id,
                              })),
                            );
                          }}
                          className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-xs text-[var(--text)] hover:bg-white/10 disabled:opacity-50"
                        >
                          <Star
                            size={12}
                            fill={policy.isDefault ? 'currentColor' : 'none'}
                            className={
                              policy.isDefault
                                ? 'text-[var(--accent)]'
                                : 'text-[var(--muted-foreground)]'
                            }
                          />
                          <span>{policy.isDefault ? 'Default' : 'Set as default'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenuPolicyId(null);
                            setPolicies((prev) =>
                              prev.filter((p) => p.id !== policy.id),
                            );
                          }}
                          className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-xs text-rose-400 hover:bg-white/10"
                        >
                          <Trash2 size={12} />
                          <span>Delete</span>
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Downward-only animated expansion body */}
              <AnimatedCollapse open={isEditing}>
                {renderEditCardBody()}
              </AnimatedCollapse>
            </div>
          );
        })}

        {/* Unified "+ Add tool policy" card — expands downwards only */}
        <div
          className={`rounded-lg border transition-colors duration-200 ${
            editingPolicyId === 'new'
              ? 'border-[var(--accent)]/50 bg-[var(--side)]'
              : 'border-dashed border-[var(--border)] bg-[var(--bg)] hover:border-[var(--accent)]/60'
          }`}
        >
          {editingPolicyId === 'new' ? (
            renderNameAndForkHeader()
          ) : (
            <button
              type="button"
              onClick={openEditorForNew}
              className="flex w-full items-center justify-between gap-2 px-2.5 py-2 text-left text-xs text-[var(--muted-foreground)] hover:text-[var(--text)]"
            >
              <span>+ Add tool policy...</span>
              <ChevronDown size={13} />
            </button>
          )}

          <AnimatedCollapse open={editingPolicyId === 'new'}>
            {renderEditCardBody()}
          </AnimatedCollapse>
        </div>

        {/* Modal footer: Save changes (disabled when clean) */}
        <div className="flex items-center justify-end pt-1">
          <Button
            type="button"
            size="sm"
            disabled={!hasUnsavedModalChanges}
            onClick={() => setSavedSnapshot(JSON.stringify(policies))}
          >
            Save changes
          </Button>
        </div>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  Variant B: Collapsible Sticky Headers (Expanded by Default)               */
/* -------------------------------------------------------------------------- */

function VariantBStickyCollapsible() {
  const [selectedPatterns, setSelectedPatterns] = useState<string[]>([
    'Home Assistant.*',
  ]);
  const [pickerAction, setPickerAction] = useState<PermissionAction>('allow');
  const [open, setOpen] = useState(true);
  const [query, setQuery] = useState('');
  const [collapsedIds, setCollapsedIds] = useState<Set<string>>(
    () => new Set(['home-assistant']),
  );

  const filtered = useMemo(
    () => filterSources(MOCK_TOOL_CATALOG_SOURCES, query),
    [query],
  );
  const isSearching = query.trim().length > 0;
  const allCollapsed =
    filtered.length > 0 && filtered.every((s) => collapsedIds.has(s.id));

  const toggleValue = (val: string) => {
    const next = selectedPatterns.includes(val)
      ? selectedPatterns.filter((v) => v !== val)
      : [...selectedPatterns, val];
    setSelectedPatterns(reconcilePatternSelection(selectedPatterns, next));
  };

  const toggleCollapse = (id: string) => {
    setCollapsedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <PickerFrame
      selectedPatterns={selectedPatterns}
      pickerAction={pickerAction}
      onActionChange={setPickerAction}
      onClear={() => setSelectedPatterns([])}
    >
      <div className="space-y-1.5">
        <SelectionTriggerPreview
          value={selectedPatterns}
          onRemove={toggleValue}
          onClear={() => setSelectedPatterns([])}
          open={open}
          onToggleOpen={() => setOpen((o) => !o)}
        />

        {open && (
          <div className="overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--side)] shadow-2xl">
            <div className="border-b border-[var(--border)] px-3 py-2">
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search servers, plugins, or tools..."
                className="w-full bg-transparent text-xs text-[var(--text)] outline-none placeholder:text-[var(--muted-foreground)]"
              />
            </div>

            <div className="max-h-72 overflow-y-auto p-1.5 space-y-1">
              {filtered.length === 0 ? (
                <div className="py-6 text-center text-xs text-[var(--muted-foreground)]">
                  No matching servers or tools.
                </div>
              ) : (
                filtered.map((src) => {
                  const isCollapsed = !isSearching && collapsedIds.has(src.id);
                  const { allSelected, selectedCount } = getProviderSelectionState(
                    src,
                    selectedPatterns,
                  );

                  return (
                    <div key={src.id}>
                      <button
                        type="button"
                        onClick={() => toggleCollapse(src.id)}
                        className="sticky top-0 z-10 flex w-full items-center justify-between rounded bg-[var(--side)]/95 px-2 py-1 text-[10px] font-semibold uppercase tracking-wide text-[var(--muted-foreground)] backdrop-blur hover:bg-white/5 hover:text-[var(--text)]"
                      >
                        <span className="flex items-center gap-1.5">
                          {isCollapsed ? (
                            <ChevronRight size={12} />
                          ) : (
                            <ChevronDown size={12} />
                          )}
                          <span>{src.name}</span>
                          <span className="font-normal normal-case opacity-70">
                            ({src.tools.length})
                          </span>
                        </span>
                        <span className="flex items-center gap-1.5">
                          {isCollapsed && (allSelected || selectedCount > 0) && (
                            <span className="rounded bg-[var(--accent)]/15 px-1.5 py-0 font-normal normal-case text-[var(--accent)]">
                              {allSelected ? 'All selected' : `${selectedCount} selected`}
                            </span>
                          )}
                          <span className="opacity-75">{src.kind}</span>
                        </span>
                      </button>

                      {!isCollapsed && (
                        <div className="mt-0.5 space-y-0.5">
                          <button
                            type="button"
                            onClick={() => toggleValue(src.wildcard)}
                            className="flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs text-[var(--text)] hover:bg-white/10"
                          >
                            <CheckboxBox checked={allSelected} />
                            <span className="min-w-0 flex-1 truncate font-medium">
                              All {src.name} tools
                            </span>
                            <span className="shrink-0 font-mono text-[10px] text-[var(--muted-foreground)]">
                              {src.wildcard}
                            </span>
                          </button>
                          {src.tools.map((tool) => {
                            const isSelected = selectedPatterns.includes(tool.name);
                            return (
                              <button
                                key={tool.name}
                                type="button"
                                onClick={() => toggleValue(tool.name)}
                                className="flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs text-[var(--text)] hover:bg-white/10"
                              >
                                <CheckboxBox checked={isSelected} />
                                <span className="min-w-0 flex-1 truncate">{tool.name}</span>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            <div className="flex items-center justify-between border-t border-[var(--border)] p-1.5 text-xs">
              <button
                type="button"
                onClick={() =>
                  setCollapsedIds(
                    allCollapsed ? new Set() : new Set(filtered.map((s) => s.id)),
                  )
                }
                className="flex-1 rounded py-1 text-center text-[var(--muted-foreground)] hover:bg-white/5 hover:text-[var(--text)]"
              >
                {allCollapsed ? 'Expand all' : 'Collapse all'}
              </button>
              {selectedPatterns.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSelectedPatterns([])}
                  className="flex-1 rounded py-1 text-center text-[var(--muted-foreground)] hover:bg-white/5 hover:text-[var(--text)]"
                >
                  Clear
                </button>
              )}
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="flex-1 rounded py-1 text-center text-[var(--text)] hover:bg-white/5"
              >
                Close
              </button>
            </div>
          </div>
        )}
      </div>
    </PickerFrame>
  );
}

/* -------------------------------------------------------------------------- */
/*  Variant C: Two-Pane Provider Rail + Tool List                             */
/* -------------------------------------------------------------------------- */

function VariantCTwoPaneRail() {
  const [selectedPatterns, setSelectedPatterns] = useState<string[]>([
    'Web Search.*',
  ]);
  const [pickerAction, setPickerAction] = useState<PermissionAction>('allow');
  const [open, setOpen] = useState(true);
  const [query, setQuery] = useState('');
  const [activeProviderId, setActiveProviderId] = useState<string>(
    MOCK_TOOL_CATALOG_SOURCES[0].id,
  );

  const filtered = useMemo(
    () => filterSources(MOCK_TOOL_CATALOG_SOURCES, query),
    [query],
  );
  const activeProvider =
    filtered.find((s) => s.id === activeProviderId) ?? filtered[0] ?? null;

  const toggleValue = (val: string) => {
    const next = selectedPatterns.includes(val)
      ? selectedPatterns.filter((v) => v !== val)
      : [...selectedPatterns, val];
    setSelectedPatterns(reconcilePatternSelection(selectedPatterns, next));
  };

  return (
    <PickerFrame
      selectedPatterns={selectedPatterns}
      pickerAction={pickerAction}
      onActionChange={setPickerAction}
      onClear={() => setSelectedPatterns([])}
    >
      <div className="space-y-1.5">
        <SelectionTriggerPreview
          value={selectedPatterns}
          onRemove={toggleValue}
          onClear={() => setSelectedPatterns([])}
          open={open}
          onToggleOpen={() => setOpen((o) => !o)}
        />

        {open && (
          <div className="overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--side)] shadow-2xl">
            <div className="flex items-center gap-2 border-b border-[var(--border)] px-3 py-2">
              <Search size={13} className="shrink-0 text-[var(--muted-foreground)]" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Filter providers or tools..."
                className="w-full bg-transparent text-xs text-[var(--text)] outline-none placeholder:text-[var(--muted-foreground)]"
              />
            </div>

            {filtered.length === 0 ? (
              <div className="py-8 text-center text-xs text-[var(--muted-foreground)]">
                No matching servers or tools.
              </div>
            ) : (
              <div className="grid max-h-72 grid-cols-[150px_1fr] divide-x divide-[var(--border)]">
                {/* Left provider rail */}
                <div className="overflow-y-auto p-1 space-y-0.5">
                  {filtered.map((src) => {
                    const active = activeProvider?.id === src.id;
                    const { allSelected, selectedCount } =
                      getProviderSelectionState(src, selectedPatterns);
                    return (
                      <button
                        key={src.id}
                        type="button"
                        onClick={() => setActiveProviderId(src.id)}
                        className={`flex w-full items-center justify-between gap-1.5 rounded-md px-2 py-1.5 text-left text-xs transition-colors ${
                          active
                            ? 'bg-[var(--card)] font-medium text-[var(--text)]'
                            : 'text-[var(--muted-foreground)] hover:bg-white/5 hover:text-[var(--text)]'
                        }`}
                      >
                        <span className="truncate">{src.name}</span>
                        {allSelected ? (
                          <span className="shrink-0 rounded bg-[var(--accent)]/15 px-1 text-[10px] text-[var(--accent)]">
                            All
                          </span>
                        ) : selectedCount > 0 ? (
                          <span className="shrink-0 rounded bg-[var(--accent)]/15 px-1 text-[10px] text-[var(--accent)]">
                            {selectedCount}
                          </span>
                        ) : (
                          <span className="shrink-0 text-[10px] opacity-60">
                            {src.tools.length}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>

                {/* Right tool list for active provider */}
                {activeProvider && (
                  <div className="overflow-y-auto p-1.5 space-y-0.5">
                    <div className="flex items-center justify-between px-2 py-1 text-[10px] font-semibold uppercase tracking-wide text-[var(--muted-foreground)]">
                      <span>{activeProvider.name}</span>
                      <span>{activeProvider.kind}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => toggleValue(activeProvider.wildcard)}
                      className="flex w-full cursor-pointer items-center gap-2 rounded-md border border-[var(--border)]/60 bg-[var(--bg)]/50 px-2 py-1.5 text-left text-xs text-[var(--text)] hover:bg-white/10"
                    >
                      <CheckboxBox
                        checked={selectedPatterns.includes(activeProvider.wildcard)}
                      />
                      <span className="min-w-0 flex-1 truncate font-medium">
                        All {activeProvider.name} tools
                      </span>
                      <span className="shrink-0 font-mono text-[10px] text-[var(--muted-foreground)]">
                        *
                      </span>
                    </button>
                    {activeProvider.tools.map((tool) => {
                      const allSelected = selectedPatterns.includes(
                        activeProvider.wildcard,
                      );
                      const isSelected = selectedPatterns.includes(tool.name);
                      return (
                        <button
                          key={tool.name}
                          type="button"
                          onClick={() => toggleValue(tool.name)}
                          className="flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1 text-left text-xs text-[var(--text)] hover:bg-white/10"
                        >
                          <CheckboxBox checked={isSelected || allSelected} />
                          <span className="min-w-0 flex-1 truncate font-mono text-[11px]">
                            {stripProviderPrefix(tool.name, activeProvider.name)}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            <div className="flex items-center justify-between border-t border-[var(--border)] p-1.5 text-xs">
              {selectedPatterns.length > 0 ? (
                <button
                  type="button"
                  onClick={() => setSelectedPatterns([])}
                  className="flex-1 rounded py-1 text-center text-[var(--muted-foreground)] hover:bg-white/5 hover:text-[var(--text)]"
                >
                  Clear
                </button>
              ) : (
                <span className="flex-1" />
              )}
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="flex-1 rounded py-1 text-center text-[var(--text)] hover:bg-white/5"
              >
                Close
              </button>
            </div>
          </div>
        )}
      </div>
    </PickerFrame>
  );
}

/* -------------------------------------------------------------------------- */
/*  Proposal Page                                                             */
/* -------------------------------------------------------------------------- */

const VARIANTS: ProposalVariant[] = [
  {
    id: 'accordion-collapsed',
    label: 'A · Collapsible Accordion',
    preferred: true,
    note: 'Providers start collapsed so every MCP server and plugin is visible immediately. Each row shows Provider (selected/total) and its type badge on the left, with a hover-only Select all / Deselect all action on the far right. Active search auto-expands matching providers.',
    render: () => <VariantACollapsibleAccordion />,
  },
  {
    id: 'sticky-collapsible',
    label: 'B · Sticky Collapsible Groups',
    note: 'Minimal delta from the current MultiSelect: keeps the familiar flat group layout and explicit "All <Provider> tools" row, but makes each sticky group header clickable to collapse/expand noisy providers and adds a Collapse all / Expand all control in the footer.',
    render: () => <VariantBStickyCollapsible />,
  },
  {
    id: 'two-pane-rail',
    label: 'C · Two-Pane Provider Rail',
    note: 'Separates providers into a compact left rail and renders only the selected provider’s tools on the right. Eliminates vertical scrolling across providers altogether, at the cost of needing slightly more horizontal width.',
    render: () => <VariantCTwoPaneRail />,
  },
];

/* -------------------------------------------------------------------------- */
/*  Section 2: ChatInputBar (Composer) Tool Policy Switcher                   */
/* -------------------------------------------------------------------------- */

const COMPOSER_MOCK_POLICIES: MockPolicy[] = [
  { ...INITIAL_VARIANT_A_POLICIES[0], icon: 'Shield' },
  { ...INITIAL_VARIANT_A_POLICIES[1], icon: 'GitBranch' },
  {
    id: 'p-3',
    name: 'Strict Audit',
    icon: 'Lock',
    parentPolicyId: 'p-1',
    patterns: ['Home Assistant.ha_get_state'],
    fallbackAction: 'deny',
    overrides: {},
  },
];

function ComposerBeforeProduction() {
  return (
    <div className="message-composer relative">
      <textarea
        aria-label="Message"
        rows={1}
        readOnly
        placeholder="How can I help you today? (Type / for commands or $ for skills)"
      />
      <div className="composer-toolbar">
        <div>
          <button type="button" aria-label="Attach file">
            <Paperclip size={17} />
          </button>
        </div>
        <div className="composer-actions">
          <button type="button" className="composer-picker-trigger" aria-label="Model selector">
            <span className="composer-picker-status is-running" />
            <span className="composer-picker-label">Antigravity · Gemini 3 Pro</span>
            <ChevronDown size={13} className="composer-picker-chevron" />
          </button>
          <button type="button" className="composer-send" aria-label="Send message">
            <Send size={13} />
          </button>
        </div>
      </div>
    </div>
  );
}

const QUICK_DEFAULT_MODES = [
  {
    id: 'quick:read-only',
    name: 'Read-Only',
    desc: 'Default policy · read-only tools',
    action: 'allow' as PermissionAction,
  },
  {
    id: 'quick:ask',
    name: 'Ask',
    desc: 'Default policy · ask before running',
    action: 'ask' as PermissionAction,
  },
  {
    id: 'quick:write',
    name: 'Write',
    desc: 'Default policy · read & write tools',
    action: 'allow' as PermissionAction,
  },
];

function policyHasNonReadOnlyTools(policy: MockPolicy): boolean {
  for (const pat of policy.patterns) {
    const src = MOCK_TOOL_CATALOG_SOURCES.find(
      (s) => s.wildcard === pat || pat.startsWith(`${s.name}.`),
    );
    if (!src) continue;
    if (pat === src.wildcard) {
      if (src.tools.some((t) => t.access !== 'read')) return true;
    } else {
      const tool = src.tools.find((t) => t.name === pat);
      if (tool && tool.access !== 'read') return true;
    }
  }
  return false;
}

function ComposerOptionAToolbarPill() {
  const [activeId, setActiveId] = useState('p-1');
  const [open, setOpen] = useState(false);

  const activeQuick = QUICK_DEFAULT_MODES.find((m) => m.id === activeId);
  const activePolicy = COMPOSER_MOCK_POLICIES.find((p) => p.id === activeId);
  const activeLabel = activeQuick?.name ?? activePolicy?.name ?? 'Default policy';
  const activeAction: PermissionAction =
    activeQuick?.action ?? activePolicy?.fallbackAction ?? 'allow';
  const activeIcon = activeQuick ? undefined : activePolicy?.icon;

  return (
    <div className="message-composer relative">
      <textarea
        aria-label="Message"
        rows={1}
        readOnly
        placeholder="How can I help you today? (Type / for commands or $ for skills)"
      />
      <div className="composer-toolbar">
        <div>
          <button type="button" aria-label="Attach file">
            <Paperclip size={17} />
          </button>
        </div>

        <div className="composer-actions">
          <div className="flex items-center gap-0.5">
            <button type="button" className="composer-picker-trigger" aria-label="Model selector">
              <span className="composer-picker-status is-running" />
              <span className="composer-picker-label">Antigravity · Gemini 3 Pro</span>
              <ChevronDown size={13} className="composer-picker-chevron" />
            </button>

            {/* Tool Policy selector to the right of the model selector (portaled to avoid .composer-toolbar button CSS) */}
            <Popover open={open} onOpenChange={setOpen}>
              <PopoverTrigger asChild>
                <button
                  type="button"
                  className="composer-picker-trigger !gap-0.5 !px-1.5"
                  aria-label={`Tool Policy: ${activeLabel}`}
                  title={`Tool Policy: ${activeLabel}`}
                >
                  <PolicyIcon icon={activeIcon} fallbackAction={activeAction} size={14} />
                  <ChevronDown size={12} className="composer-picker-chevron" />
                </button>
              </PopoverTrigger>
            <PopoverPortal>
              <PopoverContent
                align="end"
                side="top"
                sideOffset={8}
                className="z-[200] min-w-[210px] overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--side)] p-1 shadow-xl"
              >
                <div className="flex flex-col gap-0.5">
                  {/* Default policy pinned at the top */}
                  {(() => {
                    const defaultPolicy =
                      COMPOSER_MOCK_POLICIES.find((p) => p.isDefault) ??
                      COMPOSER_MOCK_POLICIES[0];
                    const otherPolicies = COMPOSER_MOCK_POLICIES.filter(
                      (p) => p.id !== defaultPolicy.id,
                    );
                    const isDefaultActive = defaultPolicy.id === activeId;
                    return (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setActiveId(defaultPolicy.id);
                            setOpen(false);
                          }}
                          className={`flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors ${
                            isDefaultActive
                              ? 'bg-[var(--card)] font-medium text-[var(--text)]'
                              : 'text-[var(--muted-foreground)] hover:bg-white/5 hover:text-[var(--text)]'
                          }`}
                        >
                          <span className="flex min-w-0 items-center gap-1.5">
                            <PolicyIcon
                              icon={defaultPolicy.icon}
                              fallbackAction={defaultPolicy.fallbackAction}
                              size={12}
                            />
                            <span className="truncate">{defaultPolicy.name}</span>
                            <Star
                              size={10}
                              fill="currentColor"
                              className="shrink-0 text-[var(--accent)]"
                            />
                          </span>
                          {isDefaultActive && (
                            <CheckIcon
                              size={12}
                              className="shrink-0 text-[var(--accent)]"
                            />
                          )}
                        </button>

                        {/* Tree-indented quick overrides layered on top of the default policy (hidden when default only has read-only tools) */}
                        {policyHasNonReadOnlyTools(defaultPolicy) && (
                          <div className="ml-3 flex flex-col gap-0.5 border-l border-[var(--border)] pl-2">
                            {QUICK_DEFAULT_MODES.map((m) => {
                              const isActive = m.id === activeId;
                              return (
                                <button
                                  key={m.id}
                                  type="button"
                                  onClick={() => {
                                    setActiveId(m.id);
                                    setOpen(false);
                                  }}
                                  className={`flex w-full items-center justify-between gap-2 rounded-md px-2 py-1 text-left text-xs transition-colors ${
                                    isActive
                                      ? 'bg-[var(--card)] font-medium text-[var(--text)]'
                                      : 'text-[var(--muted-foreground)] hover:bg-white/5 hover:text-[var(--text)]'
                                  }`}
                                >
                                  <span className="flex min-w-0 items-center gap-1.5">
                                    <PermissionActionIcon action={m.action} size={11} />
                                    <span className="truncate">{m.name}</span>
                                  </span>
                                  {isActive && (
                                    <CheckIcon
                                      size={12}
                                      className="shrink-0 text-[var(--accent)]"
                                    />
                                  )}
                                </button>
                              );
                            })}
                          </div>
                        )}

                        {otherPolicies.length > 0 && (
                          <>
                            <div className="my-1 border-t border-[var(--border)]" />
                            {otherPolicies.map((p) => {
                              const isActive = p.id === activeId;
                              return (
                                <button
                                  key={p.id}
                                  type="button"
                                  onClick={() => {
                                    setActiveId(p.id);
                                    setOpen(false);
                                  }}
                                  className={`flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors ${
                                    isActive
                                      ? 'bg-[var(--card)] font-medium text-[var(--text)]'
                                      : 'text-[var(--muted-foreground)] hover:bg-white/5 hover:text-[var(--text)]'
                                  }`}
                                >
                                  <span className="flex min-w-0 items-center gap-1.5">
                                    <PolicyIcon
                                      icon={p.icon}
                                      fallbackAction={p.fallbackAction}
                                      size={12}
                                    />
                                    <span className="truncate">{p.name}</span>
                                    {p.parentPolicyId && (
                                      <GitFork
                                        size={10}
                                        className="shrink-0 opacity-70"
                                      />
                                    )}
                                  </span>
                                  {isActive && (
                                    <CheckIcon
                                      size={12}
                                      className="shrink-0 text-[var(--accent)]"
                                    />
                                  )}
                                </button>
                              );
                            })}
                          </>
                        )}
                      </>
                    );
                  })()}
                </div>
              </PopoverContent>
            </PopoverPortal>
            </Popover>
          </div>

          <button type="button" className="composer-send" aria-label="Send message">
            <Send size={13} />
          </button>
        </div>
      </div>
    </div>
  );
}

function ComposerOptionBTopStrip() {
  const [activeId, setActiveId] = useState('p-2');
  const active =
    COMPOSER_MOCK_POLICIES.find((p) => p.id === activeId) ??
    COMPOSER_MOCK_POLICIES[0];

  return (
    <div className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--card)]">
      <div className="flex items-center justify-between gap-2 border-b border-[var(--border)]/70 bg-[var(--bg)]/50 px-3 py-1.5 text-[11px]">
        <span className="flex items-center gap-1.5 text-[var(--muted-foreground)]">
          <PermissionActionIcon action={active.fallbackAction} size={11} />
          <span>Tool Policy:</span>
          <span className="font-medium text-[var(--text)]">{active.name}</span>
          {active.parentPolicyId && <GitFork size={10} className="opacity-70" />}
        </span>
        <select
          aria-label="Switch session tool policy"
          value={activeId}
          onChange={(e) => setActiveId(e.target.value)}
          className="!m-0 h-5 !w-auto rounded border border-[var(--border)] bg-[var(--card)] px-1.5 text-[10px] text-[var(--text)]"
        >
          {COMPOSER_MOCK_POLICIES.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </div>
      <div className="p-3">
        <div className="min-h-[40px] px-1 text-xs text-[var(--muted-foreground)]">
          Ask the agent to inspect issues or update Home Assistant…
        </div>
        <div className="mt-2 flex items-center justify-between gap-2 border-t border-[var(--border)]/60 pt-2">
          <button
            type="button"
            className="flex size-7 items-center justify-center rounded-md text-[var(--muted-foreground)] hover:bg-white/5 hover:text-[var(--text)]"
            aria-label="Attach file"
          >
            <Paperclip size={13} />
          </button>
          <div className="flex items-center gap-1.5">
            <span className="rounded-md border border-[var(--border)] bg-[var(--bg)] px-2 py-1 text-[11px] text-[var(--muted-foreground)]">
              Antigravity · Gemini 3 Pro
            </span>
            <button
              type="button"
              className="flex size-7 items-center justify-center rounded-md bg-[var(--accent)] text-white"
              aria-label="Send message"
            >
              <Send size={12} />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

const COMPOSER_VARIANTS: ProposalVariant[] = [
  {
    id: 'toolbar-pill',
    label: 'A · Toolbar Policy Pill',
    preferred: true,
    note: 'Compact policy pill in the left composer toolbar next to Attach. Shows the active policy’s fallback icon and name, and opens a clean popover listing all Tool Policies for the current agent (sticky per session).',
    render: () => <ComposerOptionAToolbarPill />,
  },
  {
    id: 'top-context-strip',
    label: 'B · Top Context Strip',
    note: 'Adds a slim status strip above the textarea showing the active Tool Policy and a quick-switch select, keeping the bottom toolbar completely unchanged.',
    render: () => <ComposerOptionBTopStrip />,
  },
];

function ToolPolicyEditorSection() {
  return (
    <ProposalShell
      title="ToolPolicyEditor"
      sourcePath="src/components/AgentProfileModal.tsx"
      whereUsed="Agent Profile Modal → Tool Policies"
      summary="Replace flat permission rules with named, forkable Tool Policies that expand smoothly downwards into an inline collapsible provider picker with fallback + per-tool permission overrides."
      issues={[
        'Large MCP servers (e.g. Home Assistant with 12+ tools) dominate the 256px scroll area, pushing other providers completely out of view.',
        'Provider group headings are static labels with no way to collapse or expand sections.',
        'No way to group tools into named, switchable policies or fork an existing policy with overrides.',
        'No tool descriptions or read/write/destructive hints while picking tools.',
      ]}
      before={<BeforeProductionPicker />}
      variants={VARIANTS}
    />
  );
}

function ChatInputBarPolicySection() {
  return (
    <ProposalShell
      title="ChatInputBar (Composer)"
      sourcePath="src/components/ChatWorkspace.tsx"
      whereUsed="Session view → Bottom message composer"
      summary="Surface the active Tool Policy in the composer and let users switch between an agent’s Tool Policies mid-session (persisting for that session)."
      issues={[
        'Users cannot see which tool permissions are active for the current session without opening Agent Profile settings.',
        'No way to switch an agent between safe read-only and write/contributor tool policies per session.',
      ]}
      before={<ComposerBeforeProduction />}
      variants={COMPOSER_VARIANTS}
    />
  );
}

/* -------------------------------------------------------------------------- */
/*  Section 3: ToolProviderDialog (Icon Picker + Initials Avatar Fallback)    */
/* -------------------------------------------------------------------------- */

const ICON_OPTIONS: { value: ProviderIconKey | ''; label: string }[] = [
  { value: '', label: 'None (use initials)' },
  { value: 'home', label: 'Home' },
  { value: 'github', label: 'Git / Code' },
  { value: 'globe', label: 'Web / Globe' },
  { value: 'folder', label: 'Folder' },
  { value: 'terminal', label: 'Terminal' },
  { value: 'database', label: 'Database' },
];

function ToolProviderBeforeDialog() {
  return (
    <div className="space-y-3 rounded-lg border border-[var(--border)] bg-[var(--card)] p-4">
      <div className="text-xs font-semibold text-[var(--text)]">Edit MCP Server</div>
      <div className="space-y-2">
        <div>
          <div className="mb-1 text-[11px] text-[var(--muted-foreground)]">Name</div>
          <div className="rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 text-xs text-[var(--text)]">
            Linear
          </div>
        </div>
        <div>
          <div className="mb-1 text-[11px] text-[var(--muted-foreground)]">Endpoint URL</div>
          <div className="rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 font-mono text-[11px] text-[var(--muted-foreground)]">
            https://mcp.linear.app/sse
          </div>
        </div>
      </div>
    </div>
  );
}

function ToolProviderAfterDialog() {
  const [name, setName] = useState('Linear');
  const [iconGlyph, setIconGlyph] = useState('');

  return (
    <div className="space-y-3 rounded-lg border border-[var(--border)] bg-[var(--card)] p-4">
      <div className="text-xs font-semibold text-[var(--text)]">Edit MCP Server</div>
      <div className="space-y-2.5">
        <div className="flex items-end gap-2.5">
          <IconPickerPopover
            hatMode="none"
            glyph={iconGlyph}
            onGlyphChange={setIconGlyph}
            allowClear
            fallbackInitials={getProviderInitials(name || 'Tool')}
          />
          <div className="min-w-0 flex-1">
            <label className="mb-1 block text-[11px] text-[var(--muted-foreground)]">
              Name
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 text-xs text-[var(--text)] outline-none focus:border-[var(--accent)]"
            />
          </div>
        </div>

        <div>
          <div className="mb-1 text-[11px] text-[var(--muted-foreground)]">Endpoint URL</div>
          <div className="rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 font-mono text-[11px] text-[var(--muted-foreground)]">
            https://mcp.linear.app/sse
          </div>
        </div>
      </div>
    </div>
  );
}

const TOOL_PROVIDER_VARIANTS: ProposalVariant[] = [
  {
    id: 'icon-select-with-initials',
    label: 'A · Icon Select + Initials Fallback',
    preferred: true,
    note: 'Adds an optional Icon selector to the Add/Edit Tool Provider dialog with a live avatar preview. When left empty, renders a 1–2 letter initials avatar (e.g., LI for Linear, HA for Home Assistant) everywhere the provider appears.',
    render: () => <ToolProviderAfterDialog />,
  },
];

function ToolProviderDialogSection() {
  return (
    <ProposalShell
      title="ToolProviderDialog (Provider Icon)"
      sourcePath="src/components/SettingsModal.tsx"
      whereUsed="Settings → MCP Servers / Plugins → Add or Edit provider"
      summary="Let users assign an optional icon to each tool provider (with automatic 1–2 letter initials-avatar fallback) so tool chips can show a compact provider avatar instead of repeating the full provider name."
      issues={[
        'Tool providers have no icon field, forcing tool chips to repeat long prefixes like "Home Assistant." or "GitHub." on every badge.',
        'No visual distinction between providers when multiple tools are listed side by side in a policy card.',
      ]}
      before={<ToolProviderBeforeDialog />}
      variants={TOOL_PROVIDER_VARIANTS}
    />
  );
}

/* -------------------------------------------------------------------------- */
/*  Section 4: IconPickerPopover (3 Hat Modes + Plain Icon Grid)              */
/* -------------------------------------------------------------------------- */

function IconPickerBeforeProduction() {
  const [glyph, setGlyph] = useState('Bot');
  const sample = ['mustache', 'search', 'home', 'code', 'terminal', 'Bot', 'Globe', 'Shield', 'Database', 'Wrench', 'Brain', 'Zap'];
  return (
    <div className="space-y-2.5 rounded-lg border border-[var(--border)] bg-[var(--card)] p-4">
      <div className="flex items-center justify-between text-[11px] text-[var(--muted-foreground)]">
        <span>Current Hat-only grid (every cell renders a Hat)</span>
        <HatIcon color="#d9622b" glyph={glyph} size={28} />
      </div>
      <div className="grid grid-cols-6 gap-1">
        {sample.map((g) => (
          <button
            key={g}
            type="button"
            onClick={() => setGlyph(g)}
            className={`flex h-9 items-center justify-center rounded border ${
              glyph === g
                ? 'border-[var(--accent)] bg-[var(--accent)]/15'
                : 'border-transparent hover:bg-white/5'
            }`}
          >
            <HatIcon color="#d9622b" glyph={g} size={26} />
          </button>
        ))}
      </div>
    </div>
  );
}

function IconPickerAfterModes() {
  const [hatMode, setHatMode] = useState<IconPickerHatMode>('optional');
  const [useHat, setUseHat] = useState(true);
  const [color, setColor] = useState('#d9622b');
  const [glyph, setGlyph] = useState('Bot');

  return (
    <div className="flex flex-col items-center gap-3 rounded-lg border border-[var(--border)] bg-[var(--card)] p-4">
      <div className="inline-flex gap-0.5 rounded-md border border-[var(--border)] bg-[var(--bg)] p-0.5">
        {(['required', 'optional', 'none'] as const).map((m) => (
          <button
            key={m}
            type="button"
            onClick={() => setHatMode(m)}
            className={`rounded px-2 py-0.5 text-[11px] capitalize transition-colors ${
              hatMode === m
                ? 'bg-white/15 font-medium text-[var(--text)] ring-1 ring-white/15'
                : 'text-[var(--muted-foreground)] hover:text-[var(--text)]'
            }`}
          >
            {m}
          </button>
        ))}
      </div>
      <IconPickerPopover
        hatMode={hatMode}
        useHat={useHat}
        onUseHatChange={setUseHat}
        color={color}
        onColorChange={setColor}
        glyph={glyph}
        onGlyphChange={setGlyph}
        allowClear={hatMode === 'none'}
        fallbackInitials="LI"
      />
      <span className="text-[11px] text-[var(--muted-foreground)]">
        Click the trigger above to open the plain-icon grid
      </span>
    </div>
  );
}

const ICON_PICKER_VARIANTS: ProposalVariant[] = [
  {
    id: 'three-hat-modes',
    label: 'A · 3 Hat Modes + Plain Grid',
    preferred: true,
    note: 'Always renders plain Lucide icons in the picker grid and morphs the selected icon onto the Hat when hat mode is active. Supports hatMode: required, optional (with On hat / Icon only toggle), and none (with Use initials fallback).',
    render: () => <IconPickerAfterModes />,
  },
];

function IconPickerPopoverSection() {
  return (
    <ProposalShell
      title="IconPickerPopover"
      sourcePath="src/components/AgentProfileModal.tsx"
      whereUsed="Agent Profile Modal (Hat icon) · Settings → Tool Provider Dialog"
      summary="Extract the Hat icon picker into a reusable IconPickerPopover with plain Lucide icons in the grid and 3 configurable hat modes (required, optional, none)."
      issues={[
        'Rendering a full Hat SVG in every icon-grid cell adds visual clutter and makes icons harder to scan.',
        'Tightly coupled to HatIcon, preventing reuse for plain icon selection in ToolProviderDialog.',
      ]}
      before={<IconPickerBeforeProduction />}
      variants={ICON_PICKER_VARIANTS}
    />
  );
}

const SECTIONS = [
  {
    id: 'tool-policy-editor',
    label: 'ToolPolicyEditor',
    Component: ToolPolicyEditorSection,
  },
  {
    id: 'chat-input-bar',
    label: 'ChatInputBar',
    Component: ChatInputBarPolicySection,
  },
  {
    id: 'tool-provider-dialog',
    label: 'ToolProviderDialog',
    Component: ToolProviderDialogSection,
  },
  {
    id: 'icon-picker-popover',
    label: 'IconPickerPopover',
    Component: IconPickerPopoverSection,
  },
];

export function AgentToolUxMakeoverProposalPage() {
  return (
    <div className="space-y-12">
      <header className="h-auto flex-col items-start gap-2 border-b border-[var(--border)] px-0 pb-6">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-xl font-semibold tracking-tight text-[var(--text)]">
            Agent Tool UX Makeover
          </h1>
          <div className="group relative">
            <span className="inline-flex cursor-default items-center rounded border border-[var(--border)] bg-[var(--card)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--muted)] transition-colors group-hover:border-[var(--accent)]/60 group-hover:text-[var(--text)]">
              4 components · 7 options
            </span>
            <div className="pointer-events-none absolute left-0 top-full z-30 pt-1.5 opacity-0 transition-opacity duration-150 group-hover:pointer-events-auto group-hover:opacity-100">
              <div className="min-w-[180px] rounded-lg border border-[var(--border)] bg-[var(--side)] p-1 shadow-xl">
                {SECTIONS.map((section) => (
                  <a
                    key={section.id}
                    href={`#${section.id}`}
                    className="block rounded-md px-2.5 py-1.5 text-xs text-[var(--muted)] transition-colors hover:bg-white/5 hover:text-[var(--text)]"
                  >
                    {section.label}
                  </a>
                ))}
              </div>
            </div>
          </div>
        </div>
        <p className="text-xs text-[var(--muted)]">
          Multi-component revision spanning named, forkable Tool Policies in{' '}
          <code>AgentProfileModal</code>, the session-sticky policy switcher in{' '}
          <code>ChatInputBar</code>, and Tool Provider icons in{' '}
          <code>SettingsModal</code>.
        </p>
      </header>

      <div className="divide-y divide-[var(--border)]">
        {SECTIONS.map(({ id, Component }) => (
          <div key={id} id={id} className="scroll-mt-6 py-10 first:pt-0 last:pb-0">
            <Component />
          </div>
        ))}
      </div>
    </div>
  );
}
