import { describe, expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { WorkProcessBlock } from './AssistantMessage';

describe('WorkProcessBlock elapsed timer', () => {
  test('initializes elapsed working duration from startedAtMs on mount', () => {
    const startedAtMs = Date.now() - 125_000;
    const html = renderToStaticMarkup(
      <WorkProcessBlock
        thinkingText="Analyzing repository"
        working={true}
        startedAtMs={startedAtMs}
      />,
    );

    expect(html).toContain('Working (2m 5s)');
  });

  test('falls back to Working... when startedAtMs is omitted', () => {
    const html = renderToStaticMarkup(
      <WorkProcessBlock
        thinkingText="Starting turn"
        working={true}
      />,
    );

    expect(html).toContain('Working...');
  });

  test('shows initialDurationSeconds when completed', () => {
    const html = renderToStaticMarkup(
      <WorkProcessBlock
        thinkingText="Done thinking"
        working={false}
        initialDurationSeconds={42}
      />,
    );

    expect(html).toContain('Worked for 42s');
  });
});
