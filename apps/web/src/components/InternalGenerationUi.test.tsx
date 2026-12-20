import { describe, expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import type { Session } from '../lib/api';
import { FollowUpSuggestions } from './FollowUpSuggestions';
import { RecentSessionsGrid } from './RecentSessionsGrid';

const baseSession: Session = {
  id: 'sess-1',
  agentProfileId: 'agent-1',
  title: 'Auth refactor',
  harness: 'claude',
  model: 'claude-sonnet-4-5',
  thinkingLevel: 'Low',
  contextTier: 'standard',
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
};

describe('Internal Generation UI components', () => {
  test('RecentSessionsGrid prefers session.summary over raw lastMessagePreview', () => {
    const html = renderToStaticMarkup(
      <RecentSessionsGrid
        agentProfileId="agent-1"
        sessions={[
          {
            ...baseSession,
            id: 'sess-summary',
            title: 'With summary',
            summary: 'Added JWT authentication middleware and tests.',
            lastMessagePreview: '**Raw markdown** `with code` that should not appear',
          },
          {
            ...baseSession,
            id: 'sess-fallback',
            title: 'Without summary',
            summary: null,
            lastMessagePreview: 'Fallback preview text',
          },
        ]}
        onSelectSession={() => {}}
      />,
    );

    expect(html).toContain('Added JWT authentication middleware and tests.');
    expect(html).not.toContain('**Raw markdown**');
    expect(html).toContain('Fallback preview text');
  });

  test('FollowUpSuggestions renders suggestion pills and hides when empty', () => {
    const emptyHtml = renderToStaticMarkup(
      <FollowUpSuggestions suggestions={[]} onSelect={() => {}} onDismiss={() => {}} />,
    );
    expect(emptyHtml).toBe('');

    const populatedHtml = renderToStaticMarkup(
      <FollowUpSuggestions
        suggestions={['Run unit tests', 'Show the git diff']}
        onSelect={() => {}}
        onDismiss={() => {}}
      />,
    );
    expect(populatedHtml).toContain('Run unit tests');
    expect(populatedHtml).toContain('Show the git diff');
    expect(populatedHtml).toContain('Dismiss follow-up suggestions');
  });
});
