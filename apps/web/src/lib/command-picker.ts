import type { Skill } from './api';

export interface TriggerMatch {
  trigger: '/' | '$';
  query: string;
  skillPrefix?: '/skill:';
  startIndex: number;
  endIndex: number;
}

export interface SlashCommandItem {
  id: string;
  command: string;
  label: string;
  description: string;
}

export type UnifiedPickerItem =
  | {
      kind: 'command';
      id: string;
      label: string;
      description: string;
      insertion: string;
      command: SlashCommandItem;
    }
  | {
      kind: 'skill';
      id: string;
      label: string;
      description: string;
      insertion: string;
      skill: Skill;
    };

export const DEFAULT_SLASH_COMMANDS: SlashCommandItem[] = [
  {
    id: 'compact',
    command: '/compact',
    label: '/compact',
    description: 'Compact working context without deleting transcript',
  },
  {
    id: 'document',
    command: '/document',
    label: '/document',
    description: 'Create or update a Markdown document in the workspace',
  },
  {
    id: 'skill',
    command: '/skill:',
    label: '/skill',
    description: 'Enable an assigned skill (/skill:SKILL_NAME)',
  },
];

/**
 * Detects an active `/` or `$` trigger immediately before `cursorPos`.
 * The trigger must be at index 0 or immediately preceded by whitespace,
 * and there must be no whitespace between the trigger and `cursorPos`.
 */
export function detectTrigger(
  text: string,
  cursorPos: number,
): TriggerMatch | null {
  const clampedCursor = Math.max(0, Math.min(cursorPos, text.length));
  const beforeCursor = text.slice(0, clampedCursor);

  let tokenStart = clampedCursor;
  while (tokenStart > 0 && !/\s/.test(beforeCursor[tokenStart - 1])) {
    tokenStart -= 1;
  }

  const token = beforeCursor.slice(tokenStart);
  if (!token) return null;

  const firstChar = token[0];
  if (firstChar !== '/' && firstChar !== '$') {
    return null;
  }

  if (firstChar === '/') {
    const skillMatch = /^\/skill(?::(.*))?$/i.exec(token);
    if (skillMatch) {
      return {
        trigger: '$',
        query: skillMatch[1] ?? '',
        skillPrefix: '/skill:',
        startIndex: tokenStart,
        endIndex: clampedCursor,
      };
    }
  }

  return {
    trigger: firstChar,
    query: token.slice(1),
    startIndex: tokenStart,
    endIndex: clampedCursor,
  };
}

/**
 * Filters slash commands (for `/`) or assigned skills (for `$` or `/skill:`) by case-insensitive query.
 */
export function filterUnifiedItems(
  trigger: '/' | '$',
  query: string,
  commands: SlashCommandItem[] = DEFAULT_SLASH_COMMANDS,
  skills: Skill[] = [],
  skillPrefix: '$' | '/skill:' = '$',
): UnifiedPickerItem[] {
  const q = query.trim().toLowerCase();

  if (trigger === '/') {
    const sourceCommands = commands.length > 0 ? commands : DEFAULT_SLASH_COMMANDS;
    return sourceCommands
      .filter((cmd) => {
        if (!q) return true;
        const normalizedCmd = cmd.command.replace(/^\//, '').toLowerCase();
        return (
          normalizedCmd.includes(q) ||
          cmd.label.toLowerCase().includes(q) ||
          cmd.description.toLowerCase().includes(q)
        );
      })
      .map((cmd) => ({
        kind: 'command',
        id: cmd.id,
        label: cmd.label,
        description: cmd.description,
        insertion: cmd.command,
        command: cmd,
      }));
  }

  return skills
    .filter((skill) => {
      if (!q) return true;
      return (
        skill.slug.toLowerCase().includes(q) ||
        skill.name.toLowerCase().includes(q) ||
        skill.description.toLowerCase().includes(q)
      );
    })
    .map((skill) => ({
      kind: 'skill',
      id: skill.id,
      label: `${skillPrefix}${skill.slug}`,
      description: skill.description || skill.name,
      insertion: `${skillPrefix}${skill.slug}`,
      skill,
    }));
}

/**
 * Extracts unique `$slug` and `/skill:slug` tokens invoked in a prompt string.
 * Only matches tokens at the start of the string or preceded by whitespace.
 */
export function extractInvokedSkillSlugs(text: string): string[] {
  const slugs: string[] = [];
  const seen = new Set<string>();
  const regex = /(?:^|\s)(?:\$|\/skill:)([a-zA-Z0-9][a-zA-Z0-9_-]*)/gi;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    const slug = match[1].toLowerCase();
    if (!seen.has(slug)) {
      seen.add(slug);
      slugs.push(slug);
    }
  }
  return slugs;
}

/**
 * Replaces the active trigger token with `insertion` (plus a trailing space if needed)
 * and returns the updated text and cursor position.
 */
export function applyPickerSelection(
  text: string,
  triggerMatch: Pick<TriggerMatch, 'startIndex' | 'endIndex'>,
  insertion: string,
): { nextText: string; nextCursor: number } {
  const before = text.slice(0, triggerMatch.startIndex);
  const after = text.slice(triggerMatch.endIndex);
  const needsSpace = !insertion.endsWith(':') && (after.length === 0 || !/^\s/.test(after));
  const inserted = needsSpace ? `${insertion} ` : insertion;
  const nextText = `${before}${inserted}${after}`;
  const nextCursor = before.length + inserted.length;
  return { nextText, nextCursor };
}
