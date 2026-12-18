import type { ScheduleKind } from '@erneste/shared';

const MAX_CRON_SEARCH_DAYS = 366 * 8;
const MAX_MISSED_OCCURRENCES = 10_000;

const WEEKDAY_MAP: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

interface ParsedCron {
  minutes: Set<number>;
  hours: Set<number>;
  doms: Set<number>;
  months: Set<number>;
  dows: Set<number>;
  domWildcard: boolean;
  dowWildcard: boolean;
}

const formatterCache = new Map<string, Intl.DateTimeFormat>();

function getTzFormatter(timezone: string): Intl.DateTimeFormat {
  let fmt = formatterCache.get(timezone);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      weekday: 'short',
      hourCycle: 'h23',
    });
    formatterCache.set(timezone, fmt);
  }
  return fmt;
}

function getZonedParts(date: Date, timezone: string) {
  const parts = getTzFormatter(timezone).formatToParts(date);
  let month = 0;
  let day = 0;
  let hour = 0;
  let minute = 0;
  let dow = 0;

  for (const part of parts) {
    if (part.type === 'month') month = Number(part.value);
    else if (part.type === 'day') day = Number(part.value);
    else if (part.type === 'hour') hour = Number(part.value) % 24;
    else if (part.type === 'minute') minute = Number(part.value);
    else if (part.type === 'weekday') dow = WEEKDAY_MAP[part.value] ?? 0;
  }

  return { month, day, hour, minute, dow };
}

function parseCronField(
  field: string,
  min: number,
  max: number,
  isDow = false,
): { values: Set<number>; isWildcard: boolean } | { error: string } {
  const trimmed = field.trim();
  if (!trimmed) return { error: 'Empty cron field' };

  const values = new Set<number>();
  const isWildcard = trimmed === '*';

  const normalize = (v: number) => (isDow && v === 7 ? 0 : v);

  for (const part of trimmed.split(',')) {
    const [rangePart, stepPart, extra] = part.split('/');
    if (extra !== undefined) {
      return { error: `Invalid cron syntax: "${part}"` };
    }

    let step = 1;
    if (stepPart !== undefined) {
      if (!/^\d+$/.test(stepPart)) {
        return { error: `Invalid cron step: "${stepPart}"` };
      }
      step = Number(stepPart);
      if (step < 1) {
        return { error: `Cron step must be >= 1: "${part}"` };
      }
    }

    let start: number;
    let end: number;

    if (rangePart === '*') {
      start = min;
      end = max;
    } else if (rangePart.includes('-')) {
      const [sStr, eStr, extraDash] = rangePart.split('-');
      if (extraDash !== undefined || !/^\d+$/.test(sStr) || !/^\d+$/.test(eStr)) {
        return { error: `Invalid cron range: "${rangePart}"` };
      }
      start = Number(sStr);
      end = Number(eStr);
      const maxAllowed = isDow ? 7 : max;
      if (start < min || end > maxAllowed || start > end) {
        return { error: `Cron range out of bounds (${min}-${maxAllowed}): "${rangePart}"` };
      }
    } else {
      if (!/^\d+$/.test(rangePart)) {
        return { error: `Invalid cron value: "${rangePart}"` };
      }
      start = Number(rangePart);
      end = stepPart !== undefined ? max : start;
      const maxAllowed = isDow ? 7 : max;
      if (start < min || start > maxAllowed) {
        return { error: `Cron value out of bounds (${min}-${maxAllowed}): "${rangePart}"` };
      }
    }

    for (let v = start; v <= end; v += step) {
      values.add(normalize(v));
    }
  }

  if (values.size === 0) {
    return { error: `Cron field matched no values: "${field}"` };
  }

  return { values, isWildcard };
}

function parseCronExpr(expr: string): ParsedCron | { error: string } {
  const fields = expr.trim().split(/\s+/);
  if (fields.length !== 5) {
    return { error: `Cron expression must have 5 fields, got ${fields.length}` };
  }

  const minRes = parseCronField(fields[0], 0, 59);
  if ('error' in minRes) return minRes;

  const hourRes = parseCronField(fields[1], 0, 23);
  if ('error' in hourRes) return hourRes;

  const domRes = parseCronField(fields[2], 1, 31);
  if ('error' in domRes) return domRes;

  const monthRes = parseCronField(fields[3], 1, 12);
  if ('error' in monthRes) return monthRes;

  const dowRes = parseCronField(fields[4], 0, 6, true);
  if ('error' in dowRes) return dowRes;

  return {
    minutes: minRes.values,
    hours: hourRes.values,
    doms: domRes.values,
    months: monthRes.values,
    dows: dowRes.values,
    domWildcard: domRes.isWildcard,
    dowWildcard: dowRes.isWildcard,
  };
}

function matchesCron(parsed: ParsedCron, parts: { month: number; day: number; hour: number; minute: number; dow: number }): boolean {
  if (!parsed.months.has(parts.month)) return false;
  if (!parsed.hours.has(parts.hour)) return false;
  if (!parsed.minutes.has(parts.minute)) return false;

  const domMatch = parsed.doms.has(parts.day);
  const dowMatch = parsed.dows.has(parts.dow);

  if (!parsed.domWildcard && !parsed.dowWildcard) {
    return domMatch || dowMatch;
  }
  return domMatch && dowMatch;
}

export function isValidTimezone(tz: string): boolean {
  if (!tz || typeof tz !== 'string') return false;
  try {
    new Intl.DateTimeFormat(undefined, { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export function validateSchedule(
  kind: ScheduleKind,
  expr: string,
  timezone: string,
): { valid: boolean; error?: string } {
  if (!isValidTimezone(timezone)) {
    return { valid: false, error: `Invalid IANA timezone: "${timezone}"` };
  }

  if (!expr || typeof expr !== 'string' || !expr.trim()) {
    return { valid: false, error: 'Schedule expression is required' };
  }

  if (kind === 'once') {
    const ts = Date.parse(expr);
    if (Number.isNaN(ts)) {
      return { valid: false, error: `Invalid ISO timestamp for once schedule: "${expr}"` };
    }
    return { valid: true };
  }

  if (kind === 'interval') {
    if (!/^\d+$/.test(expr.trim())) {
      return { valid: false, error: `Interval expression must be an integer in milliseconds: "${expr}"` };
    }
    const ms = Number(expr.trim());
    if (!Number.isSafeInteger(ms) || ms < 1000) {
      return { valid: false, error: 'Interval must be at least 1000ms' };
    }
    return { valid: true };
  }

  if (kind === 'cron') {
    const parsed = parseCronExpr(expr);
    if ('error' in parsed) {
      return { valid: false, error: parsed.error };
    }
    return { valid: true };
  }

  return { valid: false, error: `Unsupported schedule kind: "${String(kind)}"` };
}

export function computeNextRunAt(
  kind: ScheduleKind,
  expr: string,
  timezone: string,
  afterDate: Date,
): Date | null {
  const check = validateSchedule(kind, expr, timezone);
  if (!check.valid) {
    throw new Error(check.error ?? 'Invalid schedule');
  }

  if (kind === 'once') {
    const target = new Date(expr);
    return target.getTime() > afterDate.getTime() ? target : null;
  }

  if (kind === 'interval') {
    const ms = Number(expr.trim());
    return new Date(afterDate.getTime() + ms);
  }

  const parsed = parseCronExpr(expr);
  if ('error' in parsed) {
    throw new Error(parsed.error);
  }

  // Start at the next whole minute strictly after afterDate.
  // Skip ahead by larger increments when month/day/hour don't match so multi-year
  // schedules (e.g., Feb 29 leap-day crons) resolve in milliseconds.
  // Subtract 60m from day jumps so a 23-hour DST spring-forward day never overshoots 00:00.
  const skipDay = (parts: { hour: number; minute: number }) => {
    const minsLeftInDay = (23 - parts.hour) * 60 + (60 - parts.minute);
    return Math.max(60, minsLeftInDay - 60) * 60_000;
  };
  let cursorMs = Math.floor(afterDate.getTime() / 60_000) * 60_000 + 60_000;
  const endMs = cursorMs + MAX_CRON_SEARCH_DAYS * 24 * 60 * 60_000;
  while (cursorMs < endMs) {
    const candidate = new Date(cursorMs);
    const parts = getZonedParts(candidate, timezone);
    if (!parsed.months.has(parts.month)) {
      cursorMs += skipDay(parts);
      continue;
    }
    const domMatch = parsed.doms.has(parts.day);
    const dowMatch = parsed.dows.has(parts.dow);
    const dayMatches =
      parsed.domWildcard && parsed.dowWildcard
        ? true
        : parsed.domWildcard
          ? dowMatch
          : parsed.dowWildcard
            ? domMatch
            : domMatch || dowMatch;
    if (!dayMatches) {
      cursorMs += skipDay(parts);
      continue;
    }
    if (!parsed.hours.has(parts.hour)) {
      const minsLeftInHour = 60 - parts.minute;
      cursorMs += Math.max(1, minsLeftInHour) * 60_000;
      continue;
    }
    if (parsed.minutes.has(parts.minute)) {
      return candidate;
    }
    cursorMs += 60_000;
  }

  return null;
}

export function computeMissedOccurrences(
  kind: ScheduleKind,
  expr: string,
  timezone: string,
  scheduledAt: Date,
  now: Date,
): { missedCount: number; nextFutureRunAt: Date | null } {
  if (scheduledAt.getTime() > now.getTime()) {
    return { missedCount: 0, nextFutureRunAt: scheduledAt };
  }

  if (kind === 'once') {
    return { missedCount: 1, nextFutureRunAt: null };
  }

  if (kind === 'interval') {
    const ms = Number(expr.trim());
    const elapsed = now.getTime() - scheduledAt.getTime();
    const totalMissed = Math.floor(elapsed / ms) + 1;
    const missedCount = Math.min(MAX_MISSED_OCCURRENCES, totalMissed);
    const nextFutureRunAt = new Date(scheduledAt.getTime() + totalMissed * ms);
    return { missedCount, nextFutureRunAt };
  }

  // cron
  let missedCount = 1; // scheduledAt itself is <= now
  let cursor: Date | null = computeNextRunAt(kind, expr, timezone, scheduledAt);
  while (cursor && cursor.getTime() <= now.getTime() && missedCount < MAX_MISSED_OCCURRENCES) {
    missedCount++;
    cursor = computeNextRunAt(kind, expr, timezone, cursor);
  }

  if (missedCount >= MAX_MISSED_OCCURRENCES) {
    return {
      missedCount: MAX_MISSED_OCCURRENCES,
      nextFutureRunAt: computeNextRunAt(kind, expr, timezone, now),
    };
  }

  return {
    missedCount,
    nextFutureRunAt: cursor,
  };
}
