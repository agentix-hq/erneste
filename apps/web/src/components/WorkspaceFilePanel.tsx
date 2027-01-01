import { useEffect, useMemo, useRef, useState } from 'react';
import { File as PierreFile, PatchDiff } from '@pierre/diffs/react';
import {
  Check,
  ChevronDown,
  Code,
  Copy,
  Download,
  Eye,
  FileCode2,
  FileMinus2,
  FilePlus2,
  History,
  Loader2,
  X,
} from 'lucide-react';
import {
  ernesteApi,
  type EditedFileSummary,
  type WorkspaceFileHistoryResponse,
} from '../lib/api';
import { MarkdownRenderer } from './MarkdownRenderer';

type VersionViewMode = 'current' | 'history' | `v:${number}`;

function opIcon(op: EditedFileSummary['operation'] | undefined) {
  if (op === 'new') return <FilePlus2 size={12} className="shrink-0 text-emerald-400" />;
  if (op === 'delete') return <FileMinus2 size={12} className="shrink-0 text-rose-400" />;
  return <FileCode2 size={12} className="shrink-0 text-amber-400" />;
}

function opLabel(op: EditedFileSummary['operation'] | undefined) {
  if (op === 'new') return 'Created';
  if (op === 'delete') return 'Deleted';
  return 'Edited';
}

function basename(path: string): string {
  const idx = path.lastIndexOf('/');
  return idx >= 0 ? path.slice(idx + 1) : path;
}

export function isMarkdownPath(path: string): boolean {
  return /\.(md|markdown)$/i.test(path);
}

export function isHtmlPath(path: string): boolean {
  return /\.html?$/i.test(path);
}

function resolvePierreThemeType(): 'dark' | 'light' | 'system' {
  if (typeof document === 'undefined') return 'dark';
  const t = document.documentElement.dataset.theme;
  if (t === 'light') return 'light';
  if (t === 'system') return 'system';
  return 'dark';
}

export function WorkspaceFilePanel({
  sessionId,
  openTabs,
  activePath,
  fileOpsByPath,
  refreshVersion = 0,
  onSelectTab,
  onCloseTab,
  onCloseAll,
}: {
  sessionId: string;
  openTabs: string[];
  activePath: string;
  fileOpsByPath?: Map<string, EditedFileSummary['operation']>;
  refreshVersion?: number;
  onSelectTab: (path: string) => void;
  onCloseTab: (path: string) => void;
  onCloseAll: () => void;
}) {
  const [history, setHistory] = useState<WorkspaceFileHistoryResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<VersionViewMode>('current');
  const [renderedPreview, setRenderedPreview] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [panelWidth, setPanelWidth] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem('erneste:workspace-file-panel-width'));
      if (Number.isFinite(saved) && saved >= 280 && saved <= 960) return saved;
    } catch {
      // ignore storage errors
    }
    return 440;
  });
  const [resizing, setResizing] = useState(false);

  function startResize(e: React.PointerEvent<HTMLDivElement>) {
    e.preventDefault();
    setResizing(true);
    const startX = e.clientX;
    const startWidth = panelWidth;
    let latestWidth = startWidth;
    const onMove = (ev: PointerEvent) => {
      latestWidth = Math.max(280, Math.min(960, Math.round(startWidth - (ev.clientX - startX))));
      setPanelWidth(latestWidth);
    };
    const onUp = () => {
      setResizing(false);
      try {
        localStorage.setItem('erneste:workspace-file-panel-width', String(latestWidth));
      } catch {
        // ignore storage errors
      }
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  }

  useEffect(() => {
    setViewMode('current');
    setRenderedPreview(false);
    setMenuOpen(false);
    setCopied(false);
    if (copyTimerRef.current) {
      clearTimeout(copyTimerRef.current);
      copyTimerRef.current = null;
    }
  }, [activePath]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!sessionId || !activePath) return;
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    void ernesteApi.sessions
      .fileHistory(sessionId, activePath, controller.signal)
      .then((res) => {
        if (!controller.signal.aborted) {
          setHistory(res);
          setLoading(false);
        }
      })
      .catch((err) => {
        if (!controller.signal.aborted) {
          setError(err instanceof Error ? err.message : String(err));
          setLoading(false);
        }
      });
    return () => controller.abort();
  }, [sessionId, activePath, refreshVersion]);

  const themeType = useMemo(() => resolvePierreThemeType(), [activePath, viewMode]);
  const isMarkdown = isMarkdownPath(activePath);
  const isHtml = isHtmlPath(activePath);
  const canPreview = isMarkdown || isHtml;
  const showRenderedMarkdown = isMarkdown && viewMode === 'current' && renderedPreview;
  const showRenderedHtml = isHtml && viewMode === 'current' && renderedPreview;
  const showRendered = showRenderedMarkdown || showRenderedHtml;
  const hasCurrentContent = Boolean(history?.exists && history.currentContent !== null);
  const versions = history?.versions ?? [];
  const latestVersion = versions[0]?.versionNumber ?? 1;

  async function handleCopy() {
    if (!history?.exists || history.currentContent === null) return;
    try {
      await navigator.clipboard.writeText(history.currentContent);
      setCopied(true);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard API may be unavailable or denied; avoid breaking the viewer.
    }
  }

  function handleDownload() {
    if (!history?.exists || history.currentContent === null) return;
    const mimeType = isMarkdown
      ? 'text/markdown;charset=utf-8'
      : isHtml
        ? 'text/html;charset=utf-8'
        : 'text/plain;charset=utf-8';
    const blob = new Blob([history.currentContent], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = basename(activePath);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const versionButtonLabel =
    viewMode === 'current'
      ? `v${latestVersion} (Latest)`
      : viewMode === 'history'
        ? `Version history (${versions.length})`
        : `v${viewMode.slice(2)} diff`;

  const selectedVersions = useMemo(() => {
    if (viewMode === 'history') return versions;
    if (viewMode.startsWith('v:')) {
      const num = Number(viewMode.slice(2));
      return versions.filter((v) => v.versionNumber === num);
    }
    return [];
  }, [versions, viewMode]);

  return (
    <aside
      aria-label="Workspace file viewer"
      style={{ width: panelWidth, minWidth: panelWidth }}
      className={
        (resizing ? 'select-none ' : 'transition-[width] duration-150 ') +
        'relative flex h-full shrink-0 flex-col border-l border-[var(--border)] bg-[var(--side)]'
      }
    >
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize workspace file panel"
        onPointerDown={startResize}
        className={`absolute top-0 left-0 z-20 h-full w-1.5 cursor-col-resize transition-colors ${
          resizing ? 'bg-[var(--accent)]/60' : 'hover:bg-[var(--accent)]/35'
        }`}
      />
      {/* Option B compact pill tab bar */}
      <div className="flex items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--bg)] px-2 py-1.5">
        <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto">
          {openTabs.map((tabPath) => {
            const isAct = tabPath === activePath;
            const op = fileOpsByPath?.get(tabPath);
            return (
              <div
                key={tabPath}
                className={`inline-flex shrink-0 items-center gap-1.5 rounded px-2 py-1 text-[11px] transition-colors ${
                  isAct
                    ? 'bg-[var(--card)] font-medium text-[var(--text)]'
                    : 'text-[var(--muted)] hover:text-[var(--text)]'
                }`}
              >
                {opIcon(op)}
                <button
                  type="button"
                  onClick={() => onSelectTab(tabPath)}
                  title={tabPath}
                  className="max-w-[140px] truncate font-mono"
                >
                  {basename(tabPath)}
                </button>
                <button
                  type="button"
                  onClick={() => onCloseTab(tabPath)}
                  className="text-[var(--muted)] hover:text-[var(--text)]"
                  aria-label={`Close ${basename(tabPath)}`}
                >
                  <X size={10} />
                </button>
              </div>
            );
          })}
        </div>
        <button
          type="button"
          onClick={onCloseAll}
          title="Close file panel"
          aria-label="Close file panel"
          className="shrink-0 rounded p-1 text-[var(--muted)] hover:bg-[var(--card)] hover:text-[var(--text)]"
        >
          <X size={13} />
        </button>
      </div>

      {/* File path + top Version Select */}
      <div className="relative flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] px-3 py-2">
        <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-[var(--muted)]" title={activePath}>
          {activePath}
        </span>

        <div className="flex shrink-0 items-center gap-1.5">
          {canPreview && (
            <button
              type="button"
              onClick={() => {
                if (viewMode !== 'current') {
                  setViewMode('current');
                  setRenderedPreview(true);
                  setMenuOpen(false);
                } else {
                  setRenderedPreview((prev) => !prev);
                }
              }}
              aria-pressed={showRendered}
              aria-label={
                isHtml
                  ? showRenderedHtml
                    ? 'View raw HTML source'
                    : 'Toggle HTML preview'
                  : showRenderedMarkdown
                    ? 'View raw markdown source'
                    : 'Toggle markdown viewer'
              }
              title={
                isHtml
                  ? showRenderedHtml
                    ? 'View raw HTML source'
                    : 'View rendered HTML'
                  : showRenderedMarkdown
                    ? 'View raw markdown source'
                    : 'View rendered markdown'
              }
              className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                showRendered
                  ? 'border-[var(--accent)]/50 bg-[var(--accent)]/10 text-[var(--accent)] hover:border-[var(--accent)]/70'
                  : 'border-[var(--border)] bg-[var(--card)] text-[var(--text)] hover:border-[var(--text)]/30'
              }`}
            >
              {showRendered ? (
                <Code size={12} />
              ) : (
                <Eye size={12} className="text-[var(--muted)]" />
              )}
              <span>{showRendered ? 'Source' : 'View'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => void handleCopy()}
            disabled={!hasCurrentContent}
            aria-label={copied ? 'Copied file content' : 'Copy file content'}
            title={copied ? 'Copied' : 'Copy file content'}
            className="inline-flex h-[26px] w-[26px] items-center justify-center rounded-md border border-[var(--border)] bg-[var(--card)] text-[var(--muted)] transition-colors hover:border-[var(--text)]/30 hover:text-[var(--text)] disabled:cursor-not-allowed disabled:opacity-40"
          >
            {copied ? <Check size={12} className="text-emerald-400" /> : <Copy size={12} />}
          </button>

          <button
            type="button"
            onClick={handleDownload}
            disabled={!hasCurrentContent}
            aria-label="Download file"
            title="Download file"
            className="inline-flex h-[26px] w-[26px] items-center justify-center rounded-md border border-[var(--border)] bg-[var(--card)] text-[var(--muted)] transition-colors hover:border-[var(--text)]/30 hover:text-[var(--text)] disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Download size={12} />
          </button>

          <div className="relative shrink-0">
            <button
              type="button"
              onClick={() => setMenuOpen((o) => !o)}
              aria-haspopup="listbox"
              aria-expanded={menuOpen}
              className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 text-[11px] font-medium text-[var(--text)] hover:border-[var(--text)]/30"
            >
              <History size={12} className="text-[var(--muted)]" />
              <span>{versionButtonLabel}</span>
              <ChevronDown size={12} className="text-[var(--muted)]" />
            </button>

            {menuOpen && (
              <div
                role="listbox"
                className="absolute right-0 z-30 mt-1 w-64 rounded-lg border border-[var(--border)] bg-[var(--card)] p-1 shadow-lg"
              >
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
                  <span>Current file (v{latestVersion})</span>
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
                  <span className="font-mono text-[10px]">{versions.length} updates</span>
                </button>
                {versions.length > 0 && <div className="my-1 border-t border-[var(--border)]" />}
                {versions.map((ver) => (
                  <button
                    key={ver.id}
                    type="button"
                    onClick={() => {
                      setViewMode(`v:${ver.versionNumber}`);
                      setMenuOpen(false);
                    }}
                    className={`flex w-full items-center justify-between rounded px-2 py-1.5 text-left text-[11px] ${
                      viewMode === `v:${ver.versionNumber}`
                        ? 'bg-[var(--side)] font-medium text-[var(--text)]'
                        : 'text-[var(--muted)] hover:bg-[var(--side)] hover:text-[var(--text)]'
                    }`}
                  >
                    <span>
                      v{ver.versionNumber} · {opLabel(ver.operation)}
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
      </div>

      {/* Body */}
      <div
        className={`min-h-0 flex-1 ${
          showRenderedHtml
            ? 'overflow-hidden bg-[var(--bg)]'
            : `overflow-y-auto ${
                viewMode === 'current' && !error && history?.exists && history.currentContent !== null
                  ? 'bg-[var(--bg)]'
                  : 'p-3'
              }`
        }`}
      >
        {loading && !history ? (
          <div className="flex items-center gap-2 py-8 text-xs text-[var(--muted)]">
            <Loader2 size={14} className="animate-spin" />
            <span>Loading file...</span>
          </div>
        ) : error ? (
          <div className="rounded-md border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-300">
            {error}
          </div>
        ) : viewMode === 'current' ? (
          history?.exists && history.currentContent !== null ? (
            showRenderedMarkdown ? (
              <div className="min-h-full bg-[var(--bg)] p-4 text-sm text-[var(--text)]">
                <MarkdownRenderer text={history.currentContent} />
              </div>
            ) : showRenderedHtml ? (
              <iframe
                title={`HTML preview: ${basename(activePath)}`}
                srcDoc={history.currentContent}
                sandbox="allow-scripts allow-forms"
                referrerPolicy="no-referrer"
                className="h-full w-full border-0 bg-white"
              />
            ) : (
              <div className="min-h-full bg-[var(--bg)]">
                <PierreFile
                  file={{
                    name: activePath,
                    contents: history.currentContent,
                  }}
                  options={{
                    disableFileHeader: true,
                    themeType,
                    overflow: 'scroll',
                  }}
                />
              </div>
            )
          ) : (
            <div className="rounded-md border border-rose-500/30 bg-rose-500/5 p-3 text-xs text-rose-300">
              This file was deleted in v{latestVersion}. Open{' '}
              <button
                type="button"
                onClick={() => setViewMode('history')}
                className="underline hover:text-rose-200"
              >
                Version history
              </button>{' '}
              to inspect its diff.
            </div>
          )
        ) : selectedVersions.length === 0 ? (
          <div className="rounded-md border border-dashed border-[var(--border)] p-4 text-center text-xs text-[var(--muted)]">
            No version history recorded for this file in this thread yet.
          </div>
        ) : (
          /* Option B diff cards powered by @pierre/diffs PatchDiff */
          <div className="space-y-2.5">
            {selectedVersions.map((ver) => (
              <div
                key={ver.id}
                className="overflow-hidden rounded-md border border-[var(--border)] bg-[var(--bg)]"
              >
                <div className="flex items-center justify-between border-b border-[var(--border)] bg-[var(--card)] px-2.5 py-1.5 text-[11px]">
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-medium text-[var(--text)]">
                      v{ver.versionNumber}
                    </span>
                    <span className="text-[var(--muted)]">{opLabel(ver.operation)}</span>
                    <span className="font-mono text-[10px]">
                      <span className="text-emerald-400">+{ver.addedLines}</span>{' '}
                      <span className="text-rose-400">-{ver.removedLines}</span>
                    </span>
                  </div>
                  <span className="font-mono text-[10px] text-[var(--muted)]">
                    {new Date(ver.createdAt).toLocaleTimeString()}
                  </span>
                </div>
                <PatchDiff
                  patch={ver.patch}
                  options={{
                    diffStyle: 'unified',
                    disableFileHeader: true,
                    expandUnchanged: false,
                    hunkSeparators: 'line-info-basic',
                    themeType,
                    overflow: 'scroll',
                  }}
                />
              </div>
            ))}
          </div>
        )}
      </div>
    </aside>
  );
}
