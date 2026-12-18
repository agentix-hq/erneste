import { useState } from 'react';
import { ArrowUp, ChevronDown, Mic, Paperclip } from 'lucide-react';

export function ChatInputBarShowcase() {
  const [text, setText] = useState('');

  return (
    <div className="space-y-6">
      <header className="h-auto flex-col items-start gap-1 border-b border-[var(--border)] px-0 pb-5">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-xl font-semibold tracking-tight text-[var(--text)]">
            ChatInputBar (Composer)
          </h1>
          <span className="rounded border border-[var(--border)] bg-[var(--card)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--muted)]">
            src/components/ChatWorkspace.tsx
          </span>
        </div>
        <p className="text-xs leading-relaxed text-[var(--muted)]">
          Current production session message composer (<code>.message-composer</code>) with
          auto-growing textarea, attachment button, model/harness picker trigger, voice input, and
          send button.
        </p>
      </header>

      <div className="mx-auto max-w-2xl rounded-xl border border-[var(--border)] bg-[var(--bg)] p-6">
        <div className="message-composer relative">
          <textarea
            aria-label="Message"
            rows={1}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="How can I help you today? (Type / for commands or $ for skills)"
          />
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
              <button type="button" aria-label="Voice input">
                <Mic size={17} />
              </button>
              <button
                type="button"
                className="composer-send"
                aria-label="Send message"
                disabled={!text.trim()}
              >
                <ArrowUp size={16} />
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
