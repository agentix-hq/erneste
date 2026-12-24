import { useState } from 'react';
import { FileDiff } from 'lucide-react';
import type { EditedFileSummary } from '../../../lib/api';
import { opDotClass, opLabel, splitPath, sumDeltas } from './fixtures';

const DEFAULT_VISIBLE = 2;

export function CodexSummaryCard({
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

  const { added, removed } = sumDeltas(files);
  const visible = expanded ? files : files.slice(0, DEFAULT_VISIBLE);
  const hiddenCount = files.length - visible.length;

  return (
    <div className="mt-2.5 overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--card)]">
      <div className="flex items-center justify-between gap-3 px-3.5 py-2.5">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--side)] text-[var(--muted)]">
            <FileDiff size={16} />
          </div>
          <div className="min-w-0">
            <div className="truncate text-[13px] font-medium leading-tight text-[var(--text)]">
              Edited {files.length} {files.length === 1 ? 'file' : 'files'}
            </div>
            <div className="mt-0.5 flex items-center gap-1.5 font-mono text-[11px] leading-none">
              {added > 0 && <span className="text-emerald-400">+{added}</span>}
              {removed > 0 && <span className="text-rose-400">-{removed}</span>}
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={() => onSelectFile(files[0].path)}
          className="shrink-0 rounded-full border border-[var(--border)] bg-[var(--bg)] px-3 py-1 text-[11px] font-medium text-[var(--text)] transition-colors hover:border-[var(--text)]/25 hover:bg-[var(--side)]"
        >
          Review
        </button>
      </div>

      <div className="divide-y divide-[var(--border)]/60 border-t border-[var(--border)]/70">
        {visible.map((file) => {
          const { dir, name } = splitPath(file.path);
          const active = file.path === activePath;
          return (
            <button
              key={file.path}
              type="button"
              onClick={() => onSelectFile(file.path)}
              title={`${opLabel(file.operation)}: ${file.path}`}
              className={`flex w-full items-center justify-between gap-3 px-3.5 py-2 text-left text-[12px] transition-colors ${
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

        {hiddenCount > 0 && (
          <button
            type="button"
            onClick={() => setExpanded(true)}
            className="w-full px-3.5 py-1.5 text-left text-[11px] font-medium text-[var(--muted)] transition-colors hover:bg-[var(--side)] hover:text-[var(--text)]"
          >
            +{hiddenCount} more
          </button>
        )}
        {expanded && files.length > DEFAULT_VISIBLE && (
          <button
            type="button"
            onClick={() => setExpanded(false)}
            className="w-full px-3.5 py-1.5 text-left text-[11px] font-medium text-[var(--muted)] transition-colors hover:bg-[var(--side)] hover:text-[var(--text)]"
          >
            Show less
          </button>
        )}
      </div>
    </div>
  );
}
