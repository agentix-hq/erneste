import { useMemo, useState } from 'react';
import {
  Ban,
  CheckIcon,
  ChevronDown,
  ChevronRight,
  Eye,
  GitFork,
  HelpCircle,
  MoreVertical,
  Pencil,
  ShieldCheck,
  Star,
  Trash2,
  XCircle,
} from 'lucide-react';
import { Button } from './ui/button';
import {
  IconPickerPopover,
  PlainLucideGlyph,
  getInitials,
} from './IconPickerPopover';

export type PermissionAction = 'allow' | 'ask' | 'deny';
export type PolicyContextTier = 'compact' | 'standard' | 'full';

export interface ToolCatalogSourceItem {
  id: string;
  name: string;
  kind: string;
  wildcard: string;
  tools: string[];
  icon?: string | null;
}

export interface ToolPolicyDraft {
  id: string;
  name: string;
  icon?: string | null;
  parentPolicyId?: string | null;
  defaultContextTier?: PolicyContextTier | null;
  fallbackAction: PermissionAction;
  isDefault: boolean;
  patterns: string[];
  overrides: Record<string, PermissionAction>;
}

const PERMISSION_ACTIONS: PermissionAction[] = ['allow', 'ask', 'deny'];

type ToolAccessKind = 'read' | 'write' | 'destructive';

function inferToolAccessKind(toolName: string): ToolAccessKind {
  const short = toolName.includes('.') ? toolName.slice(toolName.indexOf('.') + 1) : toolName;
  const lower = short.toLowerCase();
  if (/(^|_)(delete|remove|drop|destroy|merge|restart|purge|wipe|revoke)(_|$)/.test(lower)) {
    return 'destructive';
  }
  if (/(^|_)(create|upsert|update|set|manage|write|append|call|trigger|send|post|put|patch|edit|add)(_|$)/.test(lower)) {
    return 'write';
  }
  return 'read';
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

export function PermissionActionIcon({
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

export function PolicyIcon({
  icon,
  fallbackAction,
  size = 13,
}: {
  icon?: string | null;
  fallbackAction: PermissionAction;
  size?: number;
}) {
  if (icon) {
    return <PlainLucideGlyph glyph={icon} size={size} />;
  }
  return <PermissionActionIcon action={fallbackAction} size={size} />;
}

function ProviderBadgeAvatar({
  name,
  icon,
}: {
  name: string;
  icon?: string | null;
}) {
  return (
    <span
      title={name}
      className="inline-flex size-4 shrink-0 items-center justify-center rounded border border-[var(--border)] bg-[var(--card)] text-[8px] font-semibold leading-none text-[var(--muted-foreground)]"
    >
      {icon ? <PlainLucideGlyph glyph={icon} size={10} /> : getInitials(name)}
    </span>
  );
}

function AnimatedCollapse({
  open,
  children,
}: {
  open: boolean;
  children: React.ReactNode;
}) {
  return (
    <div
      className={`grid transition-[grid-template-rows,opacity] duration-200 ease-out ${
        open ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'
      }`}
    >
      <div className="overflow-hidden">{children}</div>
    </div>
  );
}

function CheckboxBox({ checked }: { checked: boolean }) {
  return (
    <div
      className={`flex size-4 shrink-0 items-center justify-center rounded border transition-colors ${
        checked
          ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
          : 'border-[var(--border)] opacity-60'
      }`}
    >
      {checked ? <CheckIcon size={12} /> : null}
    </div>
  );
}

function stripProviderPrefix(toolName: string, providerName: string): string {
  const prefix = `${providerName}.`;
  return toolName.startsWith(prefix) ? toolName.slice(prefix.length) : toolName;
}

function parsePattern(pattern: string, sources: ToolCatalogSourceItem[]) {
  const matched = sources.find(
    (s) => pattern === s.wildcard || pattern.startsWith(`${s.name}.`),
  );
  if (matched) {
    const suffix =
      pattern === matched.wildcard
        ? '*'
        : stripProviderPrefix(pattern, matched.name);
    return {
      providerName: matched.name,
      icon: matched.icon,
      shortLabel: suffix === '*' ? 'All tools' : suffix,
    };
  }
  const dotIdx = pattern.indexOf('.');
  if (dotIdx > 0) {
    const providerName = pattern.slice(0, dotIdx);
    const rest = pattern.slice(dotIdx + 1);
    return { providerName, shortLabel: rest === '*' ? 'All tools' : rest };
  }
  return { providerName: pattern, shortLabel: pattern };
}

function reconcilePatterns(
  current: string[],
  next: string[],
  sources: ToolCatalogSourceItem[],
): string[] {
  const added = next.find((v) => !current.includes(v));
  if (!added) return next;
  const srcForWildcard = sources.find((s) => s.wildcard === added);
  if (srcForWildcard) {
    const toolSet = new Set(srcForWildcard.tools);
    return next.filter((v) => v === added || !toolSet.has(v));
  }
  const srcForTool = sources.find((s) => s.tools.includes(added));
  if (srcForTool) {
    return next.filter((v) => v !== srcForTool.wildcard);
  }
  return next;
}

export function ToolPolicyEditor({
  policies,
  catalogSources,
  onSavePolicy,
  onSetDefault,
  onDeletePolicy,
  disabled = false,
  initialExpandedPolicyId,
  showContextTier = false,
}: {
  policies: ToolPolicyDraft[];
  catalogSources: ToolCatalogSourceItem[];
  onSavePolicy: (policy: Omit<ToolPolicyDraft, 'id'> & { id?: string }) => Promise<void> | void;
  onSetDefault: (policyId: string) => Promise<void> | void;
  onDeletePolicy: (policyId: string) => Promise<void> | void;
  disabled?: boolean;
  initialExpandedPolicyId?: string;
  showContextTier?: boolean;
}) {
  const initialPolicy = initialExpandedPolicyId
    ? policies.find((p) => p.id === initialExpandedPolicyId)
    : undefined;
  const [editingPolicyId, setEditingPolicyId] = useState<string | 'new' | null>(
    initialPolicy?.id ?? null,
  );
  const [policyName, setPolicyName] = useState(initialPolicy?.name ?? '');
  const [policyIcon, setPolicyIcon] = useState(initialPolicy?.icon ?? '');
  const [parentPolicyId, setParentPolicyId] = useState<string | undefined>(
    initialPolicy?.parentPolicyId ?? undefined,
  );
  const [defaultContextTier, setDefaultContextTier] = useState<PolicyContextTier | null>(
    initialPolicy?.defaultContextTier ?? (initialPolicy?.parentPolicyId ? null : 'standard'),
  );
  const [selectedPatterns, setSelectedPatterns] = useState<string[]>(
    initialPolicy ? [...initialPolicy.patterns] : [],
  );
  const [focusedPatterns, setFocusedPatterns] = useState<string[]>([]);
  const [fallbackAction, setFallbackAction] = useState<PermissionAction>(
    initialPolicy?.fallbackAction ?? 'allow',
  );
  const [overrides, setOverrides] = useState<Record<string, PermissionAction>>({});
  const [query, setQuery] = useState('');
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set());
  const [openMenuPolicyId, setOpenMenuPolicyId] = useState<string | null>(null);
  const [forkMenuOpen, setForkMenuOpen] = useState(false);

  const filteredSources = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return catalogSources;
    return catalogSources
      .map((src) => {
        if (
          src.name.toLowerCase().includes(q) ||
          src.kind.toLowerCase().includes(q)
        ) {
          return src;
        }
        const tools = src.tools.filter((t) => t.toLowerCase().includes(q));
        if (tools.length === 0) return null;
        return { ...src, tools };
      })
      .filter((s): s is ToolCatalogSourceItem => s !== null);
  }, [catalogSources, query]);

  const isSearching = query.trim().length > 0;
  const availableParents = policies.filter((p) => p.id !== editingPolicyId);
  const selectedParentName =
    availableParents.find((p) => p.id === parentPolicyId)?.name ?? 'None';

  const activePermissionDisplay: PermissionAction | null = useMemo(() => {
    if (focusedPatterns.length === 0) return fallbackAction;
    const actions = new Set(
      focusedPatterns.map((pat) => overrides[pat] ?? fallbackAction),
    );
    return actions.size === 1 ? [...actions][0] : null;
  }, [focusedPatterns, overrides, fallbackAction]);

  const toggleValue = (val: string) => {
    const next = selectedPatterns.includes(val)
      ? selectedPatterns.filter((v) => v !== val)
      : [...selectedPatterns, val];
    const reconciled = reconcilePatterns(selectedPatterns, next, catalogSources);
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
          if (action === fallbackAction) delete next[pat];
          else next[pat] = action;
        }
        return next;
      });
    } else {
      setFallbackAction(action);
    }
  };

  const openEditorForPolicy = (policy: ToolPolicyDraft) => {
    setOpenMenuPolicyId(null);
    setForkMenuOpen(false);
    setEditingPolicyId(policy.id);
    setPolicyName(policy.name);
    setPolicyIcon(policy.icon ?? '');
    setParentPolicyId(policy.parentPolicyId ?? undefined);
    setSelectedPatterns([...policy.patterns]);
    setFocusedPatterns([]);
    setFallbackAction(policy.fallbackAction);
    setOverrides({ ...policy.overrides });
    setQuery('');
  };

  const openEditorForNew = () => {
    setOpenMenuPolicyId(null);
    setForkMenuOpen(false);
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
    setForkMenuOpen(false);
    setPolicyName('');
    setPolicyIcon('');
    setParentPolicyId(undefined);
    setSelectedPatterns([]);
    setFocusedPatterns([]);
    setOverrides({});
    setQuery('');
  };

  const handleSave = async () => {
    if (selectedPatterns.length === 0 && !parentPolicyId) return;
    const cleanedOverrides: Record<string, PermissionAction> = {};
    for (const pat of selectedPatterns) {
      if (overrides[pat] && overrides[pat] !== fallbackAction) {
        cleanedOverrides[pat] = overrides[pat];
      }
    }
    const existing =
      editingPolicyId && editingPolicyId !== 'new'
        ? policies.find((p) => p.id === editingPolicyId)
        : undefined;
    await onSavePolicy({
      id: existing?.id,
      name: policyName.trim() || 'Untitled policy',
      icon: policyIcon.trim() || null,
      parentPolicyId: parentPolicyId ?? null,
      fallbackAction,
      isDefault: existing?.isDefault ?? policies.length === 0,
      patterns: [...selectedPatterns],
      overrides: cleanedOverrides,
    });
    closeEditor();
  };

  const renderNameAndForkHeader = () => (
    <div className="flex items-center justify-between gap-2 px-2.5 py-2">
      <div className="flex min-w-0 flex-1 items-center gap-2">
        <IconPickerPopover
          hatMode="none"
          glyph={policyIcon}
          onGlyphChange={setPolicyIcon}
          allowClear
          fallbackInitials={getInitials(policyName || 'TP')}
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
          <span className="max-w-[120px] truncate">{selectedParentName}</span>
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
      <div className="m-2 space-y-1.5 rounded-md border border-[var(--border)] bg-[var(--bg)] px-2 py-1.5">
        {selectedPatterns.length > 0 && (
          <div className="flex flex-wrap items-center gap-1">
            {selectedPatterns.map((pat) => {
              const isFocused = focusedPatterns.includes(pat);
              const localOverride = overrides[pat];
              const parsed = parsePattern(pat, catalogSources);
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
                  title={pat}
                  className={`inline-flex max-w-[210px] cursor-pointer items-center gap-1 rounded border py-0.5 pl-1 pr-1.5 font-mono text-[10px] transition-colors ${
                    isFocused
                      ? 'border-[var(--accent)] bg-[var(--accent)]/10 text-[var(--text)]'
                      : 'border-[var(--border)] bg-[var(--bg)] text-[var(--text)] hover:border-[var(--muted-foreground)]'
                  }`}
                >
                  <ProviderBadgeAvatar name={parsed.providerName} icon={parsed.icon} />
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

      <div className="max-h-64 overflow-y-auto px-1.5 pb-1.5 pt-0 space-y-0.5">
        {filteredSources.length === 0 ? (
          <div className="py-6 text-center text-xs text-[var(--muted-foreground)]">
            No matching servers or tools.
          </div>
        ) : (
          filteredSources.map((src) => {
            const isExpanded = isSearching || expandedIds.has(src.id);
            const allSelected = selectedPatterns.includes(src.wildcard);
            const selectedCount = src.tools.filter((t) =>
              selectedPatterns.includes(t),
            ).length;
            const selectedDisplayCount = allSelected
              ? src.tools.length
              : selectedCount;
            const hasSelection = selectedDisplayCount > 0;

            return (
              <div key={src.id}>
                <div className="group sticky top-0 z-10 flex items-center gap-1.5 bg-[var(--side)] px-1.5 py-1.5 hover:bg-white/5">
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedIds((prev) => {
                        const next = new Set(prev);
                        if (next.has(src.id)) next.delete(src.id);
                        else next.add(src.id);
                        return next;
                      })
                    }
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
                    <ProviderBadgeAvatar name={src.name} icon={src.icon} />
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

                  {src.id === 'erneste-meta' ? (
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          const toolSet = new Set(src.tools);
                          setSelectedPatterns((prev) =>
                            prev.filter((v) => v !== src.wildcard && !toolSet.has(v)),
                          );
                        }}
                        className="shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium text-[var(--muted-foreground)] hover:bg-white/10 hover:text-[var(--text)]"
                      >
                        None
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          const toolSet = new Set(src.tools);
                          const readOnlyTools = src.tools.filter((t) =>
                            /\.list_/.test(t),
                          );
                          setSelectedPatterns((prev) => [
                            ...prev.filter((v) => v !== src.wildcard && !toolSet.has(v)),
                            ...readOnlyTools,
                          ]);
                        }}
                        className="shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium text-[var(--muted-foreground)] hover:bg-white/10 hover:text-[var(--text)]"
                      >
                        Read-only
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleValue(src.wildcard);
                        }}
                        className="shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium text-[var(--muted-foreground)] hover:bg-white/10 hover:text-[var(--text)]"
                      >
                        All (Omni)
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (hasSelection) {
                          const toolSet = new Set(src.tools);
                          setSelectedPatterns((prev) =>
                            prev.filter((v) => v !== src.wildcard && !toolSet.has(v)),
                          );
                        } else {
                          toggleValue(src.wildcard);
                        }
                      }}
                      className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium text-[var(--muted-foreground)] transition-opacity hover:bg-white/10 hover:text-[var(--text)] focus-visible:opacity-100 ${
                        hasSelection
                          ? 'opacity-100'
                          : 'opacity-0 group-hover:opacity-100'
                      }`}
                    >
                      {hasSelection ? 'Deselect all' : 'Select all'}
                    </button>
                  )}
                </div>

                <AnimatedCollapse open={isExpanded}>
                  <div className="py-0.5 space-y-0.5">
                    {src.tools.map((toolName) => {
                      const isSelected = selectedPatterns.includes(toolName);
                      const strippedByName = stripProviderPrefix(toolName, src.name);
                      const shortName =
                        strippedByName === toolName
                          ? stripProviderPrefix(toolName, src.id)
                          : strippedByName;
                      const accessKind = inferToolAccessKind(toolName);
                      return (
                        <button
                          key={toolName}
                          type="button"
                          onClick={() => toggleValue(toolName)}
                          className="flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs text-[var(--text)] hover:bg-white/10"
                        >
                          <CheckboxBox checked={isSelected || allSelected} />
                          <span
                            className={`min-w-0 flex-1 truncate font-mono text-[11px] ${
                              allSelected ? 'text-[var(--muted-foreground)]' : 'text-[var(--text)]'
                            }`}
                          >
                            {shortName}
                          </span>
                          <AccessKindIcon access={accessKind} />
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

      {showContextTier && (
        <div className="flex items-center justify-between gap-3 border-t border-[var(--border)] bg-[var(--bg)]/40 px-3 py-2">
          <span className="text-[11px] font-medium text-[var(--muted-foreground)]">
            Default context tier
          </span>
          <div className="inline-flex gap-0.5 rounded-md border border-[var(--border)] bg-[var(--bg)] p-0.5">
            {parentPolicyId && (
              <div className="group relative">
                <button
                  type="button"
                  role="tab"
                  aria-selected={defaultContextTier === null}
                  onClick={() => setDefaultContextTier(null)}
                  className={`inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] transition-all ${
                    defaultContextTier === null
                      ? 'bg-white/15 font-medium text-[var(--text)] shadow-sm ring-1 ring-white/15'
                      : 'text-[var(--muted-foreground)] hover:bg-white/5 hover:text-[var(--text)]'
                  }`}
                >
                  Inherit
                </button>
                <div className="pointer-events-none absolute bottom-full right-0 z-40 mb-1.5 w-52 rounded-md border border-[var(--border)] bg-[var(--side)] px-2.5 py-1.5 text-[10px] leading-snug text-[var(--text)] opacity-0 shadow-lg transition-opacity group-hover:opacity-100">
                  Inherit context tier from parent policy (or Standard if unset).
                </div>
              </div>
            )}
            {(
              [
                ['compact', 'Tool names only upfront · bare JSON types on search_tools · 4 KB output cap.'],
                ['standard', 'Built-in tool schemas upfront · descriptions without examples · 16 KB output cap.'],
                ['full', 'Full tool schemas including examples · 64 KB output cap.'],
              ] as const
            ).map(([tier, desc]) => {
              const active = defaultContextTier === tier;
              return (
                <div key={tier} className="group relative">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setDefaultContextTier(tier)}
                    className={`inline-flex items-center gap-1 rounded px-2.5 py-1 text-[11px] capitalize transition-all ${
                      active
                        ? 'bg-white/15 font-medium text-[var(--text)] shadow-sm ring-1 ring-white/15'
                        : 'text-[var(--muted-foreground)] hover:bg-white/5 hover:text-[var(--text)]'
                    }`}
                  >
                    {tier}
                  </button>
                  <div className="pointer-events-none absolute bottom-full right-0 z-40 mb-1.5 w-56 rounded-md border border-[var(--border)] bg-[var(--side)] px-2.5 py-1.5 text-[10px] leading-snug text-[var(--text)] opacity-0 shadow-lg transition-opacity group-hover:opacity-100">
                    {desc}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <div className="flex items-center justify-between gap-3 border-t border-[var(--border)] bg-[var(--bg)]/40 px-3 py-2">
        <span className="text-[11px] font-medium text-[var(--muted-foreground)]">
          {focusedPatterns.length > 0
            ? `Selected tools permission (${focusedPatterns.length})`
            : 'Fallback permission'}
        </span>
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
          disabled={disabled || (selectedPatterns.length === 0 && !parentPolicyId)}
          onClick={() => void handleSave()}
        >
          Save tool policy
        </Button>
      </div>
    </div>
  );

  return (
    <div className="space-y-2.5">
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
                      const parsed = parsePattern(pat, catalogSources);
                      return (
                        <span
                          key={pat}
                          title={pat}
                          className="inline-flex shrink-0 items-center gap-1 rounded border border-[var(--border)] bg-[var(--bg)] py-0.5 pl-1 pr-1.5 font-mono text-[10px] text-[var(--text)]"
                        >
                          <ProviderBadgeAvatar
                            name={parsed.providerName}
                            icon={parsed.icon}
                          />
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
                        disabled={policy.isDefault}
                        onClick={() => {
                          setOpenMenuPolicyId(null);
                          void onSetDefault(policy.id);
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
                          void onDeletePolicy(policy.id);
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

            <AnimatedCollapse open={isEditing}>
              {renderEditCardBody()}
            </AnimatedCollapse>
          </div>
        );
      })}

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
            disabled={disabled}
            onClick={openEditorForNew}
            className="flex w-full items-center justify-between gap-2 px-2.5 py-2 text-left text-xs text-[var(--muted-foreground)] hover:text-[var(--text)] disabled:opacity-50"
          >
            <span>+ Add tool policy...</span>
            <ChevronDown size={13} />
          </button>
        )}

        <AnimatedCollapse open={editingPolicyId === 'new'}>
          {renderEditCardBody()}
        </AnimatedCollapse>
      </div>
    </div>
  );
}
