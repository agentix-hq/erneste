import { useState } from 'react';
import { FileCode2, FileMinus2, FilePlus2, History, X } from 'lucide-react';
import { EDITED_FILES_FIXTURE, type FileOp } from '../edited-files-grid/fixtures';

function OpIcon({ op }: { op: FileOp }) {
  if (op === 'new') return <FilePlus2 size={12} className="text-emerald-400" />;
  if (op === 'delete') return <FileMinus2 size={12} className="text-rose-400" />;
  return <FileCode2 size={12} className="text-amber-400" />;
}

/**
 * Option B: Segmented File / History switcher paired with a native Version select.
 */
export function WorkspaceFileTabVariantB() {
  const [openPaths, setOpenPaths] = useState<string[]>(
    EDITED_FILES_FIXTURE.map((f) => f.path),
  );
  const [activePath, setActivePath] = useState<string>('docs/architecture.md');
  const [mode, setMode] = useState<'file' | 'history'>('history');
  const [selectedVersion, setSelectedVersion] = useState<'all' | number>('all');

  const activeFile =
    EDITED_FILES_FIXTURE.find((f) => f.path === activePath) ?? EDITED_FILES_FIXTURE[0];
  const latest = activeFile.versions[0];

  return (
    <div className="overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--side)]">
      <div className="flex items-center gap-1 overflow-x-auto border-b border-[var(--border)] bg-[var(--bg)] px-2 py-1.5">
        {openPaths.map((p) => {
          const f = EDITED_FILES_FIXTURE.find((item) => item.path === p);
          if (!f) return null;
          return (
            <div
              key={p}
              className={`inline-flex items-center gap-1.5 rounded px-2 py-1 text-[11px] ${
                p === activeFile.path
                  ? 'bg-[var(--card)] font-medium text-[var(--text)]'
                  : 'text-[var(--muted)] hover:text-[var(--text)]'
              }`}
            >
              <OpIcon op={f.operation} />
              <button
                type="button"
                onClick={() => {
                  setActivePath(p);
                  setSelectedVersion('all');
                }}
                className="font-mono"
              >
                {f.name}
              </button>
              <button
                type="button"
                onClick={() => {
                  const next = openPaths.filter((item) => item !== p);
                  if (next.length === 0) return;
                  setOpenPaths(next);
                  if (activePath === p) setActivePath(next[0]);
                }}
                className="text-[var(--muted)] hover:text-[var(--text)]"
              >
                <X size={10} />
              </button>
            </div>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] px-3 py-2">
        <div className="inline-flex rounded-md border border-[var(--border)] bg-[var(--bg)] p-0.5 text-[11px]">
          <button
            type="button"
            onClick={() => setMode('file')}
            className={`rounded px-2 py-0.5 ${
              mode === 'file'
                ? 'bg-[var(--card)] font-medium text-[var(--text)]'
                : 'text-[var(--muted)]'
            }`}
          >
            File
          </button>
          <button
            type="button"
            onClick={() => setMode('history')}
            className={`inline-flex items-center gap-1 rounded px-2 py-0.5 ${
              mode === 'history'
                ? 'bg-[var(--card)] font-medium text-[var(--text)]'
                : 'text-[var(--muted)]'
            }`}
          >
            <History size={11} />
            History ({activeFile.versions.length})
          </button>
        </div>

        <select
          aria-label="Version select"
          value={selectedVersion === 'all' ? 'all' : String(selectedVersion)}
          onChange={(e) => {
            const v = e.target.value;
            setSelectedVersion(v === 'all' ? 'all' : Number(v));
            setMode('history');
          }}
          className="rounded-md border border-[var(--border)] bg-[var(--card)] px-2 py-1 font-mono text-[11px] text-[var(--text)]"
        >
          <option value="all">All thread diffs ({activeFile.versions.length})</option>
          {activeFile.versions.map((ver) => (
            <option key={ver.version} value={ver.version}>
              v{ver.version} · {ver.operation} (+{ver.addedLines}/-{ver.removedLines})
            </option>
          ))}
        </select>
      </div>

      <div className="max-h-80 overflow-y-auto p-3">
        {mode === 'file' ? (
          <pre className="overflow-x-auto rounded border border-[var(--border)] bg-[var(--bg)] p-2.5 font-mono text-[11px] leading-5 text-[var(--text)]">
            {latest.content ?? `File deleted in v${latest.version}.`}
          </pre>
        ) : (
          <div className="space-y-2.5">
            {activeFile.versions
              .filter((ver) => selectedVersion === 'all' || ver.version === selectedVersion)
              .map((ver) => (
                <div
                  key={ver.version}
                  className="overflow-hidden rounded border border-[var(--border)] bg-[var(--bg)]"
                >
                  <div className="flex items-center justify-between border-b border-[var(--border)] bg-[var(--card)] px-2.5 py-1 text-[10px]">
                    <span className="font-mono font-medium text-[var(--text)]">
                      v{ver.version} · {ver.summary}
                    </span>
                    <span className="font-mono text-[var(--muted)]">{ver.timestamp}</span>
                  </div>
                  <div className="font-mono text-[11px] leading-5">
                    {ver.hunks
                      .flatMap((h) => h.lines)
                      .map((line, idx) => (
                        <div
                          key={idx}
                          className={`whitespace-pre px-2.5 ${
                            line.type === 'add'
                              ? 'bg-emerald-500/10 text-emerald-300'
                              : line.type === 'remove'
                                ? 'bg-rose-500/10 text-rose-300'
                                : 'text-[var(--muted)]'
                          }`}
                        >
                          {line.type === 'add' ? '+' : line.type === 'remove' ? '-' : ' '}{' '}
                          {line.text}
                        </div>
                      ))}
                  </div>
                </div>
              ))}
          </div>
        )}
      </div>
    </div>
  );
}
