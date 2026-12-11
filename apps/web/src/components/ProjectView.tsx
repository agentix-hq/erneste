import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  FolderOpen,
  MessageSquarePlus,
  Pin,
  PinOff,
  Trash2,
  Filter,
  RotateCcw,
  Pencil,
  EyeOff,
  Archive,
  MessageSquare,
  Bot,
  X,
} from 'lucide-react';
import {
  ernesteApi,
  type AgentProfile,
  type Project,
  type ResolvedProjectAgent,
  type Session,
  type SessionFilterCriteria,
  type SessionFilterPreset,
} from '../lib/api';
import { Tabs, TabsContent, TabsList, TabsTrigger } from './ui/tabs';
import { Button } from './ui/button';
import { Badge } from './ui/badge';
import { Input } from './ui/input';
import { Textarea } from './ui/textarea';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogOverlay,
  DialogPortal,
  DialogTitle,
} from './ui/dialog';
import { HatIcon } from './HatIcon';
import { SessionFiltersBar } from './SessionFiltersBar';

export interface ProjectViewProps {
  project: Project;
  projects: Project[];
  globalAgents: AgentProfile[];
  filterPresets: SessionFilterPreset[];
  onOpenSession: (sessionId: string) => void;
  onNewSessionInProject: (projectId: string) => void;
  onOpenProjectFiles: (projectId: string) => void;
  onProjectUpdated: (project: Project) => void;
  onProjectDeleted: (projectId: string) => void;
  onPresetsChanged?: () => void;
  onError?: (message: string) => void;
}

export function ProjectView({
  project,
  projects,
  globalAgents,
  filterPresets,
  onOpenSession,
  onNewSessionInProject,
  onOpenProjectFiles,
  onProjectUpdated,
  onProjectDeleted,
  onPresetsChanged,
  onError,
}: ProjectViewProps) {
  const [sessions, setSessions] = useState<Session[]>([]);
  const [resolvedAgents, setResolvedAgents] = useState<ResolvedProjectAgent[]>([]);
  const [removedAgents, setRemovedAgents] = useState<ResolvedProjectAgent[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  // Session filter state (scoped to this project)
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [activePresetId, setActivePresetId] = useState<string | null>(null);
  const [activeCriteria, setActiveCriteria] = useState<SessionFilterCriteria>({});

  // Delete project confirmation dialog
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);

  // Edit agent override modal
  const [editingAgent, setEditingAgent] = useState<ResolvedProjectAgent | null>(null);
  const [overrideName, setOverrideName] = useState('');
  const [overrideHarness, setOverrideHarness] = useState('');
  const [overrideModel, setOverrideModel] = useState('');
  const [overrideTier, setOverrideTier] = useState('');
  const [overrideInstructions, setOverrideInstructions] = useState('');

  const reportError = useCallback(
    (err: unknown) => {
      onError?.(err instanceof Error ? err.message : String(err));
    },
    [onError],
  );

  const loadProjectData = useCallback(async () => {
    setLoading(true);
    try {
      const [sessionsRes, agentsRes] = await Promise.all([
        ernesteApi.sessions.list({
          projectIds: [project.id],
          agentProfileIds: activeCriteria.agentProfileIds,
          statuses: activeCriteria.statuses,
        }),
        ernesteApi.projects.agents.list(project.id),
      ]);
      setSessions((sessionsRes.sessions ?? []) as Session[]);
      const allReturned = agentsRes.agents ?? [];
      if (agentsRes.removedAgents) {
        setResolvedAgents(allReturned.filter((a) => !a.removed));
        setRemovedAgents(agentsRes.removedAgents);
      } else {
        setResolvedAgents(allReturned.filter((a) => !a.removed));
        const activeIds = new Set(allReturned.filter((a) => !a.removed).map((a) => a.id));
        const explicitlyRemoved = allReturned.filter((a) => a.removed);
        if (explicitlyRemoved.length > 0) {
          setRemovedAgents(explicitlyRemoved);
        } else {
          // Derive removed agents by comparing globalAgents against resolved list
          setRemovedAgents(
            globalAgents
              .filter((g) => !activeIds.has(g.id))
              .map((g) => ({
                ...g,
                isOverridden: true,
                overriddenFields: ['removed'],
                removed: true,
              })),
          );
        }
      }
    } catch (err) {
      reportError(err);
    } finally {
      setLoading(false);
    }
  }, [project.id, activeCriteria, globalAgents, reportError]);

  useEffect(() => {
    void loadProjectData();
  }, [loadProjectData]);

  const hasActiveFilter = useMemo(
    () =>
      Boolean(
        activePresetId ||
          (activeCriteria.agentProfileIds && activeCriteria.agentProfileIds.length > 0) ||
          (activeCriteria.statuses && activeCriteria.statuses.length > 0),
      ),
    [activePresetId, activeCriteria],
  );

  async function handleTogglePin() {
    setBusy(true);
    try {
      const { project: updated } = await ernesteApi.projects.update(project.id, {
        pinned: !project.pinned,
      });
      onProjectUpdated(updated);
    } catch (err) {
      reportError(err);
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteProject() {
    setBusy(true);
    try {
      await ernesteApi.projects.delete(project.id);
      setDeleteConfirmOpen(false);
      onProjectDeleted(project.id);
    } catch (err) {
      reportError(err);
    } finally {
      setBusy(false);
    }
  }

  function openOverrideModal(agent: ResolvedProjectAgent) {
    setEditingAgent(agent);
    setOverrideName(agent.name);
    setOverrideHarness(agent.defaultHarness);
    setOverrideModel(agent.defaultModel);
    setOverrideTier(agent.contextTier);
    setOverrideInstructions(agent.instructions);
  }

  async function handleSaveOverride() {
    if (!editingAgent) return;
    const globalBase = globalAgents.find((a) => a.id === editingAgent.id);
    const overrides: Record<string, string> = {};
    if (!globalBase || overrideName !== globalBase.name) overrides.name = overrideName;
    if (!globalBase || overrideHarness !== globalBase.defaultHarness)
      overrides.defaultHarness = overrideHarness;
    if (!globalBase || overrideModel !== globalBase.defaultModel)
      overrides.defaultModel = overrideModel;
    if (!globalBase || overrideTier !== globalBase.contextTier)
      overrides.contextTier = overrideTier;
    if (!globalBase || overrideInstructions !== globalBase.instructions)
      overrides.instructions = overrideInstructions;

    setBusy(true);
    try {
      await ernesteApi.projects.agents.upsertOverride(project.id, editingAgent.id, {
        removed: false,
        overrides,
      });
      setEditingAgent(null);
      await loadProjectData();
    } catch (err) {
      reportError(err);
    } finally {
      setBusy(false);
    }
  }

  async function handleRemoveAgent(agentId: string) {
    setBusy(true);
    try {
      await ernesteApi.projects.agents.upsertOverride(project.id, agentId, { removed: true });
      await loadProjectData();
    } catch (err) {
      reportError(err);
    } finally {
      setBusy(false);
    }
  }

  async function handleResetAgent(agentId: string) {
    setBusy(true);
    try {
      await ernesteApi.projects.agents.resetOverride(project.id, agentId);
      await loadProjectData();
    } catch (err) {
      reportError(err);
    } finally {
      setBusy(false);
    }
  }

  async function handleSavePreset(input: {
    name: string;
    criteria: SessionFilterCriteria;
    isDefault: boolean;
  }) {
    try {
      const { filter } = await ernesteApi.sessionFilters.create(input);
      setActivePresetId(filter.id);
      setActiveCriteria(filter.criteria);
      onPresetsChanged?.();
    } catch (err) {
      reportError(err);
    }
  }

  async function handleDeletePreset(id: string) {
    try {
      await ernesteApi.sessionFilters.delete(id);
      if (activePresetId === id) {
        setActivePresetId(null);
        setActiveCriteria({});
      }
      onPresetsChanged?.();
    } catch (err) {
      reportError(err);
    }
  }

  async function handleToggleDefaultPreset(preset: SessionFilterPreset) {
    try {
      await ernesteApi.sessionFilters.update(preset.id, { isDefault: !preset.isDefault });
      onPresetsChanged?.();
    } catch (err) {
      reportError(err);
    }
  }

  const agentMap = useMemo(() => {
    const map = new Map<string, AgentProfile>();
    for (const a of globalAgents) map.set(a.id, a);
    for (const a of resolvedAgents) map.set(a.id, a);
    return map;
  }, [globalAgents, resolvedAgents]);

  return (
    <div className="flex h-full flex-col overflow-hidden bg-[var(--bg)] text-[var(--text)]">
      {/* Header */}
      <header className="flex flex-wrap items-start justify-between gap-4 border-b border-[var(--border)] px-6 py-5">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2.5">
            <span
              className="inline-block size-3 shrink-0 rounded-full"
              style={{ backgroundColor: project.color || 'var(--accent)' }}
            />
            <h1 className="truncate font-['Instrument_Serif',serif] text-2xl font-normal tracking-tight">
              {project.name}
            </h1>
            {project.archived && (
              <Badge className="border border-[var(--border)] text-[var(--muted)]">Archived</Badge>
            )}
          </div>
          {project.description && (
            <p className="mt-1 max-w-2xl text-xs text-[var(--muted)]">{project.description}</p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={() => void handleTogglePin()}
            title={project.pinned ? 'Unpin from sidebar' : 'Pin to sidebar'}
          >
            {project.pinned ? <PinOff size={14} /> : <Pin size={14} />}
            <span>{project.pinned ? 'Unpin' : 'Pin'}</span>
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => onOpenProjectFiles(project.id)}
          >
            <FolderOpen size={14} />
            <span>Project Files</span>
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={() => onNewSessionInProject(project.id)}
          >
            <MessageSquarePlus size={14} />
            <span>New Session in Project</span>
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            disabled={busy}
            onClick={() => setDeleteConfirmOpen(true)}
            aria-label="Delete project"
            title="Delete project"
            className="text-[var(--muted)] hover:text-red-400"
          >
            <Trash2 size={15} />
          </Button>
        </div>
      </header>

      {/* Main Content Tabs */}
      <Tabs defaultValue="sessions" className="flex flex-1 flex-col overflow-hidden">
        <div className="flex items-center justify-between border-b border-[var(--border)] px-6 py-2">
          <TabsList className="inline-flex items-center gap-1">
            <TabsTrigger value="sessions" className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium">
              <MessageSquare size={14} />
              <span>Sessions</span>
              <span className="ml-0.5 text-[11px] text-[var(--muted)]">({sessions.length})</span>
            </TabsTrigger>
            <TabsTrigger value="agents" className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium">
              <Bot size={14} />
              <span>Agents</span>
              <span className="ml-0.5 text-[11px] text-[var(--muted)]">({resolvedAgents.length})</span>
            </TabsTrigger>
          </TabsList>
        </div>

        {/* Sessions Tab */}
        <TabsContent value="sessions" className="flex-1 overflow-y-auto px-6 py-4">
          <div className="mb-3 flex items-center justify-between">
            <div className="text-xs font-medium text-[var(--muted)]">Project Sessions</div>
            <button
              type="button"
              onClick={() => setFiltersOpen((v) => !v)}
              aria-expanded={filtersOpen}
              className={
                'relative inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs transition-colors ' +
                (filtersOpen || hasActiveFilter
                  ? 'border-[var(--accent)] bg-[var(--accent)]/10 text-[var(--text)]'
                  : 'border-[var(--border)] bg-[var(--card)] text-[var(--muted)] hover:text-[var(--text)]')
              }
            >
              <Filter size={12} />
              <span>Filter</span>
              {hasActiveFilter && (
                <span
                  className="size-1.5 rounded-full bg-[var(--accent)]"
                  aria-label="Filter active"
                />
              )}
            </button>
          </div>

          <div className="mb-3">
            <SessionFiltersBar
              open={filtersOpen}
              presets={filterPresets}
              activePresetId={activePresetId}
              activeCriteria={activeCriteria}
              projects={projects}
              agents={globalAgents}
              hideProjectPicker={true}
              onSelectPreset={(preset) => {
                if (!preset) {
                  setActivePresetId(null);
                  setActiveCriteria({});
                } else {
                  setActivePresetId(preset.id);
                  setActiveCriteria({
                    agentProfileIds: preset.criteria.agentProfileIds,
                    statuses: preset.criteria.statuses,
                  });
                }
              }}
              onApplyCustom={(criteria) => {
                setActivePresetId(null);
                setActiveCriteria(criteria);
              }}
              onSavePreset={handleSavePreset}
              onDeletePreset={handleDeletePreset}
              onToggleDefaultPreset={handleToggleDefaultPreset}
              onClear={() => {
                setActivePresetId(null);
                setActiveCriteria({});
              }}
            />
          </div>

          {loading ? (
            <div className="py-12 text-center text-xs text-[var(--muted)]">Loading sessions...</div>
          ) : sessions.length === 0 ? (
            <div className="rounded-lg border border-dashed border-[var(--border)] p-8 text-center">
              <p className="text-xs text-[var(--muted)]">
                {hasActiveFilter
                  ? 'No sessions match the current filter.'
                  : 'No sessions in this project yet.'}
              </p>
              {!hasActiveFilter && (
                <Button
                  type="button"
                  size="sm"
                  className="mt-3"
                  onClick={() => onNewSessionInProject(project.id)}
                >
                  <MessageSquarePlus size={14} />
                  <span>Start a session</span>
                </Button>
              )}
            </div>
          ) : (
            <div className="space-y-2">
              {sessions.map((session) => {
                const agent = agentMap.get(session.agentProfileId);
                return (
                  <button
                    key={session.id}
                    type="button"
                    onClick={() => onOpenSession(session.id)}
                    className="flex w-full items-center justify-between gap-3 rounded-lg border border-[var(--border)] bg-[var(--card)] px-4 py-3 text-left transition-colors hover:border-[var(--accent)]/60"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      {agent && (
                        <HatIcon color={agent.hatColor} glyph={agent.hatGlyph} size={22} />
                      )}
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="truncate text-xs font-medium text-[var(--text)]">
                            {session.title || 'Untitled session'}
                          </span>
                          {session.archived && (
                            <Badge className="inline-flex items-center gap-1 border border-[var(--border)] text-[10px] text-[var(--muted)]">
                              <Archive size={10} />
                              Archived
                            </Badge>
                          )}
                        </div>
                        <div className="mt-0.5 flex items-center gap-2 text-[11px] text-[var(--muted)]">
                          <span>{agent?.name ?? session.agentProfileId}</span>
                          <span>·</span>
                          <span>{session.harness}</span>
                          {session.model && (
                            <>
                              <span>·</span>
                              <span className="truncate">{session.model}</span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>
                    <span className="shrink-0 text-[11px] text-[var(--muted)]">
                      {new Date(session.updatedAt).toLocaleDateString()}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </TabsContent>

        {/* Agents Tab */}
        <TabsContent value="agents" className="flex-1 overflow-y-auto px-6 py-4">
          <div className="mb-3 text-xs text-[var(--muted)]">
            Projects inherit global Agent Profiles by reference. Overrides and removals here apply
            only to <strong className="text-[var(--text)]">{project.name}</strong> and never mutate
            the global Agent Profile.
          </div>

          {loading ? (
            <div className="py-12 text-center text-xs text-[var(--muted)]">Loading agents...</div>
          ) : (
            <div className="space-y-6">
              <div className="grid gap-3 sm:grid-cols-2">
                {resolvedAgents.map((agent) => (
                  <div
                    key={agent.id}
                    className="flex flex-col justify-between rounded-lg border border-[var(--border)] bg-[var(--card)] p-4"
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2.5">
                          <HatIcon color={agent.hatColor} glyph={agent.hatGlyph} size={24} />
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="truncate text-xs font-semibold text-[var(--text)]">
                                {agent.name}
                              </span>
                              {agent.isOverridden && (
                                <Badge className="border border-[var(--accent)]/50 bg-[var(--accent)]/15 text-[10px] text-[var(--accent)]">
                                  Overridden
                                </Badge>
                              )}
                            </div>
                            <div className="text-[11px] text-[var(--muted)]">
                              {agent.defaultHarness} · {agent.defaultModel} · {agent.contextTier}
                            </div>
                          </div>
                        </div>
                      </div>
                      {agent.description && (
                        <p className="mt-2 line-clamp-2 text-[11px] text-[var(--muted)]">
                          {agent.description}
                        </p>
                      )}
                      {agent.isOverridden && agent.overriddenFields.length > 0 && (
                        <div className="mt-2 text-[10px] text-[var(--muted)]">
                          Local overrides: {agent.overriddenFields.join(', ')}
                        </div>
                      )}
                    </div>

                    <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-[var(--border)] pt-3">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={busy}
                        onClick={() => openOverrideModal(agent)}
                      >
                        <Pencil size={12} />
                        <span>Edit Override</span>
                      </Button>
                      {agent.isOverridden && (
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          disabled={busy}
                          onClick={() => void handleResetAgent(agent.id)}
                        >
                          <RotateCcw size={12} />
                          <span>Reset to Global</span>
                        </Button>
                      )}
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        disabled={busy}
                        onClick={() => void handleRemoveAgent(agent.id)}
                        className="ml-auto text-[var(--muted)] hover:text-red-400"
                      >
                        <EyeOff size={12} />
                        <span>Remove from Project</span>
                      </Button>
                    </div>
                  </div>
                ))}
              </div>

              {removedAgents.length > 0 && (
                <div>
                  <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">
                    Removed from Project ({removedAgents.length})
                  </h2>
                  <div className="space-y-2">
                    {removedAgents.map((agent) => (
                      <div
                        key={agent.id}
                        className="flex items-center justify-between gap-3 rounded-lg border border-dashed border-[var(--border)] bg-[var(--card)]/50 px-4 py-2.5"
                      >
                        <div className="flex min-w-0 items-center gap-2.5 opacity-75">
                          <HatIcon color={agent.hatColor} glyph={agent.hatGlyph} size={20} />
                          <span className="truncate text-xs text-[var(--text)]">{agent.name}</span>
                        </div>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={busy}
                          onClick={() => void handleResetAgent(agent.id)}
                        >
                          <RotateCcw size={12} />
                          <span>Restore</span>
                        </Button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </TabsContent>
      </Tabs>

      {/* Edit Override Modal */}
      <Dialog
        open={Boolean(editingAgent)}
        onOpenChange={(open) => {
          if (!open && !busy) setEditingAgent(null);
        }}
      >
        <DialogPortal>
          <DialogOverlay />
          <DialogContent className="fixed left-1/2 top-1/2 z-50 w-[min(92vw,520px)] -translate-x-1/2 -translate-y-1/2 rounded-xl border border-[var(--border)] bg-[var(--card)] p-5 shadow-2xl">
            <div className="mb-4 flex items-center justify-between">
              <div>
                <DialogTitle className="text-sm font-semibold">
                  Edit Project Agent Override
                </DialogTitle>
                <DialogDescription className="mt-0.5 text-xs">
                  Changes apply only inside {project.name} and do not modify the global profile.
                </DialogDescription>
              </div>
              <DialogClose asChild>
                <button
                  type="button"
                  aria-label="Close"
                  className="rounded p-1 text-[var(--muted)] hover:text-[var(--text)]"
                >
                  <X size={16} />
                </button>
              </DialogClose>
            </div>

            <div className="space-y-3 text-xs">
              <label className="block space-y-1">
                <span className="text-[var(--muted)]">Name</span>
                <Input
                  value={overrideName}
                  onChange={(e) => setOverrideName(e.target.value)}
                />
              </label>
              <div className="grid grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="text-[var(--muted)]">Default Harness</span>
                  <Input
                    value={overrideHarness}
                    onChange={(e) => setOverrideHarness(e.target.value)}
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-[var(--muted)]">Default Model</span>
                  <Input
                    value={overrideModel}
                    onChange={(e) => setOverrideModel(e.target.value)}
                  />
                </label>
              </div>
              <label className="block space-y-1">
                <span className="text-[var(--muted)]">Context Tier</span>
                <select
                  value={overrideTier}
                  onChange={(e) => setOverrideTier(e.target.value)}
                  className="w-full rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 text-xs text-[var(--text)]"
                >
                  <option value="compact">compact</option>
                  <option value="standard">standard</option>
                  <option value="full">full</option>
                </select>
              </label>
              <label className="block space-y-1">
                <span className="text-[var(--muted)]">Instructions</span>
                <Textarea
                  rows={5}
                  value={overrideInstructions}
                  onChange={(e) => setOverrideInstructions(e.target.value)}
                />
              </label>
            </div>

            <div className="mt-5 flex items-center justify-end gap-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={busy}
                onClick={() => setEditingAgent(null)}
              >
                Cancel
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={busy}
                onClick={() => void handleSaveOverride()}
              >
                Save Override
              </Button>
            </div>
          </DialogContent>
        </DialogPortal>
      </Dialog>

      {/* Delete Project Confirmation Modal */}
      <Dialog
        open={deleteConfirmOpen}
        onOpenChange={(open) => {
          if (!open && !busy) setDeleteConfirmOpen(false);
        }}
      >
        <DialogPortal>
          <DialogOverlay />
          <DialogContent className="fixed left-1/2 top-1/2 z-50 w-[min(92vw,420px)] -translate-x-1/2 -translate-y-1/2 rounded-xl border border-[var(--border)] bg-[var(--card)] p-5 shadow-2xl">
            <DialogTitle className="text-sm font-semibold">
              Delete project &ldquo;{project.name}&rdquo;?
            </DialogTitle>
            <DialogDescription className="mt-2 text-xs leading-relaxed">
              This will permanently delete the project&apos;s persistent workspace files. All
              attached sessions will be marked as archived (read-only) and will remain viewable in
              your history.
            </DialogDescription>
            <div className="mt-5 flex items-center justify-end gap-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={busy}
                onClick={() => setDeleteConfirmOpen(false)}
              >
                Cancel
              </Button>
              <Button
                type="button"
                variant="destructive"
                size="sm"
                disabled={busy}
                onClick={() => void handleDeleteProject()}
              >
                Delete Project
              </Button>
            </div>
          </DialogContent>
        </DialogPortal>
      </Dialog>
    </div>
  );
}
