import { describe, expect, test } from 'bun:test';
import {
  DEFAULT_SLASH_COMMANDS,
  applyPickerSelection,
  detectTrigger,
  extractInvokedSkillSlugs,
  filterUnifiedItems,
} from '../src/lib/command-picker';
import type { Skill } from '../src/lib/api';

const sampleSkills: Skill[] = [
  {
    id: 'skill-1',
    sourceId: 'src-1',
    slug: 'full-stop',
    name: 'Full Stop',
    description: 'Run verification, PR, and green CI before stopping',
    content: '# Full Stop',
    sourcePath: 'skills/full-stop/SKILL.md',
    minContextTier: 'standard',
    pinnedCommit: 'abc1234',
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  },
  {
    id: 'skill-2',
    sourceId: 'src-1',
    slug: 'code-review',
    name: 'Code Review',
    description: 'Review changes against standards and spec',
    content: '# Code Review',
    sourcePath: 'skills/code-review/SKILL.md',
    minContextTier: 'compact',
    pinnedCommit: 'abc1234',
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  },
];

describe('detectTrigger', () => {
  test('detects / at start of input', () => {
    expect(detectTrigger('/', 1)).toEqual({
      trigger: '/',
      query: '',
      startIndex: 0,
      endIndex: 1,
    });
    expect(detectTrigger('/comp', 5)).toEqual({
      trigger: '/',
      query: 'comp',
      startIndex: 0,
      endIndex: 5,
    });
  });

  test('detects $ mid-sentence immediately after whitespace', () => {
    const text = 'Please run $full';
    expect(detectTrigger(text, text.length)).toEqual({
      trigger: '$',
      query: 'full',
      startIndex: 11,
      endIndex: 16,
    });
  });

  test('ignores / and $ when not preceded by whitespace', () => {
    expect(detectTrigger('foo/bar', 7)).toBeNull();
    expect(detectTrigger('price$5', 7)).toBeNull();
    expect(detectTrigger('https://example.com', 19)).toBeNull();
  });

  test('returns null once whitespace follows the token', () => {
    expect(detectTrigger('/compact ', 9)).toBeNull();
    expect(detectTrigger('$full-stop next', 15)).toBeNull();
  });

  test('switches to skill trigger for /skill and /skill:<query>', () => {
    expect(detectTrigger('/skill', 6)).toEqual({
      trigger: '$',
      query: '',
      skillPrefix: '/skill:',
      startIndex: 0,
      endIndex: 6,
    });
    expect(detectTrigger('/skill:', 7)).toEqual({
      trigger: '$',
      query: '',
      skillPrefix: '/skill:',
      startIndex: 0,
      endIndex: 7,
    });
    const text = 'Please run /skill:full';
    expect(detectTrigger(text, text.length)).toEqual({
      trigger: '$',
      query: 'full',
      skillPrefix: '/skill:',
      startIndex: 11,
      endIndex: 22,
    });
    expect(detectTrigger('/SKILL:Code', 11)).toEqual({
      trigger: '$',
      query: 'Code',
      skillPrefix: '/skill:',
      startIndex: 0,
      endIndex: 11,
    });
  });

  test('keeps /skills as slash command and ignores non-whitespace-prefixed /skill:', () => {
    expect(detectTrigger('/skills', 7)).toEqual({
      trigger: '/',
      query: 'skills',
      startIndex: 0,
      endIndex: 7,
    });
    expect(detectTrigger('foo/skill:bar', 13)).toBeNull();
  });
});

describe('filterUnifiedItems', () => {
  test('returns only / commands for / trigger with case-insensitive filtering', () => {
    const all = filterUnifiedItems('/', '', DEFAULT_SLASH_COMMANDS, sampleSkills);
    expect(all.length).toBe(3);
    expect(all.map((i) => i.label)).toEqual(['/compact', '/document', '/skill']);
    expect(all.every((i) => i.kind === 'command')).toBe(true);

    const matched = filterUnifiedItems('/', 'COMP', DEFAULT_SLASH_COMMANDS, sampleSkills);
    expect(matched.length).toBe(1);
    expect(matched[0].id).toBe('compact');

    const docMatched = filterUnifiedItems('/', 'doc', DEFAULT_SLASH_COMMANDS, sampleSkills);
    expect(docMatched.length).toBe(1);
    expect(docMatched[0].id).toBe('document');

    const skillMatched = filterUnifiedItems('/', 'sk', DEFAULT_SLASH_COMMANDS, sampleSkills);
    expect(skillMatched.length).toBe(1);
    expect(skillMatched[0].id).toBe('skill');
    expect(skillMatched[0].insertion).toBe('/skill:');

    const unmatched = filterUnifiedItems('/', 'nonexistent', DEFAULT_SLASH_COMMANDS, sampleSkills);
    expect(unmatched).toEqual([]);
  });

  test('returns only assigned $ skills for $ trigger with case-insensitive filtering', () => {
    const all = filterUnifiedItems('$', '', DEFAULT_SLASH_COMMANDS, sampleSkills);
    expect(all.length).toBe(2);
    expect(all.every((item) => item.kind === 'skill')).toBe(true);

    const matched = filterUnifiedItems('$', 'FULL', DEFAULT_SLASH_COMMANDS, sampleSkills);
    expect(matched.length).toBe(1);
    expect(matched[0].label).toBe('$full-stop');

    const byDesc = filterUnifiedItems('$', 'standards', DEFAULT_SLASH_COMMANDS, sampleSkills);
    expect(byDesc.length).toBe(1);
    expect(byDesc[0].label).toBe('$code-review');

    const slashSkill = filterUnifiedItems('$', 'full', DEFAULT_SLASH_COMMANDS, sampleSkills, '/skill:');
    expect(slashSkill.length).toBe(1);
    expect(slashSkill[0].label).toBe('/skill:full-stop');
    expect(slashSkill[0].insertion).toBe('/skill:full-stop');
  });
});

describe('applyPickerSelection', () => {
  test('replaces active token cleanly and appends a trailing space when needed', () => {
    const trigger = detectTrigger('Run $fu', 7);
    expect(trigger).not.toBeNull();
    const result = applyPickerSelection('Run $fu', trigger!, '$full-stop');
    expect(result).toEqual({
      nextText: 'Run $full-stop ',
      nextCursor: 15,
    });
  });

  test('does not double-space when text after cursor already starts with whitespace', () => {
    const text = 'Run $fu on this PR';
    const trigger = detectTrigger(text, 7);
    expect(trigger).not.toBeNull();
    const result = applyPickerSelection(text, trigger!, '$full-stop');
    expect(result).toEqual({
      nextText: 'Run $full-stop on this PR',
      nextCursor: 14,
    });
  });

  test('does not append a trailing space when selecting /skill: so the skill picker stays open', () => {
    const trigger = detectTrigger('Run /sk', 7);
    expect(trigger).not.toBeNull();
    const result = applyPickerSelection('Run /sk', trigger!, '/skill:');
    expect(result).toEqual({
      nextText: 'Run /skill:',
      nextCursor: 11,
    });
    expect(detectTrigger(result.nextText, result.nextCursor)).toEqual({
      trigger: '$',
      query: '',
      skillPrefix: '/skill:',
      startIndex: 4,
      endIndex: 11,
    });
  });
});

describe('extractInvokedSkillSlugs', () => {
  test('extracts unique $slug tokens and ignores non-whitespace-prefixed $', () => {
    const slugs = extractInvokedSkillSlugs(
      'Use $full-stop and $code-review, ignore price$5, and repeat $full-stop.',
    );
    expect(slugs).toEqual(['full-stop', 'code-review']);
  });

  test('extracts $slug at start of string', () => {
    expect(extractInvokedSkillSlugs('$full-stop please')).toEqual(['full-stop']);
  });

  test('extracts /skill:slug tokens alongside $slug with deduplication', () => {
    const slugs = extractInvokedSkillSlugs(
      '/skill:full-stop then $code-review and /SKILL:Full-Stop; ignore foo/skill:nope.',
    );
    expect(slugs).toEqual(['full-stop', 'code-review']);
  });
});
