import { describe, expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { extractWebSearchData, ToolCallRow, WorkProcessBlock } from './AssistantMessage';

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

describe('Web search Formatted tab', () => {
  test('extractWebSearchData parses normalized results with metadata', () => {
    const parsed = extractWebSearchData({
      rawOutput: JSON.stringify({
        provider: 'searxng',
        query: 'bafoeg-digital',
        results: [
          {
            title: 'BAföG Digital',
            url: 'https://www.bafoeg-digital.de',
            snippet: 'Online Antrag stellen',
            publishedDate: '2026-01-15',
          },
        ],
      }),
    });

    expect(parsed.provider).toBe('searxng');
    expect(parsed.hasResultsField).toBe(true);
    expect(parsed.results).toEqual([
      {
        title: 'BAföG Digital',
        url: 'https://www.bafoeg-digital.de',
        snippet: 'Online Antrag stellen',
        published: '2026-01-15',
      },
    ]);
  });

  test('extractWebSearchData parses rawText when Firecrawl returns empty results', () => {
    const parsed = extractWebSearchData({
      content: [
        {
          type: 'text',
          text: JSON.stringify({
            provider: 'firecrawl',
            query: 'Schüler-BAföG',
            results: [],
            rawText:
              "Firecrawl's daily limit without an account was reached.\n\nFix: https://firecrawl.dev/k/abc",
          }),
        },
      ],
    });

    expect(parsed.provider).toBe('firecrawl');
    expect(parsed.hasResultsField).toBe(true);
    expect(parsed.results).toEqual([]);
    expect(parsed.rawText).toContain("Firecrawl's daily limit");
  });

  test('ToolCallRow renders Formatted tab for web search with results', () => {
    const html = renderToStaticMarkup(
      <ToolCallRow
        call={{
          toolName: 'web_search',
          status: 'completed',
          rawInput: { ServerName: 'erneste', ToolName: 'web_search', Arguments: { query: 'bafoeg' } },
          rawOutput: JSON.stringify({
            provider: 'firecrawl',
            query: 'bafoeg',
            results: [
              {
                title: 'BAföG Digital',
                url: 'https://www.bafoeg-digital.de',
                snippet: 'Apply online',
              },
            ],
          }),
        }}
      />,
    );

    expect(html).toContain('Formatted (1)');
    expect(html).toContain('BAföG Digital');
    expect(html).toContain('https://www.bafoeg-digital.de');
    expect(html).toContain('Apply online');
  });

  test('ToolCallRow renders Formatted tab for Firecrawl rawText with clickable links', () => {
    const html = renderToStaticMarkup(
      <ToolCallRow
        call={{
          toolName: 'web_search',
          status: 'completed',
          rawInput: {
            ServerName: 'erneste',
            ToolName: 'web_search',
            Arguments: { query: 'Schüler-BAföG' },
          },
          content: [
            {
              type: 'text',
              text: JSON.stringify({
                provider: 'firecrawl',
                query: 'Schüler-BAföG',
                results: [],
                rawText:
                  "Firecrawl's daily limit without an account was reached.\n\nCreate an API key at https://firecrawl.dev/k/abc",
              }),
            },
          ],
        }}
      />,
    );

    expect(html).toContain('>Formatted<');
    expect(html).toContain('firecrawl');
    expect(html).toContain('href="https://firecrawl.dev/k/abc"');
    expect(html).not.toContain('\\n\\n');
  });

  test('ToolCallRow renders Formatted (0) tab for empty web search results', () => {
    const html = renderToStaticMarkup(
      <ToolCallRow
        call={{
          toolName: 'web_search',
          status: 'completed',
          rawInput: { ServerName: 'erneste', ToolName: 'web_search', Arguments: { query: 'nothing' } },
          rawOutput: JSON.stringify({
            provider: 'searxng',
            query: 'nothing',
            results: [],
          }),
        }}
      />,
    );

    expect(html).toContain('Formatted (0)');
    expect(html).toContain('No results found (searxng).');
  });
});
