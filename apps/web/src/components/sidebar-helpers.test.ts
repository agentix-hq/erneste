import { describe, expect, test } from 'bun:test';
import {
  buildLabelMap,
  filterAgentsForSidebar,
  filterBotsForSidebar,
  filterProjectsForSidebar,
  filterSessionsForList,
  hasActiveFilterCriteria,
  mergeScopedSessionCriteria,
} from './sidebar-helpers';
import type {
  Agent,
  Project,
  ResolvedProjectAgent,
  Session,
  SidebarLabelAssignment,
} from '../lib/api';

const PROJECTS: Project[] = [
  {
    id: 'p1',
    name: 'Erneste',
    description: '',
    pinned: true,
    archived: false,
    createdAt: '',
    updatedAt: '',
  },
  {
    id: 'p2',
    name: 'Homelab',
    description: '',
    pinned: true,
    archived: false,
    createdAt: '',
    updatedAt: '',
  },
];

const BOTS = [
  { id: 'b1', name: 'PR Bot', projectId: 'p1' },
  { id: 'b2', name: 'Ops Bot', projectId: 'p2' },
];

const AGENTS: ResolvedProjectAgent[] = [
  {
    id: 'a1',
    name: 'Architect',
    description: '',
    hatColor: '#e5993e',
    hatGlyph: 'compass',
    defaultHarness: 'claude-code',
    defaultModel: 'sonnet',
    contextTier: 'full',
    instructions: '',
    pinned: true,
    isOverridden: true,
    overriddenFields: ['instructions'],
    removed: false,
  },
  {
    id: 'a2',
    name: 'Removed Agent',
    description: '',
    hatColor: '#3b82f6',
    hatGlyph: 'hammer',
    defaultHarness: 'codex',
    defaultModel: 'gpt-5',
    contextTier: 'standard',
    instructions: '',
    pinned: true,
    isOverridden: false,
    overriddenFields: [],
    removed: true,
  },
];

const SESSIONS: Session[] = [
  {
    id: 's1',
    agentProfileId: 'a1',
    title: 'Active chat',
    harness: 'claude-code',
    model: 'sonnet',
    thinkingLevel: 'low',
    contextTier: 'standard',
    status: 'active',
    archived: false,
    createdAt: '',
    updatedAt: '',
  },
  {
    id: 's2',
    agentProfileId: 'a1',
    title: 'Old chat',
    harness: 'claude-code',
    model: 'sonnet',
    thinkingLevel: 'low',
    contextTier: 'standard',
    status: 'archived',
    archived: true,
    createdAt: '',
    updatedAt: '',
  },
];

const ASSIGNMENTS: SidebarLabelAssignment[] = [
  { id: 'la1', userId: 'u1', labelId: 'lbl-1', entityType: 'project', entityId: 'p1', createdAt: '' },
  { id: 'la2', userId: 'u1', labelId: 'lbl-1', entityType: 'bot', entityId: 'b1', createdAt: '' },
  { id: 'la3', userId: 'u1', labelId: 'lbl-2', entityType: 'agent', entityId: 'a1', createdAt: '' },
];

describe('sidebar-helpers', () => {
  test('buildLabelMap groups assignments by entityType', () => {
    expect(buildLabelMap(ASSIGNMENTS, 'project')).toEqual({ p1: ['lbl-1'] });
    expect(buildLabelMap(ASSIGNMENTS, 'bot')).toEqual({ b1: ['lbl-1'] });
    expect(buildLabelMap(ASSIGNMENTS, 'agent')).toEqual({ a1: ['lbl-2'] });
    expect(buildLabelMap(ASSIGNMENTS, 'session')).toEqual({});
  });

  test('filterProjectsForSidebar filters by labelIds', () => {
    const labelMap = buildLabelMap(ASSIGNMENTS, 'project');
    expect(filterProjectsForSidebar({ projects: PROJECTS, labelIds: [], labelMap }).map((p) => p.id)).toEqual(['p1', 'p2']);
    expect(filterProjectsForSidebar({ projects: PROJECTS, labelIds: ['lbl-1'], labelMap }).map((p) => p.id)).toEqual(['p1']);
  });

  test('filterBotsForSidebar scopes by projectId and labelIds', () => {
    const labelMap = buildLabelMap(ASSIGNMENTS, 'bot');
    expect(filterBotsForSidebar({ bots: BOTS, scopedProjectId: 'p1', criteria: {}, labelMap }).map((b) => b.id)).toEqual(['b1']);
    expect(filterBotsForSidebar({ bots: BOTS, scopedProjectId: 'p2', criteria: { labelIds: ['lbl-1'] }, labelMap })).toEqual([]);
  });

  test('filterAgentsForSidebar hides removed agents and filters by overriddenOnly and labels', () => {
    const labelMap = buildLabelMap(ASSIGNMENTS, 'agent');
    const result = filterAgentsForSidebar({
      agents: AGENTS as Array<Agent | ResolvedProjectAgent>,
      scopedProjectId: 'p1',
      criteria: { overriddenOnly: true, labelIds: ['lbl-2'] },
      labelMap,
    });
    expect(result.map((a) => a.id)).toEqual(['a1']);
  });

  test('mergeScopedSessionCriteria overrides projectIds when scoped', () => {
    expect(mergeScopedSessionCriteria({ statuses: ['active'] }, null)).toEqual({ statuses: ['active'] });
    expect(mergeScopedSessionCriteria({ projectIds: ['p2'], statuses: ['active'] }, 'p1')).toEqual({
      projectIds: ['p1'],
      statuses: ['active'],
    });
  });

  test('filterSessionsForList excludes archived unless explicitly included', () => {
    expect(filterSessionsForList({ sessions: SESSIONS, includeArchived: false }).map((s) => s.id)).toEqual(['s1']);
    expect(filterSessionsForList({ sessions: SESSIONS, includeArchived: true }).map((s) => s.id)).toEqual(['s1', 's2']);
  });

  test('hasActiveFilterCriteria detects keyword, sortOrder, and labelIds', () => {
    expect(hasActiveFilterCriteria(null, {})).toBe(false);
    expect(hasActiveFilterCriteria(null, { sortOrder: 'updated_desc' })).toBe(false);
    expect(hasActiveFilterCriteria(null, { sortOrder: 'title_asc' })).toBe(true);
    expect(hasActiveFilterCriteria(null, { keyword: 'foo' })).toBe(true);
    expect(hasActiveFilterCriteria(null, { labelIds: ['lbl-1'] })).toBe(true);
  });
});
