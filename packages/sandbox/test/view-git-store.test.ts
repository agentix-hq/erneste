import { afterAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ViewGitStore, bundleViewFromTree } from '../src/view-git-store';

const tempRoot = mkdtempSync(join(tmpdir(), 'erneste-view-git-test-'));

afterAll(() => {
  rmSync(tempRoot, { recursive: true, force: true });
});

describe('ViewGitStore', () => {
  test('commits atomic batches to bare Git repo without working tree checkout', async () => {
    const store = new ViewGitStore(tempRoot);
    const res = await store.commitBatch('view-demo', {
      commitMsg: 'Initial scaffold',
      operations: [
        {
          operationType: 'new',
          path: 'App.tsx',
          content: `import React from 'react';\nexport default function App() { return <div>Hello</div>; }\n`,
        },
        {
          operationType: 'new',
          path: 'view.json',
          content: JSON.stringify({ title: 'Demo View' }),
        },
      ],
    });

    expect(res.ref).toBe('refs/heads/main');
    expect(res.commitSha).toMatch(/^[0-9a-f]{40}$/);
    expect(res.filesChanged.sort()).toEqual(['App.tsx', 'view.json']);

    const appContent = await store.readFile('view-demo', 'refs/heads/main', 'App.tsx');
    expect(appContent).toContain('Hello');
  });

  test('isolates parallel thread drafts on refs/drafts/<threadId> and squash-merges with metadata', async () => {
    const store = new ViewGitStore(tempRoot);
    await store.commitBatch('view-parallel', {
      commitMsg: 'Base view',
      operations: [
        { operationType: 'new', path: 'App.tsx', content: 'export default () => <h1>Base</h1>;' },
      ],
    });

    // Thread 1 edits draft
    await store.commitBatch('view-parallel', {
      threadId: 'thread-1',
      commitMsg: 'Thread 1 update',
      operations: [
        { operationType: 'edit', path: 'App.tsx', oldText: 'Base', newText: 'Thread 1' },
      ],
    });

    // Thread 2 edits draft independently
    await store.commitBatch('view-parallel', {
      threadId: 'thread-2',
      commitMsg: 'Thread 2 update',
      operations: [
        { operationType: 'edit', path: 'App.tsx', oldText: 'Base', newText: 'Thread 2' },
      ],
    });

    expect(await store.readFile('view-parallel', 'refs/heads/main', 'App.tsx')).toContain('Base');
    expect(await store.readFile('view-parallel', 'refs/drafts/thread-1', 'App.tsx')).toContain('Thread 1');
    expect(await store.readFile('view-parallel', 'refs/drafts/thread-2', 'App.tsx')).toContain('Thread 2');

    const status1 = await store.getDraftStatus('view-parallel', 'thread-1');
    expect(status1.hasDraft).toBe(true);
    expect(status1.aheadCount).toBe(1);

    // Squash-merge thread-1 onto main
    const merged = await store.squashMergeDraft('view-parallel', 'thread-1', {
      messageId: 'msg-42',
      summary: 'Apply Thread 1 changes',
    });
    expect(merged.mainSha).toMatch(/^[0-9a-f]{40}$/);

    // main now has Thread 1, draft ref is cleaned up, thread-2 draft still exists
    expect(await store.readFile('view-parallel', 'refs/heads/main', 'App.tsx')).toContain('Thread 1');
    expect((await store.getDraftStatus('view-parallel', 'thread-1')).hasDraft).toBe(false);
    expect((await store.getDraftStatus('view-parallel', 'thread-2')).hasDraft).toBe(true);

    const history = await store.listHistory('view-parallel', 'refs/heads/main', 5);
    expect(history[0]?.subject).toBe('Apply Thread 1 changes');
    expect(history[0]?.body).toContain('Thread-Id: thread-1');
    expect(history[0]?.body).toContain('Message-Id: msg-42');

    // Discard thread-2 draft
    expect(await store.discardDraft('view-parallel', 'thread-2')).toBe(true);
    expect((await store.getDraftStatus('view-parallel', 'thread-2')).hasDraft).toBe(false);
  });

  test('bundleViewFromTree compiles valid TSX and reports errors on broken TSX', async () => {
    const validFiles = new Map<string, string>([
      [
        'App.tsx',
        `import React from 'react';
import { Card } from '@erneste/ui';
import { helper } from './helper';
export default function App() {
  return <Card title={helper()}>Hello</Card>;
}`,
      ],
      ['helper.ts', `export function helper() { return 'Stats'; }`],
    ]);

    const ok = await bundleViewFromTree(validFiles);
    expect(ok.ok).toBe(true);
    expect(ok.code).toContain('Stats');
    expect(ok.errors).toEqual([]);

    const brokenFiles = new Map<string, string>([
      ['App.tsx', `export default function App() { return <div>Unclosed; }`],
    ]);
    const bad = await bundleViewFromTree(brokenFiles);
    expect(bad.ok).toBe(false);
    expect(bad.errors.length).toBeGreaterThan(0);
  });
});
