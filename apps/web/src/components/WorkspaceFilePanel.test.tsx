import { describe, expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { WorkspaceFilePanel, isHtmlPath, isMarkdownPath } from './WorkspaceFilePanel';

describe('WorkspaceFilePanel markdown viewer toggle', () => {
  test('isMarkdownPath matches markdown extensions case-insensitively', () => {
    expect(isMarkdownPath('moe-vs-dense-llms.md')).toBe(true);
    expect(isMarkdownPath('docs/guide.markdown')).toBe(true);
    expect(isMarkdownPath('README.MD')).toBe(true);
    expect(isMarkdownPath('src/index.ts')).toBe(false);
    expect(isMarkdownPath('notes.txt')).toBe(false);
  });

  test('renders View toggle button for markdown files in tab details bar', () => {
    const html = renderToStaticMarkup(
      <WorkspaceFilePanel
        sessionId="sess-1"
        openTabs={['moe-vs-dense-llms.md']}
        activePath="moe-vs-dense-llms.md"
        onSelectTab={() => {}}
        onCloseTab={() => {}}
        onCloseAll={() => {}}
      />,
    );

    expect(html).toContain('Toggle markdown viewer');
    expect(html).toContain('aria-pressed="false"');
    expect(html).toContain('>View<');
  });

  test('renders Copy and Download action buttons in tab details bar', () => {
    const html = renderToStaticMarkup(
      <WorkspaceFilePanel
        sessionId="sess-1"
        openTabs={['moe-vs-dense-llms.md']}
        activePath="moe-vs-dense-llms.md"
        onSelectTab={() => {}}
        onCloseTab={() => {}}
        onCloseAll={() => {}}
      />,
    );

    expect(html).toContain('aria-label="Copy file content"');
    expect(html).toContain('aria-label="Download file"');
  });

  test('hides View toggle button for non-markdown files', () => {
    const html = renderToStaticMarkup(
      <WorkspaceFilePanel
        sessionId="sess-1"
        openTabs={['src/index.ts']}
        activePath="src/index.ts"
        onSelectTab={() => {}}
        onCloseTab={() => {}}
        onCloseAll={() => {}}
      />,
    );

    expect(html).not.toContain('Toggle markdown viewer');
    expect(html).not.toContain('Toggle HTML preview');
  });

  test('isHtmlPath matches html/htm extensions case-insensitively', () => {
    expect(isHtmlPath('hardware-storage-prices/index.html')).toBe(true);
    expect(isHtmlPath('report.htm')).toBe(true);
    expect(isHtmlPath('PAGE.HTML')).toBe(true);
    expect(isHtmlPath('src/index.ts')).toBe(false);
    expect(isHtmlPath('notes.md')).toBe(false);
  });

  test('renders View toggle button for HTML files in tab details bar', () => {
    const html = renderToStaticMarkup(
      <WorkspaceFilePanel
        sessionId="sess-1"
        openTabs={['hardware-storage-prices/index.html']}
        activePath="hardware-storage-prices/index.html"
        onSelectTab={() => {}}
        onCloseTab={() => {}}
        onCloseAll={() => {}}
      />,
    );

    expect(html).toContain('Toggle HTML preview');
    expect(html).toContain('aria-pressed="false"');
    expect(html).toContain('>View<');
  });
});
