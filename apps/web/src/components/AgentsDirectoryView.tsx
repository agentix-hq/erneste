import { useMemo, useState } from 'react';
import { Pencil, Pin, PinOff, Plus, Route, Search, Trash2 } from 'lucide-react';
import type { Agent, RouterConfig } from '../lib/api';
import { HatIcon } from './HatIcon';
import { Button } from './ui/button';
import { Badge } from './ui/badge';
import { Input } from './ui/input';

export function AgentsDirectoryView({
  agents,
  routers,
  onStartAgentSession,
  onNewAgent,
  onEditAgent,
  onTogglePinAgent,
  onDeleteAgent,
  onStartRouterSession,
  onNewRouter,
  onEditRouter,
  onDeleteRouter,
}: {
  agents: Agent[];
  routers: RouterConfig[];
  onStartAgentSession: (agent: Agent) => void;
  onNewAgent: () => void;
  onEditAgent: (agent: Agent) => void;
  onTogglePinAgent: (agent: Agent) => void;
  onDeleteAgent: (agent: Agent) => void;
  onStartRouterSession: (router: RouterConfig) => void;
  onNewRouter: () => void;
  onEditRouter: (router: RouterConfig) => void;
  onDeleteRouter: (router: RouterConfig) => void;
}) {
  const [query, setQuery] = useState('');
  const normalized = query.trim().toLowerCase();

  const filteredAgents = useMemo(() => {
    if (!normalized) return agents;
    return agents.filter((a) =>
      `${a.name} ${a.description || ''} ${a.defaultHarness} ${a.defaultModel}`
        .toLowerCase()
        .includes(normalized),
    );
  }, [agents, normalized]);

  const filteredRouters = useMemo(() => {
    if (!normalized) return routers;
    return routers.filter((r) =>
      `${r.name} ${r.description || ''} ${r.engineType} ${r.harness}`
        .toLowerCase()
        .includes(normalized),
    );
  }, [routers, normalized]);

  return (
    <main className="flex min-h-0 flex-1 flex-col overflow-hidden bg-[var(--bg)] text-[var(--text)]">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--border)] px-6 py-5 sm:px-8">
        <div>
          <h1 className="font-['Instrument_Serif',Georgia,serif] text-3xl font-normal tracking-tight text-[var(--text)]">
            Agents &amp; Routers
          </h1>
          <p className="mt-0.5 text-xs text-[var(--muted)]">
            {agents.length} {agents.length === 1 ? 'agent profile' : 'agent profiles'}
            {routers.length > 0 ? ` · ${routers.length} ${routers.length === 1 ? 'router' : 'routers'}` : ''}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-56">
            <Search
              size={14}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--muted)]"
            />
            <Input
              aria-label="Filter agents and routers"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter by name…"
              className="h-8 pl-8 text-xs"
            />
          </div>
          <Button type="button" variant="secondary" size="sm" onClick={onNewRouter}>
            <Route size={13} />
            <span>New Router</span>
          </Button>
          <Button type="button" size="sm" onClick={onNewAgent}>
            <Plus size={14} />
            <span>New Agent</span>
          </Button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-6 py-6 sm:px-8">
        <div className="mx-auto max-w-4xl space-y-8">
          {/* Agent Profiles */}
          <section>
            <div className="mb-2.5 flex items-center justify-between">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--muted)]">
                Agent Profiles
              </h2>
            </div>

            {filteredAgents.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[var(--border)] px-6 py-10 text-center">
                <p className="text-xs text-[var(--muted)]">
                  {normalized ? `No agents matching "${query}".` : 'No agent profiles configured yet.'}
                </p>
                {!normalized && (
                  <Button type="button" size="sm" className="mt-3" onClick={onNewAgent}>
                    <Plus size={14} />
                    <span>Create first agent</span>
                  </Button>
                )}
              </div>
            ) : (
              <div className="divide-y divide-[var(--border)] overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--card)]">
                {filteredAgents.map((profile) => (
                  <div
                    key={profile.id}
                    className="group flex flex-wrap items-center justify-between gap-3 px-4 py-3 transition-colors hover:bg-[var(--surface-hover)]"
                  >
                    <button
                      type="button"
                      onClick={() => onStartAgentSession(profile)}
                      className="flex min-w-0 flex-1 items-center gap-3.5 text-left"
                    >
                      <span className="relative inline-flex shrink-0">
                        <HatIcon color={profile.hatColor} glyph={profile.hatGlyph} size={32} />
                        {profile.pinned && (
                          <span
                            className="absolute -bottom-0.5 -right-0.5 flex size-4 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--side)] text-[var(--accent)]"
                            title="Pinned to sidebar"
                          >
                            <Pin size={9} />
                          </span>
                        )}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="truncate text-[13.5px] font-medium text-[var(--text)]">
                            {profile.name}
                          </span>
                          <Badge className="text-[10.5px]">
                            {profile.defaultHarness === 'default' ? 'workspace default' : profile.defaultHarness}
                          </Badge>
                          <span className="text-[11px] text-[var(--muted)]">
                            {profile.contextTier}
                          </span>
                        </div>
                        {profile.description && (
                          <p className="mt-0.5 truncate text-xs text-[var(--muted)]">
                            {profile.description}
                          </p>
                        )}
                      </div>
                    </button>

                    <div className="flex shrink-0 items-center gap-1">
                      {profile.updatedAt && (
                        <span className="mr-2 hidden text-[11px] text-[var(--muted)] sm:inline">
                          {new Date(profile.updatedAt).toLocaleDateString()}
                        </span>
                      )}
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        onClick={() => onTogglePinAgent(profile)}
                        aria-label={profile.pinned ? `Unpin ${profile.name}` : `Pin ${profile.name}`}
                        title={profile.pinned ? 'Unpin from sidebar' : 'Pin to sidebar'}
                      >
                        {profile.pinned ? <PinOff size={14} /> : <Pin size={14} />}
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        onClick={() => onEditAgent(profile)}
                        aria-label={`Edit ${profile.name}`}
                        title="Edit profile"
                      >
                        <Pencil size={14} />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        onClick={() => onDeleteAgent(profile)}
                        aria-label={`Delete ${profile.name}`}
                        title="Delete profile"
                        className="hover:text-red-400"
                      >
                        <Trash2 size={14} />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Routers */}
          <section>
            <div className="mb-2.5 flex items-center justify-between">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--muted)]">
                Routers
              </h2>
            </div>

            {filteredRouters.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[var(--border)] px-6 py-8 text-center">
                <p className="text-xs text-[var(--muted)]">
                  {normalized
                    ? `No routers matching "${query}".`
                    : 'No routers configured. Add a router to automatically pick the best specialist agent.'}
                </p>
                {!normalized && (
                  <Button type="button" variant="secondary" size="sm" className="mt-3" onClick={onNewRouter}>
                    <Route size={13} />
                    <span>Add Router</span>
                  </Button>
                )}
              </div>
            ) : (
              <div className="divide-y divide-[var(--border)] overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--card)]">
                {filteredRouters.map((rt) => (
                  <div
                    key={rt.id}
                    className="group flex flex-wrap items-center justify-between gap-3 px-4 py-3 transition-colors hover:bg-[var(--surface-hover)]"
                  >
                    <button
                      type="button"
                      onClick={() => onStartRouterSession(rt)}
                      className="flex min-w-0 flex-1 items-center gap-3.5 text-left"
                    >
                      <span className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--accent-soft)] text-[var(--accent)]">
                        <Route size={16} />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="truncate text-[13.5px] font-medium text-[var(--text)]">
                            {rt.name}
                          </span>
                          <Badge className="text-[10.5px]">
                            {rt.engineType === 'jev'
                              ? 'Decision Model'
                              : rt.engineType === 'direct-openai'
                                ? 'Direct API'
                                : rt.harness}
                          </Badge>
                          {!rt.enabled && (
                            <Badge className="text-[10px] opacity-70">Disabled</Badge>
                          )}
                        </div>
                        {rt.description && (
                          <p className="mt-0.5 truncate text-xs text-[var(--muted)]">
                            {rt.description}
                          </p>
                        )}
                      </div>
                    </button>

                    <div className="flex shrink-0 items-center gap-1">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        onClick={() => onEditRouter(rt)}
                        aria-label={`Edit ${rt.name}`}
                        title="Edit router"
                      >
                        <Pencil size={14} />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        onClick={() => onDeleteRouter(rt)}
                        aria-label={`Delete ${rt.name}`}
                        title="Delete router"
                        className="hover:text-red-400"
                      >
                        <Trash2 size={14} />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
    </main>
  );
}
