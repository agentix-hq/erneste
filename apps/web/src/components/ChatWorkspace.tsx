import { Mic, Square } from 'lucide-react';
import { useDictation, voiceRequest, type VoiceStatus } from '../lib/voice';
import { AssistantSpeech } from './AssistantSpeech';
import { useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Brain, Check, ChevronDown, ChevronRight, CircleCheck, CircleDashed, CircleX, Copy, GitFork, Loader2, Paperclip, Route, Zap } from 'lucide-react';
import { ernesteApi, type Agent, type Approval, type Message, type Project, type RouterConfig, type RouterPresetConfig, type RunUsageRecord, type Sandbox, type Session, type SessionUsageResponse, type Skill } from '../lib/api';
import {
  UnifiedCommandPopover,
  DEFAULT_SLASH_COMMANDS,
  detectTrigger,
  filterUnifiedItems,
  extractInvokedSkillSlugs,
  applyPickerSelection,
  type UnifiedPickerItem,
} from './UnifiedCommandPopover';
import { Popover, PopoverContent, PopoverPortal, PopoverTrigger } from './ui/popover';
import { ScrollArea } from './ui/scroll-area';
import { ApprovalCard } from './ApprovalCard';
import { ComposerPicker } from './ComposerPicker';
import { Marker, MarkerContent, MarkerIcon } from './ui/marker';
import { HatIcon } from './HatIcon';
import { SessionActions } from './SessionActions';
function formatDuration(seconds: number): string {
  if (seconds < 60) return `${seconds}s`;
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return secs > 0 ? `${mins}m ${secs}s` : `${mins}m`;
}

function formatTokenCount(count: number): string {
  if (count >= 1_000_000) return `${(count / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (count >= 1_000) return `${(count / 1_000).toFixed(1).replace(/\.0$/, '')}k`;
  return String(count);
}

function formatRunUsageBadge(run: RunUsageRecord): string | null {
  const parts: string[] = [];
  if (run.inputTokens > 0) parts.push(`${formatTokenCount(run.inputTokens)} in`);
  if (run.outputTokens > 0) parts.push(`${formatTokenCount(run.outputTokens)} out`);
  const cacheTokens = (run.cacheReadTokens || 0) + (run.cacheWriteTokens || 0);
  if (cacheTokens > 0) parts.push(`${formatTokenCount(cacheTokens)} cache`);
  return parts.length > 0 ? parts.join(' · ') : null;
}

interface ParsedWebResult {
  title: string;
  url: string;
  snippet?: string;
  published?: string;
}

function extractWebSearchResults(data: Record<string, unknown>): ParsedWebResult[] {
  const candidates: unknown[] = [data.rawOutput, data.output, data.result];
  if (Array.isArray(data.content)) {
    for (const item of data.content) {
      if (item && typeof item === 'object') {
        const rec = item as Record<string, unknown>;
        if (typeof rec.text === 'string') candidates.push(rec.text);
        if (rec.content && typeof rec.content === 'object') {
          const inner = rec.content as Record<string, unknown>;
          if (typeof inner.text === 'string') candidates.push(inner.text);
        }
      }
    }
  }
  const tryParse = (val: unknown): ParsedWebResult[] => {
    if (!val) return [];
    if (typeof val === 'string') {
      const trimmed = val.trim();
      if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
        try {
          return tryParse(JSON.parse(trimmed));
        } catch {
          return [];
        }
      }
      return [];
    }
    if (typeof val === 'object') {
      const rec = val as Record<string, unknown>;
      if (Array.isArray(rec.results)) {
        return rec.results
          .filter((r): r is Record<string, unknown> => Boolean(r && typeof r === 'object'))
          .map((r) => ({
            title: String(r.title ?? r.url ?? ''),
            url: String(r.url ?? ''),
            snippet: typeof r.snippet === 'string' ? r.snippet : typeof r.description === 'string' ? r.description : typeof r.content === 'string' ? r.content : undefined,
            published: typeof r.published === 'string' ? r.published : undefined,
          }))
          .filter((r) => r.title || r.url);
      }
      if (rec.result) {
        const nested = tryParse(rec.result);
        if (nested.length) return nested;
      }
      if (Array.isArray(rec.content)) {
        for (const item of rec.content) {
          if (item && typeof item === 'object' && typeof (item as Record<string, unknown>).text === 'string') {
            const nested = tryParse((item as Record<string, unknown>).text);
            if (nested.length) return nested;
          }
        }
      }
    }
    return [];
  };
  for (const c of candidates) {
    const found = tryParse(c);
    if (found.length) return found;
  }
  return [];
}

function ToolCallRow({ call }: { call: unknown }) {
  const data = typeof call === 'object' && call !== null ? (call as Record<string, unknown>) : {};
  const rawName = String(data.toolName || data.title || data.name || 'tool');
  const rawInput = (data.rawInput ?? data.args ?? {}) as Record<string, unknown>;
  const nestedArgs = (rawInput.Arguments ?? rawInput.arguments ?? rawInput) as Record<string, unknown>;
  const mcpToolName = String(rawInput.ToolName ?? rawInput.tool ?? '');
  const status = String(data.status || '').toLowerCase();
  const inProgress = status !== 'completed' && status !== 'success' && status !== 'failed' && status !== 'error';
  const isWebSearch = mcpToolName === 'web_search' || /\b(web_search|search_web|websearch)\b/i.test(rawName);
  const isErnesteMcp =
    rawInput.ServerName === 'erneste' ||
    rawInput.server === 'erneste' ||
    /\berneste\b/i.test(rawName) ||
    Boolean(mcpToolName);

  let displayLabel = rawName;
  let displayDetail = '';
  if (isWebSearch) {
    const suffix = isErnesteMcp ? '' : ' (internal)';
    displayLabel = inProgress ? `Using web search${suffix}...` : `Used web search${suffix}`;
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

  const webResults = isWebSearch ? extractWebSearchResults(data) : [];
  const hasFormatted = isWebSearch && webResults.length > 0;
  const [activeTab, setActiveTab] = useState<'formatted' | 'request' | 'response'>(
    hasFormatted ? 'formatted' : 'request',
  );

  const requestPayload = data.rawInput ?? data.args ?? call;
  const responsePayload = data.rawOutput ?? data.content ?? null;

  const StatusIcon =
    status === 'completed' || status === 'success'
      ? CircleCheck
      : status === 'failed' || status === 'error'
        ? CircleX
        : CircleDashed;

  return (
    <details className="tool-activity-item">
      <summary className="flex cursor-pointer items-center gap-2 rounded py-1 text-[var(--muted-foreground)] transition-colors hover:text-[var(--text)]">
        <StatusIcon size={13} className={`tool-status shrink-0 ${status}`} />
        <span className="shrink-0 text-[var(--text)]/90">{displayLabel}</span>
        {displayDetail && (
          <span className="min-w-0 truncate text-[var(--muted-foreground)]/70">{displayDetail}</span>
        )}
        <ChevronRight size={12} className="ml-auto shrink-0 opacity-60" />
      </summary>
      <div className="mt-1">
        <div className="mb-1.5 flex items-center gap-1">
          {hasFormatted && (
            <button
              type="button"
              onClick={() => setActiveTab('formatted')}
              className={
                'rounded px-2 py-0.5 text-[11px] font-medium transition-colors ' +
                (activeTab === 'formatted'
                  ? 'bg-[var(--card)] text-[var(--text)]'
                  : 'text-[var(--muted-foreground)] hover:text-[var(--text)]')
              }
            >
              Formatted ({webResults.length})
            </button>
          )}
          <button
            type="button"
            onClick={() => setActiveTab('request')}
            className={
              'rounded px-2 py-0.5 text-[11px] font-medium transition-colors ' +
              (activeTab === 'request'
                ? 'bg-[var(--card)] text-[var(--text)]'
                : 'text-[var(--muted-foreground)] hover:text-[var(--text)]')
            }
          >
            Request
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('response')}
            className={
              'rounded px-2 py-0.5 text-[11px] font-medium transition-colors ' +
              (activeTab === 'response'
                ? 'bg-[var(--card)] text-[var(--text)]'
                : 'text-[var(--muted-foreground)] hover:text-[var(--text)]')
            }
          >
            Response
          </button>
        </div>
        {activeTab === 'formatted' && hasFormatted ? (
          <div className="max-h-72 space-y-2.5 overflow-y-auto py-1 pr-1">
            {webResults.map((res, i) => (
              <div key={`${res.url}-${i}`} className="space-y-0.5">
                <a
                  href={res.url}
                  target="_blank"
                  rel="noreferrer"
                  className="block truncate text-xs font-medium text-[var(--accent)] hover:underline"
                >
                  {res.title || res.url}
                </a>
                <div className="truncate text-[11px] text-emerald-400/80">
                  {res.url}
                  {res.published ? ` · ${res.published.slice(0, 10)}` : ''}
                </div>
                {res.snippet && (
                  <p className="line-clamp-2 text-xs text-[var(--muted-foreground)]">{res.snippet}</p>
                )}
              </div>
            ))}
          </div>
        ) : activeTab === 'request' ? (
          <pre className="max-h-64 overflow-auto whitespace-pre-wrap text-xs text-[var(--muted-foreground)]">
            {typeof requestPayload === 'string' ? requestPayload : JSON.stringify(requestPayload, null, 2)}
          </pre>
        ) : (
          <pre className="max-h-64 overflow-auto whitespace-pre-wrap text-xs text-[var(--muted-foreground)]">
            {responsePayload === null || responsePayload === undefined
              ? 'No response yet'
              : typeof responsePayload === 'string'
                ? responsePayload
                : JSON.stringify(responsePayload, null, 2)}
          </pre>
        )}
      </div>
    </details>
  );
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
          <div className="ml-1.5 mt-1.5 space-y-0.5 border-l border-[var(--border)] pb-1 pl-3 text-[13px]">
            {(() => {
              const hasInterleavedThoughts = calls.some(
                (c) => typeof c === 'object' && c !== null && (c as Record<string, unknown>).kind === 'thought',
              );
              return (
                <>
                  {!hasInterleavedThoughts && trimmedThought && (
                    <details className="tool-activity-item">
                      <summary className="flex cursor-pointer items-center gap-2 rounded py-1 text-[var(--muted-foreground)] transition-colors hover:text-[var(--text)]">
                        <Brain size={13} className="shrink-0 opacity-75" />
                        <span className="truncate">{thoughtPreview}</span>
                        <ChevronRight size={12} className="ml-auto shrink-0 opacity-60" />
                      </summary>
                      <pre className="mt-1 max-h-64 overflow-auto whitespace-pre-wrap text-xs text-[var(--muted-foreground)]">
                        {trimmedThought}
                      </pre>
                    </details>
                  )}
                  {calls.map((call, index) => {
                    const data = typeof call === 'object' && call !== null ? (call as Record<string, unknown>) : {};
                    if (data.kind === 'thought') {
                      const text = String(data.text ?? '').trim();
                      if (!text) return null;
                      const preview = text.split('\n')[0]?.slice(0, 120) || 'Thinking';
                      return (
                        <details className="tool-activity-item" key={String(data.toolCallId || `thought-${index}`)}>
                          <summary className="flex cursor-pointer items-center gap-2 rounded py-1 text-[var(--muted-foreground)] transition-colors hover:text-[var(--text)]">
                            <Brain size={13} className="shrink-0 opacity-75" />
                            <span className="truncate">{preview}</span>
                            <ChevronRight size={12} className="ml-auto shrink-0 opacity-60" />
                          </summary>
                          <pre className="mt-1 max-h-64 overflow-auto whitespace-pre-wrap text-xs text-[var(--muted-foreground)]">
                            {text}
                          </pre>
                        </details>
                      );
                    }
                    return <ToolCallRow key={String(data.toolCallId || index)} call={call} />;
                  })}
                </>
              );
            })()}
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
  projects = [],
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
  projects?: Project[];
  onSelectAgent?: (agent: Agent) => void;
  session?: Session & { presetId?: string | null };
  messages: Message[];
  approvals: Approval[];
  sandboxes: Sandbox[];
  routers?: RouterConfig[];
  routingState?: RoutingStatus;
  busy: boolean;
  onChange: (c: Partial<Session> & { presetId?: string | null }) => void;
  onSend: (s: string, options?: { invokedSkillIds?: string[] }) => Promise<void>;
  onRefresh: () => void;
  onError: (s: string) => void;
  onForkMessage: (id: string) => void;
  onRenameSession: (id: string, title: string) => void;
  onForkSession: (id: string) => void;
  onDeleteSession: (id: string) => void;
}) {
  const [text, setText] = useState('');
  const [cursorPos, setCursorPos] = useState(0);
  const [popoverDismissed, setPopoverDismissed] = useState(false);
  const [activePickerIndex, setActivePickerIndex] = useState(0);
  const [assignedSkills, setAssignedSkills] = useState<Skill[]>([]);
  const [compactNotice, setCompactNotice] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [agentPickerOpen, setAgentPickerOpen] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [showScrollBottom, setShowScrollBottom] = useState(false);
  const [attachments, setAttachments] = useState<Array<{ id: string; name: string }>>([]);
  const fileInput = useRef<HTMLInputElement>(null);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const [voiceEnabled, setVoiceEnabled] = useState(false);
  const [sessionUsage, setSessionUsage] = useState<SessionUsageResponse | null>(null);

  function copyMessage(id: string, content: string) {
    void navigator.clipboard
      .writeText(content)
      .then(() => {
        setCopiedId(id);
        window.setTimeout(() => {
          setCopiedId((current) => (current === id ? null : current));
        }, 1500);
      })
      .catch((error) => onError(String(error)));
  }

  function scrollToBottom(smooth = true) {
    const viewport = bottom.current?.closest('[data-radix-scroll-area-viewport]');
    if (!viewport) return;
    viewport.scrollTo({
      top: viewport.scrollHeight,
      behavior: smooth ? 'smooth' : 'auto',
    });
  }
  useEffect(() => {
    if (!session?.id) {
      setSessionUsage(null);
      return;
    }
    if (busy) return;
    const controller = new AbortController();
    void ernesteApi.sessions
      .usage(session.id, controller.signal)
      .then((res) => {
        if (!controller.signal.aborted) setSessionUsage(res);
      })
      .catch(() => {
        // Usage endpoint is best-effort; avoid interrupting chat on transient failures.
      });
    return () => controller.abort();
  }, [session?.id, busy, messages.length]);
  const usageByMessageId = new Map<string, RunUsageRecord>();
  if (sessionUsage?.runs) {
    for (const run of sessionUsage.runs) {
      if (run.messageId) usageByMessageId.set(run.messageId, run);
    }
  }
  const [routerPresets, setRouterPresets] = useState<RouterPresetConfig[]>([]);
  const [preloadInfo, setPreloadInfo] = useState<{
    canPreload: boolean;
    model: string;
    status: 'idle' | 'loading' | 'ready' | 'error';
    error?: string;
  } | null>(null);

  useEffect(() => {
    const routerId = session?.routerId;
    if (!routerId) {
      setRouterPresets([]);
      return;
    }
    let cancelled = false;
    void ernesteApi.routers.presets
      .list(routerId)
      .then(({ presets }) => {
        if (!cancelled) setRouterPresets(presets);
      })
      .catch(() => {
        if (!cancelled) setRouterPresets([]);
      });
    return () => {
      cancelled = true;
    };
  }, [session?.routerId]);

  useEffect(() => {
    const routerId = session?.routerId;
    if (!routerId || session?.routedToAgentId) {
      setPreloadInfo(null);
      return;
    }
    let cancelled = false;
    void ernesteApi.models
      .preloadStatus({
        routerId,
        presetId: session.presetId ?? undefined,
      })
      .then((res) => {
        if (cancelled) return;
        if (!res.canPreload || !res.model) {
          setPreloadInfo(null);
          return;
        }
        setPreloadInfo({
          canPreload: true,
          model: res.model,
          status: res.state?.status ?? 'idle',
          error: res.state?.error,
        });
      })
      .catch(() => {
        if (!cancelled) setPreloadInfo(null);
      });
    return () => {
      cancelled = true;
    };
  }, [session?.routerId, session?.presetId, session?.routedToAgentId]);

  async function triggerPreload() {
    if (!session?.routerId || !preloadInfo || preloadInfo.status === 'loading') return;
    setPreloadInfo((prev) => (prev ? { ...prev, status: 'loading', error: undefined } : prev));
    try {
      const res = await ernesteApi.models.preload({
        routerId: session.routerId,
        presetId: session.presetId ?? undefined,
      });
      if (res.status === 'ready' || res.status === 'already_warm') {
        setPreloadInfo((prev) =>
          prev ? { ...prev, model: res.model || prev.model, status: 'ready', error: undefined } : prev,
        );
      } else {
        setPreloadInfo((prev) =>
          prev
            ? {
                ...prev,
                status: 'error',
                error: res.error || res.reason || 'Preload failed',
              }
            : prev,
        );
      }
    } catch (err) {
      setPreloadInfo((prev) =>
        prev
          ? {
              ...prev,
              status: 'error',
              error: err instanceof Error ? err.message : String(err),
            }
          : prev,
      );
    }
  }
  useEffect(() => {
    let mounted = true;
    const refresh = () => {
      void voiceRequest<VoiceStatus>('settings').then(({ enabled }) => {
        if (mounted) setVoiceEnabled(enabled);
      }).catch(() => { if (mounted) setVoiceEnabled(false); });
    };
    refresh();
    window.addEventListener('erneste:voice-settings', refresh);
    return () => {
      mounted = false;
      window.removeEventListener('erneste:voice-settings', refresh);
    };
  }, []);
  const dictation = useDictation((transcript) => {
    const input = textarea.current;
    if (!input) return;
    const { value, selectionStart } = input;
    const before = value.slice(0, selectionStart);
    const after = value.slice(selectionStart);
    const prefix = before && !/\s$/.test(before) ? ' ' : '';
    const suffix = after && !/^\s|^[.,!?;:]/.test(after) ? ' ' : '';
    const inserted = prefix + transcript + suffix;
    setText(before + inserted + after);
    requestAnimationFrame(() => {
      if (textarea.current !== input) return;
      input.focus();
      input.setSelectionRange(selectionStart + inserted.length, selectionStart + inserted.length);
      input.style.height = 'auto';
      input.style.height = `${input.scrollHeight}px`;
    });
  });
  const showMic = voiceEnabled || dictation.state !== 'idle';
  const micLabel = {
    idle: 'Start dictation', permission: 'Waiting for microphone permission…',
    recording: 'Finish dictation', loading: 'Transcribing…',
  }[dictation.state];
  useEffect(() => {
    const viewport = bottom.current?.closest(
      '[data-radix-scroll-area-viewport]',
    );
    if (!viewport) return;
    const distance = viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight;
    if (distance < 120) {
      viewport.scrollTop = viewport.scrollHeight;
      setShowScrollBottom(false);
    }
  }, [messages, approvals]);

  useEffect(() => {
    const viewport = bottom.current?.closest(
      '[data-radix-scroll-area-viewport]',
    );
    if (!viewport) return;
    const onScroll = () => {
      const distance = viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight;
      setShowScrollBottom(distance > 180);
    };
    viewport.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
    return () => viewport.removeEventListener('scroll', onScroll);
  }, [session?.id, messages.length > 0]);
  useEffect(() => {
    const profileId = session?.agentProfileId;
    if (!profileId) {
      setAssignedSkills([]);
      return;
    }
    let active = true;
    ernesteApi
      .getAgentSkills(profileId)
      .then((skills) => {
        if (active) setAssignedSkills(skills);
      })
      .catch(() => {
        if (active) setAssignedSkills([]);
      });
    return () => {
      active = false;
    };
  }, [session?.agentProfileId]);

  const triggerMatch = popoverDismissed ? null : detectTrigger(text, cursorPos);
  const pickerItems = triggerMatch
    ? filterUnifiedItems(
        triggerMatch.trigger,
        triggerMatch.query,
        DEFAULT_SLASH_COMMANDS,
        assignedSkills,
      )
    : [];
  const pickerOpen = Boolean(triggerMatch);

  useEffect(() => {
    setActivePickerIndex(0);
  }, [triggerMatch?.trigger, triggerMatch?.query]);

  function handleSelectPickerItem(item: UnifiedPickerItem) {
    if (!triggerMatch) return;
    const { nextText, nextCursor } = applyPickerSelection(
      text,
      triggerMatch,
      item.insertion,
    );
    setText(nextText);
    setCursorPos(nextCursor);
    setPopoverDismissed(false);
    requestAnimationFrame(() => {
      const input = textarea.current;
      if (!input) return;
      input.focus();
      input.setSelectionRange(nextCursor, nextCursor);
      input.style.height = 'auto';
      input.style.height = `${input.scrollHeight}px`;
    });
  }

  async function send() {
    const trimmed = text.trim();
    if (!trimmed || sending || busy) return;
    setCompactNotice(null);
    if (trimmed === '/compact') {
      if (!session?.id) {
        setCompactNotice('Start a session before running /compact.');
        return;
      }
      setText('');
      setCursorPos(0);
      setPopoverDismissed(false);
      if (textarea.current) textarea.current.style.height = 'auto';
      setSending(true);
      try {
        const res = await ernesteApi.compactSession(session.id);
        if (res.supported) {
          onRefresh();
        } else {
          setCompactNotice(res.message || 'Compaction is not supported by this harness.');
        }
      } catch (err) {
        onError(String(err));
      } finally {
        setSending(false);
      }
      return;
    }
    const value = text;
    const invokedSlugs = extractInvokedSkillSlugs(trimmed);
    const invokedSkillIds = invokedSlugs
      .map((slug) => assignedSkills.find((s) => s.slug.toLowerCase() === slug)?.id)
      .filter((id): id is string => Boolean(id));
    setText('');
    setCursorPos(0);
    setPopoverDismissed(false);
    if (textarea.current) textarea.current.style.height = 'auto';
    setSending(true);
    try {
      await onSend(
        value,
        invokedSkillIds.length > 0 ? { invokedSkillIds } : undefined,
      );
    } catch (err) {
      setText(value);
      setCursorPos(value.length);
      onError(err instanceof Error ? err.message : String(err));
    } finally {
      setSending(false);
    }
  }
  const activeProject = session?.projectId
    ? projects.find((p) => p.id === session.projectId)
    : undefined;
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
    <div className="message-composer relative">
      <UnifiedCommandPopover
        open={pickerOpen}
        trigger={triggerMatch?.trigger ?? null}
        items={pickerItems}
        activeIndex={activePickerIndex}
        onSelect={handleSelectPickerItem}
        onActiveIndexChange={setActivePickerIndex}
      />
      {preloadInfo?.canPreload && preloadInfo.model && !session.routedToAgentId && (
        <div className="mb-2 flex items-center justify-between gap-2 rounded-lg border border-[var(--border)] bg-[var(--card)]/60 px-3 py-1.5 text-xs">
          <div className="flex min-w-0 items-center gap-2">
            <Zap size={13} className="shrink-0 text-[var(--accent)]" />
            <span className="truncate font-medium text-[var(--text)]">{preloadInfo.model}</span>
            {preloadInfo.status === 'ready' && (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] font-medium text-emerald-400">
                <Check size={11} />
                Ready
              </span>
            )}
            {preloadInfo.status === 'error' && (
              <span className="truncate text-red-400" title={preloadInfo.error}>
                {preloadInfo.error || 'Preload failed'}
              </span>
            )}
          </div>
          {preloadInfo.status === 'idle' && (
            <button
              type="button"
              onClick={() => void triggerPreload()}
              className="shrink-0 rounded-md border border-[var(--border)] bg-[var(--side)] px-2.5 py-1 text-xs font-medium text-[var(--text)] transition-colors hover:bg-[var(--card)]"
            >
              Preload {preloadInfo.model}
            </button>
          )}
          {preloadInfo.status === 'loading' && (
            <button
              type="button"
              disabled
              className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--side)] px-2.5 py-1 text-xs font-medium text-[var(--muted-foreground)] opacity-80"
            >
              <Loader2 size={12} className="animate-spin" />
              Loading {preloadInfo.model}...
            </button>
          )}
          {preloadInfo.status === 'error' && (
            <button
              type="button"
              onClick={() => void triggerPreload()}
              className="shrink-0 rounded-md border border-red-500/40 bg-red-500/10 px-2.5 py-1 text-xs font-medium text-red-300 transition-colors hover:bg-red-500/20"
            >
              Retry
            </button>
          )}
        </div>
      )}
      <textarea
        aria-label="Message"
        ref={textarea}
        rows={1}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          setCursorPos(e.currentTarget.selectionStart ?? e.target.value.length);
          setPopoverDismissed(false);
          e.currentTarget.style.height = 'auto';
          e.currentTarget.style.height = `${e.currentTarget.scrollHeight}px`;
        }}
        onSelect={(e) => {
          setCursorPos(e.currentTarget.selectionStart ?? text.length);
        }}
        onKeyDown={(e) => {
          if (pickerOpen) {
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              if (pickerItems.length > 0) {
                setActivePickerIndex((i) => (i + 1) % pickerItems.length);
              }
              return;
            }
            if (e.key === 'ArrowUp') {
              e.preventDefault();
              if (pickerItems.length > 0) {
                setActivePickerIndex((i) => (i - 1 + pickerItems.length) % pickerItems.length);
              }
              return;
            }
            if (e.key === 'Escape') {
              e.preventDefault();
              setPopoverDismissed(true);
              return;
            }
            if ((e.key === 'Enter' || e.key === 'Tab') && !e.shiftKey && !e.nativeEvent.isComposing) {
              if (pickerItems.length > 0) {
                e.preventDefault();
                handleSelectPickerItem(pickerItems[activePickerIndex] ?? pickerItems[0]);
                return;
              }
            }
          }
          if (
            e.key === 'Enter' &&
            !e.shiftKey &&
            !e.nativeEvent.isComposing
          ) {
            e.preventDefault();
            void send();
          }
        }}
        placeholder="How can I help you today? (Type / for commands or $ for skills)"
      />
      {compactNotice && (
        <div role="status" className="px-3 pb-1 text-xs text-[var(--muted-foreground)]">
          {compactNotice}
        </div>
      )}
      {attachments.length > 0 && (
        <div className="composer-attachments">
          {attachments.map((att) => (
            <span key={att.id}>{att.name}</span>
          ))}
        </div>
      )}
      {showMic && <div role="status" className="px-3 text-xs">
        {dictation.error || (dictation.state === 'recording' ? 'Recording…' :
          dictation.state !== 'idle' ? micLabel : '')}
      </div>}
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
          {session.routerId && routerPresets.length > 0 && (
            <select
              aria-label="Router preset"
              title="Router preset"
              value={session.presetId ?? ''}
              onChange={(e) => onChange({ presetId: e.target.value || null })}
              className="h-7 max-w-[160px] truncate rounded-md border border-[var(--border)] bg-[var(--card)] px-2 text-xs text-[var(--text)] focus:outline-none"
            >
              <option value="">Default preset</option>
              {routerPresets.map((preset) => (
                <option key={preset.id} value={preset.id}>
                  {preset.name}{preset.isDefault ? ' (default)' : ''}
                </option>
              ))}
            </select>
          )}
          <ComposerPicker session={session} sandboxes={sandboxes} routers={routers} onChange={onChange} />
          {showMic && (
            <button type="button" aria-label={micLabel} aria-description="Finished recordings are sent to the configured transcription provider."
              title={dictation.supported ? micLabel + ' · Audio is sent to the configured provider' : 'Microphone recording requires a supported browser and secure connection'}
              disabled={!dictation.supported || dictation.state === 'permission' || dictation.state === 'loading'}
              onClick={() => void dictation.toggle()}>
              {dictation.state === 'recording' ? <Square size={17} /> : <Mic size={17} />}
            </button>
          )}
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
    <main className="relative flex min-h-0 flex-1 flex-col bg-[var(--bg)]">
      {!isNewChat && (
        <header className="flex h-14 shrink-0 min-w-0 items-center gap-2.5 border-b border-[var(--border)] px-5 text-[13px] sm:px-6">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <HatIcon size={20} color={agent?.hatColor} glyph={agent?.hatGlyph} />
            <span className="shrink-0 text-[var(--muted)]">{agent?.name || 'Erneste'}</span>
            <span className="shrink-0 text-[var(--border-strong)]">/</span>
            <strong
              className="min-w-0 truncate font-medium text-[var(--text)]"
              title={session?.title || 'Select a session'}
            >
              {session?.title || 'Select a session'}
            </strong>
            {activeProject && (
              <span className="hidden shrink-0 items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--card)] px-2 py-0.5 text-[11px] text-[var(--muted)] md:inline-flex">
                <span
                  className="size-2 rounded-full"
                  style={{ backgroundColor: activeProject.color || 'var(--accent)' }}
                />
                <span className="max-w-[120px] truncate">{activeProject.name}</span>
              </span>
            )}
          </div>
          {sessionUsage && (() => {
            const { inputTokens, outputTokens, cacheReadTokens, cacheWriteTokens } = sessionUsage.totals;
            const totalCache = cacheReadTokens + cacheWriteTokens;
            if (inputTokens <= 0 && outputTokens <= 0 && totalCache <= 0) return null;
            return (
              <span
                className="hidden shrink-0 items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--card)] px-2 py-0.5 font-mono text-[11px] text-[var(--muted)] sm:inline-flex"
                title={`Per-run token usage (separate from account quota): ${inputTokens.toLocaleString()} in, ${outputTokens.toLocaleString()} out${totalCache > 0 ? `, ${totalCache.toLocaleString()} cache` : ''}`}
              >
                {inputTokens > 0 && <span>In {formatTokenCount(inputTokens)}</span>}
                {outputTokens > 0 && <span>Out {formatTokenCount(outputTokens)}</span>}
                {totalCache > 0 && <span>Cache {formatTokenCount(totalCache)}</span>}
              </span>
            );
          })()}
          {session && (
            <SessionActions
              session={session}
              header
              onRename={onRenameSession}
              onFork={onForkSession}
              onDelete={onDeleteSession}
            />
          )}
        </header>
      )}
      {isNewChat ? (
        <section className="new-chat-view">
          <div className="new-chat-content">
            {(() => {
              const routerList = routers ?? [];
              const activeRouter = session?.routerId ? routerList.find((r) => r.id === session.routerId) : undefined;
              const enabledRouters = routerList.filter((r) => r.enabled);
              const totalChoices = agents.length + enabledRouters.length;
              return (
                <div className="mb-6 flex flex-col items-center">
                  {activeProject && (
                    <span className="mb-3 inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--card)] px-2.5 py-0.5 text-[11.5px] text-[var(--muted)]">
                      <span
                        className="size-2 rounded-full"
                        style={{ backgroundColor: activeProject.color || 'var(--accent)' }}
                      />
                      <span>{activeProject.name}</span>
                    </span>
                  )}
                  <Popover open={agentPickerOpen} onOpenChange={setAgentPickerOpen}>
                    <PopoverTrigger asChild>
                      <button
                        type="button"
                        className="new-chat-agent group cursor-pointer rounded-xl border border-transparent px-3.5 py-1.5 transition-colors hover:border-[var(--border)] hover:bg-[var(--card)]"
                        title="Switch agent or router"
                      >
                        {activeRouter ? (
                          <span className="flex size-8 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--accent-soft)] text-[var(--accent)]">
                            <Route size={18} />
                          </span>
                        ) : (
                          <HatIcon
                            size={34}
                            color={agent?.hatColor}
                            glyph={agent?.hatGlyph}
                          />
                        )}
                        <h1>{activeRouter ? activeRouter.name : (agent?.name || 'Erneste')}</h1>
                        {totalChoices > 1 && (
                          <ChevronDown
                            size={16}
                            className="text-[var(--muted)] transition-colors group-hover:text-[var(--text)]"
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
                              <div className="px-2 py-1 text-[10.5px] font-semibold uppercase tracking-wider text-[var(--muted)]">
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
                                      'flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left text-[13px] transition-colors hover:bg-[var(--card)] ' +
                                      (active ? 'bg-[var(--card)] text-[var(--text)]' : 'text-[var(--muted)] hover:text-[var(--text)]')
                                    }
                                  >
                                    <span className="flex size-6 shrink-0 items-center justify-center rounded-md bg-[var(--accent-soft)] text-[var(--accent)]">
                                      <Route size={13} />
                                    </span>
                                    <div className="min-w-0 flex-1">
                                      <div className="truncate font-medium text-[var(--text)]">{rt.name}</div>
                                      {rt.description && (
                                        <div className="truncate text-[11.5px] text-[var(--muted)]">{rt.description}</div>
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
                              <div className="px-2 py-1 text-[10.5px] font-semibold uppercase tracking-wider text-[var(--muted)]">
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
                                      'flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left text-[13px] transition-colors hover:bg-[var(--card)] ' +
                                      (active ? 'bg-[var(--card)] text-[var(--text)]' : 'text-[var(--muted)] hover:text-[var(--text)]')
                                    }
                                  >
                                    <HatIcon size={22} color={item.hatColor} glyph={item.hatGlyph} />
                                    <div className="min-w-0 flex-1">
                                      <div className="truncate font-medium text-[var(--text)]">{item.name}</div>
                                      {item.description && (
                                        <div className="truncate text-[11.5px] text-[var(--muted)]">{item.description}</div>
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
                </div>
              );
            })()}
            {composer}
            <p className="mt-3 text-center text-[11.5px] text-[var(--muted)]">
              <span className="font-mono">/</span> commands · <span className="font-mono">$</span> skills · <span className="font-mono">⌘K</span> search
            </p>
          </div>
        </section>
      ) : (
        <>
          <ScrollArea className="min-h-0 flex-1 overflow-hidden">
            <div className="mx-auto flex w-full max-w-[760px] flex-col gap-5 px-5 py-7 sm:px-6">
              {messages.map((m, index) =>
                m.role === 'user' ? (
                  <div key={m.id} className="group ml-auto flex max-w-[82%] flex-col items-end sm:max-w-[72%]">
                    <div className="w-full whitespace-pre-wrap break-words rounded-2xl rounded-br-md border border-[var(--border)] bg-[var(--card)] px-4 py-3 text-[14px] leading-relaxed text-[var(--text)]">
                      {m.content}
                    </div>
                    <div className="message-actions justify-end opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-focus-within:opacity-100">
                      <time dateTime={m.createdAt}>{new Date(m.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</time>
                      <button
                        type="button"
                        aria-label={copiedId === m.id ? 'Copied' : 'Copy message'}
                        title={copiedId === m.id ? 'Copied' : 'Copy message'}
                        onClick={() => copyMessage(m.id, m.content)}
                      >
                        {copiedId === m.id ? <Check size={14} className="text-emerald-500" /> : <Copy size={14} />}
                      </button>
                      <button
                        type="button"
                        aria-label="Fork at this message"
                        title="Fork at this message"
                        disabled={busy}
                        onClick={() => onForkMessage(m.id)}
                      >
                        <GitFork size={14} />
                      </button>
                    </div>
                  </div>
                ) : m.role === 'system' ? (
                  <div
                    key={m.id}
                    className="my-1 flex items-center gap-3 text-xs text-[var(--muted)]"
                  >
                    <div className="h-px flex-1 bg-[var(--border)]" />
                    <span className="whitespace-pre-wrap rounded-full border border-[var(--border)] bg-[var(--card)] px-3 py-1 text-center text-[11.5px]">
                      {m.content}
                    </span>
                    <div className="h-px flex-1 bg-[var(--border)]" />
                  </div>
                ) : (
                  <div key={m.id} className="group">
                    {index === messages.length - 1 && routingState?.phase === 'routing' ? (
                      <RoutingMarker routing={routingState} />
                    ) : (
                      <div className="mb-2 flex items-center gap-2 text-[13px] font-medium text-[var(--text)]">
                        <HatIcon size={21} color={agent?.hatColor} glyph={agent?.hatGlyph} />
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
                    routingState?.phase !== 'routing' &&
                    !m.content.trim() &&
                    !m.toolCallsJson &&
                    !m.thinkingText ? (
                      <WaitingMarker sending={sending} startingSandbox={startingSandbox} />
                    ) : (
                      <AssistantSpeech
                        text={m.content}
                        complete={!((busy || sending) && index === messages.length - 1)}
                      />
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
                      <button
                        type="button"
                        aria-label={copiedId === m.id ? 'Copied' : 'Copy output'}
                        title={copiedId === m.id ? 'Copied' : 'Copy output'}
                        onClick={() => copyMessage(m.id, m.content)}
                      >
                        {copiedId === m.id ? <Check size={14} className="text-emerald-500" /> : <Copy size={14} />}
                      </button>
                      <button
                        type="button"
                        aria-label="Fork at this message"
                        title="Fork at this message"
                        disabled={busy}
                        onClick={() => onForkMessage(m.id)}
                      >
                        <GitFork size={14} />
                      </button>
                      <time dateTime={m.createdAt}>
                        {new Date(m.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </time>
                      {(() => {
                        const run = usageByMessageId.get(m.id);
                        const badge = run ? formatRunUsageBadge(run) : null;
                        if (!badge) return null;
                        return (
                          <span
                            className="ml-1 font-mono text-[11px] text-[var(--muted)]"
                            title={`Per-run token usage (${run?.model || 'model'})`}
                          >
                            · {badge}
                          </span>
                        );
                      })()}
                    </div>
                  </div>
                ),
              )}
              {(sending || busy) &&
                routingState?.phase !== 'routing' &&
                messages[messages.length - 1]?.role === 'user' && (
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
          {showScrollBottom && (
            <div className="pointer-events-none relative mx-auto w-full max-w-[760px]">
              <button
                type="button"
                aria-label="Scroll to latest message"
                title="Scroll to bottom"
                onClick={() => scrollToBottom(true)}
                className="pointer-events-auto absolute -top-11 left-1/2 flex size-8 -translate-x-1/2 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--card)] text-[var(--muted)] shadow-md transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text)]"
              >
                <ArrowDown size={15} />
              </button>
            </div>
          )}
          {composer && <div className="composer-bottom">{composer}</div>}
        </>
      )}
    </main>
  );
}
