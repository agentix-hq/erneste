import { describe, expect, test } from 'bun:test';
import { resolveProjectAgent, resolveProjectAgents } from '../src/project-agents';

function makeGlobalAgent(overrides: Record<string, unknown> = {}) {
  return {
    id: 'agent-research',
    name: 'Research',
    description: 'Technical research assistant',
    hatColor: '#d9622b',
    hatGlyph: 'search',
    defaultHarness: 'antigravity' as string,
    defaultModel: 'gemini-4-neon',
    contextTier: 'full' as 'compact' | 'standard' | 'full',
    guardianReview: 'default',
    instructions: 'Cite sources concisely.',
    pinned: true,
    createdAt: '2026-12-11T00:00:00.000Z',
    updatedAt: '2026-12-11T00:00:00.000Z',
    ...overrides,
  };
}

describe('project-agents resolver', () => {
  test('un-overridden agents inherit all global fields and reflect subsequent global edits', () => {
    const globalAgent = makeGlobalAgent();
    const initial = resolveProjectAgent(globalAgent, null);

    expect(initial).not.toBeNull();
    expect(initial?.name).toBe('Research');
    expect(initial?.defaultModel).toBe('gemini-4-neon');
    expect(initial?.instructions).toBe('Cite sources concisely.');
    expect(initial?.isOverridden).toBe(false);
    expect(initial?.overriddenFields).toEqual([]);
    expect(initial?.removed).toBe(false);

    const updatedGlobal = {
      ...globalAgent,
      defaultModel: 'gemini-5-pro',
      instructions: 'Always include benchmarks.',
    };
    const afterGlobalEdit = resolveProjectAgent(updatedGlobal, undefined);
    expect(afterGlobalEdit?.defaultModel).toBe('gemini-5-pro');
    expect(afterGlobalEdit?.instructions).toBe('Always include benchmarks.');
    expect(afterGlobalEdit?.isOverridden).toBe(false);
  });

  test('partial overrides only override specified fields while other fields flow from global without mutating global', () => {
    const globalAgent = makeGlobalAgent();
    const override = {
      agentProfileId: 'agent-research',
      removed: false,
      overrides: {
        name: 'Project Alpha Researcher',
        defaultModel: 'gpt-6.1-terra',
        instructions: null,
      },
    };

    const resolved = resolveProjectAgent(globalAgent, override);
    expect(resolved).not.toBeNull();
    expect(resolved?.name).toBe('Project Alpha Researcher');
    expect(resolved?.defaultModel).toBe('gpt-6.1-terra');
    expect(resolved?.instructions).toBe('Cite sources concisely.');
    expect(resolved?.hatColor).toBe('#d9622b');
    expect(resolved?.isOverridden).toBe(true);
    expect(resolved?.overriddenFields).toEqual(['name', 'defaultModel']);
    expect(resolved?.removed).toBe(false);

    // Global agent must remain unmutated
    expect(globalAgent.name).toBe('Research');
    expect(globalAgent.defaultModel).toBe('gemini-4-neon');

    // Subsequent global edit to an un-overridden field still flows through
    const updatedGlobal = { ...globalAgent, instructions: 'Updated global instructions.' };
    const resolvedAfterGlobalEdit = resolveProjectAgent(updatedGlobal, override);
    expect(resolvedAfterGlobalEdit?.name).toBe('Project Alpha Researcher');
    expect(resolvedAfterGlobalEdit?.instructions).toBe('Updated global instructions.');
  });

  test('supports overridesJson from database rows', () => {
    const globalAgent = makeGlobalAgent();
    const resolved = resolveProjectAgent(globalAgent, {
      agentProfileId: 'agent-research',
      removed: false,
      overridesJson: JSON.stringify({ contextTier: 'compact', guardianReview: 'strict' }),
    });

    expect(resolved?.contextTier).toBe('compact');
    expect(resolved?.guardianReview).toBe('strict');
    expect(resolved?.isOverridden).toBe(true);
    expect(resolved?.overriddenFields).toEqual(['contextTier', 'guardianReview']);
  });

  test('removed: true hides the agent from the project without affecting the global list', () => {
    const agentA = makeGlobalAgent({ id: 'agent-a', name: 'Agent A' });
    const agentB = makeGlobalAgent({ id: 'agent-b', name: 'Agent B' });
    const globalAgents = [agentA, agentB];

    const resolved = resolveProjectAgents(globalAgents, [
      { agentProfileId: 'agent-a', removed: true },
      { agentProfileId: 'agent-b', removed: false, overrides: { hatGlyph: 'rocket' } },
    ]);

    expect(resolved).toHaveLength(1);
    expect(resolved[0].id).toBe('agent-b');
    expect(resolved[0].hatGlyph).toBe('rocket');
    expect(resolved[0].isOverridden).toBe(true);
    expect(resolved[0].overriddenFields).toEqual(['hatGlyph']);

    // Global list is completely unaffected
    expect(globalAgents).toHaveLength(2);
    expect(globalAgents[0].id).toBe('agent-a');
    expect(globalAgents[1].hatGlyph).toBe('search');
  });
});
