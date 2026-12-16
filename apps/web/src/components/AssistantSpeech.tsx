import { useRef } from 'react';
import { Volume2, VolumeX } from 'lucide-react';
import { speechSupported, useSpeech } from '../lib/voice';
import { MarkdownRenderer } from './MarkdownRenderer';

export function useAssistantSpeech(text: string, complete: boolean) {
  const contentRef = useRef<HTMLDivElement>(null);
  const speech = useSpeech();

  function read() {
    const readable = contentRef.current?.cloneNode(true) as HTMLDivElement | undefined;
    if (!readable) return;
    readable.querySelectorAll('[data-code-block], button, input').forEach((node) => node.remove());
    readable.querySelectorAll('p, li, h1, h2, h3, h4, h5, h6, br, td, th').forEach((node) => node.after(' '));
    speech.speak((readable.textContent ?? '').replace(/\s+/g, ' ').trim());
  }

  const canSpeak = speechSupported && ((complete && Boolean(text.trim())) || speech.active);

  return {
    contentRef,
    canSpeak,
    active: speech.active,
    error: speech.error,
    toggle: speech.active ? speech.stop : read,
  };
}

export function AssistantSpeech({ text, complete }: { text: string; complete: boolean }) {
  const { contentRef, canSpeak, active, error, toggle } = useAssistantSpeech(text, complete);
  return (
    <>
      <div ref={contentRef}><MarkdownRenderer text={text} /></div>
      {canSpeak && (
        <button
          type="button"
          aria-label={active ? 'Stop reading' : 'Read aloud'}
          title={active ? 'Stop reading' : 'Read aloud'}
          className="mt-1 inline-flex items-center justify-center rounded p-1 text-[var(--muted)] hover:text-[var(--text)]"
          onClick={toggle}
        >
          {active ? <VolumeX size={15} /> : <Volume2 size={15} />}
        </button>
      )}
      {error && <p role="status">{error}</p>}
    </>
  );
}
