import { useState } from 'react';
import { ChevronDown, ChevronRight, History } from 'lucide-react';
import { EDITED_FILES_FIXTURE } from '../edited-files-grid/fixtures';

/**
 * Option C: File selector bar + Collapsible per-version diff cards.
 */
export function WorkspaceFileTabVariantC() {
  const [activePath, setActivePath] = useState<string>('docs/architecture.md');
  const [showHistory, setShowHistory] = useState(true);
  const [expandedVersions, setExpandedVersions] = useState<Record<number, boolean>>({
    3: true,
    2: true,
    1: false,
  });

  const activeFile =
    EDITED_FILES_FIXTURE.find((f) => f.path === activePath) ?? EDITED_FILES_FIXTURE[0];

  return (
    <div className="overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--side)]">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] px-3 py-2">
        <select
          aria-label="Open file select"
          value={activeFile.path}
          onChange={(e) => setActivePath(e.target.value)}
          className="rounded border border-[var(--border)] bg-[var(--bg)] px-2 py-1 font-mono text-[11px] text-[var(--text)]"
        >
          {EDITED_FILES_FIXTURE.map((f) => (
            <option key={f.path} value={f.path}>
              {f.path}
            </option>
          ))}
        </select>

        <button
          type="button"
          onClick={() => setShowHistory((s) => !s)}
          className="inline-flex items-center gap-1 rounded border border-[var(--border)] bg-[var(--card)] px-2 py-1 text-[11px] text-[var(--text)]"
        >
          <History size={11} />
          <span>{showHistory ? 'Viewing History' : `v${activeFile.latestVersion} · History`}</span>
        </button>
      </div>

      <div className="max-h-80 overflow-y-auto p-3">
        {!showHistory ? (
          <pre className="overflow-x-auto rounded border border-[var(--border)] bg-[var(--bg)] p-2.5 font-mono text-[11px] leading-5 text-[var(--text)]">
            {activeFile.versions[0]?.content ?? 'File deleted.'}
          </pre>
        ) : (
          <div className="space-y-2">
            {activeFile.versions.map((ver) => {
              const open = expandedVersions[ver.version] ?? true;
              return (
                <div
                  key={ver.version}
                  className="overflow-hidden rounded border border-[var(--border)] bg-[var(--bg)]"
                >
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedVersions((prev) => ({
                        ...prev,
                        [ver.version]: !open,
                      }))
                    }
                    className="flex w-full items-center justify-between bg-[var(--card)] px-2.5 py-1.5 text-left text-[11px]"
                  >
                    <span className="inline-flex items-center gap-1.5 font-medium text-[var(--text)]">
                      {open ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                      <span className="font-mono">v{ver.version}</span>
                      <span className="text-[var(--muted)]">{ver.summary}</span>
                    </span>
                    <span className="font-mono text-[10px]">
                      <span className="text-emerald-400">+{ver.addedLines}</span>{' '}
                      <span className="text-rose-400">-{ver.removedLines}</span>
                    </span>
                  </button>
                  {open && (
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
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
