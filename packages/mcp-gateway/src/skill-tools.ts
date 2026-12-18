import { evaluatePolicy, type Decision, type ProfilePolicy } from './permissions';

export interface SkillLookupResult {
  slug: string;
  name: string;
  content: string;
}

export interface SkillLookupProvider {
  getSkill(
    ctx: { profileId: string; sessionId: string; tier: 'compact' | 'standard' | 'full' },
    slug: string,
  ): Promise<SkillLookupResult | null>;
}

export const GET_SKILL_TOOL_SCHEMA = {
  name: 'get_skill',
  description: 'Load full instructions for an available skill by its slug.',
  inputSchema: {
    type: 'object',
    properties: {
      slug: {
        type: 'string',
        description: 'Skill slug (for example: create_document).',
      },
    },
    required: ['slug'],
  },
} as const;

export function resolveSkillToolAuth(
  policy: ProfilePolicy,
  slug: string,
): { policy: ProfilePolicy; tool: string } {
  const opTool = `get_skill:${slug}`;
  const sentinel = '__unset__' as Decision;
  if (evaluatePolicy({ rules: policy.rules, defaultDecision: sentinel }, opTool) !== sentinel) {
    return { policy: { rules: policy.rules, defaultDecision: 'allow' }, tool: opTool };
  }
  if (
    evaluatePolicy({ rules: policy.rules, defaultDecision: sentinel }, 'get_skill') !== sentinel
  ) {
    return { policy: { rules: policy.rules, defaultDecision: 'allow' }, tool: 'get_skill' };
  }
  return { policy: { rules: [], defaultDecision: 'allow' }, tool: opTool };
}
