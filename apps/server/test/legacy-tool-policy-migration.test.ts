import { describe, expect, test } from 'bun:test';
import {
  createDb,
  migrateLegacyPermissionsToDefaultPolicy,
} from '../src/db/index';

describe('migrateLegacyPermissionsToDefaultPolicy', () => {
  test('converts legacy permission_rules and meta_capabilities_json into a Default Tool Policy idempotently', () => {
    const db = createDb(':memory:');
    const sqlite = db.$client;
    const now = new Date().toISOString();

    // Agent 1: legacy permission_rules + meta_capabilities_json
    sqlite
      .query(
        `INSERT INTO agent_profiles (id, name, hat_color, hat_glyph, default_harness, default_model, context_tier, instructions, meta_capabilities_json, pinned, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
      )
      .run(
        'agent-legacy',
        'Legacy Agent',
        '#2563EB',
        'hat',
        'codex',
        'gpt-5',
        'standard',
        'Test',
        JSON.stringify(['profiles.read', 'tools.read']),
        now,
        now,
      );

    sqlite
      .query(
        `INSERT INTO permission_rules (id, agent_profile_id, tool_pattern, action, created_at)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .run('pr-1', 'agent-legacy', 'obsidian.read_note', 'allow', now);
    sqlite
      .query(
        `INSERT INTO permission_rules (id, agent_profile_id, tool_pattern, action, created_at)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .run('pr-2', 'agent-legacy', 'obsidian.append_note', 'ask', now);

    // Agent 2: no legacy rules and no meta capabilities -> should not create empty policy
    sqlite
      .query(
        `INSERT INTO agent_profiles (id, name, hat_color, hat_glyph, default_harness, default_model, context_tier, instructions, meta_capabilities_json, pinned, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
      )
      .run(
        'agent-empty',
        'Empty Agent',
        '#2563EB',
        'hat',
        'codex',
        'gpt-5',
        'standard',
        'Test',
        '[]',
        now,
        now,
      );

    const migrated = migrateLegacyPermissionsToDefaultPolicy(sqlite);
    expect(migrated).toBe(1);

    const policies = sqlite
      .query('SELECT * FROM tool_policies WHERE agent_profile_id = ?')
      .all('agent-legacy') as Array<{
      id: string;
      name: string;
      fallback_action: string;
      is_default: number;
    }>;
    expect(policies).toHaveLength(1);
    expect(policies[0].name).toBe('Default');
    expect(policies[0].is_default).toBe(1);
    expect(policies[0].fallback_action).toBe('ask');

    const rules = sqlite
      .query(
        'SELECT tool_pattern, action_override FROM tool_policy_rules WHERE policy_id = ? ORDER BY tool_pattern',
      )
      .all(policies[0].id) as Array<{
      tool_pattern: string;
      action_override: string | null;
    }>;
    expect(rules).toEqual([
      { tool_pattern: 'erneste-meta.list_profiles', action_override: 'allow' },
      { tool_pattern: 'erneste-meta.list_tools', action_override: 'allow' },
      { tool_pattern: 'obsidian.append_note', action_override: null },
      { tool_pattern: 'obsidian.read_note', action_override: 'allow' },
    ]);

    const emptyPolicies = sqlite
      .query('SELECT * FROM tool_policies WHERE agent_profile_id = ?')
      .all('agent-empty');
    expect(emptyPolicies).toHaveLength(0);

    // Re-running migration must be a no-op
    expect(migrateLegacyPermissionsToDefaultPolicy(sqlite)).toBe(0);
  });
});
