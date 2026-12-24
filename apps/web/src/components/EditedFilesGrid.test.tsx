import { describe, expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { EditedFilesGrid } from './EditedFilesGrid';
import type { EditedFileSummary } from '../lib/api';

describe('EditedFilesGrid', () => {
  test('returns empty markup when there are no edited files', () => {
    const html = renderToStaticMarkup(
      <EditedFilesGrid files={[]} onSelectFile={() => {}} />,
    );
    expect(html).toBe('');
  });

  test('renders single-file card with singular View diff button and delta', () => {
    const files: EditedFileSummary[] = [
      {
        path: 'notes/erneste-generative-ui-notes.md',
        operation: 'edit',
        addedLines: 13,
        removedLines: 0,
        versionNumber: 2,
        messageId: 'msg_1',
      },
    ];
    const html = renderToStaticMarkup(
      <EditedFilesGrid files={files} onSelectFile={() => {}} />,
    );
    expect(html).toContain('notes/');
    expect(html).toContain('erneste-generative-ui-notes.md');
    expect(html).toContain('>+13<');
    expect(html).not.toContain('>-0<');
    expect(html).toContain('View diff');
    expect(html).not.toContain('View diffs');
  });

  test('renders multi-file expandable card with plural View diffs button and aggregate deltas', () => {
    const files: EditedFileSummary[] = [
      {
        path: 'app/src/index.tsx',
        operation: 'edit',
        addedLines: 20,
        removedLines: 5,
        versionNumber: 2,
        messageId: 'msg_2',
      },
      {
        path: 'app/src/api.ts',
        operation: 'new',
        addedLines: 10,
        removedLines: 0,
        versionNumber: 1,
        messageId: 'msg_2',
      },
    ];
    const html = renderToStaticMarkup(
      <EditedFilesGrid files={files} onSelectFile={() => {}} />,
    );
    expect(html).toContain('Edited 2 files');
    expect(html).toContain('+30');
    expect(html).toContain('-5');
    expect(html).toContain('View diffs');
    expect(html).toContain('aria-expanded="false"');
  });
});
