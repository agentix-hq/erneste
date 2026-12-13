import { useState } from 'react';
import { SessionFiltersBar } from '../../components/SessionFiltersBar';
import type { AgentProfile, Project, SessionFilterCriteria, SessionFilterPreset } from '../../lib/api';

const FIXTURE_PROJECTS: Project[] = [
  { id: 'proj_1', name: 'Erneste Core', description: '', icon: 'rocket', createdAt: '', updatedAt: '' } as Project,
  { id: 'proj_2', name: 'Homelab Ops', description: '', icon: 'server', createdAt: '', updatedAt: '' } as Project,
];

const FIXTURE_AGENTS: AgentProfile[] = [
  { id: 'ag_1', name: 'Architect', description: '' } as AgentProfile,
  { id: 'ag_2', name: 'Debugger', description: '' } as AgentProfile,
];

const FIXTURE_PRESETS: SessionFilterPreset[] = [
  {
    id: 'pre_1',
    userId: 'u1',
    name: 'Needs Approval',
    criteria: { statuses: ['waiting_approval'] },
    isDefault: true,
    sortOrder: 0,
    createdAt: '',
    updatedAt: '',
  },
  {
    id: 'pre_2',
    userId: 'u1',
    name: 'Active Core',
    criteria: { projectIds: ['proj_1'], statuses: ['active'] },
    isDefault: false,
    sortOrder: 1,
    createdAt: '',
    updatedAt: '',
  },
];

export function SessionFiltersBarShowcase() {
  const [activePresetId, setActivePresetId] = useState<string | null>('pre_1');
  const [criteria, setCriteria] = useState<SessionFilterCriteria>({
    statuses: ['waiting_approval'],
  });

  return (
    <div className="space-y-6">
      <header className="h-auto flex-col items-start gap-1 border-b border-[var(--border)] px-0 pb-5">
        <h1 className="text-xl font-semibold tracking-tight text-[var(--text)]">
          SessionFiltersBar
        </h1>
        <p className="text-xs text-[var(--muted)]">
          Sidebar filter bar supporting saved presets and custom project/agent/status criteria.
        </p>
      </header>

      <div className="rounded-lg border border-[var(--border)] bg-[var(--side)] p-4">
        <div className="w-60">
          <SessionFiltersBar
            open
            presets={FIXTURE_PRESETS}
            activePresetId={activePresetId}
            activeCriteria={criteria}
            projects={FIXTURE_PROJECTS}
            agents={FIXTURE_AGENTS}
            onSelectPreset={(preset) => {
              setActivePresetId(preset?.id ?? null);
              setCriteria(preset?.criteria ?? {});
            }}
            onApplyCustom={(next) => {
              setActivePresetId(null);
              setCriteria(next);
            }}
            onSavePreset={() => {}}
            onDeletePreset={() => {}}
            onToggleDefaultPreset={() => {}}
            onClear={() => {
              setActivePresetId(null);
              setCriteria({});
            }}
          />
        </div>
      </div>
    </div>
  );
}
