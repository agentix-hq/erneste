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

export function EditedFilesGrid({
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
      <div className="flex flex-wrap gap-1.5">
        {files.map((file) => {
          const active = file.path === activePath;
          return (
            <button
              key={file.path}
              type="button"
              onClick={() => onSelectFile(file.path)}
              title={`${opTitle(file.operation)}: ${file.path}`}
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] transition-colors ${
                active
                  ? 'border-[var(--accent)] bg-[var(--card)] text-[var(--text)]'
                  : 'border-[var(--border)] bg-[var(--side)] text-[var(--muted)] hover:border-[var(--text)]/25 hover:text-[var(--text)]'
              }`}
            >
              <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${opDot(file.operation)}`} />
              <span className="max-w-[220px] truncate font-mono">{file.path}</span>
              {file.addedLines > 0 && (
                <span className="font-mono text-[10px] text-emerald-400">+{file.addedLines}</span>
              )}
              {file.removedLines > 0 && (
                <span className="font-mono text-[10px] text-rose-400">-{file.removedLines}</span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
