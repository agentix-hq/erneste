export type WorkspaceFileOperation =
  | 'read'
  | 'edit'
  | 'new'
  | 'delete'
  | 'searchFilename'
  | 'searchFileContents';

export type WorkspaceMutationOperation = 'new' | 'edit' | 'delete';

export interface DiffLine {
  type: 'context' | 'add' | 'remove';
  text: string;
  oldLine?: number;
  newLine?: number;
}

export interface DiffHunk {
  header: string;
  oldStart: number;
  oldLines: number;
  newStart: number;
  newLines: number;
  lines: DiffLine[];
}

export interface CompactDiffResult {
  hunks: DiffHunk[];
  addedLines: number;
  removedLines: number;
}

export interface EditedFileSummary {
  path: string;
  operation: WorkspaceMutationOperation;
  addedLines: number;
  removedLines: number;
  versionNumber: number;
  messageId: string | null;
}

export interface WorkspaceFileVersionEntry {
  id: string;
  sessionId: string;
  messageId: string | null;
  path: string;
  versionNumber: number;
  operation: WorkspaceMutationOperation;
  beforeContent: string | null;
  afterContent: string | null;
  hunks: DiffHunk[];
  patch: string;
  addedLines: number;
  removedLines: number;
  createdAt: string;
}

function splitLines(text: string): string[] {
  if (text === '') return [];
  const normalized = text.replace(/\r\n/g, '\n');
  const lines = normalized.split('\n');
  if (lines.length > 0 && lines[lines.length - 1] === '') {
    lines.pop();
  }
  return lines;
}

interface RawOp {
  type: 'context' | 'add' | 'remove';
  text: string;
  oldLine?: number;
  newLine?: number;
}

function computeLineOps(oldLines: string[], newLines: string[]): RawOp[] {
  const m = oldLines.length;
  const n = newLines.length;

  let prefix = 0;
  while (prefix < m && prefix < n && oldLines[prefix] === newLines[prefix]) {
    prefix++;
  }

  let suffix = 0;
  while (
    suffix < m - prefix &&
    suffix < n - prefix &&
    oldLines[m - 1 - suffix] === newLines[n - 1 - suffix]
  ) {
    suffix++;
  }

  const ops: RawOp[] = [];
  for (let i = 0; i < prefix; i++) {
    ops.push({ type: 'context', text: oldLines[i], oldLine: i + 1, newLine: i + 1 });
  }

  const midOld = oldLines.slice(prefix, m - suffix);
  const midNew = newLines.slice(prefix, n - suffix);
  const mo = midOld.length;
  const mn = midNew.length;

  if (mo === 0 && mn === 0) {
    // identical middle
  } else if (mo * mn > 2_000_000) {
    // Fallback for huge files to avoid O(m*n) memory spikes
    for (let i = 0; i < mo; i++) {
      ops.push({ type: 'remove', text: midOld[i], oldLine: prefix + i + 1 });
    }
    for (let j = 0; j < mn; j++) {
      ops.push({ type: 'add', text: midNew[j], newLine: prefix + j + 1 });
    }
  } else {
    const dp = new Uint32Array((mo + 1) * (mn + 1));
    const stride = mn + 1;
    for (let i = mo - 1; i >= 0; i--) {
      for (let j = mn - 1; j >= 0; j--) {
        if (midOld[i] === midNew[j]) {
          dp[i * stride + j] = dp[(i + 1) * stride + (j + 1)] + 1;
        } else {
          const down = dp[(i + 1) * stride + j];
          const right = dp[i * stride + (j + 1)];
          dp[i * stride + j] = down >= right ? down : right;
        }
      }
    }

    let i = 0;
    let j = 0;
    while (i < mo && j < mn) {
      if (midOld[i] === midNew[j]) {
        ops.push({
          type: 'context',
          text: midOld[i],
          oldLine: prefix + i + 1,
          newLine: prefix + j + 1,
        });
        i++;
        j++;
      } else if (dp[(i + 1) * stride + j] >= dp[i * stride + (j + 1)]) {
        ops.push({ type: 'remove', text: midOld[i], oldLine: prefix + i + 1 });
        i++;
      } else {
        ops.push({ type: 'add', text: midNew[j], newLine: prefix + j + 1 });
        j++;
      }
    }
    while (i < mo) {
      ops.push({ type: 'remove', text: midOld[i], oldLine: prefix + i + 1 });
      i++;
    }
    while (j < mn) {
      ops.push({ type: 'add', text: midNew[j], newLine: prefix + j + 1 });
      j++;
    }
  }

  for (let s = 0; s < suffix; s++) {
    const oi = m - suffix + s;
    const ni = n - suffix + s;
    ops.push({ type: 'context', text: oldLines[oi], oldLine: oi + 1, newLine: ni + 1 });
  }

  return ops;
}

/**
 * Computes compact unified diff hunks keeping only `contextLines` (default 3)
 * unchanged lines around changed regions.
 */
export function computeCompactDiff(
  beforeText: string | null,
  afterText: string | null,
  contextLines = 3,
): CompactDiffResult {
  const oldLines = beforeText === null ? [] : splitLines(beforeText);
  const newLines = afterText === null ? [] : splitLines(afterText);

  if (beforeText === null) {
    const lines: DiffLine[] = newLines.map((text, idx) => ({
      type: 'add',
      text,
      newLine: idx + 1,
    }));
    if (lines.length === 0) {
      return { hunks: [], addedLines: 0, removedLines: 0 };
    }
    return {
      hunks: [
        {
          header: `@@ -0,0 +1,${lines.length} @@`,
          oldStart: 0,
          oldLines: 0,
          newStart: 1,
          newLines: lines.length,
          lines,
        },
      ],
      addedLines: lines.length,
      removedLines: 0,
    };
  }

  if (afterText === null) {
    const lines: DiffLine[] = oldLines.map((text, idx) => ({
      type: 'remove',
      text,
      oldLine: idx + 1,
    }));
    if (lines.length === 0) {
      return { hunks: [], addedLines: 0, removedLines: 0 };
    }
    return {
      hunks: [
        {
          header: `@@ -1,${lines.length} +0,0 @@`,
          oldStart: 1,
          oldLines: lines.length,
          newStart: 0,
          newLines: 0,
          lines,
        },
      ],
      addedLines: 0,
      removedLines: lines.length,
    };
  }

  const ops = computeLineOps(oldLines, newLines);
  const changeIndices: number[] = [];
  let addedLines = 0;
  let removedLines = 0;

  for (let idx = 0; idx < ops.length; idx++) {
    if (ops[idx].type !== 'context') {
      changeIndices.push(idx);
      if (ops[idx].type === 'add') addedLines++;
      else removedLines++;
    }
  }

  if (changeIndices.length === 0) {
    return { hunks: [], addedLines: 0, removedLines: 0 };
  }

  const ranges: Array<{ start: number; end: number }> = [];
  for (const idx of changeIndices) {
    const start = Math.max(0, idx - contextLines);
    const end = Math.min(ops.length - 1, idx + contextLines);
    const prev = ranges[ranges.length - 1];
    if (prev && start <= prev.end + 1) {
      prev.end = Math.max(prev.end, end);
    } else {
      ranges.push({ start, end });
    }
  }

  const hunks: DiffHunk[] = ranges.map(({ start, end }) => {
    const slice = ops.slice(start, end + 1);
    const firstOld = slice.find((l) => l.oldLine !== undefined)?.oldLine ?? 1;
    const firstNew = slice.find((l) => l.newLine !== undefined)?.newLine ?? 1;
    const oldCount = slice.filter((l) => l.type !== 'add').length;
    const newCount = slice.filter((l) => l.type !== 'remove').length;
    const oldStart = oldCount === 0 ? Math.max(0, firstOld - 1) : firstOld;
    const newStart = newCount === 0 ? Math.max(0, firstNew - 1) : firstNew;
    return {
      header: `@@ -${oldStart},${oldCount} +${newStart},${newCount} @@`,
      oldStart,
      oldLines: oldCount,
      newStart,
      newLines: newCount,
      lines: slice,
    };
  });

  return { hunks, addedLines, removedLines };
}

/**
 * Formats compact diff hunks as a standard unified patch string suitable for @pierre/diffs PatchDiff.
 */
export function buildUnifiedPatch(
  path: string,
  hunks: DiffHunk[],
  operation: WorkspaceMutationOperation = 'edit',
): string {
  const cleanPath = path.replace(/^\/+/, '');
  const oldHeader = operation === 'new' ? '--- /dev/null' : `--- a/${cleanPath}`;
  const newHeader = operation === 'delete' ? '+++ /dev/null' : `+++ b/${cleanPath}`;
  if (hunks.length === 0) {
    return `${oldHeader}\n${newHeader}\n`;
  }
  const parts: string[] = [oldHeader, newHeader];
  for (const hunk of hunks) {
    parts.push(hunk.header);
    for (const line of hunk.lines) {
      const prefix = line.type === 'add' ? '+' : line.type === 'remove' ? '-' : ' ';
      parts.push(`${prefix}${line.text}`);
    }
  }
  return parts.join('\n') + '\n';
}
