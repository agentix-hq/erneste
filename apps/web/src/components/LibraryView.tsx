import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  Download,
  File as FileIcon,
  FileCode,
  FileImage,
  FileText,
  Folder,
  FolderOpen,
  LayoutTemplate,
  Rocket,
  Search,
  Server,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  ernesteApi,
  type LibraryFile,
  type Project,
  type Session,
} from '../lib/api';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { MarkdownRenderer } from './MarkdownRenderer';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogOverlay,
  DialogPortal,
  DialogTitle,
} from './ui/dialog';

export interface LibraryViewProps {
  projects: Project[];
  sessions: Session[];
  initialProjectFilter?: string; // 'all' | 'standalone' | projectId
  onOpenSession?: (sessionId: string) => void;
  onError?: (message: string) => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function isImageMime(mimeType: string): boolean {
  return mimeType.startsWith('image/');
}

function isMarkdownFile(file: LibraryFile): boolean {
  return /\.(md|markdown)$/i.test(file.name);
}

function isTextPreviewable(file: LibraryFile): boolean {
  if (
    file.mimeType.startsWith('text/') ||
    file.mimeType === 'application/json' ||
    file.mimeType === 'application/xml' ||
    file.mimeType === 'application/javascript' ||
    file.mimeType === 'application/typescript'
  ) {
    return true;
  }
  return /\.(md|markdown|txt|json|yaml|yml|toml|ts|tsx|js|jsx|py|go|rs|sh|css|html|xml|csv|sql|log|env)$/i.test(
    file.name,
  );
}

function ProjectIcon({ icon, className }: { icon?: string | null; className?: string }) {
  const key = (icon ?? '').toLowerCase();
  if (key === 'rocket') return <Rocket size={13} className={className} />;
  if (key === 'server') return <Server size={13} className={className} />;
  if (key === 'book') return <BookOpen size={13} className={className} />;
  return <Folder size={13} className={className} />;
}

function getFileExtension(name: string): string {
  const idx = name.lastIndexOf('.');
  if (idx <= 0 || idx === name.length - 1) return 'FILE';
  return name.slice(idx + 1).toUpperCase().slice(0, 6);
}

function FileTypeIcon({ file }: { file: LibraryFile }) {
  const iconClass = 'text-[var(--text)]/75 transition-colors group-hover:text-[var(--text)]';
  if (isImageMime(file.mimeType)) return <FileImage size={30} strokeWidth={1.5} className={iconClass} />;
  if (/\.(html|htm)$/i.test(file.name)) {
    return <LayoutTemplate size={30} strokeWidth={1.5} className={iconClass} />;
  }
  if (/\.(ts|tsx|js|jsx|py|go|rs|json|yaml|yml|css|sh|sql)$/i.test(file.name)) {
    return <FileCode size={30} strokeWidth={1.5} className={iconClass} />;
  }
  if (file.mimeType.startsWith('text/') || /\.(md|txt|csv|log)$/i.test(file.name)) {
    return <FileText size={30} strokeWidth={1.5} className={iconClass} />;
  }
  return <FileIcon size={30} strokeWidth={1.5} className={iconClass} />;
}

export function LibraryView({
  projects,
  sessions,
  initialProjectFilter = 'all',
  onOpenSession,
  onError,
}: LibraryViewProps) {
  const [selectedFilter, setSelectedFilter] = useState<string>(initialProjectFilter);
  const [query, setQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [files, setFiles] = useState<LibraryFile[]>([]);
  const [allFilesCount, setAllFilesCount] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  // Preview modal
  const [previewFile, setPreviewFile] = useState<LibraryFile | null>(null);
  const [previewText, setPreviewText] = useState<string | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);

  // Upload modal
  const [uploadOpen, setUploadOpen] = useState(false);
  const [uploadScope, setUploadScope] = useState<'project' | 'session'>('project');
  const [uploadOwnerId, setUploadOwnerId] = useState('');
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [uploadSubpath, setUploadSubpath] = useState('');

  // Delete confirmation modal
  const [deleteTarget, setDeleteTarget] = useState<LibraryFile | null>(null);

  useEffect(() => {
    setSelectedFilter(initialProjectFilter);
  }, [initialProjectFilter]);

  const standaloneSessions = useMemo(
    () => sessions.filter((s) => !s.projectId),
    [sessions],
  );

  const reportError = useCallback(
    (err: unknown) => {
      onError?.(err instanceof Error ? err.message : String(err));
    },
    [onError],
  );

  const loadFiles = useCallback(async () => {
    setLoading(true);
    try {
      const q = query.trim() || undefined;
      const [{ files: loaded }, allRes] = await Promise.all([
        ernesteApi.library.listFiles({
          projectId: selectedFilter,
          q,
        }),
        selectedFilter === 'all'
          ? Promise.resolve(null)
          : ernesteApi.library.listFiles({ projectId: 'all', q }).catch(() => null),
      ]);
      const nextFiles = loaded ?? [];
      setFiles(nextFiles);
      const sourceForCounts = selectedFilter === 'all' ? nextFiles : (allRes?.files ?? nextFiles);
      const counts: Record<string, number> = { all: sourceForCounts.length, standalone: 0 };
      for (const f of sourceForCounts) {
        if (f.scope === 'project') {
          counts[f.ownerId] = (counts[f.ownerId] ?? 0) + 1;
        } else {
          counts.standalone = (counts.standalone ?? 0) + 1;
        }
      }
      setAllFilesCount(counts);
    } catch (err) {
      reportError(err);
    } finally {
      setLoading(false);
    }
  }, [selectedFilter, query, reportError]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadFiles();
    }, 150);
    return () => clearTimeout(timer);
  }, [loadFiles]);

  async function openPreview(file: LibraryFile) {
    setPreviewFile(file);
    setPreviewText(null);
    if (isTextPreviewable(file)) {
      setPreviewLoading(true);
      try {
        const text = await ernesteApi.library.fetchText(file.scope, file.ownerId, file.path);
        setPreviewText(text);
      } catch (err) {
        reportError(err);
      } finally {
        setPreviewLoading(false);
      }
    }
  }

  function openUploadModal() {
    if (selectedFilter !== 'all' && selectedFilter !== 'standalone') {
      setUploadScope('project');
      setUploadOwnerId(selectedFilter);
    } else if (projects.length > 0) {
      setUploadScope('project');
      setUploadOwnerId(projects[0].id);
    } else if (standaloneSessions.length > 0) {
      setUploadScope('session');
      setUploadOwnerId(standaloneSessions[0].id);
    } else {
      setUploadScope('project');
      setUploadOwnerId('');
    }
    setUploadFile(null);
    setUploadSubpath('');
    setUploadOpen(true);
  }

  async function handleUpload() {
    if (!uploadFile || !uploadOwnerId) return;
    setBusy(true);
    try {
      await ernesteApi.library.uploadFile(
        uploadScope,
        uploadOwnerId,
        uploadFile,
        uploadSubpath.trim() || undefined,
      );
      setUploadOpen(false);
      await loadFiles();
    } catch (err) {
      reportError(err);
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete() {
    if (!deleteTarget) return;
    setBusy(true);
    try {
      await ernesteApi.library.deleteFile(
        deleteTarget.scope,
        deleteTarget.ownerId,
        deleteTarget.path,
      );
      setDeleteTarget(null);
      await loadFiles();
    } catch (err) {
      reportError(err);
    } finally {
      setBusy(false);
    }
  }

  const projectMap = useMemo(() => new Map(projects.map((p) => [p.id, p])), [projects]);
  const sessionMap = useMemo(() => new Map(sessions.map((s) => [s.id, s])), [sessions]);

  function getSourceLabel(file: LibraryFile): string {
    if (file.ownerName) return file.ownerName;
    if (file.scope === 'project') {
      return projectMap.get(file.ownerId)?.name ?? 'Project';
    }
    return sessionMap.get(file.ownerId)?.title ?? 'Standalone Session';
  }

  function getSessionId(file: LibraryFile): string | null {
    if (file.scope === 'session') return file.ownerId;
    if ((file as { sessionId?: string | null }).sessionId) {
      return (file as { sessionId?: string | null }).sessionId!;
    }
    return sessions.find((s) => s.projectId === file.ownerId)?.id ?? null;
  }

  function getSessionLabel(file: LibraryFile): string {
    if (file.scope === 'session') {
      return sessionMap.get(file.ownerId)?.title ?? file.ownerName ?? 'Standalone session';
    }
    if ((file as { sessionId?: string | null }).sessionId) {
      const sid = (file as { sessionId?: string | null }).sessionId!;
      const sess = sessionMap.get(sid);
      if (sess?.title) return sess.title;
    }
    const projectSession = sessions.find((s) => s.projectId === file.ownerId);
    return projectSession?.title ?? 'Project workspace';
  }

  return (
    <div className="flex h-full flex-col overflow-hidden bg-[var(--bg)] text-[var(--text)]">
      {/* Header & Filter Pills */}
      <div className="flex flex-col px-8 pb-4 pt-7">
        <div className="flex w-full items-center justify-between gap-4">
          <h1 className="font-['Instrument_Serif',serif] text-3xl font-normal tracking-tight text-[var(--text)]">
            Library
          </h1>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              aria-label="Search library files"
              title="Search Library"
              className={
                'inline-flex size-8 items-center justify-center rounded-md border transition-colors ' +
                (query.trim()
                  ? '!border-[var(--accent)] !bg-[var(--accent)]/15 text-[var(--text)]'
                  : '!border-[var(--border)] !bg-[var(--card)] text-[var(--muted)] hover:text-[var(--text)]')
              }
            >
              <Search size={15} />
            </button>
            <Button type="button" size="sm" onClick={openUploadModal}>
              <Upload size={14} />
              <span>Upload</span>
            </Button>
          </div>
        </div>

        {/* Project Filter Pills */}
        <div className="mt-5 flex flex-wrap items-center gap-2" role="tablist" aria-label="Library workspace filters">
          <button
            type="button"
            role="tab"
            aria-selected={selectedFilter === 'all'}
            onClick={() => setSelectedFilter('all')}
            className={
              'inline-flex items-center gap-2 !rounded-full border px-3.5 py-1.5 text-[13px] transition-colors ' +
              (selectedFilter === 'all'
                ? '!border-transparent !bg-[var(--text)] font-medium !text-[var(--bg)]'
                : '!border-[var(--border)] !bg-[var(--card)] text-[var(--text)]/85 hover:!border-[var(--muted)]/50 hover:text-[var(--text)]')
            }
          >
            <span>All</span>
            <span className={selectedFilter === 'all' ? 'text-[var(--bg)]/60' : 'text-[var(--muted)]'}>
              {allFilesCount.all ?? files.length}
            </span>
          </button>

          {projects.map((project) => {
            const active = selectedFilter === project.id;
            const count = allFilesCount[project.id] ?? 0;
            return (
              <button
                key={project.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setSelectedFilter(project.id)}
                className={
                  'inline-flex items-center gap-2 !rounded-full border px-3.5 py-1.5 text-[13px] transition-colors ' +
                  (active
                    ? '!border-transparent !bg-[var(--text)] font-medium !text-[var(--bg)]'
                    : '!border-[var(--border)] !bg-[var(--card)] text-[var(--text)]/85 hover:!border-[var(--muted)]/50 hover:text-[var(--text)]')
                }
              >
                <ProjectIcon
                  icon={project.icon}
                  className={active ? 'shrink-0 text-[var(--bg)]/75' : 'shrink-0 text-[var(--muted)]'}
                />
                <span className="max-w-[160px] truncate">{project.name}</span>
                <span className={active ? 'text-[var(--bg)]/60' : 'text-[var(--muted)]'}>
                  {count}
                </span>
              </button>
            );
          })}

          <button
            type="button"
            role="tab"
            aria-selected={selectedFilter === 'standalone'}
            onClick={() => setSelectedFilter('standalone')}
            className={
              'inline-flex items-center gap-2 !rounded-full border px-3.5 py-1.5 text-[13px] transition-colors ' +
              (selectedFilter === 'standalone'
                ? '!border-transparent !bg-[var(--text)] font-medium !text-[var(--bg)]'
                : '!border-[var(--border)] !bg-[var(--card)] text-[var(--text)]/85 hover:!border-[var(--muted)]/50 hover:text-[var(--text)]')
            }
          >
            <span>No project</span>
            <span className={selectedFilter === 'standalone' ? 'text-[var(--bg)]/60' : 'text-[var(--muted)]'}>
              {allFilesCount.standalone ?? 0}
            </span>
          </button>
        </div>
      </div>

      {/* File Grid */}
      <div className="flex-1 overflow-y-auto px-8 pb-8 pt-2">
        {loading ? (
          <div className="py-12 text-center text-xs text-[var(--muted)]">Loading files...</div>
        ) : files.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-[var(--border)] py-16 text-center">
            <FolderOpen size={28} className="mb-2 text-[var(--muted)]" />
            <p className="text-xs text-[var(--muted)]">
              {query.trim() ? 'No files match your search.' : 'No files in this workspace yet.'}
            </p>
            <Button type="button" size="sm" variant="outline" className="mt-3" onClick={openUploadModal}>
              <Upload size={14} />
              <span>Upload a file</span>
            </Button>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
            {files.map((file) => {
              const project = file.scope === 'project' ? projectMap.get(file.ownerId) : undefined;
              const projectName = file.scope === 'project' ? (project?.name ?? getSourceLabel(file)) : 'No project';
              const projectFilterKey = file.scope === 'project' ? file.ownerId : 'standalone';
              const sessionLabel = getSessionLabel(file);
              const targetSessionId = getSessionId(file);
              const ext = getFileExtension(file.name);
              return (
                <div
                  key={`${file.scope}:${file.ownerId}:${file.path}`}
                  role="button"
                  tabIndex={0}
                  onClick={() => void openPreview(file)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      void openPreview(file);
                    }
                  }}
                  className="group relative flex cursor-pointer flex-col rounded-2xl border border-[var(--border)] bg-[var(--card)] p-5 transition-colors hover:border-[var(--muted)]/50 focus-visible:border-[var(--accent)] focus-visible:outline-none"
                >
                  {/* Hover Actions */}
                  <div
                    className="absolute right-3 top-3 flex items-center gap-1 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <a
                      href={ernesteApi.library.getContentUrl(file.scope, file.ownerId, file.path, true)}
                      download={file.name}
                      aria-label={`Download ${file.name}`}
                      title="Download"
                      className="rounded-md p-1.5 text-[var(--muted)] transition-colors hover:bg-[var(--bg)] hover:text-[var(--text)]"
                    >
                      <Download size={14} />
                    </a>
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(file)}
                      aria-label={`Delete ${file.name}`}
                      title="Delete"
                      className="rounded-md p-1.5 text-[var(--muted)] transition-colors hover:bg-[var(--bg)] hover:text-red-400"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>

                  {/* Icon & Extension Stage */}
                  <div className="relative flex h-24 items-center justify-center">
                    <FileTypeIcon file={file} />
                    <span className="absolute bottom-1 right-0 text-[11px] font-medium tracking-wider text-[var(--muted)]/60">
                      {ext}
                    </span>
                  </div>

                  {/* Project Name (above), File Name & Session Source */}
                  <div className="mt-2 min-w-0">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedFilter(projectFilterKey);
                      }}
                      title={`Filter library by ${projectName}`}
                      className="block max-w-full cursor-pointer truncate text-left text-[12px] text-[var(--muted)] underline-offset-2 transition-all duration-150 hover:translate-x-0.5 hover:text-[var(--text)] hover:underline"
                    >
                      {projectName}
                    </button>
                    <div className="mt-0.5 truncate text-[15px] font-medium text-[var(--text)]" title={file.path}>
                      {file.name}
                    </div>
                    {targetSessionId && onOpenSession ? (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onOpenSession(targetSessionId);
                        }}
                        title={`Open session: ${sessionLabel}`}
                        className="mt-0.5 block max-w-full cursor-pointer truncate text-left text-[13px] text-[var(--muted)]/70 underline-offset-2 transition-all duration-150 hover:translate-x-0.5 hover:text-[var(--text)] hover:underline"
                      >
                        <span>from </span>
                        <span className="text-[var(--muted)] transition-colors duration-150 hover:text-[var(--text)]">
                          {sessionLabel}
                        </span>
                      </button>
                    ) : (
                      <div className="mt-0.5 truncate text-[13px] text-[var(--muted)]/70" title={sessionLabel}>
                        <span>from </span>
                        <span className="text-[var(--muted)]">{sessionLabel}</span>
                      </div>
                    )}
                    <div className="mt-2 text-[11px] text-[var(--muted)]/60">
                      Updated {new Date(file.updatedAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Library-Scoped Search Modal (Global Command Palette Style) */}
      <Dialog open={searchOpen} onOpenChange={setSearchOpen}>
        <DialogPortal>
          <DialogOverlay />
          <DialogContent
            style={{ top: '18%', transform: 'translate(-50%, 0)' }}
            className="w-[min(92vw,560px)] overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--card)] shadow-2xl"
          >
            <DialogTitle className="sr-only">Search Library</DialogTitle>
            <DialogDescription className="sr-only">
              Search files across your Library workspaces.
            </DialogDescription>
            <div className="flex items-center gap-2.5 border-b border-[var(--border)] px-4 py-3">
              <Search size={15} className="shrink-0 text-[var(--muted)]" />
              <input
                type="text"
                autoFocus
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search Library files..."
                className="flex-1 bg-transparent text-sm text-[var(--text)] placeholder:text-[var(--muted)] focus:outline-none"
              />
              <span className="rounded border border-[var(--border)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--muted)]">
                Library
              </span>
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  aria-label="Clear search"
                  className="rounded p-1 text-[var(--muted)] hover:text-[var(--text)]"
                >
                  <X size={13} />
                </button>
              )}
            </div>
            <div className="max-h-72 overflow-y-auto p-2">
              {files.length === 0 ? (
                <div className="py-8 text-center text-xs text-[var(--muted)]">
                  No matching files in Library.
                </div>
              ) : (
                files.slice(0, 12).map((file) => {
                  const project = file.scope === 'project' ? projectMap.get(file.ownerId) : undefined;
                  return (
                    <button
                      key={`search:${file.scope}:${file.ownerId}:${file.path}`}
                      type="button"
                      onClick={() => {
                        setSearchOpen(false);
                        void openPreview(file);
                      }}
                      className="flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left transition-colors hover:bg-[var(--bg)]"
                    >
                      <div className="min-w-0">
                        <div className="truncate text-xs font-medium text-[var(--text)]">
                          {file.name}
                        </div>
                        <div className="truncate text-[11px] text-[var(--muted)]">
                          from {getSourceLabel(file)}
                        </div>
                      </div>
                      <span className="inline-flex shrink-0 items-center gap-1.5 text-[11px] text-[var(--muted)]">
                        <span
                          className="size-1.5 rounded-full"
                          style={{
                            backgroundColor:
                              file.scope === 'project'
                                ? project?.color || 'var(--accent)'
                                : 'var(--muted)',
                          }}
                        />
                        <span>{file.scope === 'project' ? (project?.name ?? getSourceLabel(file)) : 'No project'}</span>
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </DialogContent>
        </DialogPortal>
      </Dialog>

      {/* Preview Modal */}
      <Dialog
        open={Boolean(previewFile)}
        onOpenChange={(open) => {
          if (!open) setPreviewFile(null);
        }}
      >
        <DialogPortal>
          <DialogOverlay />
          <DialogContent className="flex max-h-[85vh] w-[min(92vw,760px)] flex-col rounded-xl border border-[var(--border)] bg-[var(--card)] p-5 shadow-2xl">
            <div className="mb-3 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <DialogTitle className="truncate text-sm font-semibold">
                  {previewFile?.name}
                </DialogTitle>
                <DialogDescription className="truncate text-[11px]">
                  {previewFile?.path} · {previewFile ? formatBytes(previewFile.size) : ''}
                </DialogDescription>
              </div>
              <div className="flex items-center gap-1.5">
                {previewFile && (
                  <a
                    href={ernesteApi.library.getContentUrl(
                      previewFile.scope,
                      previewFile.ownerId,
                      previewFile.path,
                      true,
                    )}
                    download={previewFile.name}
                    className="inline-flex items-center gap-1 rounded-md border border-[var(--border)] px-2.5 py-1 text-xs hover:bg-[var(--bg)]"
                  >
                    <Download size={12} />
                    <span>Download</span>
                  </a>
                )}
                <DialogClose asChild>
                  <button
                    type="button"
                    aria-label="Close preview"
                    className="rounded p-1 text-[var(--muted)] hover:text-[var(--text)]"
                  >
                    <X size={16} />
                  </button>
                </DialogClose>
              </div>
            </div>

            <div className="flex-1 overflow-auto rounded-lg border border-[var(--border)] bg-[var(--bg)] p-3">
              {previewFile && isImageMime(previewFile.mimeType) ? (
                <img
                  src={ernesteApi.library.getContentUrl(
                    previewFile.scope,
                    previewFile.ownerId,
                    previewFile.path,
                    false,
                  )}
                  alt={previewFile.name}
                  className="mx-auto max-h-[60vh] max-w-full rounded object-contain"
                />
              ) : previewLoading ? (
                <div className="py-10 text-center text-xs text-[var(--muted)]">
                  Loading preview...
                </div>
              ) : previewText !== null ? (
                previewFile && isMarkdownFile(previewFile) ? (
                  <div className="p-2 text-sm text-[var(--text)]">
                    <MarkdownRenderer text={previewText} />
                  </div>
                ) : (
                  <pre className="whitespace-pre-wrap break-words font-['JetBrains_Mono',monospace] text-xs leading-relaxed text-[var(--text)]">
                    {previewText}
                  </pre>
                )
              ) : (
                <div className="py-10 text-center text-xs text-[var(--muted)]">
                  Preview is not available for this file type ({previewFile?.mimeType}). Use
                  Download to open it locally.
                </div>
              )}
            </div>
          </DialogContent>
        </DialogPortal>
      </Dialog>

      {/* Upload Modal */}
      <Dialog
        open={uploadOpen}
        onOpenChange={(open) => {
          if (!open && !busy) setUploadOpen(false);
        }}
      >
        <DialogPortal>
          <DialogOverlay />
          <DialogContent className="w-[min(92vw,440px)] rounded-xl border border-[var(--border)] bg-[var(--card)] p-5 shadow-2xl">
            <div className="mb-4 flex items-center justify-between">
              <DialogTitle className="text-sm font-semibold">Upload file to workspace</DialogTitle>
              <DialogClose asChild>
                <button
                  type="button"
                  aria-label="Close"
                  className="rounded p-1 text-[var(--muted)] hover:text-[var(--text)]"
                >
                  <X size={16} />
                </button>
              </DialogClose>
            </div>

            <div className="space-y-3 text-xs">
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setUploadScope('project');
                    setUploadOwnerId(projects[0]?.id ?? '');
                  }}
                  className={
                    'flex-1 rounded-md border px-3 py-1.5 text-center ' +
                    (uploadScope === 'project'
                      ? 'border-[var(--accent)] bg-[var(--accent)]/15 text-[var(--text)]'
                      : 'border-[var(--border)] bg-[var(--bg)] text-[var(--muted)]')
                  }
                >
                  Project
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setUploadScope('session');
                    setUploadOwnerId(standaloneSessions[0]?.id ?? '');
                  }}
                  className={
                    'flex-1 rounded-md border px-3 py-1.5 text-center ' +
                    (uploadScope === 'session'
                      ? 'border-[var(--accent)] bg-[var(--accent)]/15 text-[var(--text)]'
                      : 'border-[var(--border)] bg-[var(--bg)] text-[var(--muted)]')
                  }
                >
                  Standalone Session
                </button>
              </div>

              <label className="block space-y-1">
                <span className="text-[var(--muted)]">
                  Target {uploadScope === 'project' ? 'Project' : 'Session'}
                </span>
                <select
                  value={uploadOwnerId}
                  onChange={(e) => setUploadOwnerId(e.target.value)}
                  className="w-full rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 text-xs text-[var(--text)]"
                >
                  {uploadScope === 'project' ? (
                    projects.length === 0 ? (
                      <option value="">No projects available</option>
                    ) : (
                      projects.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))
                    )
                  ) : standaloneSessions.length === 0 ? (
                    <option value="">No standalone sessions available</option>
                  ) : (
                    standaloneSessions.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.title || s.id}
                      </option>
                    ))
                  )}
                </select>
              </label>

              <label className="block space-y-1">
                <span className="text-[var(--muted)]">File</span>
                <input
                  type="file"
                  onChange={(e) => setUploadFile(e.target.files?.[0] ?? null)}
                  className="w-full rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 text-xs text-[var(--text)]"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-[var(--muted)]">Optional relative path (e.g. docs/notes.md)</span>
                <Input
                  value={uploadSubpath}
                  onChange={(e) => setUploadSubpath(e.target.value)}
                  placeholder="Leave blank to use original filename"
                />
              </label>
            </div>

            <div className="mt-5 flex items-center justify-end gap-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={busy}
                onClick={() => setUploadOpen(false)}
              >
                Cancel
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={busy || !uploadFile || !uploadOwnerId}
                onClick={() => void handleUpload()}
              >
                Upload
              </Button>
            </div>
          </DialogContent>
        </DialogPortal>
      </Dialog>

      {/* Delete File Confirmation Modal */}
      <Dialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open && !busy) setDeleteTarget(null);
        }}
      >
        <DialogPortal>
          <DialogOverlay />
          <DialogContent className="w-[min(92vw,400px)] rounded-xl border border-[var(--border)] bg-[var(--card)] p-5 shadow-2xl">
            <DialogTitle className="text-sm font-semibold">
              Delete &ldquo;{deleteTarget?.name}&rdquo;?
            </DialogTitle>
            <DialogDescription className="mt-2 text-xs">
              This permanently removes the file from the workspace and cannot be undone.
            </DialogDescription>
            <div className="mt-5 flex items-center justify-end gap-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={busy}
                onClick={() => setDeleteTarget(null)}
              >
                Cancel
              </Button>
              <Button
                type="button"
                variant="destructive"
                size="sm"
                disabled={busy}
                onClick={() => void handleDelete()}
              >
                Delete
              </Button>
            </div>
          </DialogContent>
        </DialogPortal>
      </Dialog>
    </div>
  );
}
