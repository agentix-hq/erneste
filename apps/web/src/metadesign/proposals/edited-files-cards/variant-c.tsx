import { useState } from 'react';
import { ChevronDown, ChevronRight, FileDiff } from 'lucide-react';
import type { EditedFileSummary } from '../../../lib/api';
import { opDotClass, opLabel, splitPath, sumDeltas } from './fixtures';

export function CompactExpandableCard({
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
          <span className="flex shrink-0 items-center gap-1 font-mono text-[11px]">
            {added > 0 && <span className="text-emerald-400">+{added}</span>}
            {removed > 0 && <span className="text-rose-400">-{removed}</span>}
          </span>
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
          Review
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
                title={`${opLabel(file.operation)}: ${file.path}`}
                className={`flex w-full items-center justify-between gap-3 px-3 py-1.5 text-left transition-colors ${
                  active
                    ? 'bg-[var(--accent)]/10 text-[var(--text)]'
                    : 'hover:bg-[var(--side)]'
                }`}
              >
                <span className="flex min-w-0 items-center gap-2 truncate font-mono text-[11px]">
                  <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${opDotClass(file.operation)}`} />
                  <span className="truncate">
                    {dir && <span className="text-[var(--muted)]">{dir}</span>}
                    <span className="font-semibold text-[var(--text)]">{name}</span>
                  </span>
                </span>
                <span className="flex shrink-0 items-center gap-1.5 font-mono text-[11px]">
                  {file.addedLines > 0 && <span className="text-emerald-400">+{file.addedLines}</span>}
                  {file.removedLines > 0 && <span className="text-rose-400">-{file.removedLines}</span>}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
