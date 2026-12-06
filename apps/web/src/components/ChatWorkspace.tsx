import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowUp, ChevronDown, CircleCheck, CircleDashed, CircleX, Copy, GitFork, Paperclip } from 'lucide-react';
import { ernesteApi, type Agent, type Approval, type Message, type Sandbox, type Session } from '../lib/api';
import { ScrollArea } from './ui/scroll-area';
import { ApprovalCard } from './ApprovalCard';
import { ComposerPicker } from './ComposerPicker';
import { HatIcon } from './HatIcon';
import { SessionActions } from './SessionActions';

function inline(text: string): ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).map((part, i) =>
    part.startsWith('**') && part.endsWith('**') ? (
      <strong key={i}>{part.slice(2, -2)}</strong>
    ) : part.startsWith('`') && part.endsWith('`') ? (
      <code
        key={i}
        className="rounded bg-[var(--card)] px-1 py-0.5 font-mono text-sm"
      >
        {part.slice(1, -1)}
      </code>
    ) : (
      part
    ),
  );
}
function Markdown({ text }: { text: string }) {
  const lines = text.split('\n');
  const blocks: ReactNode[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.startsWith('```')) {
      const code: string[] = [];
      while (++i < lines.length && !lines[i].startsWith('```'))
        code.push(lines[i]);
      blocks.push(
        <pre
          key={i}
          className="overflow-x-auto rounded-lg border border-[var(--border)] bg-[#141413] p-3 font-mono text-xs"
        >
          <code>{code.join('\n')}</code>
        </pre>,
      );
    } else if (/^\s*(?:[-*+] |\d+\. )/.test(line)) {
      const ordered = /^\s*\d+\. /.test(line);
      const marker = ordered ? /^\s*\d+\. / : /^\s*[-*+] /;
      const List = ordered ? 'ol' : 'ul';
      const items = [line.replace(marker, '')];
      while (i + 1 < lines.length && marker.test(lines[i + 1])) {
        items.push(lines[++i].replace(marker, ''));
      }
      blocks.push(
        <List
          key={i}
          className={
            ordered ? 'list-decimal space-y-1 pl-5' : 'list-disc space-y-1 pl-5'
          }
        >
          {items.map((item, index) => (
            <li key={index}>{inline(item)}</li>
          ))}
        </List>,
      );
    } else if (/^#{1,6} /.test(line)) {
      const level = line.match(/^#+/)![0].length;
      const content = inline(line.slice(level + 1));
      blocks.push(
        <div
          key={i}
          role="heading"
          aria-level={level}
          className="mt-3 font-semibold text-[var(--text)]"
        >
          {content}
        </div>,
      );
    } else if (line.trim()) blocks.push(<p key={i}>{inline(line)}</p>);
  }
  return <div className="space-y-2 leading-7 text-[var(--text)]">{blocks}</div>;
}
function ToolCalls({ json }: { json: string }) {
  let calls: unknown[];
  try {
    const parsed: unknown = JSON.parse(json);
    calls = Array.isArray(parsed) ? parsed : [parsed];
  } catch { calls = [json]; }
  if (!calls.length) return null;
  return (
    <details className="tool-activity" open>
      <summary className="tool-activity-summary"><span>Tool activity · {calls.length} {calls.length === 1 ? 'call' : 'calls'}</span><ChevronDown size={15} /></summary>
      {calls.map((call, index) => {
        const data = typeof call === 'object' && call !== null ? call as Record<string, unknown> : {};
        const name = String(data.toolName || data.title || data.name || 'tool');
        const status = String(data.status || '').toLowerCase();
        const StatusIcon = status === 'completed' || status === 'success' ? CircleCheck : status === 'failed' || status === 'error' ? CircleX : CircleDashed;
        return (
          <details className="tool-activity-item" key={String(data.toolCallId || index)}>
            <summary><StatusIcon size={14} className={`tool-status ${status}`} /><span>{name}</span><ChevronDown size={14} /></summary>
            <pre>{typeof call === 'string' ? call : JSON.stringify(call, null, 2)}</pre>
          </details>
        );
      })}
    </details>
  );
}
export function ChatWorkspace({
  agent,
  session,
  messages,
  approvals,
  sandboxes,
  busy,
  onChange,
  onSend,
  onRefresh,
  onError,
  onForkMessage,
  onRenameSession,
  onForkSession,
  onDeleteSession,
}: {
  agent?: Agent;
  session?: Session;
  messages: Message[];
  approvals: Approval[];
  sandboxes: Sandbox[];
  busy: boolean;
  onChange: (c: Partial<Session>) => void;
  onSend: (s: string) => Promise<void>;
  onRefresh: () => void;
  onError: (s: string) => void;
  onForkMessage: (id: string) => void;
  onRenameSession: (id: string, title: string) => void;
  onForkSession: (id: string) => void;
  onDeleteSession: (id: string) => void;
}) {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [attachments, setAttachments] = useState<Array<{ id: string; name: string }>>([]);
  const fileInput = useRef<HTMLInputElement>(null);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const bottom = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const viewport = bottom.current?.closest(
      '[data-radix-scroll-area-viewport]',
    );
    if (
      viewport &&
      viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight < 120
    ) {
      viewport.scrollTop = viewport.scrollHeight;
    }
  }, [messages, approvals]);
  async function send() {
    if (!text.trim() || sending || busy) return;
    const value = text;
    setText('');
    if (textarea.current) textarea.current.style.height = 'auto';
    setSending(true);
    try {
      await onSend(value);
    } finally {
      setSending(false);
    }
  }
  const isNewChat = Boolean(session && messages.length === 0 && approvals.length === 0);
  const composer = session && (
    <div className="message-composer">
      <textarea
        aria-label="Message"
        ref={textarea}
        rows={1}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          e.currentTarget.style.height = 'auto';
          e.currentTarget.style.height = `${e.currentTarget.scrollHeight}px`;
        }}
        onKeyDown={(e) => {
          if (
            e.key === 'Enter' &&
            !e.shiftKey &&
            !e.nativeEvent.isComposing
          ) {
            e.preventDefault();
            void send();
          }
        }}
        placeholder="How can I help you today?"
      />
      {attachments.length > 0 && (
        <div className="composer-attachments">
          {attachments.map((att) => (
            <span key={att.id}>{att.name}</span>
          ))}
        </div>
      )}
      <div className="composer-toolbar">
        <div>
          <input
            ref={fileInput}
            type="file"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (!file || !session) return;
              void ernesteApi.sessions
                .uploadAttachment(session.id, file)
                .then(({ attachment }) =>
                  setAttachments((prev) => [
                    ...prev,
                    { id: attachment.id, name: attachment.name },
                  ]),
                )
                .catch((err) => onError(String(err)));
              e.target.value = '';
            }}
          />
          <button type="button" aria-label="Attach file" disabled={!session.id} title={!session.id ? "Send a message before attaching a file" : undefined} onClick={() => fileInput.current?.click()}>
            <Paperclip size={17} />
          </button>
        </div>
        <div className="composer-actions">
          <ComposerPicker session={session} sandboxes={sandboxes} onChange={onChange} />
          <button
            className="composer-send"
            aria-label="Send message"
            disabled={busy || sending || !text.trim()}
            onClick={() => void send()}
          >
            <ArrowUp size={18} />
          </button>
        </div>
      </div>
    </div>
  );
  return (
    <main className="flex min-h-0 flex-1 flex-col">
      {!isNewChat && <header className="flex items-center gap-2 border-b border-[var(--border)] px-6 py-4 text-sm">
        <span>{agent?.name || 'Erneste'}</span>
        <span className="text-[#77746d]">/</span>
        <strong>{session?.title || 'Select a session'}</strong>
        {session && (
          <SessionActions session={session} header onRename={onRenameSession} onFork={onForkSession} onDelete={onDeleteSession} />
        )}
      </header>}
      {isNewChat ? (
        <section className="new-chat-view">
          <div className="new-chat-content">
            <div className="new-chat-agent">
              <HatIcon
                size={32}
                color={agent?.hatColor}
                glyph={agent?.hatGlyph}
              />
              <h1>{agent?.name || 'Erneste'}</h1>
            </div>
            {agent?.description && (
              <p className="new-chat-description">{agent.description}</p>
            )}
            {composer}
          </div>
        </section>
      ) : <>
      <ScrollArea className="min-h-0 flex-1 overflow-hidden">
        <div className="mx-auto flex w-full max-w-[760px] flex-col gap-6 px-6 py-6">
          {messages.map((m) =>
            m.role === 'user' ? (
              <div
                key={m.id}
                className="ml-auto max-w-[70%] whitespace-pre-wrap break-words rounded-2xl border border-[var(--border)] bg-[var(--card)] px-4 py-3"
              >
                {m.content}
              </div>
            ) : m.role === 'system' ? (
              <div
                key={m.id}
                className="whitespace-pre-wrap rounded-lg border border-[var(--border)] px-4 py-3 text-sm text-[#aaa69c]"
              >
                {m.content}
              </div>
            ) : (
              <div key={m.id}>
                {m.toolCallsJson && <ToolCalls json={m.toolCallsJson} />}
                <Markdown text={m.content} />
                <div className="message-actions">
                  <button type="button" aria-label="Copy output" title="Copy output" onClick={() => void navigator.clipboard.writeText(m.content).catch((error) => onError(String(error)))}><Copy size={15} /></button>
                  <button type="button" aria-label="Fork at this message" title="Fork at this message" disabled={busy} onClick={() => onForkMessage(m.id)}><GitFork size={15} /></button>
                  <time dateTime={m.createdAt}>{new Date(m.createdAt).toLocaleString()}</time>
                </div>
              </div>
            ),
          )}
          {approvals.map((a) => (
            <ApprovalCard
              key={a.id}
              approval={a}
              onChange={onRefresh}
              onError={onError}
            />
          ))}
          <div ref={bottom} />
        </div>
      </ScrollArea>
      {composer && <div className="composer-bottom">{composer}</div>}
      </>}
    </main>
  );
}
