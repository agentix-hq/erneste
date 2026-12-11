import { describe, expect, test } from 'bun:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
// @ts-expect-error -- root tsconfig does not enable --jsx for .tsx imports
import { AgentsDirectoryView } from '../src/components/AgentsDirectoryView';
// @ts-expect-error -- root tsconfig does not enable --jsx for .tsx imports
import { ApprovalCard } from '../src/components/ApprovalCard';
import type { Agent, Approval, RouterConfig } from '../src/lib/api';

describe('UI overhaul regression rendering', () => {
  test('AgentsDirectoryView renders agent profiles, routers, and filter input', () => {
    const agents: Agent[] = [
      {
        id: 'a-1',
        name: 'Research Analyst',
        description: 'Deep web synthesis',
        hatColor: '#d9622b',
        hatGlyph: 'search',
        defaultHarness: 'antigravity',
        defaultModel: 'gemini-4-neon',
        contextTier: 'standard',
        instructions: '',
        pinned: true,
        updatedAt: '2026-12-01T12:00:00.000Z',
      },
    ];
    const routers: RouterConfig[] = [
      {
        id: 'r-1',
        name: 'Smart Router',
        description: 'Routes to specialist agents',
        instructions: '',
        engineType: 'harness',
        harness: 'codex',
        model: 'gpt-5',
        directProviderId: null,
        whitelistAgentIds: [],
        blacklistAgentIds: [],
        fallbackAgentId: null,
        enabled: true,
        createdAt: '2026-12-01T12:00:00.000Z',
        updatedAt: '2026-12-01T12:00:00.000Z',
      },
    ];
    const noop = () => {};
    const html = renderToStaticMarkup(
      React.createElement(AgentsDirectoryView, {
        agents,
        routers,
        onStartAgentSession: noop,
        onNewAgent: noop,
        onEditAgent: noop,
        onTogglePinAgent: noop,
        onDeleteAgent: noop,
        onStartRouterSession: noop,
        onNewRouter: noop,
        onEditRouter: noop,
        onDeleteRouter: noop,
      }),
    );

    expect(html).toContain('Agents &amp; Routers');
    expect(html).toContain('Research Analyst');
    expect(html).toContain('Smart Router');
    expect(html).toContain('Filter by name');
  });

  test('ApprovalCard renders theme-aware approval controls for pending approvals', () => {
    const approval: Approval = {
      id: 'ap-1',
      toolName: 'github.create_pr',
      argsJson: JSON.stringify({ title: 'Test PR' }),
      status: 'pending',
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
    };
    const noop = () => {};
    const html = renderToStaticMarkup(
      React.createElement(ApprovalCard, {
        approval,
        onChange: noop,
        onError: noop,
      }),
    );

    expect(html).toContain('Approval Required');
    expect(html).toContain('github.create_pr');
    expect(html).toContain('Approve Once');
    expect(html).toContain('Approve for Session');
    expect(html).toContain('Deny');
    expect(html).not.toContain('#1e1b16');
  });
});
