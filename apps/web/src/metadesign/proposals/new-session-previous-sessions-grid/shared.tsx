import { useState, type ReactNode } from 'react';
import { ArrowUp, Check, ChevronDown, Mic, Paperclip } from 'lucide-react';
import { HatIcon } from '../../../components/HatIcon';
import {
  MOCK_AGENTS,
  MOCK_PREVIOUS_SESSIONS,
  type MockAgent,
  type MockPreviousSession,
  type MockSessionStatus,
} from './fixtures';

export function statusDotClass(status: MockSessionStatus): string {
  switch (status) {
    case 'running':
      return 'bg-emerald-400 animate-pulse';
    case 'waiting':
      return 'bg-amber-400';
    case 'completed':
      return 'bg-[var(--muted)]/50';
    case 'idle':
    default:
      return 'bg-[var(--accent)]/70';
  }
}

export function statusLabel(status: MockSessionStatus): string {
  switch (status) {
    case 'running':
      return 'Running';
    case 'waiting':
      return 'Needs approval';
    case 'completed':
      return 'Completed';
    case 'idle':
    default:
      return 'Idle';
  }
}

export function NewSessionFrame({
  children,
}: {
  children?: (ctx: {
    agent: MockAgent;
    sessions: MockPreviousSession[];
    openedSession: MockPreviousSession | null;
    onOpenSession: (session: MockPreviousSession) => void;
  }) => ReactNode;
}) {
  const [selectedAgentId, setSelectedAgentId] = useState(MOCK_AGENTS[0].id);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const [openedSession, setOpenedSession] = useState<MockPreviousSession | null>(null);

  const agent = MOCK_AGENTS.find((a) => a.id === selectedAgentId) ?? MOCK_AGENTS[0];
  const sessions = MOCK_PREVIOUS_SESSIONS.filter((s) => s.agentProfileId === agent.id);

  return (
    <div className="flex flex-col items-center py-4">
      <div className="w-full max-w-[680px]">
        {/* Agent selector header (mirrors ChatWorkspace new-chat-agent) */}
        <div className="relative flex flex-col items-center">
          <button
            type="button"
            onClick={() => setPickerOpen((o) => !o)}
            className="group relative inline-flex items-center gap-2.5 rounded-lg px-2.5 py-1 transition-colors hover:bg-[var(--card)]"
            title="Switch agent"
          >
            <HatIcon size={28} color={agent.hatColor} glyph={agent.hatGlyph} />
            <span className="text-lg font-semibold tracking-tight text-[var(--text)]">
              {agent.name}
            </span>
            <ChevronDown
              size={15}
              className="text-[var(--muted)] transition-colors group-hover:text-[var(--text)]"
            />
          </button>

          {pickerOpen && (
            <div className="absolute top-11 z-20 w-64 rounded-lg border border-[var(--border)] bg-[var(--side)] p-1.5 shadow-lg">
              <div className="px-2 py-1 text-[10px] font-medium uppercase tracking-wider text-[var(--muted)]">
                Switch Agent
              </div>
              {MOCK_AGENTS.map((item) => {
                const active = item.id === agent.id;
                const count = MOCK_PREVIOUS_SESSIONS.filter((s) => s.agentProfileId === item.id).length;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setSelectedAgentId(item.id);
                      setOpenedSession(null);
                      setPickerOpen(false);
                    }}
                    className={`flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors ${
                      active
                        ? 'bg-[var(--card)] text-[var(--text)]'
                        : 'text-[var(--muted)] hover:bg-[var(--card)]/60 hover:text-[var(--text)]'
                    }`}
                  >
                    <HatIcon size={18} color={item.hatColor} glyph={item.hatGlyph} />
                    <span className="min-w-0 flex-1 truncate font-medium text-[var(--text)]">
                      {item.name}
                    </span>
                    <span className="font-mono text-[10px] text-[var(--muted)]">{count}</span>
                    {active && <Check size={13} className="shrink-0 text-[var(--accent)]" />}
                  </button>
                );
              })}
            </div>
          )}

          <p className="mt-1.5 max-w-md text-center text-xs text-[var(--muted)]">
            {agent.description}
          </p>
        </div>

        {/* Production message composer (matches ChatWorkspace .message-composer) */}
        <div className="message-composer relative mt-5">
          <textarea
            aria-label="Message"
            rows={1}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="How can I help you today? (Type / for commands or $ for skills)"
          />
          <div className="composer-toolbar">
            <div>
              <button type="button" aria-label="Attach file" title="Send a message before attaching a file" disabled>
                <Paperclip size={17} />
              </button>
            </div>
            <div className="composer-actions">
              <button type="button" className="composer-picker-trigger" aria-label="Model selector">
                <span className="composer-picker-status is-running" />
                <span className="composer-picker-label">Claude Code · Sonnet 4.6</span>
                <ChevronDown size={13} className="composer-picker-chevron" />
              </button>
              <button type="button" aria-label="Voice input">
                <Mic size={17} />
              </button>
              <button
                type="button"
                className="composer-send"
                aria-label="Send message"
                disabled={!draft.trim()}
              >
                <ArrowUp size={16} />
              </button>
            </div>
          </div>
        </div>

        {/* Slot directly under the chat input bar */}
        {children?.({
          agent,
          sessions,
          openedSession,
          onOpenSession: setOpenedSession,
        })}

        {openedSession && (
          <div className="mt-3 flex items-center justify-between rounded-md border border-[var(--accent)]/40 bg-[var(--accent)]/10 px-3 py-1.5 text-[11px] text-[var(--text)]">
            <span className="truncate">
              Opened session: <strong className="font-medium">{openedSession.title}</strong>
            </span>
            <button
              type="button"
              onClick={() => setOpenedSession(null)}
              className="ml-2 shrink-0 text-[10px] text-[var(--muted)] hover:text-[var(--text)]"
            >
              Dismiss
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
