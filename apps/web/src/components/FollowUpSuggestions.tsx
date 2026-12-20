import { useEffect, useState } from 'react';
import { CornerDownRight, X } from 'lucide-react';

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
    <div className="mt-3 pt-1" aria-label="Follow-up suggestions">
      <div className="mb-1 flex items-center justify-between">
        <span className="text-xs font-semibold text-[var(--text)]">Follow up</span>
        <button
          type="button"
          aria-label="Dismiss follow-up suggestions"
          title="Dismiss suggestions"
          onClick={onDismiss}
          className="inline-flex h-5 w-5 items-center justify-center rounded text-[var(--muted)] hover:bg-[var(--card)] hover:text-[var(--text)]"
        >
          <X size={12} />
        </button>
      </div>
      <div className="divide-y divide-[var(--border)]/60">
        {suggestions.map((suggestion) => (
          <button
            key={suggestion}
            type="button"
            onClick={() => onSelect(suggestion)}
            className="flex w-full items-start gap-2 py-2 text-left text-xs text-[var(--muted)] transition-colors hover:text-[var(--text)]"
          >
            <CornerDownRight size={13} className="mt-0.5 shrink-0 opacity-70" />
            <span>{suggestion}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
