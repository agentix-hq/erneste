import { Mic } from 'lucide-react';
import { useDictation, voiceRequest, type VoiceStatus } from '../lib/voice';
import { VoiceComposerStrip } from './VoiceComposerStrip';
import { AssistantMessage, WaitingMarker, type RoutingStatus } from './AssistantMessage';
import { EditedFilesGrid } from './EditedFilesGrid';
import { WorkspaceFilePanel } from './WorkspaceFilePanel';
import { BrowserPanel } from './BrowserPanel';
import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, ArrowUp, Check, ChevronDown, Copy, GitFork, Globe, Loader2, Paperclip, Play, Radio, Route, Square, Zap } from 'lucide-react';
import { ernesteApi, type Agent, type Approval, type EditedFileSummary, type Message, type RouterConfig, type RouterPresetConfig, type RunUsageRecord, type Sandbox, type Session, type SessionUsageResponse, type Skill } from '../lib/api';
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
import { ToolPolicySwitcher } from './ToolPolicySwitcher';
import type { ToolPolicyDraft } from './ToolPolicyEditor';
import type { VoicePipeline } from '../lib/voice-pipelines';
import { HatIcon } from './HatIcon';
import { RecentSessionsGrid } from './RecentSessionsGrid';
import { FollowUpSuggestions, useFollowUpSuggestions } from './FollowUpSuggestions';
import { SessionActions } from './SessionActions';
export type { RoutingStatus };
export function ChatWorkspace({
  agent,
  agents = [],
  onSelectAgent,
  session,
  sessions = [],
  onSelectSession,
  messages,
  approvals,
  sandboxes,
  routers,
  pipelines,
  routingState,
  editedFilesByMessage,
  workspaceRefreshKey = 0,
  busy,
  onChange,
  onSend,
  onStop,
  onRefresh,
  onError,
  onForkMessage,
  onRegenerateMessage,
  onRenameSession,
  onForkSession,
  onDeleteSession,
  onResumeSession,
  resuming = false,
  hideHeader = false,
}: {
  agent?: Agent;
  agents?: Agent[];
  onSelectAgent?: (agent: Agent) => void;
  session?: Session & { presetId?: string | null };
  sessions?: Session[];
  onSelectSession?: (id: string) => void;
  messages: Message[];
  approvals: Approval[];
  sandboxes: Sandbox[];
  routers?: RouterConfig[];
  pipelines?: VoicePipeline[];
  routingState?: RoutingStatus;
  editedFilesByMessage?: Record<string, EditedFileSummary[]>;
  workspaceRefreshKey?: number;
  busy: boolean;
  onChange: (c: Partial<Session> & { presetId?: string | null }) => void;
  onSend: (s: string, options?: { invokedSkillIds?: string[] }) => Promise<void>;
  onStop?: () => void | Promise<void>;
  onRefresh: () => void;
  onError: (s: string) => void;
  onForkMessage: (id: string) => void;
  onRegenerateMessage?: (id: string) => void;
  onRenameSession: (id: string, title: string) => void;
  onForkSession: (id: string) => void;
  onDeleteSession: (id: string) => void;
  onResumeSession?: () => void;
  resuming?: boolean;
  hideHeader?: boolean;
}) {
  const [text, setText] = useState('');
  const [cursorPos, setCursorPos] = useState(0);
  const [popoverDismissed, setPopoverDismissed] = useState(false);
  const [activePickerIndex, setActivePickerIndex] = useState(0);
  const [assignedSkills, setAssignedSkills] = useState<Skill[]>([]);
  const [compactNotice, setCompactNotice] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [agentPickerOpen, setAgentPickerOpen] = useState(false);
  const [selectedPipelineId, setSelectedPipelineId] = useState<string | null>(null);
  const [attachments, setAttachments] = useState<Array<{ id: string; name: string; relativePath?: string }>>([]);
  const [agentToolPolicies, setAgentToolPolicies] = useState<ToolPolicyDraft[]>([]);
  const [activePolicyValue, setActivePolicyValue] = useState<string | null>(null);

  useEffect(() => {
    if (!session?.agentProfileId) {
      setAgentToolPolicies([]);
      setActivePolicyValue(null);
      return;
    }
    const controller = new AbortController();
    ernesteApi.toolPolicies
      .list(session.agentProfileId, controller.signal)
      .then((res) => {
        const policies = Array.isArray(res?.policies) ? res.policies : [];
        setAgentToolPolicies(
          policies.map((p) => {
            const overrides: Record<string, 'allow' | 'ask' | 'deny'> = {};
            const patterns = p.rules.map((r) => {
              if (r.actionOverride && r.actionOverride !== p.fallbackAction) {
                overrides[r.toolPattern] = r.actionOverride;
              }
              return r.toolPattern;
            });
            return {
              id: p.id,
              name: p.name,
              icon: p.icon,
              parentPolicyId: p.parentPolicyId,
              fallbackAction: p.fallbackAction,
              isDefault: p.isDefault,
              patterns,
              overrides,
            };
          }),
        );
      })
      .catch(() => {
        // ignore abort
      });
    return () => controller.abort();
  }, [session?.agentProfileId]);
  const fileInput = useRef<HTMLInputElement>(null);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const forceScrollToBottomRef = useRef(true);
  const [voiceEnabled, setVoiceEnabled] = useState(false);
  const [sessionUsage, setSessionUsage] = useState<SessionUsageResponse | null>(null);
  const [openFileTabs, setOpenFileTabs] = useState<string[]>([]);
  const [activeFilePath, setActiveFilePath] = useState<string | null>(null);
  const [browserPanelOpen, setBrowserPanelOpen] = useState(false);

  useEffect(() => {
    setOpenFileTabs([]);
    setActiveFilePath(null);
    forceScrollToBottomRef.current = true;
  }, [session?.id]);

  const fileOpsByPath = useMemo(() => {
    const map = new Map<string, EditedFileSummary['operation']>();
    if (!editedFilesByMessage) return map;
    for (const list of Object.values(editedFilesByMessage)) {
      for (const item of list) {
        map.set(item.path, item.operation);
      }
    }
    return map;
  }, [editedFilesByMessage]);

  const openWorkspaceFile = (path: string) => {
    setOpenFileTabs((prev) => (prev.includes(path) ? prev : [...prev, path]));
    setActiveFilePath(path);
  };

  const closeWorkspaceFile = (path: string) => {
    setOpenFileTabs((prev) => {
      const next = prev.filter((item) => item !== path);
      if (activeFilePath === path) {
        setActiveFilePath(next[next.length - 1] ?? null);
      }
      return next;
    });
  };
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
  const textRef = useRef(text);
  textRef.current = text;
  const cursorPosRef = useRef(cursorPos);
  cursorPosRef.current = cursorPos;
  const sendOnTranscriptRef = useRef(false);

  const dictation = useDictation((transcript) => {
    const input = textarea.current;
    const value = input ? input.value : textRef.current;
    const selectionStart = input
      ? input.selectionStart
      : Math.min(cursorPosRef.current, value.length);
    const before = value.slice(0, selectionStart);
    const after = value.slice(selectionStart);
    const prefix = before && !/\s$/.test(before) ? ' ' : '';
    const suffix = after && !/^\s|^[.,!?;:]/.test(after) ? ' ' : '';
    const inserted = prefix + transcript + suffix;
    const nextText = before + inserted + after;
    const nextCursor = selectionStart + inserted.length;

    if (sendOnTranscriptRef.current) {
      sendOnTranscriptRef.current = false;
      void send(nextText);
      return;
    }

    setText(nextText);
    setCursorPos(nextCursor);
    requestAnimationFrame(() => {
      const mountedInput = textarea.current;
      if (!mountedInput) return;
      mountedInput.focus();
      mountedInput.setSelectionRange(nextCursor, nextCursor);
      mountedInput.style.height = 'auto';
      mountedInput.style.height = `${mountedInput.scrollHeight}px`;
    });
  });

  useEffect(() => {
    if (dictation.state === 'idle') {
      sendOnTranscriptRef.current = false;
    }
  }, [dictation.state]);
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
    const nearBottom =
      viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight < 120;
    if (forceScrollToBottomRef.current) {
      viewport.scrollTop = viewport.scrollHeight;
      if (messages.length > 0 || approvals.length > 0) {
        forceScrollToBottomRef.current = false;
      }
    } else if (nearBottom) {
      viewport.scrollTop = viewport.scrollHeight;
    }
  }, [messages, approvals, session?.id]);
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
        triggerMatch.skillPrefix,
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

  async function send(overrideText?: string) {
    const value = overrideText ?? text;
    const trimmed = value.trim();
    if ((!trimmed && attachments.length === 0) || sending || busy) return;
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
    const invokedSlugs = extractInvokedSkillSlugs(trimmed);
    if (/(?:^|\s)\/document(?:\s|$)/i.test(trimmed) && !invokedSlugs.includes('create_document')) {
      invokedSlugs.push('create_document');
    }
    const invokedSkillIds = invokedSlugs
      .map((slug) => assignedSkills.find((s) => s.slug.toLowerCase() === slug)?.id)
      .filter((id): id is string => Boolean(id));
    const pendingAttachments = attachments;
    const attachmentContext =
      pendingAttachments.length > 0
        ? `\n\n[Attached workspace files:\n${pendingAttachments
            .map((a) => `- ${a.name} (${a.relativePath ?? a.name})`)
            .join('\n')}]`
        : '';
    const basePrompt = trimmed ? value : 'Please review the attached workspace file(s).';
    const finalMessage = `${basePrompt}${attachmentContext}`;
    setText('');
    setCursorPos(0);
    setPopoverDismissed(false);
    if (textarea.current) textarea.current.style.height = 'auto';
    forceScrollToBottomRef.current = true;
    requestAnimationFrame(() => {
      const viewport = bottom.current?.closest('[data-radix-scroll-area-viewport]');
      if (viewport) viewport.scrollTop = viewport.scrollHeight;
    });
    setSending(true);
    try {
      await onSend(
        finalMessage,
        invokedSkillIds.length > 0 ? { invokedSkillIds } : undefined,
      );
      if (pendingAttachments.length > 0) {
        setAttachments([]);
      }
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
  const latestAssistantId = lastAssistantIndex >= 0 ? messages[lastAssistantIndex]?.id : undefined;
  const followUps = useFollowUpSuggestions(
    session?.id,
    latestAssistantId,
    Boolean(sending || approvals.length > 0 || text.trim().length > 0),
  );
  function handleSelectFollowUp(suggestion: string) {
    const trimmed = suggestion.trim();
    if (!trimmed) return;
    const nextValue = text.trim() ? `${text.replace(/\s+$/, '')}\n${trimmed}` : trimmed;
    setText(nextValue);
    followUps.dismiss();
    requestAnimationFrame(() => {
      const el = textarea.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(nextValue.length, nextValue.length);
      el.style.height = 'auto';
      el.style.height = `${Math.min(el.scrollHeight, 220)}px`;
    });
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
      {dictation.state !== 'idle' ? (
        <VoiceComposerStrip
          state={dictation.state}
          onDiscard={() => {
            sendOnTranscriptRef.current = false;
            dictation.cancel();
          }}
          onPauseAndTranscribe={() => {
            sendOnTranscriptRef.current = false;
            void dictation.toggle();
          }}
          getAmplitude={dictation.getAmplitude}
        />
      ) : (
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
      )}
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
      {showMic && dictation.error && (
        <div role="status" className="px-3 pb-1 text-xs text-red-400">
          {dictation.error}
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
                    {
                      id: attachment.id,
                      name: attachment.name,
                      relativePath: (attachment as { relativePath?: string }).relativePath,
                    },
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
          <div className="flex items-center gap-0.5">
            <ComposerPicker session={session} sandboxes={sandboxes} routers={routers} onChange={onChange} />
            <ToolPolicySwitcher
              policies={agentToolPolicies}
              activeValue={activePolicyValue}
              onSelect={setActivePolicyValue}
            />
          </div>
          {showMic && dictation.state === 'idle' && (
            <button type="button" aria-label={micLabel} aria-description="Finished recordings are sent to the configured transcription provider."
              title={dictation.supported ? micLabel + ' · Audio is sent to the configured provider' : 'Microphone recording requires a supported browser and secure connection'}
              disabled={!dictation.supported}
              onClick={() => void dictation.toggle()}>
              <Mic size={17} />
            </button>
          )}
          {(busy || sending) && !text.trim() && dictation.state === 'idle' && onStop ? (
            <button
              type="button"
              className="composer-send"
              aria-label="Stop generating"
              title="Stop generating"
              onClick={() => void onStop()}
            >
              <Square size={14} fill="currentColor" />
            </button>
          ) : (
            <button
              className="composer-send"
              aria-label={
                dictation.state === 'recording'
                  ? 'Finish dictation and send message'
                  : 'Send message'
              }
              disabled={
                busy ||
                sending ||
                (dictation.state === 'recording'
                  ? false
                  : dictation.state !== 'idle' || !text.trim())
              }
              onClick={() => {
                if (dictation.state === 'recording') {
                  sendOnTranscriptRef.current = true;
                  void dictation.toggle();
                } else {
                  void send();
                }
              }}
            >
              <ArrowUp size={18} />
            </button>
          )}
        </div>
      </div>
    </div>
  );
  return (
    <main className="flex min-h-0 flex-1 !flex-row overflow-hidden">
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
      {!isNewChat && !hideHeader && <header className="flex min-w-0 items-center gap-2 border-b border-[var(--border)] px-6 py-4 text-sm">
        <div className="flex min-w-0 flex-1 items-center gap-1">
          {agent && onSelectAgent ? (
            <button
              type="button"
              onClick={() => onSelectAgent(agent)}
              title={`New session with ${agent.name}`}
              className="shrink-0 cursor-pointer rounded py-0.5 text-left transition-colors hover:bg-[var(--card)] hover:text-[var(--text)]"
            >
              {agent.name}
            </button>
          ) : (
            <span className="shrink-0">{agent?.name || 'Erneste'}</span>
          )}
          <span className="shrink-0 text-[#77746d]">/</span>
          <strong className="min-w-0 truncate" title={session?.title || 'Select a session'}>{session?.title || 'Select a session'}</strong>
        </div>
        {session && (
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setBrowserPanelOpen((open) => !open)}
              title="Toggle Built-in Browser"
              className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs transition-colors ${
                browserPanelOpen
                  ? 'border-primary/40 bg-primary/15 text-primary'
                  : 'border-[var(--border)] text-muted-foreground hover:bg-[var(--card)] hover:text-foreground'
              }`}
            >
              <Globe size={13} />
              Browser
            </button>
            <SessionActions session={session} header onRename={onRenameSession} onFork={onForkSession} onDelete={onDeleteSession} />
          </div>
        )}
      </header>}
      {isNewChat ? (
        <section className="new-chat-view">
          <div className="new-chat-content">
            {(() => {
              const routerList = routers ?? [];
              const pipelineList = (pipelines ?? []).filter((p) => p.enabled);
              const activePipeline = selectedPipelineId
                ? pipelineList.find((p) => p.id === selectedPipelineId)
                : undefined;
              const activeRouter = !activePipeline && session?.routerId ? routerList.find((r) => r.id === session.routerId) : undefined;
              const enabledRouters = routerList.filter((r) => r.enabled);
              const totalChoices = agents.length + enabledRouters.length + pipelineList.length;
              return (
                <>
                  <Popover open={agentPickerOpen} onOpenChange={setAgentPickerOpen}>
                    <PopoverTrigger asChild>
                      <button
                        type="button"
                        className="new-chat-agent group relative mx-auto cursor-pointer rounded-lg px-2 py-1 transition-colors hover:bg-[var(--card)]"
                        title="Switch agent, router, or pipeline"
                      >
                        {activePipeline ? (
                          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--card)] text-[var(--accent)]">
                            <Radio size={20} />
                          </span>
                        ) : activeRouter ? (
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
                        <h1>{activePipeline ? activePipeline.name : activeRouter ? activeRouter.name : (agent?.name || 'Erneste')}</h1>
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
                          {pipelineList.length > 0 && (
                            <>
                              <div className="px-2 py-1 text-[11px] font-medium text-[var(--muted-foreground)]">
                                Pipelines
                              </div>
                              {pipelineList.map((pl) => {
                                const active = activePipeline?.id === pl.id;
                                return (
                                  <button
                                    key={pl.id}
                                    type="button"
                                    onClick={() => {
                                      setSelectedPipelineId(pl.id);
                                      const target = pl.target;
                                      if (target.kind === 'router') {
                                        onChange({ routerId: target.routerId });
                                      } else if (target.agentProfileId) {
                                        const targetAgentId = target.agentProfileId;
                                        const targetAgent = agents.find((a) => a.id === targetAgentId);
                                        if (targetAgent && onSelectAgent) onSelectAgent(targetAgent);
                                        onChange({ routerId: null, agentProfileId: targetAgentId });
                                      }
                                      setAgentPickerOpen(false);
                                    }}
                                    className={
                                      'flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left text-sm transition-colors hover:bg-[var(--card)] ' +
                                      (active ? 'bg-[var(--card)] text-[var(--text)]' : 'text-[var(--muted-foreground)] hover:text-[var(--text)]')
                                    }
                                  >
                                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded bg-[var(--card)] text-[var(--accent)]">
                                      <Radio size={13} />
                                    </span>
                                    <div className="min-w-0 flex-1">
                                      <div className="truncate font-medium text-[var(--text)]">{pl.name}</div>
                                      <div className="truncate text-xs text-[var(--muted-foreground)]">
                                        {pl.target.kind === 'router' ? 'Router pipeline' : 'Agent pipeline'}
                                      </div>
                                    </div>
                                    {active && <Check size={14} className="shrink-0 text-[var(--accent)]" />}
                                  </button>
                                );
                              })}
                            </>
                          )}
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
            {onSelectSession && (
              <RecentSessionsGrid
                sessions={sessions}
                agentProfileId={session?.agentProfileId ?? agent?.id}
                routerId={session?.routerId}
                excludeSessionId={session?.id}
                onSelectSession={onSelectSession}
              />
            )}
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
                className="my-2 flex items-center gap-3 text-xs text-[var(--muted-foreground)]"
              >
                <div className="h-px flex-1 bg-[var(--border)]" />
                <span className="whitespace-pre-wrap rounded-full border border-[var(--border)] bg-[var(--card)] px-3 py-1 text-center">
                  {m.content}
                </span>
                <div className="h-px flex-1 bg-[var(--border)]" />
              </div>
            ) : (() => {
              const prev = index > 0 ? messages[index - 1] : null;
              const startedAtMsRaw =
                prev?.role === 'user' && prev.createdAt
                  ? new Date(prev.createdAt).getTime()
                  : m.createdAt
                    ? new Date(m.createdAt).getTime()
                    : NaN;
              const startedAtMs = Number.isFinite(startedAtMsRaw) ? startedAtMsRaw : null;
              const diffSecs =
                prev?.role === 'user' && prev.createdAt && m.createdAt
                  ? Math.round((new Date(m.createdAt).getTime() - new Date(prev.createdAt).getTime()) / 1000)
                  : null;
              const msgEditedFiles = editedFilesByMessage?.[m.id] ?? [];
              return (
                <AssistantMessage
                  key={m.id}
                  message={m}
                  agent={agent}
                  isLastMessage={index === messages.length - 1}
                  isLastAssistant={index === lastAssistantIndex}
                  busy={busy}
                  sending={sending}
                  startingSandbox={startingSandbox}
                  routingState={routingState}
                  durationSeconds={diffSecs}
                  startedAtMs={startedAtMs}
                  runUsage={usageByMessageId.get(m.id)}
                  onRegenerate={onRegenerateMessage}
                  onFork={onForkMessage}
                  onError={onError}
                  afterContent={
                    msgEditedFiles.length > 0 ? (
                      <EditedFilesGrid
                        files={msgEditedFiles}
                        activePath={activeFilePath}
                        onSelectFile={openWorkspaceFile}
                      />
                    ) : undefined
                  }
                  afterActions={
                    index === lastAssistantIndex ? (
                      <FollowUpSuggestions
                        suggestions={followUps.suggestions}
                        onSelect={handleSelectFollowUp}
                        onDismiss={followUps.dismiss}
                      />
                    ) : undefined
                  }
                />
              );
            })(),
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
          {session?.pausedReason === 'paused_after_crash' && (
            <div
              role="alert"
              className="mx-auto my-3 flex w-full max-w-3xl items-center justify-between gap-3 rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-[var(--text)]"
            >
              <div className="flex min-w-0 items-center gap-2.5">
                <AlertTriangle size={16} className="shrink-0 text-amber-400" aria-hidden="true" />
                <div className="min-w-0">
                  <div className="font-medium">Paused after sandbox crash</div>
                  <div className="text-xs text-[var(--muted-foreground)]">
                    Checkpoint saved in durable.sqlite. Click Resume or send a follow-up message to continue.
                  </div>
                </div>
              </div>
              {onResumeSession && (
                <button
                  type="button"
                  disabled={busy || resuming}
                  onClick={onResumeSession}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-amber-500/50 bg-amber-500/20 px-3 py-1.5 text-xs font-medium text-amber-200 transition-colors hover:bg-amber-500/30 disabled:opacity-50"
                >
                  {resuming ? <Loader2 size={13} className="animate-spin" /> : <Play size={13} />}
                  {resuming ? 'Resuming…' : 'Resume'}
                </button>
              )}
            </div>
          )}
          <div ref={bottom} />
        </div>
      </ScrollArea>
      {composer && <div className="composer-bottom shrink-0">{composer}</div>}
      </>}
      </div>
      {session?.id && openFileTabs.length > 0 && activeFilePath && (
        <WorkspaceFilePanel
          sessionId={session.id}
          openTabs={openFileTabs}
          activePath={activeFilePath}
          fileOpsByPath={fileOpsByPath}
          refreshVersion={workspaceRefreshKey}
          onSelectTab={setActiveFilePath}
          onCloseTab={closeWorkspaceFile}
          onCloseAll={() => {
            setOpenFileTabs([]);
            setActiveFilePath(null);
          }}
        />
      )}
      {session?.id && browserPanelOpen && (
        <BrowserPanel
          sessionId={session.id}
          onClose={() => setBrowserPanelOpen(false)}
        />
      )}
    </main>
  );
}
