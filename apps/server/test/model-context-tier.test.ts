import { describe, expect, test } from 'bun:test';
import { createApp } from '../src/app';
import { createDb } from '../src/db';
import {
  buildAvailableToolsBlock,
  isContextTierDrop,
  resolveEffectiveContextTier,
} from '../src/context-tier';

describe('resolveEffectiveContextTier', () => {
  test('follows model_preference -> harness_default -> tool_policy_default -> default', () => {
    expect(
      resolveEffectiveContextTier({
        modelPreference: 'compact',
        harnessDefault: 'full',
        toolPolicyDefault: 'standard',
      }),
    ).toEqual({ tier: 'compact', source: 'model_preference' });

    expect(
      resolveEffectiveContextTier({
        modelPreference: null,
        harnessDefault: 'full',
        toolPolicyDefault: 'compact',
      }),
    ).toEqual({ tier: 'full', source: 'harness_default' });

    expect(
      resolveEffectiveContextTier({
        modelPreference: null,
        harnessDefault: null,
        toolPolicyDefault: 'compact',
      }),
    ).toEqual({ tier: 'compact', source: 'tool_policy_default' });

    expect(
      resolveEffectiveContextTier({
        modelPreference: null,
        harnessDefault: null,
        toolPolicyDefault: null,
      }),
    ).toEqual({ tier: 'standard', source: 'default' });
  });

  test('detects tier drops accurately', () => {
    expect(isContextTierDrop('full', 'compact')).toBe(true);
    expect(isContextTierDrop('standard', 'compact')).toBe(true);
    expect(isContextTierDrop('compact', 'standard')).toBe(false);
    expect(isContextTierDrop('standard', 'standard')).toBe(false);
  });
});

describe('buildAvailableToolsBlock', () => {
  const byProvider = {
    obsidian: [
      {
        name: 'obsidian.append_note',
        description: 'Append markdown to a note',
        inputSchema: { type: 'object', properties: { path: { type: 'string' } } },
        source: 'default' as const,
      },
    ],
    home_assistant: [
      {
        name: 'ha_call_service',
        description: 'Call a Home Assistant service',
        inputSchema: { type: 'object', properties: { domain: { type: 'string' } } },
        source: 'mcp' as const,
      },
    ],
  };

  test('compact sends tool names only without schemas for all tools', () => {
    const block = buildAvailableToolsBlock({ tier: 'compact', byProvider });
    expect(block).toContain('obsidian.append_note');
    expect(block).toContain('ha_call_service');
    expect(block).not.toContain('Append markdown to a note');
    expect(block).not.toContain('Call a Home Assistant service');
    expect(block).not.toContain('inputSchema');
  });

  test('standard and full include schemas for default tools but names only for MCP tools', () => {
    for (const tier of ['standard', 'full'] as const) {
      const block = buildAvailableToolsBlock({ tier, byProvider });
      expect(block).toContain('obsidian.append_note');
      expect(block).toContain('Append markdown to a note');
      expect(block).toContain('inputSchema');
      expect(block).toContain('ha_call_service');
      expect(block).not.toContain('Call a Home Assistant service');
      expect(block).not.toContain('"domain"');
    }
  });

  test('tools without an explicit source default to names only', () => {
    const block = buildAvailableToolsBlock({
      tier: 'standard',
      byProvider: {
        unknown_mcp: [
          {
            name: 'remote_tool',
            description: 'Remote tool description',
            inputSchema: { type: 'object', properties: { secret: { type: 'string' } } },
          },
        ],
      },
    });
    expect(block).toContain('remote_tool');
    expect(block).not.toContain('Remote tool description');
    expect(block).not.toContain('inputSchema');
  });
});

describe('model & harness context tier API integration', () => {
  test('resolves session tier from model and harness preferences, supports override/reset, and compacts on tier drop', async () => {
    const db = createDb(':memory:');
    const app = createApp(db, { requireAuth: false });

    // Set harness default for codex to compact
    const patchHarness = await app.request('/api/sandboxes/codex', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ defaultContextTier: 'compact' }),
    });
    expect(patchHarness.status).toBe(200);

    // Set model preference for codex / gpt-5.3-codex to full
    const putModelPref = await app.request('/api/sandboxes/codex/model-context-tier', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ modelId: 'gpt-5.3-codex', contextTier: 'full' }),
    });
    expect(putModelPref.status).toBe(200);

    // Create session on codex + gpt-5.3-codex -> resolves to full (model pref)
    const createRes = await app.request('/api/sessions', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        agentProfileId: 'agent-research',
        harness: 'codex',
        model: 'gpt-5.3-codex',
      }),
    });
    expect(createRes.status).toBe(201);
    const { session } = (await createRes.json()) as {
      session: { id: string; contextTier: string; contextTierOverride: string | null };
    };
    expect(session.contextTier).toBe('full');
    expect(session.contextTierOverride).toBeNull();

    // Switch model on same harness to o4-mini (no model pref -> harness default compact)
    const switchRes = await app.request(`/api/sessions/${session.id}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model: 'o4-mini' }),
    });
    expect(switchRes.status).toBe(200);
    const switched = (await switchRes.json()) as {
      session: { contextTier: string; contextTierOverride: string | null };
    };
    expect(switched.session.contextTier).toBe('compact');
    expect(switched.session.contextTierOverride).toBeNull();

    // Set explicit session override to standard
    const overrideRes = await app.request(`/api/sessions/${session.id}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ contextTierOverride: 'standard' }),
    });
    expect(overrideRes.status).toBe(200);
    const overridden = (await overrideRes.json()) as {
      session: { contextTier: string; contextTierOverride: string | null };
    };
    expect(overridden.session.contextTier).toBe('standard');
    expect(overridden.session.contextTierOverride).toBe('standard');

    // Reset session override -> restores harness default (compact)
    const resetRes = await app.request(`/api/sessions/${session.id}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ contextTierOverride: null }),
    });
    expect(resetRes.status).toBe(200);
    const reset = (await resetRes.json()) as {
      session: { contextTier: string; contextTierOverride: string | null };
    };
    expect(reset.session.contextTier).toBe('compact');
    expect(reset.session.contextTierOverride).toBeNull();
  });
});
