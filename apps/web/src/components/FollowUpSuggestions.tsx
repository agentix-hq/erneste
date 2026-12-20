import { useEffect, useState } from 'react';
import { Sparkles, X } from 'lucide-react';

export interface FollowUpEventDetail {
  sessionId: string;
  messageId: string;
  suggestions: string[];
}

export function useFollowUpSuggestions(
  sessionId: string | undefined,
  latestAssistantMessageId: string | undefined,
  suppressed: boolean,
) {
  const [state, setState] = useState<{
    sessionId: string;
    messageId: string;
    suggestions: string[];
  } | null>(null);

  useEffect(() => {
    setState(null);
  }, [sessionId]);

  useEffect(() => {
    if (suppressed) setState(null);
  }, [suppressed]);

  useEffect(() => {
    const handler = (event: Event) => {
      if (suppressed) return;
      const detail = (event as CustomEvent<FollowUpEventDetail>).detail;
      if (!detail || !sessionId || detail.sessionId !== sessionId) return;
      if (latestAssistantMessageId && detail.messageId !== latestAssistantMessageId) return;
      const items = detail.suggestions.filter((s) => typeof s === 'string' && s.trim().length > 0);
      if (items.length === 0) return;
      setState({
        sessionId: detail.sessionId,
        messageId: detail.messageId,
        suggestions: items,
      });
    };
    window.addEventListener('erneste:follow-ups', handler);
    return () => window.removeEventListener('erneste:follow-ups', handler);
  }, [sessionId, latestAssistantMessageId, suppressed]);

  const visible =
    !suppressed &&
    state &&
    state.sessionId === sessionId &&
    (!latestAssistantMessageId || state.messageId === latestAssistantMessageId)
      ? state.suggestions
      : [];

  return {
    suggestions: visible,
    dismiss: () => setState(null),
  };
}

export function FollowUpSuggestions({
  suggestions,
  onSelect,
  onDismiss,
}: {
  suggestions: string[];
  onSelect: (suggestion: string) => void;
  onDismiss: () => void;
}) {
  if (suggestions.length === 0) return null;

  return (
    <div
      className="mb-2 flex flex-wrap items-center gap-1.5"
      aria-label="Follow-up suggestions"
    >
      <span className="inline-flex items-center gap-1 text-[11px] text-[var(--muted)]">
        <Sparkles size={12} className="text-[var(--accent)]" />
      </span>
      {suggestions.map((suggestion) => (
        <button
          key={suggestion}
          type="button"
          title={suggestion}
          onClick={() => onSelect(suggestion)}
          className="max-w-full truncate rounded-full border border-[var(--border)] bg-[var(--card)]/70 px-2.5 py-1 text-left text-xs text-[var(--text)] transition-colors hover:border-[var(--accent)]/60 hover:bg-[var(--card)]"
        >
          {suggestion}
        </button>
      ))}
      <button
        type="button"
        aria-label="Dismiss follow-up suggestions"
        title="Dismiss suggestions"
        onClick={onDismiss}
        className="inline-flex h-5 w-5 items-center justify-center rounded-full text-[var(--muted)] hover:bg-[var(--card)] hover:text-[var(--text)]"
      >
        <X size={12} />
      </button>
    </div>
  );
}
