import { useState } from 'react';
import { FolderKanban, Pin, PinOff, Plus, X } from 'lucide-react';
import { ernesteApi, type Project } from '../lib/api';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogOverlay,
  DialogPortal,
  DialogTitle,
} from './ui/dialog';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Textarea } from './ui/textarea';

const PROJECT_COLORS = [
  '#d9622b',
  '#c98a2e',
  '#4d8b55',
  '#3b7ea1',
  '#7c5cbf',
  '#b84a62',
];

export interface ProjectsModalProps {
  open: boolean;
  projects: Project[];
  onClose: () => void;
  onSelectProject: (projectId: string) => void;
  onProjectCreated: (project: Project) => void;
  onProjectUpdated: (project: Project) => void;
  onError?: (message: string) => void;
}

export function ProjectsModal({
  open,
  projects,
  onClose,
  onSelectProject,
  onProjectCreated,
  onProjectUpdated,
  onError,
}: ProjectsModalProps) {
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [color, setColor] = useState(PROJECT_COLORS[0]);
  const [busy, setBusy] = useState(false);

  async function handleCreate() {
    const trimmed = name.trim();
    if (!trimmed) return;
    setBusy(true);
    try {
      const { project } = await ernesteApi.projects.create({
        name: trimmed,
        description: description.trim(),
        color,
        pinned: true,
      });
      setName('');
      setDescription('');
      setColor(PROJECT_COLORS[0]);
      setCreating(false);
      onProjectCreated(project);
    } catch (err) {
      onError?.(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleTogglePin(project: Project) {
    setBusy(true);
    try {
      const { project: updated } = await ernesteApi.projects.update(project.id, {
        pinned: !project.pinned,
      });
      onProjectUpdated(updated);
    } catch (err) {
      onError?.(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen && !busy) onClose();
      }}
    >
      <DialogPortal>
        <DialogOverlay />
        <DialogContent className="fixed left-1/2 top-1/2 z-50 flex max-h-[82vh] w-[min(92vw,540px)] -translate-x-1/2 -translate-y-1/2 flex-col rounded-xl border border-[var(--border)] bg-[var(--card)] p-5 shadow-2xl">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <DialogTitle className="flex items-center gap-2 text-sm font-semibold">
                <FolderKanban size={16} className="text-[var(--accent)]" />
                <span>Projects</span>
              </DialogTitle>
              <DialogDescription className="mt-0.5 text-xs">
                Organize sessions and persistent workspace files into isolated projects.
              </DialogDescription>
            </div>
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

          {creating ? (
            <div className="mb-4 space-y-3 rounded-lg border border-[var(--border)] bg-[var(--bg)] p-3.5 text-xs">
              <div className="font-medium text-[var(--text)]">New Project</div>
              <label className="block space-y-1">
                <span className="text-[var(--muted)]">Name</span>
                <Input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Q4 Research, Homelab Automation"
                  autoFocus
                />
              </label>
              <label className="block space-y-1">
                <span className="text-[var(--muted)]">Description</span>
                <Textarea
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Optional description..."
                />
              </label>
              <div>
                <span className="mb-1.5 block text-[var(--muted)]">Color</span>
                <div className="flex items-center gap-2">
                  {PROJECT_COLORS.map((swatch) => (
                    <button
                      key={swatch}
                      type="button"
                      onClick={() => setColor(swatch)}
                      aria-label={`Select color ${swatch}`}
                      className={
                        'size-6 rounded-full transition-transform ' +
                        (color === swatch
                          ? 'scale-110 ring-2 ring-[var(--text)] ring-offset-2 ring-offset-[var(--bg)]'
                          : 'opacity-80 hover:opacity-100')
                      }
                      style={{ backgroundColor: swatch }}
                    />
                  ))}
                </div>
              </div>
              <div className="flex items-center justify-end gap-2 pt-1">
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={busy}
                  onClick={() => setCreating(false)}
                >
                  Cancel
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={busy || !name.trim()}
                  onClick={() => void handleCreate()}
                >
                  Create Project
                </Button>
              </div>
            </div>
          ) : (
            <div className="mb-3 flex justify-end">
              <Button type="button" size="sm" onClick={() => setCreating(true)}>
                <Plus size={14} />
                <span>New Project</span>
              </Button>
            </div>
          )}

          <div className="flex-1 space-y-2 overflow-y-auto">
            {projects.length === 0 ? (
              <div className="rounded-lg border border-dashed border-[var(--border)] py-10 text-center text-xs text-[var(--muted)]">
                No projects yet. Create one to get started.
              </div>
            ) : (
              projects.map((project) => (
                <div
                  key={project.id}
                  className="flex items-center justify-between gap-3 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3.5 py-2.5 transition-colors hover:border-[var(--accent)]/60"
                >
                  <button
                    type="button"
                    onClick={() => {
                      onSelectProject(project.id);
                      onClose();
                    }}
                    className="flex min-w-0 flex-1 items-center gap-3 text-left"
                  >
                    <span
                      className="size-3 shrink-0 rounded-full"
                      style={{ backgroundColor: project.color || 'var(--accent)' }}
                    />
                    <div className="min-w-0">
                      <div className="truncate text-xs font-medium text-[var(--text)]">
                        {project.name}
                      </div>
                      <div className="mt-0.5 flex items-center gap-2 text-[11px] text-[var(--muted)]">
                        {project.description && (
                          <span className="max-w-[220px] truncate">{project.description}</span>
                        )}
                        {typeof project.sessionCount === 'number' && (
                          <span>{project.sessionCount} sessions</span>
                        )}
                        {typeof project.fileCount === 'number' && (
                          <span>· {project.fileCount} files</span>
                        )}
                      </div>
                    </div>
                  </button>
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    disabled={busy}
                    onClick={() => void handleTogglePin(project)}
                    aria-label={project.pinned ? `Unpin ${project.name}` : `Pin ${project.name}`}
                    title={project.pinned ? 'Unpin from sidebar' : 'Pin to sidebar'}
                    className="text-[var(--muted)] hover:text-[var(--text)]"
                  >
                    {project.pinned ? <PinOff size={14} /> : <Pin size={14} />}
                  </Button>
                </div>
              ))
            )}
          </div>
        </DialogContent>
      </DialogPortal>
    </Dialog>
  );
}
