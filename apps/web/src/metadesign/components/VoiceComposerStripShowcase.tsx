import { useEffect, useRef, useState } from 'react';
import { ArrowUp, ChevronDown, Mic, Paperclip } from 'lucide-react';
import { VoiceComposerStrip, type VoiceStripState } from '../../components/VoiceComposerStrip';

type ShowcaseMode = VoiceStripState | 'draft';

const SAMPLE_TRANSCRIPT =
  'Can you check the failing migration in the auth middleware and add a regression test?';

export function VoiceComposerStripShowcase() {
  const [mode, setMode] = useState<ShowcaseMode>('recording');
  const [draft, setDraft] = useState('');
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, []);

  function selectMode(next: ShowcaseMode) {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setMode(next);
    if (next === 'draft' && !draft) {
      setDraft(SAMPLE_TRANSCRIPT);
    }
  }

  function handlePauseAndTranscribe() {
    selectMode('loading');
    timerRef.current = window.setTimeout(() => {
      setDraft((prev) =>
        prev.trim() ? `${prev.trim()} ${SAMPLE_TRANSCRIPT}` : SAMPLE_TRANSCRIPT,
      );
      setMode('draft');
      timerRef.current = null;
    }, 1400);
  }

  return (
    <div className="space-y-6">
      <header className="h-auto flex-col items-start gap-1 border-b border-[var(--border)] px-0 pb-5">
        <h1 className="text-xl font-semibold tracking-tight text-[var(--text)]">
          VoiceComposerStrip
        </h1>
        <p className="text-xs text-[var(--muted)]">
          Inline transparent voice-to-text waveform strip that replaces the chat composer textarea during recording and transcription.
        </p>
      </header>

      <div className="flex flex-wrap gap-1.5">
        {(
          [
            { id: 'recording', label: 'Recording' },
            { id: 'loading', label: 'Transcribing' },
            { id: 'permission', label: 'Permission' },
            { id: 'draft', label: 'Draft' },
          ] as const
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => selectMode(item.id)}
            className={`rounded-md border px-2.5 py-1 text-xs transition-colors ${
              mode === item.id
                ? 'border-[var(--accent)] bg-[var(--card)] font-medium text-[var(--text)]'
                : 'border-[var(--border)] bg-[var(--side)] text-[var(--muted)] hover:text-[var(--text)]'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      <div className="rounded-lg border border-[var(--border)] bg-[var(--bg)] p-6">
        <div className="message-composer relative">
          {mode === 'draft' ? (
            <textarea
              aria-label="Message"
              rows={2}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="How can I help you today? (Type / for commands or $ for skills)"
            />
          ) : (
            <VoiceComposerStrip
              state={mode}
              onDiscard={() => {
                setDraft('');
                selectMode('draft');
              }}
              onPauseAndTranscribe={handlePauseAndTranscribe}
            />
          )}

          <div className="composer-toolbar">
            <div>
              <button type="button" aria-label="Attach file">
                <Paperclip size={17} />
              </button>
            </div>
            <div className="composer-actions">
              <button type="button" className="composer-picker-trigger" aria-label="Model selector">
                <span className="composer-picker-status is-running" />
                <span className="composer-picker-label">Antigravity · Gemini 3 Pro</span>
                <ChevronDown size={13} className="composer-picker-chevron" />
              </button>
              {mode === 'draft' && (
                <button
                  type="button"
                  aria-label="Start voice dictation"
                  title="Start voice dictation"
                  onClick={() => selectMode('recording')}
                >
                  <Mic size={17} />
                </button>
              )}
              <button
                type="button"
                className="composer-send"
                aria-label="Send message"
                disabled={mode !== 'draft' || !draft.trim()}
              >
                <ArrowUp size={18} />
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
