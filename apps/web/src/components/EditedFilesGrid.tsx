import { useState } from 'react';
import { ChevronDown, ChevronRight, FileDiff } from 'lucide-react';
import type { EditedFileSummary } from '../lib/api';

function opDot(op: EditedFileSummary['operation']) {
  if (op === 'new') return 'bg-emerald-400';
  if (op === 'delete') return 'bg-rose-400';
  return 'bg-amber-400';
}

function opTitle(op: EditedFileSummary['operation']) {
  if (op === 'new') return 'Created';
  if (op === 'delete') return 'Deleted';
  return 'Edited';
}

function splitPath(fullPath: string): { dir: string; name: string } {
  const idx = fullPath.lastIndexOf('/');
  if (idx === -1) return { dir: '', name: fullPath };
  return {
    dir: fullPath.slice(0, idx + 1),
    name: fullPath.slice(idx + 1),
  };
}

function sumDeltas(files: EditedFileSummary[]) {
  let added = 0;
  let removed = 0;
  for (const f of files) {
    added += f.addedLines;
    removed += f.removedLines;
  }
  return { added, removed };
}

export function EditedFilesGrid({
  files,
  activePath,
  onSelectFile,
}: {
  files: EditedFileSummary[];
  activePath?: string | null;
  onSelectFile: (path: string) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  if (files.length === 0) return null;

  const isSingle = files.length === 1;
  const { added, removed } = sumDeltas(files);
  const single = isSingle ? splitPath(files[0].path) : null;

  return (
    <div className="mt-2.5 overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--card)]">
      <div className="flex items-center justify-between gap-2.5 px-3 py-2">
        <button
          type="button"
          onClick={() => (isSingle ? onSelectFile(files[0].path) : setExpanded((v) => !v))}
          aria-expanded={isSingle ? undefined : expanded}
          title={isSingle ? `${opTitle(files[0].operation)}: ${files[0].path}` : undefined}
          className="flex min-w-0 flex-1 items-center gap-2 text-left"
        >
          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-[var(--border)] bg-[var(--side)] text-[var(--muted)]">
            <FileDiff size={13} />
          </span>
          {isSingle && single ? (
            <span className="truncate font-mono text-[11.5px]">
              {single.dir && <span className="text-[var(--muted)]">{single.dir}</span>}
              <span className="font-semibold text-[var(--text)]">{single.name}</span>
            </span>
          ) : (
            <span className="truncate text-[12.5px] font-medium text-[var(--text)]">
              Edited {files.length} files
            </span>
          )}
          {(added > 0 || removed > 0) && (
            <span className="flex shrink-0 items-center gap-1 font-mono text-[11px] tabular-nums">
              {added > 0 && <span className="text-emerald-400">+{added}</span>}
              {removed > 0 && <span className="text-rose-400">-{removed}</span>}
            </span>
          )}
          {!isSingle && (
            <span className="text-[var(--muted)]">
              {expanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => onSelectFile(files[0].path)}
          className="shrink-0 rounded-full border border-[var(--border)] bg-[var(--bg)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--text)] transition-colors hover:border-[var(--text)]/25 hover:bg-[var(--side)]"
        >
          {isSingle ? 'View diff' : 'View diffs'}
        </button>
      </div>

      {!isSingle && expanded && (
        <div className="divide-y divide-[var(--border)]/60 border-t border-[var(--border)]/70">
          {files.map((file) => {
            const { dir, name } = splitPath(file.path);
            const active = file.path === activePath;
            return (
              <button
                key={file.path}
                type="button"
                onClick={() => onSelectFile(file.path)}
                title={`${opTitle(file.operation)}: ${file.path}`}
                className={`flex w-full items-center justify-between gap-3 px-3 py-1.5 text-left transition-colors ${
                  active
                    ? 'bg-[var(--accent)]/10 text-[var(--text)]'
                    : 'hover:bg-[var(--side)]'
                }`}
              >
                <span className="flex min-w-0 items-center gap-2 truncate font-mono text-[11px]">
                  <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${opDot(file.operation)}`} />
                  <span className="truncate">
                    {dir && <span className="text-[var(--muted)]">{dir}</span>}
                    <span className="font-semibold text-[var(--text)]">{name}</span>
                  </span>
                </span>
                {(file.addedLines > 0 || file.removedLines > 0) && (
                  <span className="flex shrink-0 items-center gap-1.5 font-mono text-[11px] tabular-nums">
                    {file.addedLines > 0 && (
                      <span className="text-emerald-400">+{file.addedLines}</span>
                    )}
                    {file.removedLines > 0 && (
                      <span className="text-rose-400">-{file.removedLines}</span>
                    )}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
