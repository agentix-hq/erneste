const DEFAULT_MIN_CHUNK_CHARS = 24;

/**
 * Incremental sentence splitter for LLM-to-TTS pipelining.
 *
 * Splits incoming text on sentence boundaries (`.`, `!`, `?`, `\n`) once the
 * accumulated buffer reaches at least `minChars` characters, avoiding tiny
 * fragments while keeping time-to-first-audio low.
 */
export class SentencePipelineBuffer {
  private readonly minChars: number;
  private buffer = '';
  private consumedLength = 0;

  constructor(minChars = DEFAULT_MIN_CHUNK_CHARS) {
    this.minChars = Math.max(1, minChars);
  }

  /**
   * Append an incremental text delta and return any complete sentences ready for TTS.
   */
  pushDelta(delta: string): string[] {
    if (!delta) return [];
    this.buffer += delta;
    return this.extractSentences();
  }

  /**
   * Feed the monotonically growing full text (e.g., from React state during LLM streaming)
   * and return any newly completed sentences.
   */
  updateFullText(fullText: string): string[] {
    if (fullText.length <= this.consumedLength) return [];
    const delta = fullText.slice(this.consumedLength);
    this.consumedLength = fullText.length;
    return this.pushDelta(delta);
  }

  /**
   * Flush any remaining buffered text when the LLM stream completes.
   */
  flush(): string[] {
    const remaining = this.buffer.trim();
    this.buffer = '';
    return remaining ? [remaining] : [];
  }

  reset() {
    this.buffer = '';
    this.consumedLength = 0;
  }

  private extractSentences(): string[] {
    const sentences: string[] = [];

    while (true) {
      const splitIndex = this.findBoundary(this.buffer);
      if (splitIndex === -1) break;

      const candidate = this.buffer.slice(0, splitIndex).trim();
      this.buffer = this.buffer.slice(splitIndex).replace(/^[ \t]+/, '');
      if (candidate) {
        sentences.push(candidate);
      }
    }

    return sentences;
  }

  private findBoundary(text: string): number {
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (ch === '\n') {
        const segment = text.slice(0, i).trim();
        if (segment.length >= this.minChars) {
          return i + 1;
        }
        continue;
      }

      if (ch === '.' || ch === '!' || ch === '?') {
        // Include any consecutive closing punctuation or quotes (e.g., `."`, `?!`, `...`).
        let end = i + 1;
        while (end < text.length && (text[end] === '.' || text[end] === '!' || text[end] === '?' || text[end] === '"' || text[end] === "'" || text[end] === ')')) {
          end++;
        }
        // Only split if followed by whitespace or end-of-buffer (avoid splitting decimals like 3.14 or URLs).
        const next = text[end];
        if (next === undefined || /\s/.test(next)) {
          const segment = text.slice(0, end).trim();
          if (segment.length >= this.minChars) {
            return end;
          }
        }
        i = end - 1;
      }
    }
    return -1;
  }
}

/**
 * Split a complete text string into sentence chunks suitable for sequential TTS pipelining.
 */
export function splitTextIntoSentences(text: string, minChars = DEFAULT_MIN_CHUNK_CHARS): string[] {
  const splitter = new SentencePipelineBuffer(minChars);
  return [...splitter.pushDelta(text), ...splitter.flush()];
}
