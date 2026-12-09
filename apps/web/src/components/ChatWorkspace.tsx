import { useEffect, useRef, useState } from 'react';
import { ArrowUp, Brain, Check, ChevronDown, ChevronRight, CircleCheck, CircleDashed, CircleX, Copy, GitFork, Paperclip, Route } from 'lucide-react';
import { ernesteApi, type Agent, type Approval, type Message, type RouterConfig, type Sandbox, type Session } from '../lib/api';
import { Popover, PopoverContent, PopoverPortal, PopoverTrigger } from './ui/popover';
import { ScrollArea } from './ui/scroll-area';
import { ApprovalCard } from './ApprovalCard';
import { ComposerPicker } from './ComposerPicker';
import { Marker, MarkerContent, MarkerIcon } from './ui/marker';
import { HatIcon } from './HatIcon';
import { SessionActions } from './SessionActions';
import { MarkdownRenderer as Markdown } from './MarkdownRenderer';
function formatDuration(seconds: number): string {
  if (seconds < 60) return `${seconds}s`;
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return secs > 0 ? `${mins}m ${secs}s` : `${mins}m`;
}

function WorkProcessBlock({
  thinkingText,
  toolCallsJson,
  working,
  initialDurationSeconds,
}: {
  thinkingText?: string | null;
  toolCallsJson?: string | null;
  working: boolean;
  initialDurationSeconds?: number | null;
}) {
  const [expanded, setExpanded] = useState(working);
  const userToggledRef = useRef(false);
  const startTimeRef = useRef<number | null>(working ? Date.now() : null);
  const [elapsedSeconds, setElapsedSeconds] = useState<number | null>(
    working ? 0 : (initialDurationSeconds ?? null),
  );

  useEffect(() => {
    if (working) {
      if (!userToggledRef.current) setExpanded(true);
      if (startTimeRef.current === null) {
        startTimeRef.current = Date.now();
        setElapsedSeconds(0);
      }
      const interval = setInterval(() => {
        if (startTimeRef.current !== null) {
          setElapsedSeconds(Math.max(0, Math.floor((Date.now() - startTimeRef.current) / 1000)));
        }
      }, 1000);
      return () => clearInterval(interval);
    } else if (startTimeRef.current !== null) {
      const finalSecs = Math.max(1, Math.round((Date.now() - startTimeRef.current) / 1000));
      setElapsedSeconds(finalSecs);
      startTimeRef.current = null;
      if (!userToggledRef.current) setExpanded(false);
    }
  }, [working]);

  let calls: unknown[] = [];
  if (toolCallsJson) {
    try {
      const parsed: unknown = JSON.parse(toolCallsJson);
      calls = Array.isArray(parsed) ? parsed : [parsed];
    } catch {
      calls = [toolCallsJson];
    }
  }

  const trimmedThought = thinkingText?.trim() || '';
  if (!trimmedThought && !calls.length) return null;

  const summaryParts: string[] = [];
  if (calls.length > 0) summaryParts.push(`${calls.length} ${calls.length === 1 ? 'tool call' : 'tool calls'}`);
  if (trimmedThought) summaryParts.push('thought process');

  const headerLabel = working
    ? `Working${elapsedSeconds && elapsedSeconds > 0 ? ` (${formatDuration(elapsedSeconds)})` : '...'}`
    : elapsedSeconds && elapsedSeconds > 0
      ? `Worked for ${formatDuration(elapsedSeconds)}`
      : 'Worked';

  const thoughtPreview = trimmedThought.split('\n')[0]?.slice(0, 120) || 'Thinking';

  return (
    <div className="mb-1.5">
      <button
        type="button"
        onClick={() => {
          userToggledRef.current = true;
          setExpanded((prev) => !prev);
        }}
        className="group/marker inline-flex items-center py-0.5 text-left"
      >
        <Marker
          role={working ? 'status' : undefined}
          className="transition-colors group-hover/marker:text-[var(--text)]"
        >
          <MarkerContent className={working ? 'shimmer font-medium' : undefined}>
            {headerLabel}
          </MarkerContent>
          <MarkerIcon>
            {expanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
          </MarkerIcon>
        </Marker>
      </button>
      <div className="work-process-collapse" data-open={expanded ? 'true' : 'false'}>
        <div>
          <div className="mt-1 space-y-0.5 pb-1 text-sm">
            {trimmedThought && (
              <details className="tool-activity-item">
                <summary className="flex cursor-pointer items-center gap-2 rounded px-1 py-1 text-[var(--muted-foreground)] transition-colors hover:text-[var(--text)]">
                  <Brain size={13} className="shrink-0 opacity-75" />
                  <span className="truncate">{thoughtPreview}</span>
                  <ChevronRight size={12} className="ml-auto shrink-0 opacity-60" />
                </summary>
                <pre className="mt-1 max-h-64 overflow-auto whitespace-pre-wrap border-l border-[var(--border)] pl-3 text-xs text-[var(--muted-foreground)]">
                  {trimmedThought}
                </pre>
              </details>
            )}
            {calls.map((call, index) => {
              const data = typeof call === 'object' && call !== null ? (call as Record<string, unknown>) : {};
              const rawName = String(data.toolName || data.title || data.name || 'tool');
              const rawInput = (data.rawInput ?? data.args ?? {}) as Record<string, unknown>;
              const nestedArgs = (rawInput.Arguments ?? rawInput.arguments ?? rawInput) as Record<string, unknown>;
              const mcpToolName = String(rawInput.ToolName ?? rawInput.tool ?? '');
              const status = String(data.status || '').toLowerCase();
              const inProgress = status !== 'completed' && status !== 'success' && status !== 'failed' && status !== 'error';

              let displayLabel = rawName;
              let displayDetail = '';
              if (mcpToolName === 'web_search' || /\bweb_search\b/i.test(rawName)) {
                displayLabel = inProgress ? 'Using web search...' : 'Used web search';
                if (typeof nestedArgs.query === 'string') displayDetail = nestedArgs.query;
              } else if (mcpToolName === 'search_tools' || /\bsearch_tools\b/i.test(rawName)) {
                displayLabel = inProgress ? 'Finding tools...' : 'Searched tools';
                if (typeof nestedArgs.query === 'string') displayDetail = nestedArgs.query;
              } else if (mcpToolName === 'execute' || /\bexecute\b/i.test(rawName)) {
                const targetTool = typeof nestedArgs.name === 'string' ? nestedArgs.name : 'tool';
                displayLabel = inProgress ? `Running ${targetTool}...` : `Ran ${targetTool}`;
                const innerArgs = (nestedArgs.arguments ?? {}) as Record<string, unknown>;
                if (typeof innerArgs.query === 'string') displayDetail = innerArgs.query;
              } else if (typeof nestedArgs.query === 'string') {
                displayDetail = nestedArgs.query;
              }

              const StatusIcon =
                status === 'completed' || status === 'success'
                  ? CircleCheck
                  : status === 'failed' || status === 'error'
                    ? CircleX
                    : CircleDashed;
              return (
                <details className="tool-activity-item" key={String(data.toolCallId || index)}>
                  <summary className="flex cursor-pointer items-center gap-2 rounded px-1 py-1 text-[var(--muted-foreground)] transition-colors hover:text-[var(--text)]">
                    <StatusIcon size={13} className={`tool-status shrink-0 ${status}`} />
                    <span className="shrink-0 text-[var(--text)]/90">{displayLabel}</span>
                    {displayDetail && (
                      <span className="min-w-0 truncate text-[var(--muted-foreground)]/70">{displayDetail}</span>
                    )}
                    <ChevronRight size={12} className="ml-auto shrink-0 opacity-60" />
                  </summary>
                  <pre className="mt-1 max-h-64 overflow-auto whitespace-pre-wrap border-l border-[var(--border)] pl-3 text-xs text-[var(--muted-foreground)]">
                    {typeof call === 'string' ? call : JSON.stringify(call, null, 2)}
                  </pre>
                </details>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
export interface RoutingStatus {
  phase: 'routing' | 'routed';
  routerName: string;
  targetAgentName?: string;
  fallback?: boolean;
}
function RoutingMarker({ routing }: { routing: RoutingStatus }) {
  if (routing.phase !== 'routing') return null;
  return (
    <div className="py-1">
      <Marker role="status">
        <MarkerContent className="shimmer font-medium">
          {`Routing using ${routing.routerName}...`}
        </MarkerContent>
      </Marker>
    </div>
  );
}
function WaitingMarker({ sending, startingSandbox }: { sending: boolean; startingSandbox?: boolean }) {
  const label = startingSandbox
    ? 'Starting agent sandbox...'
    : sending
      ? 'Sending...'
      : 'Waiting for output...';
  return (
    <div className="py-1">
      <Marker role="status">
        <MarkerContent className="shimmer font-medium">{label}</MarkerContent>
      </Marker>
    </div>
  );
}
export function ChatWorkspace({
  agent,
  agents = [],
  onSelectAgent,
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
  agents?: Agent[];
  onSelectAgent?: (agent: Agent) => void;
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
  const [agentPickerOpen, setAgentPickerOpen] = useState(false);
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
            {(() => {
              const routerList = routers ?? [];
              const activeRouter = session?.routerId ? routerList.find((r) => r.id === session.routerId) : undefined;
              const enabledRouters = routerList.filter((r) => r.enabled);
              const totalChoices = agents.length + enabledRouters.length;
              return (
                <>
                  <Popover open={agentPickerOpen} onOpenChange={setAgentPickerOpen}>
                    <PopoverTrigger asChild>
                      <button
                        type="button"
                        className="new-chat-agent group relative mx-auto cursor-pointer rounded-lg px-2 py-1 transition-colors hover:bg-[var(--card)]"
                        title="Switch agent or router"
                      >
                        {activeRouter ? (
                          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--card)] text-[var(--accent)]">
                            <Route size={20} />
                          </span>
                        ) : (
                          <HatIcon
                            size={32}
                            color={agent?.hatColor}
                            glyph={agent?.hatGlyph}
                          />
                        )}
                        <h1>{activeRouter ? activeRouter.name : (agent?.name || 'Erneste')}</h1>
                        {totalChoices > 1 && (
                          <ChevronDown
                            size={18}
                            className={
                              'pointer-events-none absolute -right-5 top-1/2 -translate-y-1/2 text-[var(--muted-foreground)] transition-opacity group-hover:text-[var(--text)] ' +
                              (agentPickerOpen ? 'opacity-100' : 'opacity-0 group-hover:opacity-100')
                            }
                          />
                        )}
                      </button>
                    </PopoverTrigger>
                    {totalChoices > 0 && (
                      <PopoverPortal>
                        <PopoverContent
                          align="center"
                          sideOffset={8}
                          className="w-72 max-h-80 overflow-y-auto p-1.5"
                        >
                          {enabledRouters.length > 0 && (
                            <>
                              <div className="px-2 py-1 text-[11px] font-medium text-[var(--muted-foreground)]">
                                Routers
                              </div>
                              {enabledRouters.map((rt) => {
                                const active = activeRouter?.id === rt.id;
                                return (
                                  <button
                                    key={rt.id}
                                    type="button"
                                    onClick={() => {
                                      onChange({ routerId: rt.id });
                                      setAgentPickerOpen(false);
                                    }}
                                    className={
                                      'flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left text-sm transition-colors hover:bg-[var(--card)] ' +
                                      (active ? 'bg-[var(--card)] text-[var(--text)]' : 'text-[var(--muted-foreground)] hover:text-[var(--text)]')
                                    }
                                  >
                                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded bg-[var(--card)] text-[var(--accent)]">
                                      <Route size={13} />
                                    </span>
                                    <div className="min-w-0 flex-1">
                                      <div className="truncate font-medium text-[var(--text)]">{rt.name}</div>
                                      {rt.description && (
                                        <div className="truncate text-xs text-[var(--muted-foreground)]">{rt.description}</div>
                                      )}
                                    </div>
                                    {active && <Check size={14} className="shrink-0 text-[var(--accent)]" />}
                                  </button>
                                );
                              })}
                            </>
                          )}
                          {agents.length > 0 && (
                            <>
                              <div className="px-2 py-1 text-[11px] font-medium text-[var(--muted-foreground)]">
                                Agents
                              </div>
                              {agents.map((item) => {
                                const active = !activeRouter && item.id === agent?.id;
                                return (
                                  <button
                                    key={item.id}
                                    type="button"
                                    onClick={() => {
                                      onSelectAgent?.(item);
                                      setAgentPickerOpen(false);
                                    }}
                                    className={
                                      'flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left text-sm transition-colors hover:bg-[var(--card)] ' +
                                      (active ? 'bg-[var(--card)] text-[var(--text)]' : 'text-[var(--muted-foreground)] hover:text-[var(--text)]')
                                    }
                                  >
                                    <HatIcon size={20} color={item.hatColor} glyph={item.hatGlyph} />
                                    <div className="min-w-0 flex-1">
                                      <div className="truncate font-medium text-[var(--text)]">{item.name}</div>
                                      {item.description && (
                                        <div className="truncate text-xs text-[var(--muted-foreground)]">{item.description}</div>
                                      )}
                                    </div>
                                    {active && <Check size={14} className="shrink-0 text-[var(--accent)]" />}
                                  </button>
                                );
                              })}
                            </>
                          )}
                        </PopoverContent>
                      </PopoverPortal>
                    )}
                  </Popover>
                  {(activeRouter?.description || (!activeRouter && agent?.description)) && (
                    <p className="new-chat-description">
                      {activeRouter ? activeRouter.description : agent?.description}
                    </p>
                  )}
                </>
              );
            })()}
            {composer}
          </div>
        </section>
      ) : <>
      <ScrollArea className="min-h-0 flex-1 overflow-hidden">
        <div className="mx-auto flex w-full max-w-[760px] flex-col gap-3 px-6 py-6">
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
                {index === messages.length - 1 && routingState?.phase === 'routing' ? (
                  <RoutingMarker routing={routingState} />
                ) : (
                  <div className="mb-2 flex items-center gap-2 text-sm font-medium text-[var(--text)]">
                    <HatIcon size={22} color={agent?.hatColor} glyph={agent?.hatGlyph} />
                    <span>{agent?.name || 'Erneste'}</span>
                  </div>
                )}
                {(m.thinkingText || m.toolCallsJson) && (() => {
                  const prev = index > 0 ? messages[index - 1] : null;
                  const diffSecs =
                    prev?.role === 'user' && prev.createdAt && m.createdAt
                      ? Math.round((new Date(m.createdAt).getTime() - new Date(prev.createdAt).getTime()) / 1000)
                      : null;
                  const isWorking = (sending || busy) && index === messages.length - 1 && !m.content.trim();
                  return (
                    <WorkProcessBlock
                      thinkingText={m.thinkingText}
                      toolCallsJson={m.toolCallsJson}
                      working={isWorking}
                      initialDurationSeconds={diffSecs && diffSecs > 0 ? diffSecs : null}
                    />
                  );
                })()}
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
