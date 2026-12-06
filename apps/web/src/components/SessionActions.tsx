import { MoreHorizontal } from 'lucide-react';
import { ernesteApi, type Session } from '../lib/api';
import { Popover, PopoverTrigger, PopoverPortal, PopoverContent } from './ui/popover';

export function SessionActions({ session, onRename, onFork, onDelete, header = false }: {
  session: Session;
  onRename: (id: string, title: string) => void;
  onFork: (id: string) => void;
  onDelete: (id: string) => void;
  header?: boolean;
}) {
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
          <a href={ernesteApi.sessions.exportMarkdownUrl(session.id)} download={`${session.title.replace(/[^a-z0-9-_]+/gi, '_')}.md`}>Export Markdown</a>
          <button type="button" className="session-action-delete" onClick={() => onDelete(session.id)}>Delete</button>
        </PopoverContent>
      </PopoverPortal>
    </Popover>
  );
}
