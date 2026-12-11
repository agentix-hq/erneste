import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Download,
  Eye,
  File as FileIcon,
  FileCode,
  FileImage,
  FileText,
  FolderOpen,
  Search,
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
import { Badge } from './ui/badge';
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

function FileTypeIcon({ file }: { file: LibraryFile }) {
  if (isImageMime(file.mimeType)) return <FileImage size={18} className="text-[var(--accent)]" />;
  if (/\.(ts|tsx|js|jsx|py|go|rs|json|yaml|yml|html|css|sh|sql)$/i.test(file.name)) {
    return <FileCode size={18} className="text-[var(--accent)]" />;
  }
  if (file.mimeType.startsWith('text/') || /\.(md|txt|csv|log)$/i.test(file.name)) {
    return <FileText size={18} className="text-[var(--muted)]" />;
  }
  return <FileIcon size={18} className="text-[var(--muted)]" />;
}

export function LibraryView({
  projects,
  sessions,
  initialProjectFilter = 'all',
  onError,
}: LibraryViewProps) {
  const [selectedFilter, setSelectedFilter] = useState<string>(initialProjectFilter);
  const [query, setQuery] = useState('');
  const [files, setFiles] = useState<LibraryFile[]>([]);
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
      const { files: loaded } = await ernesteApi.library.listFiles({
        projectId: selectedFilter,
        q: query.trim() || undefined,
      });
      setFiles(loaded ?? []);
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

  return (
    <div className="flex h-full flex-col overflow-hidden bg-[var(--bg)] text-[var(--text)]">
      {/* Header & Controls */}
      <header className="border-b border-[var(--border)] px-6 py-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-['Instrument_Serif',serif] text-2xl font-normal tracking-tight">
              Library
            </h1>
            <p className="mt-0.5 text-xs text-[var(--muted)]">
              Browse and manage files across your Project and standalone Session workspaces.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <div className="relative w-56">
              <Search
                size={14}
                className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--muted)]"
              />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search files..."
                className="h-8 pl-8 text-xs"
              />
            </div>
            <Button type="button" size="sm" onClick={openUploadModal}>
              <Upload size={14} />
              <span>Upload</span>
            </Button>
          </div>
        </div>

        {/* Filter Chips */}
        <div className="mt-4 flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Library workspace filters">
          <button
            type="button"
            role="tab"
            aria-selected={selectedFilter === 'all'}
            onClick={() => setSelectedFilter('all')}
            className={
              'rounded-full border px-3 py-1 text-xs transition-colors ' +
              (selectedFilter === 'all'
                ? 'border-[var(--accent)] bg-[var(--accent)]/15 text-[var(--text)]'
                : 'border-[var(--border)] bg-[var(--card)] text-[var(--muted)] hover:text-[var(--text)]')
            }
          >
            All
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={selectedFilter === 'standalone'}
            onClick={() => setSelectedFilter('standalone')}
            className={
              'rounded-full border px-3 py-1 text-xs transition-colors ' +
              (selectedFilter === 'standalone'
                ? 'border-[var(--accent)] bg-[var(--accent)]/15 text-[var(--text)]'
                : 'border-[var(--border)] bg-[var(--card)] text-[var(--muted)] hover:text-[var(--text)]')
            }
          >
            Standalone
          </button>
          {projects.map((project) => {
            const active = selectedFilter === project.id;
            return (
              <button
                key={project.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setSelectedFilter(project.id)}
                className={
                  'inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs transition-colors ' +
                  (active
                    ? 'border-[var(--accent)] bg-[var(--accent)]/15 text-[var(--text)]'
                    : 'border-[var(--border)] bg-[var(--card)] text-[var(--muted)] hover:text-[var(--text)]')
                }
              >
                <span
                  className="size-2 rounded-full"
                  style={{ backgroundColor: project.color || 'var(--accent)' }}
                />
                <span className="max-w-[140px] truncate">{project.name}</span>
              </button>
            );
          })}
        </div>
      </header>

      {/* File Grid */}
      <div className="flex-1 overflow-y-auto px-6 py-5">
        {loading ? (
          <div className="py-12 text-center text-xs text-[var(--muted)]">Loading files...</div>
        ) : files.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-[var(--border)] py-16 text-center">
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
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {files.map((file) => (
              <div
                key={`${file.scope}:${file.ownerId}:${file.path}`}
                className="flex flex-col justify-between rounded-lg border border-[var(--border)] bg-[var(--card)] p-4 transition-colors hover:border-[var(--accent)]/50"
              >
                <div className="flex items-start gap-3">
                  <div className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-md bg-[var(--bg)]">
                    <FileTypeIcon file={file} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-xs font-semibold text-[var(--text)]" title={file.path}>
                      {file.name}
                    </div>
                    {file.path !== file.name && (
                      <div className="truncate text-[11px] text-[var(--muted)]" title={file.path}>
                        {file.path}
                      </div>
                    )}
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                      <Badge className="border border-[var(--border)] bg-[var(--bg)] text-[10px] text-[var(--muted)]">
                        {file.scope === 'project' ? 'Project: ' : 'Session: '}
                        {getSourceLabel(file)}
                      </Badge>
                    </div>
                  </div>
                </div>

                <div className="mt-3 flex items-center justify-between border-t border-[var(--border)] pt-2.5 text-[11px] text-[var(--muted)]">
                  <span>
                    {formatBytes(file.size)} · {new Date(file.updatedAt).toLocaleDateString()}
                  </span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => void openPreview(file)}
                      aria-label={`Preview ${file.name}`}
                      title="Preview"
                      className="rounded p-1 text-[var(--muted)] hover:bg-[var(--bg)] hover:text-[var(--text)]"
                    >
                      <Eye size={14} />
                    </button>
                    <a
                      href={ernesteApi.library.getContentUrl(file.scope, file.ownerId, file.path, true)}
                      download={file.name}
                      aria-label={`Download ${file.name}`}
                      title="Download"
                      className="rounded p-1 text-[var(--muted)] hover:bg-[var(--bg)] hover:text-[var(--text)]"
                    >
                      <Download size={14} />
                    </a>
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(file)}
                      aria-label={`Delete ${file.name}`}
                      title="Delete"
                      className="rounded p-1 text-[var(--muted)] hover:bg-[var(--bg)] hover:text-red-400"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Preview Modal */}
      <Dialog
        open={Boolean(previewFile)}
        onOpenChange={(open) => {
          if (!open) setPreviewFile(null);
        }}
      >
        <DialogPortal>
          <DialogOverlay />
          <DialogContent className="fixed left-1/2 top-1/2 z-50 flex max-h-[85vh] w-[min(92vw,720px)] -translate-x-1/2 -translate-y-1/2 flex-col rounded-xl border border-[var(--border)] bg-[var(--card)] p-5 shadow-2xl">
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
                <pre className="whitespace-pre-wrap break-words font-['JetBrains_Mono',monospace] text-xs leading-relaxed text-[var(--text)]">
                  {previewText}
                </pre>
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
          <DialogContent className="fixed left-1/2 top-1/2 z-50 w-[min(92vw,440px)] -translate-x-1/2 -translate-y-1/2 rounded-xl border border-[var(--border)] bg-[var(--card)] p-5 shadow-2xl">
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
          <DialogContent className="fixed left-1/2 top-1/2 z-50 w-[min(92vw,400px)] -translate-x-1/2 -translate-y-1/2 rounded-xl border border-[var(--border)] bg-[var(--card)] p-5 shadow-2xl">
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
