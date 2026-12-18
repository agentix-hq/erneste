import { describe, expect, test } from 'bun:test';
import { SentencePipelineBuffer, splitTextIntoSentences } from './sentence-splitter';

describe('SentencePipelineBuffer', () => {
  test('splits streaming LLM tokens on sentence boundaries with minimum chunk size', () => {
    const splitter = new SentencePipelineBuffer(20);
    expect(splitter.updateFullText('Hi.')).toEqual([]);
    expect(splitter.updateFullText('Hi. This is a longer sentence.')).toEqual([
      'Hi. This is a longer sentence.',
    ]);
    expect(splitter.updateFullText('Hi. This is a longer sentence. Here is sentence two! ')).toEqual([
      'Here is sentence two!',
    ]);
    expect(splitter.updateFullText('Hi. This is a longer sentence. Here is sentence two! Trailing part')).toEqual([]);
    expect(splitter.flush()).toEqual(['Trailing part']);
  });

  test('does not split decimal numbers like 3.14', () => {
    const sentences = splitTextIntoSentences(
      'The value of pi is approximately 3.14159 in mathematics. Next sentence follows here.',
      20,
    );
    expect(sentences).toEqual([
      'The value of pi is approximately 3.14159 in mathematics.',
      'Next sentence follows here.',
    ]);
  });

  test('splits on newline boundaries once minimum chunk size is met', () => {
    const sentences = splitTextIntoSentences(
      'First line of the response is long enough\nSecond line of the response too',
      20,
    );
    expect(sentences).toEqual([
      'First line of the response is long enough',
      'Second line of the response too',
    ]);
  });
});
