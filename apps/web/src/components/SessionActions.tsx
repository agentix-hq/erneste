import { useState } from 'react';
import { Download, GitFork, MoreHorizontal, Pencil, Trash2 } from 'lucide-react';
import { ernesteApi, type Session } from '../lib/api';
import { Popover, PopoverTrigger, PopoverPortal, PopoverContent } from './ui/popover';
import { ConfirmDialog, PromptDialog } from './ui/confirm-dialog';

export function SessionActions({
  session,
  onRename,
  onFork,
  onDelete,
  header = false,
}: {
  session: Session;
  onRename: (id: string, title: string) => void;
  onFork: (id: string) => void;
  onDelete: (id: string) => void;
  header?: boolean;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [renameOpen, setRenameOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);

  return (
    <>
      <Popover open={menuOpen} onOpenChange={setMenuOpen}>
        <PopoverTrigger asChild>
          <button
            type="button"
            className={header ? 'session-header-actions' : 'session-menu-trigger'}
            aria-label={`Actions for ${session.title}`}
            title="Session actions"
          >
            <MoreHorizontal size={16} />
          </button>
        </PopoverTrigger>
        <PopoverPortal>
          <PopoverContent
            className="session-action-menu"
            side={header ? 'bottom' : 'right'}
            align={header ? 'end' : 'start'}
            sideOffset={6}
          >
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                setRenameOpen(true);
              }}
            >
              <Pencil size={13} className="text-[var(--muted)]" />
              <span>Rename</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                onFork(session.id);
              }}
            >
              <GitFork size={13} className="text-[var(--muted)]" />
              <span>Fork session</span>
            </button>
            <a
              href={ernesteApi.sessions.exportMarkdownUrl(session.id)}
              download={`${session.title.replace(/[^a-z0-9-_]+/gi, '_')}.md`}
              onClick={() => setMenuOpen(false)}
            >
              <Download size={13} className="text-[var(--muted)]" />
              <span>Export Markdown</span>
            </a>
            <div className="my-1 h-px bg-[var(--border)]" role="separator" />
            <button
              type="button"
              className="session-action-delete"
              onClick={() => {
                setMenuOpen(false);
                setDeleteOpen(true);
              }}
            >
              <Trash2 size={13} />
              <span>Delete</span>
            </button>
          </PopoverContent>
        </PopoverPortal>
      </Popover>

      <PromptDialog
        open={renameOpen}
        title="Rename session"
        label="Session title"
        initialValue={session.title}
        placeholder="Enter session title"
        submitLabel="Rename"
        onCancel={() => setRenameOpen(false)}
        onSubmit={(title) => {
          setRenameOpen(false);
          if (title !== session.title) onRename(session.id, title);
        }}
      />

      <ConfirmDialog
        open={deleteOpen}
        title={`Delete "${session.title}"?`}
        description="This permanently deletes the session and its conversation history."
        confirmLabel="Delete session"
        destructive
        onCancel={() => setDeleteOpen(false)}
        onConfirm={() => {
          setDeleteOpen(false);
          onDelete(session.id);
        }}
      />
    </>
  );
}
