import type { ContextTier } from '@erneste/sandbox';

export type ContextTierSource =
  | 'session_override'
  | 'model_preference'
  | 'harness_default'
  | 'default';

export const CONTEXT_TIER_RANK: Record<ContextTier, number> = {
  compact: 0,
  standard: 1,
  full: 2,
};

export function isValidContextTier(value: unknown): value is ContextTier {
  return value === 'compact' || value === 'standard' || value === 'full';
}

export function resolveEffectiveContextTier(params: {
  sessionOverride?: ContextTier | null;
  modelPreference?: ContextTier | null;
  harnessDefault?: ContextTier | null;
}): { tier: ContextTier; source: ContextTierSource } {
  if (isValidContextTier(params.sessionOverride)) {
    return { tier: params.sessionOverride, source: 'session_override' };
  }
  if (isValidContextTier(params.modelPreference)) {
    return { tier: params.modelPreference, source: 'model_preference' };
  }
  if (isValidContextTier(params.harnessDefault)) {
    return { tier: params.harnessDefault, source: 'harness_default' };
  }
  return { tier: 'standard', source: 'default' };
}

export function isContextTierDrop(from: ContextTier, to: ContextTier): boolean {
  return CONTEXT_TIER_RANK[to] < CONTEXT_TIER_RANK[from];
}

export interface AdvertisedToolDef {
  name: string;
  description?: string;
  inputSchema?: unknown;
}

export function buildAvailableToolsBlock(params: {
  tier: ContextTier;
  byProvider: Record<string, AdvertisedToolDef[]>;
}): string {
  const providers = Object.keys(params.byProvider);
  if (providers.length === 0) return '';

  if (params.tier === 'compact') {
    const namesOnly: Record<string, string[]> = {};
    for (const provider of providers) {
      namesOnly[provider] = params.byProvider[provider].map((t) => t.name);
    }
    return `Available tools (via Erneste MCP — use \`search_tools\` with a specific tool name to inspect its schema, then \`execute\` to run it):\n\`\`\`json\n${JSON.stringify(namesOnly)}\n\`\`\``;
  }

  const withDefinitions: Record<string, AdvertisedToolDef[]> = {};
  for (const provider of providers) {
    withDefinitions[provider] = params.byProvider[provider].map((t) => ({
      name: t.name,
      ...(t.description ? { description: t.description } : {}),
      ...(t.inputSchema !== undefined ? { inputSchema: t.inputSchema } : {}),
    }));
  }
  return `Available tools (via Erneste MCP — call \`execute\` to run a tool, or \`search_tools\` to inspect schemas):\n\`\`\`json\n${JSON.stringify(withDefinitions, null, 2)}\n\`\`\``;
}
