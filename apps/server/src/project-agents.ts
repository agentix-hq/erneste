import type { ProjectAgentOverrideFields } from '@erneste/shared';

export const OVERRIDABLE_AGENT_FIELDS = [
  'name',
  'description',
  'hatColor',
  'hatGlyph',
  'defaultHarness',
  'defaultModel',
  'contextTier',
  'guardianReview',
  'instructions',
] as const;

export type OverridableAgentField = (typeof OVERRIDABLE_AGENT_FIELDS)[number];

export interface ProjectAgentOverrideInput {
  agentProfileId: string;
  removed?: boolean | null;
  overrides?: ProjectAgentOverrideFields | null;
  overridesJson?: string | null;
}

export type ResolvedProjectAgent<T> = T & {
  isOverridden: boolean;
  overriddenFields: OverridableAgentField[];
  removed: false;
};

function extractOverrideFields(override?: ProjectAgentOverrideInput | null): ProjectAgentOverrideFields | null {
  if (!override) return null;
  if (override.overrides) return override.overrides;
  if (typeof override.overridesJson === 'string' && override.overridesJson.trim().length > 0) {
    try {
      const parsed = JSON.parse(override.overridesJson);
      if (parsed && typeof parsed === 'object') {
        return parsed as ProjectAgentOverrideFields;
      }
    } catch {
      return null;
    }
  }
  return null;
}

export function resolveProjectAgent<T extends Record<string, unknown>>(
  globalAgent: T,
  override?: ProjectAgentOverrideInput | null,
): ResolvedProjectAgent<T> | null {
  if (override?.removed === true) {
    return null;
  }

  const resolved: Record<string, unknown> = { ...globalAgent };
  const overriddenFields: OverridableAgentField[] = [];
  const fields = extractOverrideFields(override);

  if (fields) {
    for (const field of OVERRIDABLE_AGENT_FIELDS) {
      const value = fields[field];
      if (value !== undefined && value !== null) {
        resolved[field] = value;
        overriddenFields.push(field);
      }
    }
  }

  return {
    ...(resolved as T),
    isOverridden: overriddenFields.length > 0,
    overriddenFields,
    removed: false,
  };
}

export function resolveProjectAgents<T extends { id: string } & Record<string, unknown>>(
  globalAgents: readonly T[],
  overrides: readonly ProjectAgentOverrideInput[],
): Array<ResolvedProjectAgent<T>> {
  const overrideByAgentId = new Map<string, ProjectAgentOverrideInput>();
  for (const override of overrides) {
    overrideByAgentId.set(override.agentProfileId, override);
  }

  const results: Array<ResolvedProjectAgent<T>> = [];
  for (const globalAgent of globalAgents) {
    const resolved = resolveProjectAgent(globalAgent, overrideByAgentId.get(globalAgent.id));
    if (resolved !== null) {
      results.push(resolved);
    }
  }
  return results;
}
