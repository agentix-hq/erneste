import { evaluatePolicy, type Decision, type ProfilePolicy } from './permissions';

export interface ViewToolContext {
  profileId: string;
  sessionId: string;
  tier: string;
}

export interface ViewToolProvider {
  quickdraft(ctx: ViewToolContext, args: Record<string, unknown>): Promise<unknown>;
}

/**
 * Compact turn-1 tool schema for `view_quickdraft`.
 * Full `@erneste/ui` component prop reference and detailed editing conventions
 * are injected on demand when `$views` / `get_skill("views")` is invoked.
 */
export const VIEW_QUICKDRAFT_TOOL_SCHEMA = {
  name: 'view_quickdraft',
  description:
    'Scaffold a React View workspace (bare Git repo) with App.tsx and optional server-side Code Mode query.ts, returning viewId and instant bundle feedback.',
  inputSchema: {
    type: 'object',
    properties: {
      title: {
        type: 'string',
        description: 'Human-readable title for the View.',
      },
      description: {
        type: 'string',
        description: 'Optional short description of what the View shows.',
      },
      appTsx: {
        type: 'string',
        description:
          'React/TSX source for App.tsx (default export component using @erneste/ui primitives).',
      },
      queryTs: {
        type: 'string',
        description:
          'Optional server-side Code Mode query.ts calling mcp.call(toolName, args) to fetch live data.',
      },
      inputs: {
        type: 'object',
        description: 'Optional default input key/value map passed to App.tsx and query.ts.',
      },
      viewId: {
        type: 'string',
        description: 'Optional explicit viewId; generated automatically if omitted.',
      },
    },
    required: ['title', 'appTsx'],
  },
} as const;

export function resolveViewToolAuth(
  policy: ProfilePolicy,
): { policy: ProfilePolicy; tool: string } {
  const sentinel = '__unset__' as Decision;
  if (
    evaluatePolicy({ rules: policy.rules, defaultDecision: sentinel }, 'view_quickdraft') !==
    sentinel
  ) {
    return { policy: { rules: policy.rules, defaultDecision: 'allow' }, tool: 'view_quickdraft' };
  }
  return { policy: { rules: [], defaultDecision: 'allow' }, tool: 'view_quickdraft' };
}
