import { useRef } from 'react';
import { speechSupported, useSpeech } from '../lib/voice';
import { MarkdownRenderer } from './MarkdownRenderer';

export function AssistantSpeech({ text, complete }: { text: string; complete: boolean }) {
  const content = useRef<HTMLDivElement>(null);
  const speech = useSpeech();
  function read() {
    const readable = content.current?.cloneNode(true) as HTMLDivElement | undefined;
    if (!readable) return;
    readable.querySelectorAll('[data-code-block], button, input').forEach((node) => node.remove());
    readable.querySelectorAll('p, li, h1, h2, h3, h4, h5, h6, br, td, th').forEach((node) => node.after(' '));
    speech.speak((readable.textContent ?? '').replace(/\s+/g, ' ').trim());
  }
  return (
    <>
      <div ref={content}><MarkdownRenderer text={text} /></div>
      {speechSupported && ((complete && text.trim()) || speech.active) && (
        <button type="button" className="text-sm text-[var(--muted)] hover:text-[var(--text)]"
          onClick={speech.active ? speech.stop : read}>{speech.active ? 'Stop reading' : 'Read aloud'}</button>
      )}
      {speech.error && <p role="status">{speech.error}</p>}
    </>
  );
}
