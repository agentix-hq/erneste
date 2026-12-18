import { useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronRight,
  Eye,
  Pencil,
  ShieldCheck,
  Sparkles,
  Star,
} from 'lucide-react';
import { Button } from '../../../components/ui/button';
import { Badge } from '../../../components/ui/badge';

interface MetaToolItem {
  id: string;
  capability: string;
  toolName: string;
  description: string;
  access: 'read' | 'write';
}

const ERNESTE_META_TOOLS: MetaToolItem[] = [
  {
    id: 'erneste-meta.list_profiles',
    capability: 'profiles.read',
    toolName: 'list_profiles',
    description: 'List configured Erneste Agent Profiles',
    access: 'read',
  },
  {
    id: 'erneste-meta.upsert_profile',
    capability: 'profiles.write',
    toolName: 'upsert_profile',
    description: 'Create or update an Erneste Agent Profile',
    access: 'write',
  },
  {
    id: 'erneste-meta.list_tools',
    capability: 'tools.read',
    toolName: 'list_tools',
    description: 'List registered MCP servers, plugins, and registries',
    access: 'read',
  },
  {
    id: 'erneste-meta.manage_tools',
    capability: 'tools.write',
    toolName: 'manage_tools',
    description: 'Register or update MCP servers and plugins',
    access: 'write',
  },
  {
    id: 'erneste-meta.list_connectors',
    capability: 'connectors.read',
    toolName: 'list_connectors',
    description: 'List connected personal-machine MCP Connectors',
    access: 'read',
  },
  {
    id: 'erneste-meta.list_permissions',
    capability: 'permissions.read',
    toolName: 'list_permissions',
    description: 'Inspect agent Tool Policies and permission rules',
    access: 'read',
  },
  {
    id: 'erneste-meta.manage_permissions',
    capability: 'permissions.write',
    toolName: 'manage_permissions',
    description: 'Create or modify agent Tool Policies and rules',
    access: 'write',
  },
];

const READ_ONLY_IDS = ERNESTE_META_TOOLS.filter((t) => t.access === 'read').map(
  (t) => t.id,
);
const ALL_IDS = ERNESTE_META_TOOLS.map((t) => t.id);

export function ErnesteMetaToolProviderProposalPage() {
  const [beforeCaps, setBeforeCaps] = useState<string[]>([
    'profiles.read',
    'tools.read',
    'connectors.read',
  ]);
  const [selectedTools, setSelectedTools] = useState<string[]>([
    'erneste-meta.list_profiles',
    'erneste-meta.list_tools',
    'erneste-meta.list_connectors',
  ]);
  const [metaExpanded, setMetaExpanded] = useState(true);
  const [haExpanded, setHaExpanded] = useState(false);

  const toggleTool = (id: string) => {
    setSelectedTools((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  return (
    <div className="mx-auto max-w-4xl space-y-8 p-6">
      <div className="space-y-2">
        <div className="flex items-center gap-2">
          <Badge variant="outline">Proposal</Badge>
          <span className="text-xs text-[var(--muted-foreground)]">
            Target: AgentProfileModal.tsx &amp; ToolPolicyEditor.tsx
          </span>
        </div>
        <h1 className="text-2xl font-semibold tracking-tight text-[var(--text)]">
          Erneste-Meta inside Tool Provider Display
        </h1>
        <p className="text-sm text-[var(--muted-foreground)]">
          Moves the standalone <strong>Erneste-Meta capabilities</strong> pill
          section into the unified Tool Provider list inside{' '}
          <code>ToolPolicyEditor</code>, and migrates pre-Tool-Policy agents
          (legacy <code>permission_rules</code> +{' '}
          <code>meta_capabilities_json</code>) into a default{' '}
          <strong>Default</strong> Tool Policy on upgrade.
        </p>
      </div>

      {/* BEFORE */}
      <section className="space-y-3">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-[var(--muted-foreground)]">
          Before — Separate Erneste-Meta section in AgentProfileModal
        </h2>
        <div className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-4">
          <div className="mb-2 flex items-center justify-between gap-2">
            <h3 className="text-sm font-medium text-[var(--text)]">
              Erneste-Meta capabilities
            </h3>
            <div className="flex gap-1.5">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setBeforeCaps([])}
              >
                None
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() =>
                  setBeforeCaps(
                    ERNESTE_META_TOOLS.filter((t) => t.access === 'read').map(
                      (t) => t.capability,
                    ),
                  )
                }
              >
                Read-only
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() =>
                  setBeforeCaps(ERNESTE_META_TOOLS.map((t) => t.capability))
                }
              >
                All (Omni)
              </Button>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {ERNESTE_META_TOOLS.map((item) => {
              const active = beforeCaps.includes(item.capability);
              return (
                <button
                  key={item.capability}
                  type="button"
                  onClick={() =>
                    setBeforeCaps((prev) =>
                      active
                        ? prev.filter((c) => c !== item.capability)
                        : [...prev, item.capability],
                    )
                  }
                  className="rounded-full border px-2.5 py-1 text-xs transition-colors"
                  style={{
                    borderColor: active ? 'var(--accent)' : 'var(--border)',
                    background: active ? 'var(--accent)' : 'transparent',
                    color: active ? '#fff' : 'var(--muted)',
                  }}
                >
                  {item.capability}
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* AFTER */}
      <section className="space-y-3">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-[var(--muted-foreground)]">
          After — Unified Built-in Plugin Provider in ToolPolicyEditor
        </h2>
        <div className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--card)]">
          {/* Policy Header */}
          <div className="flex items-center justify-between border-b border-[var(--border)] bg-[var(--side)] px-3.5 py-2.5">
            <div className="flex items-center gap-2">
              <ShieldCheck size={14} className="text-[var(--accent)]" />
              <span className="text-sm font-semibold text-[var(--text)]">
                Default
              </span>
              <span className="inline-flex items-center gap-1 rounded-full bg-[var(--accent)]/15 px-2 py-0.5 text-[10px] font-medium text-[var(--accent)]">
                <Star size={10} /> Default policy
              </span>
            </div>
            <span className="text-xs text-[var(--muted-foreground)]">
              {selectedTools.length} selected
            </span>
          </div>

          {/* Selected Chips */}
          <div className="flex flex-wrap gap-1.5 border-b border-[var(--border)] px-3.5 py-2.5">
            {selectedTools.length === 0 ? (
              <span className="text-xs text-[var(--muted-foreground)]">
                No tools selected yet. Choose tools from a provider below.
              </span>
            ) : (
              selectedTools.map((id) => {
                const shortName = id.replace(/^erneste-meta\./, '');
                return (
                  <span
                    key={id}
                    className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--side)] px-2 py-0.5 text-xs text-[var(--text)]"
                  >
                    <span className="inline-flex h-4 w-4 items-center justify-center rounded bg-[var(--accent)]/20 text-[9px] font-semibold text-[var(--accent)]">
                      EM
                    </span>
                    <span className="font-mono">{shortName}</span>
                  </span>
                );
              })
            )}
          </div>

          {/* Provider List */}
          <div className="divide-y divide-[var(--border)]">
            {/* Erneste Meta Provider */}
            <div>
              <div className="flex items-center justify-between gap-2 bg-[var(--side)]/70 px-3 py-2">
                <button
                  type="button"
                  onClick={() => setMetaExpanded((v) => !v)}
                  className="flex min-w-0 items-center gap-2 text-left"
                >
                  {metaExpanded ? (
                    <ChevronDown size={14} className="text-[var(--muted)]" />
                  ) : (
                    <ChevronRight size={14} className="text-[var(--muted)]" />
                  )}
                  <span className="inline-flex h-5 w-5 items-center justify-center rounded bg-[var(--accent)]/20 text-[10px] font-semibold text-[var(--accent)]">
                    <Sparkles size={11} />
                  </span>
                  <span className="text-xs font-semibold text-[var(--text)]">
                    Erneste Meta
                  </span>
                  <span className="text-[11px] text-[var(--muted-foreground)]">
                    ({selectedTools.length}/{ERNESTE_META_TOOLS.length})
                  </span>
                  <Badge variant="outline" className="px-1.5 py-0 text-[10px]">
                    BUILT-IN
                  </Badge>
                </button>
                <div className="flex items-center gap-1">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-6 px-2 text-[11px]"
                    onClick={() => setSelectedTools([])}
                  >
                    None
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-6 px-2 text-[11px]"
                    onClick={() => setSelectedTools(READ_ONLY_IDS)}
                  >
                    Read-only
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-6 px-2 text-[11px]"
                    onClick={() => setSelectedTools(ALL_IDS)}
                  >
                    All (Omni)
                  </Button>
                </div>
              </div>

              {metaExpanded && (
                <div className="divide-y divide-[var(--border)]/60">
                  {ERNESTE_META_TOOLS.map((tool) => {
                    const checked = selectedTools.includes(tool.id);
                    return (
                      <label
                        key={tool.id}
                        className="flex cursor-pointer items-start gap-2.5 px-3 py-2 text-xs transition-colors hover:bg-[var(--side)]/50"
                      >
                        <button
                          type="button"
                          role="checkbox"
                          aria-checked={checked}
                          onClick={() => toggleTool(tool.id)}
                          className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors"
                          style={{
                            borderColor: checked
                              ? 'var(--accent)'
                              : 'var(--border)',
                            background: checked
                              ? 'var(--accent)'
                              : 'transparent',
                            color: '#fff',
                          }}
                        >
                          {checked && <Check size={11} />}
                        </button>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-medium text-[var(--text)]">
                              {tool.toolName}
                            </span>
                            <span className="rounded bg-[var(--side)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--muted-foreground)]">
                              {tool.capability}
                            </span>
                          </div>
                          <p className="mt-0.5 text-[11px] text-[var(--muted-foreground)]">
                            {tool.description}
                          </p>
                        </div>
                        <span
                          title={tool.access === 'read' ? 'Read-only' : 'Write'}
                          className="mt-0.5 shrink-0"
                        >
                          {tool.access === 'read' ? (
                            <Eye size={13} className="text-[var(--muted)]" />
                          ) : (
                            <Pencil size={13} className="text-amber-500" />
                          )}
                        </span>
                      </label>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Sibling provider for context */}
            <div>
              <button
                type="button"
                onClick={() => setHaExpanded((v) => !v)}
                className="flex w-full items-center justify-between bg-[var(--side)]/40 px-3 py-2 text-left"
              >
                <div className="flex items-center gap-2">
                  {haExpanded ? (
                    <ChevronDown size={14} className="text-[var(--muted)]" />
                  ) : (
                    <ChevronRight size={14} className="text-[var(--muted)]" />
                  )}
                  <span className="inline-flex h-5 w-5 items-center justify-center rounded bg-[var(--side)] text-[10px] font-semibold text-[var(--muted)]">
                    HA
                  </span>
                  <span className="text-xs font-semibold text-[var(--text)]">
                    Home Assistant
                  </span>
                  <span className="text-[11px] text-[var(--muted-foreground)]">
                    (0/12)
                  </span>
                  <Badge variant="outline" className="px-1.5 py-0 text-[10px]">
                    MCP
                  </Badge>
                </div>
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* LEGACY MIGRATION */}
      <section className="space-y-2 rounded-xl border border-[var(--border)] bg-[var(--side)] p-4">
        <h2 className="text-sm font-semibold text-[var(--text)]">
          Upgrade Migration → <code>Default</code> Tool Policy
        </h2>
        <p className="text-xs text-[var(--muted-foreground)]">
          When upgrading from a pre-Tool-Policies database, any Agent Profile
          with zero rows in <code>tool_policies</code> automatically receives a
          default policy named <strong>Default</strong> (
          <code>is_default = 1</code>) combining:
        </p>
        <ul className="list-disc space-y-1 pl-5 text-xs text-[var(--muted-foreground)]">
          <li>
            All legacy <code>permission_rules</code> for that agent (preserving
            each rule&apos;s <code>tool_pattern</code> and{' '}
            <code>action</code>).
          </li>
          <li>
            All legacy <code>meta_capabilities_json</code> entries mapped to{' '}
            <code>erneste-meta.*</code> tool rules with <code>allow</code>.
          </li>
        </ul>
      </section>
    </div>
  );
}
