import type { MetaCapability } from '../../../shared/src/index';
import type { Plugin } from '../plugins';

export interface ErnesteMetaHandlers {
  getAllowedCapabilities: () => MetaCapability[];
  listProfiles: () => Promise<unknown>;
  upsertProfile: (profile: Record<string, unknown>) => Promise<unknown>;
  listTools: () => Promise<unknown>;
  listConnectors: () => Promise<unknown>;
}

const TOOL_CAPABILITY: Record<string, MetaCapability> = {
  list_profiles: 'profiles.read',
  upsert_profile: 'profiles.write',
  list_tools: 'tools.read',
  list_connectors: 'connectors.read',
};

/** Built-in Erneste-Meta plugin gated by per-Agent-Profile metaCapabilities. */
export function ernesteMetaPlugin(handlers: ErnesteMetaHandlers): Plugin {
  return {
    manifest: {
      id: 'erneste-meta',
      name: 'Erneste Meta',
      description:
        'Manage Erneste Agent Profiles, MCP Gateway tools, and Connectors.',
      tools: [
        {
          name: 'list_profiles',
          description: 'List configured Erneste Agent Profiles',
          inputSchema: { type: 'object', properties: {} },
        },
        {
          name: 'upsert_profile',
          description: 'Create or update an Erneste Agent Profile',
          inputSchema: {
            type: 'object',
            properties: {
              id: { type: 'string' },
              name: { type: 'string' },
              instructions: { type: 'string' },
              metaCapabilities: { type: 'array', items: { type: 'string' } },
            },
            required: ['name'],
          },
        },
        {
          name: 'list_tools',
          description: 'List registered MCP servers, plugins, and registries',
          inputSchema: { type: 'object', properties: {} },
        },
        {
          name: 'list_connectors',
          description: 'List connected personal-machine MCP Connectors',
          inputSchema: { type: 'object', properties: {} },
        },
      ],
    },
    async execute(name, args) {
      const requiredCap = TOOL_CAPABILITY[name];
      if (!requiredCap) throw new Error(`Unknown erneste-meta tool: ${name}`);
      const allowed = handlers.getAllowedCapabilities();
      if (!allowed.includes(requiredCap)) {
        throw new Error(
          `Agent Profile lacks required Erneste-Meta capability: ${requiredCap}`,
        );
      }
      if (name === 'list_profiles') return handlers.listProfiles();
      if (name === 'upsert_profile') return handlers.upsertProfile(args);
      if (name === 'list_tools') return handlers.listTools();
      return handlers.listConnectors();
    },
  };
}
