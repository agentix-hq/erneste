import { FileMinus2, FilePenLine, FilePlus2 } from 'lucide-react';
import type { EditedFileSummary } from '../../../lib/api';
import { opLabel, splitPath } from './fixtures';

function OpIcon({ op }: { op: EditedFileSummary['operation'] }) {
  if (op === 'new') return <FilePlus2 size={14} className="text-emerald-400" />;
  if (op === 'delete') return <FileMinus2 size={14} className="text-rose-400" />;
  return <FilePenLine size={14} className="text-amber-400" />;
}

export function IndividualFileCards({
  files,
  activePath,
  onSelectFile,
}: {
  files: EditedFileSummary[];
  activePath?: string | null;
  onSelectFile: (path: string) => void;
}) {
  if (files.length === 0) return null;

  return (
    <div className="mt-2.5 space-y-1.5">
      <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--muted)]">
        Edited files
      </div>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {files.map((file) => {
          const { dir, name } = splitPath(file.path);
          const active = file.path === activePath;
          return (
            <button
              key={file.path}
              type="button"
              onClick={() => onSelectFile(file.path)}
              title={`${opLabel(file.operation)}: ${file.path}`}
              className={`flex items-center justify-between gap-2.5 rounded-xl border px-3 py-2 text-left transition-colors ${
                active
                  ? 'border-[var(--accent)] bg-[var(--accent)]/10 text-[var(--text)]'
                  : 'border-[var(--border)] bg-[var(--card)] hover:border-[var(--text)]/25 hover:bg-[var(--side)]'
              }`}
            >
              <div className="flex min-w-0 items-center gap-2.5">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--side)]">
                  <OpIcon op={file.operation} />
                </span>
                <div className="min-w-0">
                  <div className="truncate font-mono text-[11.5px] font-semibold text-[var(--text)]">
                    {name}
                  </div>
                  {dir && (
                    <div className="truncate font-mono text-[10px] text-[var(--muted)]">
                      {dir}
                    </div>
                  )}
                </div>
              </div>
              <div className="flex shrink-0 flex-col items-end font-mono text-[10.5px] leading-tight">
                {file.addedLines > 0 && <span className="text-emerald-400">+{file.addedLines}</span>}
                {file.removedLines > 0 && <span className="text-rose-400">-{file.removedLines}</span>}
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
