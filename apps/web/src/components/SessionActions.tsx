import { useState } from 'react';
import { MoreHorizontal } from 'lucide-react';
import { ernesteApi, type Session } from '../lib/api';
import { Popover, PopoverTrigger, PopoverPortal, PopoverContent } from './ui/popover';

export function SessionActions({ session, onRename, onFork, onArchive, onDelete, header = false }: {
  session: Session;
  onRename: (id: string, title: string) => void;
  onFork: (id: string) => void;
  onArchive?: (id: string, archived: boolean) => void;
  onDelete: (id: string) => void;
  header?: boolean;
}) {
  const [copied, setCopied] = useState(false);
  const isArchived = Boolean(session.archived || session.status === 'archived');

  async function copyTranscript() {
    const res = await fetch(ernesteApi.sessions.exportMarkdownUrl(session.id), { credentials: 'include' });
    if (!res.ok) return;
    const text = await res.text();
    await navigator.clipboard.writeText(text);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1500);
  }

  return (
    <Popover>
      <PopoverTrigger asChild>
        <button type="button" className={header ? 'session-header-actions' : 'session-menu-trigger'} aria-label={`Actions for ${session.title}`}><MoreHorizontal size={16} /></button>
      </PopoverTrigger>
      <PopoverPortal>
        <PopoverContent className="session-action-menu" side={header ? 'bottom' : 'right'} align={header ? 'end' : 'start'} sideOffset={4}>
          <button type="button" onClick={() => {
            const title = window.prompt('Rename session', session.title)?.trim();
            if (title && title !== session.title) onRename(session.id, title);
          }}>Rename</button>
          <button type="button" onClick={() => onFork(session.id)}>Fork session</button>
          {onArchive && (
            <button type="button" onClick={() => onArchive(session.id, !isArchived)}>
              {isArchived ? 'Unarchive session' : 'Archive session'}
            </button>
          )}
          {header && (
            <button type="button" onClick={() => { void copyTranscript(); }}>
              {copied ? 'Copied transcript!' : 'Copy transcript'}
            </button>
          )}
          <a href={ernesteApi.sessions.exportMarkdownUrl(session.id)} download={`${session.title.replace(/[^a-z0-9-_]+/gi, '_')}.md`}>Export Markdown</a>
          <button type="button" className="session-action-delete" onClick={() => onDelete(session.id)}>Delete</button>
        </PopoverContent>
      </PopoverPortal>
    </Popover>
  );
}
