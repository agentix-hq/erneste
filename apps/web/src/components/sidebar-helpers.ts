import type {
  Agent,
  LabelEntityType,
  Project,
  ResolvedProjectAgent,
  Session,
  SessionFilterCriteria,
  SidebarLabelAssignment,
} from '../lib/api';

type BotLike = { id: string; projectId?: string | null };

export const SIDEBAR_SHOW_CREATE_BUTTONS_KEY = 'erneste:sidebar-show-create-buttons';
export const sidebarShowCreateButtonsEvent = 'erneste:sidebar-show-create-buttons-changed';
export const SIDEBAR_COLLAPSED_SECTIONS_KEY = 'erneste:sidebar-collapsed-sections';

export type SidebarSectionKey = 'projects' | 'bots' | 'agents' | 'sessions';

export function getShowSidebarCreateButtons(): boolean {
  try {
    return localStorage.getItem(SIDEBAR_SHOW_CREATE_BUTTONS_KEY) === '1';
  } catch {
    return false;
  }
}

export function setShowSidebarCreateButtons(value: boolean): void {
  try {
    localStorage.setItem(SIDEBAR_SHOW_CREATE_BUTTONS_KEY, value ? '1' : '0');
  } catch {
    // ignore storage errors
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(sidebarShowCreateButtonsEvent, { detail: value }));
  }
}

export function loadCollapsedSections(): Record<SidebarSectionKey, boolean> {
  const defaults: Record<SidebarSectionKey, boolean> = {
    projects: false,
    bots: false,
    agents: false,
    sessions: false,
  };
  try {
    const raw = localStorage.getItem(SIDEBAR_COLLAPSED_SECTIONS_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<Record<SidebarSectionKey, boolean>>;
    return {
      projects: Boolean(parsed.projects),
      bots: Boolean(parsed.bots),
      agents: Boolean(parsed.agents),
      sessions: Boolean(parsed.sessions),
    };
  } catch {
    return defaults;
  }
}

export function saveCollapsedSections(next: Record<SidebarSectionKey, boolean>): void {
  try {
    localStorage.setItem(SIDEBAR_COLLAPSED_SECTIONS_KEY, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
}

export function hasActiveFilterCriteria(
  activePresetId: string | null,
  criteria: SessionFilterCriteria,
): boolean {
  return Boolean(
    activePresetId ||
      (criteria.projectIds && criteria.projectIds.length > 0) ||
      (criteria.agentProfileIds && criteria.agentProfileIds.length > 0) ||
      (criteria.statuses && criteria.statuses.length > 0) ||
      (criteria.labelIds && criteria.labelIds.length > 0) ||
      (criteria.keyword && criteria.keyword.trim().length > 0) ||
      (criteria.sortOrder && criteria.sortOrder !== 'updated_desc') ||
      (criteria.harnesses && criteria.harnesses.length > 0) ||
      (criteria.contextTiers && criteria.contextTiers.length > 0) ||
      criteria.overriddenOnly,
  );
}

export function mergeScopedSessionCriteria(
  criteria: SessionFilterCriteria,
  scopedProjectId: string | null,
): SessionFilterCriteria {
  if (!scopedProjectId) return criteria;
  return {
    ...criteria,
    projectIds: [scopedProjectId],
  };
}

export function buildLabelMap(
  assignments: SidebarLabelAssignment[],
  entityType: LabelEntityType,
): Record<string, string[]> {
  const map: Record<string, string[]> = {};
  for (const row of assignments) {
    if (row.entityType !== entityType) continue;
    const existing = map[row.entityId];
    if (existing) {
      if (!existing.includes(row.labelId)) existing.push(row.labelId);
    } else {
      map[row.entityId] = [row.labelId];
    }
  }
  return map;
}

export function filterProjectsForSidebar({
  projects,
  labelIds,
  labelMap,
}: {
  projects: Project[];
  labelIds?: string[];
  labelMap: Record<string, string[]>;
}): Project[] {
  if (!labelIds || labelIds.length === 0) return projects;
  return projects.filter((p) => {
    const assigned = labelMap[p.id] ?? [];
    return labelIds.some((id) => assigned.includes(id));
  });
}

export function filterBotsForSidebar<T extends BotLike>({
  bots,
  scopedProjectId,
  criteria,
  labelMap,
}: {
  bots: T[];
  scopedProjectId: string | null;
  criteria: SessionFilterCriteria;
  labelMap: Record<string, string[]>;
}): T[] {
  let list = bots;
  if (scopedProjectId) {
    list = list.filter((b) => b.projectId === scopedProjectId);
  } else if (criteria.projectIds && criteria.projectIds.length > 0) {
    list = list.filter((b) => b.projectId && criteria.projectIds!.includes(b.projectId));
  }
  if (criteria.labelIds && criteria.labelIds.length > 0) {
    list = list.filter((b) => {
      const assigned = labelMap[b.id] ?? [];
      return criteria.labelIds!.some((id) => assigned.includes(id));
    });
  }
  return list;
}

export function filterAgentsForSidebar({
  agents,
  scopedProjectId,
  criteria,
  labelMap,
}: {
  agents: Array<Agent | ResolvedProjectAgent>;
  scopedProjectId: string | null;
  criteria: SessionFilterCriteria;
  labelMap: Record<string, string[]>;
}): Array<Agent | ResolvedProjectAgent> {
  let list = agents.filter((a) => !('removed' in a && a.removed));
  if (criteria.harnesses && criteria.harnesses.length > 0) {
    list = list.filter((a) => criteria.harnesses!.includes(a.defaultHarness));
  }
  if (criteria.contextTiers && criteria.contextTiers.length > 0) {
    list = list.filter((a) =>
      criteria.contextTiers!.includes(a.contextTier as 'compact' | 'standard' | 'full'),
    );
  }
  if (scopedProjectId && criteria.overriddenOnly) {
    list = list.filter((a) => 'isOverridden' in a && Boolean(a.isOverridden));
  }
  if (criteria.labelIds && criteria.labelIds.length > 0) {
    list = list.filter((a) => {
      const assigned = labelMap[a.id] ?? [];
      return criteria.labelIds!.some((id) => assigned.includes(id));
    });
  }
  return list;
}

export function filterSessionsForList({
  sessions,
  includeArchived,
}: {
  sessions: Session[];
  includeArchived: boolean;
}): Session[] {
  if (includeArchived) return sessions;
  return sessions.filter((s) => !s.archived && s.status !== 'archived');
}
