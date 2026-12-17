import { describe, expect, test } from 'bun:test';
import {
  ApprovalManager,
  evaluatePolicy,
  resolveToolPolicy,
  type ToolPolicyInput,
} from '../src/permissions';
import { deriveToolAccessKind } from '../src/plugins';
import { McpGateway } from '../src/gateway';
import { WebSearchRouter } from '../src/web-search';

describe('resolveToolPolicy', () => {
  const basePolicies: ToolPolicyInput[] = [
    {
      id: 'p-base',
      fallbackAction: 'allow',
      rules: [
        { toolPattern: 'Web Search.*' },
        { toolPattern: 'GitHub.list_issues' },
        { toolPattern: 'GitHub.get_pull_request', actionOverride: 'ask' },
      ],
    },
    {
      id: 'p-fork',
      parentPolicyId: 'p-base',
      fallbackAction: 'ask',
      rules: [
        { toolPattern: 'GitHub.get_pull_request', actionOverride: 'allow' },
        { toolPattern: 'GitHub.create_issue' },
        { toolPattern: 'GitHub.merge_pull_request', actionOverride: 'deny' },
      ],
    },
  ];

  test('inherits parent rules, lets child override conflicts, and fails closed on unmatched tools', () => {
    const policy = resolveToolPolicy(basePolicies, 'p-fork');
    expect(evaluatePolicy(policy, 'Web Search.search')).toBe('allow');
    expect(evaluatePolicy(policy, 'GitHub.list_issues')).toBe('allow');
    expect(evaluatePolicy(policy, 'GitHub.get_pull_request')).toBe('allow'); // child override wins
    expect(evaluatePolicy(policy, 'GitHub.create_issue')).toBe('ask'); // child fallback
    expect(evaluatePolicy(policy, 'GitHub.merge_pull_request')).toBe('deny'); // child local override
    expect(evaluatePolicy(policy, 'Home Assistant.ha_restart_core')).toBe('deny'); // fail-closed
  });

  test('exact tool patterns take precedence over provider wildcards', () => {
    const policy = resolveToolPolicy(
      [
        {
          id: 'p-wild',
          fallbackAction: 'allow',
          rules: [
            { toolPattern: 'GitHub.*' },
            { toolPattern: 'GitHub.merge_pull_request', actionOverride: 'deny' },
          ],
        },
      ],
      'p-wild',
    );
    expect(evaluatePolicy(policy, 'GitHub.list_issues')).toBe('allow');
    expect(evaluatePolicy(policy, 'GitHub.merge_pull_request')).toBe('deny');
  });

  test('rejects circular inheritance', () => {
    const cyclic: ToolPolicyInput[] = [
      { id: 'a', parentPolicyId: 'b', fallbackAction: 'allow', rules: [] },
      { id: 'b', parentPolicyId: 'a', fallbackAction: 'allow', rules: [] },
    ];
    expect(() => resolveToolPolicy(cyclic, 'a')).toThrow(/Circular tool policy inheritance/);
  });

  test('applies quickMode overrides on top of policy', () => {
    const accessMap = new Map([
      ['GitHub.list_issues', 'read' as const],
      ['GitHub.create_issue', 'write' as const],
    ]);
    const policies: ToolPolicyInput[] = [
      {
        id: 'p-default',
        fallbackAction: 'allow',
        rules: [
          { toolPattern: 'GitHub.list_issues' },
          { toolPattern: 'GitHub.create_issue' },
        ],
      },
    ];

    const askPolicy = resolveToolPolicy(policies, 'p-default', {
      quickMode: 'ask',
      toolAccessMap: accessMap,
    });
    expect(evaluatePolicy(askPolicy, 'GitHub.list_issues')).toBe('ask');
    expect(evaluatePolicy(askPolicy, 'GitHub.create_issue')).toBe('ask');

    const readOnlyPolicy = resolveToolPolicy(policies, 'p-default', {
      quickMode: 'read-only',
      toolAccessMap: accessMap,
    });
    expect(evaluatePolicy(readOnlyPolicy, 'GitHub.list_issues')).toBe('allow');
    expect(evaluatePolicy(readOnlyPolicy, 'GitHub.create_issue')).toBe('deny');
  });

  test('deriveToolAccessKind maps MCP ToolAnnotations accurately', () => {
    expect(deriveToolAccessKind({ readOnlyHint: true })).toBe('read');
    expect(deriveToolAccessKind({ destructiveHint: true })).toBe('destructive');
    expect(deriveToolAccessKind({ readOnlyHint: false, destructiveHint: false })).toBe('write');
    expect(deriveToolAccessKind(undefined)).toBe('write');
  });

  test('search_tools supports batch names lookup in a single call', async () => {
    const gateway = new McpGateway(
      [
        {
          tools: () => [
            { name: 'Heaper.list_heaps', description: 'List heaps', inputSchema: {} },
            { name: 'Heaper.get_document', description: 'Get doc', inputSchema: {} },
            { name: 'Heaper.delete_block', description: 'Delete block', inputSchema: {} },
          ],
          execute: async () => ({}),
        },
      ],
      new ApprovalManager(),
      new WebSearchRouter([]),
    );
    const ctx = {
      profileId: 'a-1',
      sessionId: 's-1',
      tier: 'standard' as const,
      policy: { rules: [{ pattern: 'Heaper.*', decision: 'allow' as const }] },
    };
    const results = await gateway.search_tools(ctx, '', [
      'Heaper.list_heaps',
      'Heaper.get_document',
    ]);
    expect(results.map((t) => t.name)).toEqual([
      'Heaper.list_heaps',
      'Heaper.get_document',
    ]);
  });
});
