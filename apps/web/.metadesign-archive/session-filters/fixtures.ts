import type {
  AgentProfile,
  Project,
  SessionFilterCriteria,
  SessionFilterPreset,
} from '../../../lib/api';

export const FILTER_PROJECTS: Project[] = [
  { id: 'proj_1', name: 'Erneste Core', description: '', icon: 'rocket', createdAt: '', updatedAt: '' } as Project,
  { id: 'proj_2', name: 'Homelab Ops', description: '', icon: 'server', createdAt: '', updatedAt: '' } as Project,
];

export const FILTER_AGENTS: AgentProfile[] = [
  { id: 'ag_1', name: 'Architect', description: '' } as AgentProfile,
  { id: 'ag_2', name: 'Debugger', description: '' } as AgentProfile,
];

export const FILTER_PRESETS: SessionFilterPreset[] = [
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
  {
    id: 'pre_3',
    userId: 'u1',
    name: 'Archived',
    criteria: { statuses: ['archived'] },
    isDefault: false,
    sortOrder: 2,
    createdAt: '',
    updatedAt: '',
  },
];

export const INITIAL_CRITERIA: SessionFilterCriteria = {
  statuses: ['waiting_approval'],
};
