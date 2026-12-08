import { useEffect, useRef, useState } from 'react';
import { ArrowUp, Brain, ChevronDown, CircleCheck, CircleDashed, CircleX, Copy, GitFork, Paperclip } from 'lucide-react';
import { ernesteApi, type Agent, type Approval, type Message, type RouterConfig, type Sandbox, type Session } from '../lib/api';
import { ScrollArea } from './ui/scroll-area';
import { ApprovalCard } from './ApprovalCard';
import { ComposerPicker } from './ComposerPicker';
import { Marker } from './ui/marker';
import { HatIcon } from './HatIcon';
import { SessionActions } from './SessionActions';
import { MarkdownRenderer as Markdown } from './MarkdownRenderer';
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
function ThinkingBlock({ text, active }: { text: string; active: boolean }) {
  return (
    <details className="tool-activity" open={active || undefined}>
      <summary className="tool-activity-summary">
        {active ? (
          <Marker status="waiting" compact />
        ) : (
          <Brain size={14} className="text-[var(--muted-foreground)]" />
        )}
        <span>{active ? 'Thinking...' : 'Thought process'}</span>
        <ChevronDown size={15} />
      </summary>
      <div className="tool-activity-item">
        <pre>{text}</pre>
      </div>
    </details>
  );
}
export interface RoutingStatus {
  phase: 'routing' | 'routed';
  routerName: string;
  targetAgentName?: string;
  fallback?: boolean;
}
function RoutingMarker({ routing, hasResponse }: { routing: RoutingStatus; hasResponse: boolean }) {
  const isWaiting = routing.phase === 'routing' || !hasResponse;
  const label =
    routing.phase === 'routing'
      ? `Routing using ${routing.routerName}...`
      : hasResponse
        ? `Routed to ${routing.targetAgentName || 'Agent'}${routing.fallback ? ' (fallback)' : ''}`
        : `Routing to Agent ${routing.targetAgentName || 'Agent'}${routing.fallback ? ' (fallback)' : ''}...`;
  return (
    <div className="tool-activity">
      <div className="tool-activity-item">
        <div className="flex items-center gap-2 py-1 text-sm text-[var(--muted-foreground)]">
          <Marker status={isWaiting ? 'waiting' : 'idle'} compact />
          <span>{label}</span>
        </div>
      </div>
    </div>
  );
}
function WaitingMarker({ sending, startingSandbox }: { sending: boolean; startingSandbox?: boolean }) {
  return (
    <div className="tool-activity">
      <div className="tool-activity-item">
        <div className="flex items-center gap-2 py-1 text-sm text-[var(--muted-foreground)]">
          <Marker status="waiting" compact />
          <span>
            {startingSandbox
              ? 'Starting agent sandbox...'
              : sending
                ? 'Sending...'
                : 'Waiting for output...'}
          </span>
        </div>
      </div>
    </div>
  );
}
export function ChatWorkspace({
  agent,
  session,
  messages,
  approvals,
  sandboxes,
  routers,
  routingState,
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
  routers?: RouterConfig[];
  routingState?: RoutingStatus;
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
  const activeSandbox = sandboxes.find((s) => s.harness === session?.harness);
  const startingSandbox = Boolean(activeSandbox && activeSandbox.status !== 'running');
  const isNewChat = Boolean(session && messages.length === 0 && approvals.length === 0);
  let lastAssistantIndex = -1;
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].role === 'assistant') {
      lastAssistantIndex = i;
      break;
    }
  }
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
          <ComposerPicker session={session} sandboxes={sandboxes} routers={routers} onChange={onChange} />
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
          {messages.map((m, index) =>
            m.role === 'user' ? (
              <div key={m.id} className="group ml-auto flex max-w-[70%] flex-col items-end">
                <div className="w-full whitespace-pre-wrap break-words rounded-2xl border border-[var(--border)] bg-[var(--card)] px-4 py-3">
                  {m.content}
                </div>
                <div className="message-actions justify-end opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-focus-within:opacity-100">
                  <time dateTime={m.createdAt}>{new Date(m.createdAt).toLocaleString()}</time>
                  <button type="button" aria-label="Copy message" title="Copy message" onClick={() => void navigator.clipboard.writeText(m.content).catch((error) => onError(String(error)))}><Copy size={15} /></button>
                  <button type="button" aria-label="Fork at this message" title="Fork at this message" disabled={busy} onClick={() => onForkMessage(m.id)}><GitFork size={15} /></button>
                </div>
              </div>
            ) : m.role === 'system' ? (
              <div
                key={m.id}
                className="whitespace-pre-wrap rounded-lg border border-[var(--border)] px-4 py-3 text-sm text-[#aaa69c]"
              >
                {m.content}
              </div>
            ) : (
              <div key={m.id} className="group">
                <div className="mb-2 flex items-center gap-2 text-sm font-medium text-[var(--text)]">
                  <HatIcon size={22} color={agent?.hatColor} glyph={agent?.hatGlyph} />
                  <span>{agent?.name || 'Erneste'}</span>
                </div>
                {index === messages.length - 1 && routingState && (
                  <RoutingMarker routing={routingState} hasResponse={Boolean(m.content.trim())} />
                )}
                {m.thinkingText && (
                  <ThinkingBlock
                    text={m.thinkingText}
                    active={(sending || busy) && index === messages.length - 1 && !m.content.trim()}
                  />
                )}
                {m.toolCallsJson && <ToolCalls json={m.toolCallsJson} />}
                {(sending || busy) &&
                index === messages.length - 1 &&
                !m.content.trim() &&
                !m.toolCallsJson &&
                !m.thinkingText ? (
                  <WaitingMarker sending={sending} startingSandbox={startingSandbox} />
                ) : (
                  <Markdown text={m.content} />
                )}
                <div
                  className={
                    'message-actions transition-opacity duration-150 ' +
                    (busy && index === messages.length - 1
                      ? 'pointer-events-none opacity-0'
                      : index === lastAssistantIndex
                        ? 'opacity-100'
                        : 'opacity-0 group-hover:opacity-100 group-focus-within:opacity-100')
                  }
                >
                  <button type="button" aria-label="Copy output" title="Copy output" onClick={() => void navigator.clipboard.writeText(m.content).catch((error) => onError(String(error)))}><Copy size={15} /></button>
                  <button type="button" aria-label="Fork at this message" title="Fork at this message" disabled={busy} onClick={() => onForkMessage(m.id)}><GitFork size={15} /></button>
                  <time dateTime={m.createdAt}>{new Date(m.createdAt).toLocaleString()}</time>
                </div>
              </div>
            ),
          )}
          {(sending || busy) && messages[messages.length - 1]?.role === 'user' && (
            <WaitingMarker sending={sending} startingSandbox={startingSandbox} />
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
