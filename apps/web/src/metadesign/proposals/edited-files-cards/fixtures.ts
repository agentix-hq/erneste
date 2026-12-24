import type { EditedFileSummary } from '../../../lib/api';

export const SINGLE_EDITED_FILE_FIXTURE: EditedFileSummary[] = [
  {
    path: 'notes/erneste-generative-ui-notes.md',
    operation: 'edit',
    addedLines: 13,
    removedLines: 0,
    versionNumber: 2,
    messageId: 'msg_single_demo',
  },
];

export const MULTI_EDITED_FILES_FIXTURE: EditedFileSummary[] = [
  {
    path: 'app/src/pages/reports/index.tsx',
    operation: 'edit',
    addedLines: 184,
    removedLines: 76,
    versionNumber: 4,
    messageId: 'msg_multi_demo',
  },
  {
    path: 'app/src/api/reports.ts',
    operation: 'edit',
    addedLines: 126,
    removedLines: 43,
    versionNumber: 3,
    messageId: 'msg_multi_demo',
  },
  {
    path: 'app/src/components/ReportHeader.tsx',
    operation: 'new',
    addedLines: 94,
    removedLines: 0,
    versionNumber: 1,
    messageId: 'msg_multi_demo',
  },
  {
    path: 'docs/architecture.md',
    operation: 'edit',
    addedLines: 18,
    removedLines: 6,
    versionNumber: 5,
    messageId: 'msg_multi_demo',
  },
  {
    path: 'notes/deprecated-mount.md',
    operation: 'delete',
    addedLines: 0,
    removedLines: 22,
    versionNumber: 2,
    messageId: 'msg_multi_demo',
  },
];

export function splitPath(fullPath: string): { dir: string; name: string } {
  const idx = fullPath.lastIndexOf('/');
  if (idx === -1) return { dir: '', name: fullPath };
  return {
    dir: fullPath.slice(0, idx + 1),
    name: fullPath.slice(idx + 1),
  };
}

export function sumDeltas(files: EditedFileSummary[]) {
  let added = 0;
  let removed = 0;
  for (const f of files) {
    added += f.addedLines;
    removed += f.removedLines;
  }
  return { added, removed };
}

export function opLabel(op: EditedFileSummary['operation']) {
  if (op === 'new') return 'Created';
  if (op === 'delete') return 'Deleted';
  return 'Edited';
}

export function opDotClass(op: EditedFileSummary['operation']) {
  if (op === 'new') return 'bg-emerald-400';
  if (op === 'delete') return 'bg-rose-400';
  return 'bg-amber-400';
}
