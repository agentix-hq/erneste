import { useState } from 'react';
import { Sidebar } from '../../components/Sidebar';
import type { MarkerStatus } from '../../components/ui/marker';
import type {
  Agent,
  Project,
  Session,
  SessionFilterCriteria,
  SessionFilterPreset,
} from '../../lib/api';

const FIXTURE_AGENTS: Agent[] = [
  {
    id: 'ag_1',
    name: 'Architect',
    description: 'System design and refactoring',
    pinned: true,
    hatGlyph: 'compass',
    hatColor: '#6366f1',
  } as unknown as Agent,
  {
    id: 'ag_2',
    name: 'Debugger',
    description: 'Root-cause bug diagnosis',
    pinned: true,
    hatGlyph: 'bug',
    hatColor: '#f59e0b',
  } as unknown as Agent,
  {
    id: 'ag_3',
    name: 'Reviewer',
    description: 'Code and spec reviews',
    pinned: true,
    hatGlyph: 'shield-check',
    hatColor: '#10b981',
  } as unknown as Agent,
];

const FIXTURE_PROJECTS: Project[] = [
  {
    id: 'proj_1',
    name: 'Erneste Core',
    description: '',
    icon: 'rocket',
    pinned: true,
    archived: false,
    createdAt: '',
    updatedAt: '',
  } as Project,
  {
    id: 'proj_2',
    name: 'Homelab Ops',
    description: '',
    icon: 'server',
    pinned: true,
    archived: false,
    createdAt: '',
    updatedAt: '',
  } as Project,
];

const FIXTURE_SESSIONS: Session[] = [
  {
    id: 'sess_1',
    title: 'Refactor MCP gateway egress allowlist',
    agentProfileId: 'ag_1',
    archived: false,
    createdAt: '',
    updatedAt: '',
  } as Session,
  {
    id: 'sess_2',
    title: 'Add streaming retry backoff for Claude Code harness',
    agentProfileId: 'ag_2',
    archived: false,
    createdAt: '',
    updatedAt: '',
  } as Session,
  {
    id: 'sess_3',
    title: 'Migrate session filter presets to SQLite',
    agentProfileId: 'ag_1',
    archived: false,
    createdAt: '',
    updatedAt: '',
  } as Session,
  {
    id: 'sess_4',
    title: 'Fix sidebar resize handle jitter on narrow viewports',
    agentProfileId: 'ag_3',
    archived: false,
    createdAt: '',
    updatedAt: '',
  } as Session,
  {
    id: 'sess_5',
    title: 'Verify Docker sandbox socket permissions',
    agentProfileId: 'ag_2',
    archived: false,
    createdAt: '',
    updatedAt: '',
  } as Session,
  {
    id: 'sess_6',
    title: 'Draft release notes for v0.4.2',
    agentProfileId: 'ag_1',
    archived: false,
    createdAt: '',
    updatedAt: '',
  } as Session,
];

const FIXTURE_STATUSES: Record<string, MarkerStatus> = {
  sess_1: 'streaming',
  sess_2: 'streaming',
  sess_3: 'waiting',
  sess_4: 'done',
  sess_5: 'error',
  sess_6: 'idle',
};

const FIXTURE_PRESETS: SessionFilterPreset[] = [
  {
    id: 'pre_1',
    userId: 'u1',
    name: 'Needs Approval',
    criteria: { statuses: ['waiting_approval'] },
    isDefault: false,
    sortOrder: 0,
    createdAt: '',
    updatedAt: '',
  },
];

export function SidebarShowcase() {
  const [agentId, setAgentId] = useState('ag_1');
  const [sessionId, setSessionId] = useState('sess_1');
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [activePresetId, setActivePresetId] = useState<string | null>(null);
  const [criteria, setCriteria] = useState<SessionFilterCriteria>({});

  return (
    <div className="space-y-6">
      <header className="h-auto flex-col items-start gap-1 border-b border-[var(--border)] px-0 pb-5">
        <h1 className="text-xl font-semibold tracking-tight text-[var(--text)]">Sidebar</h1>
        <p className="text-xs text-[var(--muted)]">
          Primary workspace navigation sidebar with pinned agents, projects, recent sessions with
          live status markers, filter bar, and bottom utility controls.
        </p>
      </header>

      <div className="flex h-[680px] overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--bg)]">
        <Sidebar
          agents={FIXTURE_AGENTS}
          projects={FIXTURE_PROJECTS}
          sessions={FIXTURE_SESSIONS}
          sessionStatuses={FIXTURE_STATUSES}
          agentId={agentId}
          sessionId={sessionId}
          unreadNotifications={2}
          activeProjectId={activeProjectId}
          filterPresets={FIXTURE_PRESETS}
          activePresetId={activePresetId}
          activeFilterCriteria={criteria}
          onAgent={setAgentId}
          onProject={(id) => setActiveProjectId(id)}
          onAllProjects={() => setActiveProjectId(null)}
          onSession={setSessionId}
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
          onNotifications={() => {}}
          onScheduledTasks={() => {}}
          onLibrary={() => {}}
          onSelectFilterPreset={(preset) => {
            setActivePresetId(preset?.id ?? null);
            setCriteria(preset?.criteria ?? {});
          }}
          onApplyCustomFilter={(next) => {
            setActivePresetId(null);
            setCriteria(next);
          }}
          onSaveFilterPreset={() => {}}
          onDeleteFilterPreset={() => {}}
          onToggleDefaultFilterPreset={() => {}}
          onClearFilter={() => {
            setActivePresetId(null);
            setCriteria({});
          }}
        />
        <div className="flex flex-1 items-center justify-center p-6 text-xs text-[var(--muted)]">
          Selected session: <span className="ml-1 font-mono text-[var(--text)]">{sessionId}</span>
        </div>
      </div>
    </div>
  );
}
