import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  Brain,
  ChevronDown,
  ChevronRight,
  CircleCheck,
  CircleDashed,
  CircleX,
  Copy,
  GitFork,
  Info,
  RotateCcw,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { Agent, Message, RunUsageRecord } from '../lib/api';
import { useAssistantSpeech } from './AssistantSpeech';
import { MarkdownRenderer } from './MarkdownRenderer';
import { HatIcon } from './HatIcon';
import { Marker, MarkerContent, MarkerIcon } from './ui/marker';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from './ui/tooltip';

export interface RoutingStatus {
  phase: 'routing' | 'routed';
  routerName: string;
  targetAgentName?: string;
  fallback?: boolean;
}

function formatDuration(seconds: number): string {
  if (seconds < 60) return `${seconds}s`;
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return secs > 0 ? `${mins}m ${secs}s` : `${mins}m`;
}

export function formatTokenCount(count: number): string {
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
            snippet:
              typeof r.snippet === 'string'
                ? r.snippet
                : typeof r.description === 'string'
                  ? r.description
                  : typeof r.content === 'string'
                    ? r.content
                    : undefined,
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
  const inProgress =
    status !== 'completed' && status !== 'success' && status !== 'failed' && status !== 'error';
  const isWebSearch =
    mcpToolName === 'web_search' || /\b(web_search|search_web|websearch)\b/i.test(rawName);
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
            {typeof requestPayload === 'string'
              ? requestPayload
              : JSON.stringify(requestPayload, null, 2)}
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

function resolveStartTime(startedAtMs?: number | null): number {
  return typeof startedAtMs === 'number' && Number.isFinite(startedAtMs) ? startedAtMs : Date.now();
}

function computeElapsedSeconds(startMs: number): number {
  return Math.max(0, Math.floor((Date.now() - startMs) / 1000));
}

export function WorkProcessBlock({
  thinkingText,
  toolCallsJson,
  working,
  initialDurationSeconds,
  startedAtMs,
}: {
  thinkingText?: string | null;
  toolCallsJson?: string | null;
  working: boolean;
  initialDurationSeconds?: number | null;
  startedAtMs?: number | null;
}) {
  const [expanded, setExpanded] = useState(working);
  const userToggledRef = useRef(false);
  const initialStartMs = working ? resolveStartTime(startedAtMs) : null;
  const startTimeRef = useRef<number | null>(initialStartMs);
  const [elapsedSeconds, setElapsedSeconds] = useState<number | null>(
    initialStartMs !== null ? computeElapsedSeconds(initialStartMs) : (initialDurationSeconds ?? null),
  );

  useEffect(() => {
    if (working) {
      if (!userToggledRef.current) setExpanded(true);
      const hasExplicitStart = typeof startedAtMs === 'number' && Number.isFinite(startedAtMs);
      if (startTimeRef.current === null || (hasExplicitStart && startTimeRef.current !== startedAtMs)) {
        const nextStart = hasExplicitStart ? startedAtMs : Date.now();
        startTimeRef.current = nextStart;
        setElapsedSeconds(computeElapsedSeconds(nextStart));
      }
      const interval = setInterval(() => {
        if (startTimeRef.current !== null) {
          setElapsedSeconds(computeElapsedSeconds(startTimeRef.current));
        }
      }, 1000);
      return () => clearInterval(interval);
    } else if (startTimeRef.current !== null) {
      const finalSecs = Math.max(1, Math.round((Date.now() - startTimeRef.current) / 1000));
      setElapsedSeconds(finalSecs);
      startTimeRef.current = null;
      if (!userToggledRef.current) setExpanded(false);
    }
  }, [working, startedAtMs]);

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
            {(() => {
              const hasInterleavedThoughts = calls.some(
                (c) =>
                  typeof c === 'object' &&
                  c !== null &&
                  (c as Record<string, unknown>).kind === 'thought',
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
                    const data =
                      typeof call === 'object' && call !== null
                        ? (call as Record<string, unknown>)
                        : {};
                    if (data.kind === 'thought') {
                      const text = String(data.text ?? '').trim();
                      if (!text) return null;
                      const preview = text.split('\n')[0]?.slice(0, 120) || 'Thinking';
                      return (
                        <details
                          className="tool-activity-item"
                          key={String(data.toolCallId || `thought-${index}`)}
                        >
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

export function RoutingMarker({ routing }: { routing: RoutingStatus }) {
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

export function WaitingMarker({
  sending,
  startingSandbox,
}: {
  sending: boolean;
  startingSandbox?: boolean;
}) {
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

export function AssistantMessage({
  message,
  agent,
  isLastMessage = false,
  isLastAssistant = false,
  busy = false,
  sending = false,
  startingSandbox = false,
  routingState,
  durationSeconds = null,
  startedAtMs = null,
  runUsage,
  onCopy,
  onRegenerate,
  onFork,
  onError,
  afterContent,
  afterActions,
}: {
  message: Message;
  agent?: Pick<Agent, 'name' | 'hatColor' | 'hatGlyph'>;
  isLastMessage?: boolean;
  isLastAssistant?: boolean;
  busy?: boolean;
  sending?: boolean;
  startingSandbox?: boolean;
  routingState?: RoutingStatus;
  durationSeconds?: number | null;
  startedAtMs?: number | null;
  runUsage?: RunUsageRecord;
  onCopy?: (content: string) => void;
  onRegenerate?: (messageId: string) => void;
  onFork?: (messageId: string) => void;
  onError?: (error: string) => void;
  afterContent?: ReactNode;
  afterActions?: ReactNode;
}) {
  const isWorking = (sending || busy) && isLastMessage && !message.content.trim();
  const showWaiting =
    (sending || busy) &&
    isLastMessage &&
    routingState?.phase !== 'routing' &&
    !message.content.trim() &&
    !message.toolCallsJson &&
    !message.thinkingText;

  const badge = runUsage ? formatRunUsageBadge(runUsage) : null;
  const isComplete = !((busy || sending) && isLastMessage);
  const speech = useAssistantSpeech(message.content, isComplete);

  return (
    <div className="group">
      {isLastMessage && routingState?.phase === 'routing' ? (
        <RoutingMarker routing={routingState} />
      ) : (
        <div className="mb-2 flex items-center gap-2 text-sm font-medium text-[var(--text)]">
          <HatIcon size={22} color={agent?.hatColor} glyph={agent?.hatGlyph} />
          <span>{agent?.name || 'Erneste'}</span>
        </div>
      )}
      {(message.thinkingText || message.toolCallsJson) && (
        <WorkProcessBlock
          thinkingText={message.thinkingText}
          toolCallsJson={message.toolCallsJson}
          working={isWorking}
          initialDurationSeconds={durationSeconds && durationSeconds > 0 ? durationSeconds : null}
          startedAtMs={startedAtMs}
        />
      )}
      {showWaiting ? (
        <WaitingMarker sending={sending} startingSandbox={startingSandbox} />
      ) : (
        <>
          <div ref={speech.contentRef}>
            <MarkdownRenderer text={message.content} />
          </div>
          {speech.error && <p role="status">{speech.error}</p>}
        </>
      )}
      {afterContent}
      <div
        className={
          'message-actions transition-opacity duration-150 ' +
          (busy && isLastMessage
            ? 'pointer-events-none opacity-0'
            : isLastAssistant
              ? 'opacity-100'
              : 'opacity-0 group-hover:opacity-100 group-focus-within:opacity-100')
        }
      >
        <button
          type="button"
          aria-label="Copy output"
          title="Copy output"
          onClick={() => {
            if (onCopy) {
              onCopy(message.content);
              return;
            }
            void navigator.clipboard
              ?.writeText(message.content)
              .catch((error) => onError?.(String(error)));
          }}
        >
          <Copy size={15} />
        </button>
        {onRegenerate && (
          <button
            type="button"
            aria-label="Regenerate response"
            title="Regenerate response"
            disabled={busy || sending}
            onClick={() => onRegenerate(message.id)}
          >
            <RotateCcw size={15} />
          </button>
        )}
        {onFork && (
          <button
            type="button"
            aria-label="Fork at this message"
            title="Fork at this message"
            disabled={busy}
            onClick={() => onFork(message.id)}
          >
            <GitFork size={15} />
          </button>
        )}
        {speech.canSpeak && (
          <button
            type="button"
            aria-label={speech.active ? 'Stop reading' : 'Read aloud'}
            title={speech.active ? 'Stop reading' : 'Read aloud (right-click to choose voice)'}
            onClick={speech.toggle}
            onContextMenu={(e) => {
              e.preventDefault();
              speech.openPicker();
            }}
          >
            {speech.active ? <VolumeX size={15} /> : <Volume2 size={15} />}
          </button>
        )}
        {speech.pickerModal}
        {badge && runUsage && (
          <TooltipProvider>
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  aria-label={`Token usage: ${badge}`}
                >
                  <Info size={15} />
                </button>
              </TooltipTrigger>
              <TooltipContent side="top" align="start">
                <div className="space-y-1">
                  <div className="font-medium text-[var(--text)]">
                    Per-run token usage{runUsage.model ? ` · ${runUsage.model}` : ''}
                  </div>
                  <div className="font-mono text-[10px] text-[var(--muted-foreground)]">
                    {runUsage.inputTokens > 0 && <div>In: {runUsage.inputTokens.toLocaleString()}</div>}
                    {runUsage.outputTokens > 0 && <div>Out: {runUsage.outputTokens.toLocaleString()}</div>}
                    {((runUsage.cacheReadTokens || 0) + (runUsage.cacheWriteTokens || 0)) > 0 && (
                      <div>
                        Cache: {((runUsage.cacheReadTokens || 0) + (runUsage.cacheWriteTokens || 0)).toLocaleString()}
                      </div>
                    )}
                  </div>
                </div>
              </TooltipContent>
            </Tooltip>
          </TooltipProvider>
        )}
        <time dateTime={message.createdAt}>{new Date(message.createdAt).toLocaleString()}</time>
      </div>
      {afterActions}
    </div>
  );
}
