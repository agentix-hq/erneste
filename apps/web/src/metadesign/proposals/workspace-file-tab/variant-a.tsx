import { useState } from 'react';
import { File as PierreFile, PatchDiff } from '@pierre/diffs/react';
import {
  ChevronDown,
  FileCode2,
  FileMinus2,
  FilePlus2,
  FileText,
  History,
  X,
} from 'lucide-react';
import {
  EDITED_FILES_FIXTURE,
  type DiffHunk,
  type FileOp,
  type FileVersionFixture,
} from '../edited-files-grid/fixtures';

type VersionViewMode = 'current' | 'history' | `v:${number}`;

function opMeta(op: FileOp): { label: string; colorClass: string; Icon: typeof FileText } {
  if (op === 'new') return { label: 'Created', colorClass: 'text-emerald-400', Icon: FilePlus2 };
  if (op === 'delete') return { label: 'Deleted', colorClass: 'text-rose-400', Icon: FileMinus2 };
  return { label: 'Edited', colorClass: 'text-amber-400', Icon: FileCode2 };
}

function toUnifiedPatch(path: string, ver: FileVersionFixture): string {
  const cleanPath = path.replace(/^\/+/, '');
  const oldHeader = ver.operation === 'new' ? '--- /dev/null' : `--- a/${cleanPath}`;
  const newHeader = ver.operation === 'delete' ? '+++ /dev/null' : `+++ b/${cleanPath}`;
  const lines: string[] = [oldHeader, newHeader];
  for (const h of ver.hunks as DiffHunk[]) {
    lines.push(h.header);
    for (const l of h.lines) {
      const prefix = l.type === 'add' ? '+' : l.type === 'remove' ? '-' : ' ';
      lines.push(`${prefix}${l.text}`);
    }
  }
  return lines.join('\n') + '\n';
}

/**
 * Option A + B's Tab Bar (Selected): Option B's compact icon+filename pill tab bar,
 * top Version select dropdown, and Option B's stacked version diff cards rendered with @pierre/diffs.
 */
export function WorkspaceFileTabVariantA() {
  const [openPaths, setOpenPaths] = useState<string[]>(
    EDITED_FILES_FIXTURE.map((f) => f.path),
  );
  const [activePath, setActivePath] = useState<string>('docs/architecture.md');
  const [viewMode, setViewMode] = useState<VersionViewMode>('current');
  const [menuOpen, setMenuOpen] = useState(false);

  const closeTab = (path: string) => {
    const next = openPaths.filter((p) => p !== path);
    if (next.length === 0) return;
    setOpenPaths(next);
    if (activePath === path) {
      setActivePath(next[next.length - 1]);
      setViewMode('current');
    }
  };

  const activeFile =
    EDITED_FILES_FIXTURE.find((f) => f.path === activePath) ?? EDITED_FILES_FIXTURE[0];
  const latest = activeFile.versions[0];

  const versionButtonLabel =
    viewMode === 'current'
      ? `v${activeFile.latestVersion} (Latest)`
      : viewMode === 'history'
        ? `Version history (${activeFile.versions.length})`
        : `v${viewMode.slice(2)} diff`;

  const visibleVersions =
    viewMode === 'history'
      ? activeFile.versions
      : viewMode.startsWith('v:')
        ? activeFile.versions.filter((v) => v.version === Number(viewMode.slice(2)))
        : [];

  return (
    <div className="flex flex-col overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--side)]">
      {/* File tabs (Option B tab bar) */}
      <div className="flex items-center gap-1 overflow-x-auto border-b border-[var(--border)] bg-[var(--bg)] px-2 py-1.5">
        {openPaths.map((p) => {
          const f = EDITED_FILES_FIXTURE.find((item) => item.path === p);
          if (!f) return null;
          const isAct = p === activeFile.path;
          const { Icon, colorClass } = opMeta(f.operation);
          return (
            <div
              key={p}
              className={`inline-flex items-center gap-1.5 rounded px-2 py-1 text-[11px] ${
                isAct
                  ? 'bg-[var(--card)] font-medium text-[var(--text)]'
                  : 'text-[var(--muted)] hover:text-[var(--text)]'
              }`}
            >
              <Icon size={12} className={`shrink-0 ${colorClass}`} />
              <button
                type="button"
                onClick={() => {
                  setActivePath(p);
                  setViewMode('current');
                  setMenuOpen(false);
                }}
                className="max-w-[140px] truncate font-mono"
              >
                {f.name}
              </button>
              <button
                type="button"
                onClick={() => closeTab(p)}
                className="text-[var(--muted)] hover:text-[var(--text)]"
                aria-label={`Close ${f.name}`}
              >
                <X size={10} />
              </button>
            </div>
          );
        })}
      </div>

      {/* File header with Version Select */}
      <div className="relative flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] px-3 py-2">
        <span className="truncate font-mono text-[11px] text-[var(--muted)]">
          {activeFile.path}
        </span>

        <div className="relative">
          <button
            type="button"
            onClick={() => setMenuOpen((o) => !o)}
            className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 text-[11px] font-medium text-[var(--text)] hover:border-[var(--text)]/30"
          >
            <History size={12} className="text-[var(--muted)]" />
            <span>{versionButtonLabel}</span>
            <ChevronDown size={12} className="text-[var(--muted)]" />
          </button>

          {menuOpen && (
            <div className="absolute right-0 z-20 mt-1 w-64 rounded-lg border border-[var(--border)] bg-[var(--card)] p-1 shadow-lg">
              <button
                type="button"
                onClick={() => {
                  setViewMode('current');
                  setMenuOpen(false);
                }}
                className={`flex w-full items-center justify-between rounded px-2 py-1.5 text-left text-[11px] ${
                  viewMode === 'current'
                    ? 'bg-[var(--side)] font-medium text-[var(--text)]'
                    : 'text-[var(--muted)] hover:bg-[var(--side)] hover:text-[var(--text)]'
                }`}
              >
                <span>Current file (v{activeFile.latestVersion})</span>
                <span className="font-mono text-[10px]">Full</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setViewMode('history');
                  setMenuOpen(false);
                }}
                className={`flex w-full items-center justify-between rounded px-2 py-1.5 text-left text-[11px] ${
                  viewMode === 'history'
                    ? 'bg-[var(--side)] font-medium text-[var(--text)]'
                    : 'text-[var(--muted)] hover:bg-[var(--side)] hover:text-[var(--text)]'
                }`}
              >
                <span>Version history (all diffs)</span>
                <span className="font-mono text-[10px]">
                  {activeFile.versions.length} updates
                </span>
              </button>
              <div className="my-1 border-t border-[var(--border)]" />
              {activeFile.versions.map((ver) => (
                <button
                  key={ver.version}
                  type="button"
                  onClick={() => {
                    setViewMode(`v:${ver.version}`);
                    setMenuOpen(false);
                  }}
                  className={`flex w-full items-center justify-between rounded px-2 py-1.5 text-left text-[11px] ${
                    viewMode === `v:${ver.version}`
                      ? 'bg-[var(--side)] font-medium text-[var(--text)]'
                      : 'text-[var(--muted)] hover:bg-[var(--side)] hover:text-[var(--text)]'
                  }`}
                >
                  <span>
                    v{ver.version} · {opMeta(ver.operation).label}
                  </span>
                  <span className="font-mono text-[10px]">
                    <span className="text-emerald-400">+{ver.addedLines}</span>{' '}
                    <span className="text-rose-400">-{ver.removedLines}</span>
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Body */}
      <div className="max-h-96 overflow-y-auto p-3">
        {viewMode === 'current' ? (
          latest.content !== null ? (
            <div className="overflow-hidden rounded-md border border-[var(--border)] bg-[var(--bg)]">
              <PierreFile
                file={{ name: activeFile.path, contents: latest.content }}
                options={{ disableFileHeader: true, themeType: 'dark', overflow: 'scroll' }}
              />
            </div>
          ) : (
            <div className="rounded-md border border-rose-500/30 bg-rose-500/5 p-3 text-xs text-rose-300">
              File was deleted in v{latest.version}. Choose <strong>Version history</strong> above to inspect the diff.
            </div>
          )
        ) : (
          <div className="space-y-2.5">
            {visibleVersions.map((ver) => (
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
                <PatchDiff
                  patch={toUnifiedPatch(activeFile.path, ver)}
                  options={{
                    diffStyle: 'unified',
                    disableFileHeader: true,
                    expandUnchanged: false,
                    hunkSeparators: 'line-info-basic',
                    themeType: 'dark',
                    overflow: 'scroll',
                  }}
                />
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
