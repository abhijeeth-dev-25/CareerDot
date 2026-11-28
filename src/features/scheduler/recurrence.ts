import type { ScheduledTaskKind } from '@/src/shared/storage';

const DAY_SHORT_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

export const TASK_KIND_LABELS: Record<ScheduledTaskKind, string> = {
  profile_review: 'Profile Review',
  job_search: 'Job Search',
  follow_up: 'Application Follow-up',
  custom: 'Custom Reminder',
};

export interface ParsedTimeOfDay {
  hour: number;
  minute: number;
}

/**
 * Parses a strict 24-hour "HH:mm" string. Returns null if invalid.
 */
export function parseTimeOfDay(timeOfDay: string): ParsedTimeOfDay | null {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(timeOfDay);
  if (!match) {
    return null;
  }
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (!Number.isInteger(hour) || !Number.isInteger(minute)) {
    return null;
  }
  return { hour, minute };
}

/**
 * Validates that weekdays is a non-empty array of unique integers 0..6.
 */
export function isValidWeekdays(weekdays: readonly number[]): boolean {
  if (weekdays.length === 0 || weekdays.length > 7) {
    return false;
  }
  const seen = new Set<number>();
  for (const day of weekdays) {
    if (!Number.isInteger(day) || day < 0 || day > 6 || seen.has(day)) {
      return false;
    }
    seen.add(day);
  }
  return true;
}

/**
 * Builds a local Date for (year, month, day, hour, minute) and handles DST spring-forward gaps:
 * if JS shifts the wall-clock hour/minute forward due to a DST gap, the shifted valid local time
 * is preserved rather than wrapping back.
 */
function buildLocalCandidate(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
): Date {
  return new Date(year, month, day, hour, minute, 0, 0);
}

/**
 * Computes the next eligible local occurrence strictly after `after`.
 * Handles month/year boundaries, leap years, DST transitions, and weekday masks.
 */
export function computeNextOccurrence(
  schedule: {
    weekdays: readonly number[];
    timeOfDay: string;
    recurrenceMode?: 'weekly' | 'once' | undefined;
    runAt?: string | undefined;
    lastHandledOccurrenceAt?: string | undefined;
  },
  after: Date,
): Date | null {
  if (schedule.recurrenceMode === 'once') {
    if (!schedule.runAt) {
      return null;
    }
    const target = new Date(schedule.runAt);
    if (Number.isNaN(target.getTime())) {
      return null;
    }
    if (
      schedule.lastHandledOccurrenceAt &&
      new Date(schedule.lastHandledOccurrenceAt).getTime() >= target.getTime()
    ) {
      return null;
    }
    return target.getTime() > after.getTime() ? target : null;
  }

  const parsed = parseTimeOfDay(schedule.timeOfDay);
  if (!parsed || !isValidWeekdays(schedule.weekdays)) {
    return null;
  }

  const allowedDays = new Set(schedule.weekdays);
  const baseYear = after.getFullYear();
  const baseMonth = after.getMonth();
  const baseDate = after.getDate();

  // Search up to 14 local calendar days ahead (covers any 1..7 weekday mask)
  for (let offset = 0; offset <= 14; offset += 1) {
    const dayRef = new Date(baseYear, baseMonth, baseDate + offset, 12, 0, 0, 0);
    if (!allowedDays.has(dayRef.getDay())) {
      continue;
    }

    const candidate = buildLocalCandidate(
      dayRef.getFullYear(),
      dayRef.getMonth(),
      dayRef.getDate(),
      parsed.hour,
      parsed.minute,
    );

    if (candidate.getTime() > after.getTime()) {
      return candidate;
    }
  }

  return null;
}

/**
 * Finds the most recent eligible local occurrence at or before `now`
 * (checking today and the previous 7 days) for missed-run recovery.
 */
export function computeLatestDueOccurrence(
  schedule: {
    weekdays: readonly number[];
    timeOfDay: string;
    recurrenceMode?: 'weekly' | 'once' | undefined;
    runAt?: string | undefined;
  },
  now: Date,
): Date | null {
  if (schedule.recurrenceMode === 'once') {
    if (!schedule.runAt) {
      return null;
    }
    const target = new Date(schedule.runAt);
    if (Number.isNaN(target.getTime())) {
      return null;
    }
    return target.getTime() <= now.getTime() ? target : null;
  }

  const parsed = parseTimeOfDay(schedule.timeOfDay);
  if (!parsed || !isValidWeekdays(schedule.weekdays)) {
    return null;
  }

  const allowedDays = new Set(schedule.weekdays);
  const baseYear = now.getFullYear();
  const baseMonth = now.getMonth();
  const baseDate = now.getDate();

  for (let offset = 0; offset <= 7; offset += 1) {
    const dayRef = new Date(baseYear, baseMonth, baseDate - offset, 12, 0, 0, 0);
    if (!allowedDays.has(dayRef.getDay())) {
      continue;
    }

    const candidate = buildLocalCandidate(
      dayRef.getFullYear(),
      dayRef.getMonth(),
      dayRef.getDate(),
      parsed.hour,
      parsed.minute,
    );

    if (candidate.getTime() <= now.getTime()) {
      return candidate;
    }
  }

  return null;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/**
 * Deterministic occurrence-based execution key using local calendar date + HH:mm.
 * Format: `${taskId}:${YYYY-MM-DD}:${HH:mm}`
 */
export function formatOccurrenceKey(taskId: string, occurrence: Date): string {
  const year = String(occurrence.getFullYear());
  const month = pad2(occurrence.getMonth() + 1);
  const day = pad2(occurrence.getDate());
  const hour = pad2(occurrence.getHours());
  const minute = pad2(occurrence.getMinutes());
  return `${taskId}:${year}-${month}-${day}:${hour}:${minute}`;
}

/**
 * Human-readable repeat summary for a weekday list.
 */
export function formatRepeatSummary(weekdays: readonly number[]): string {
  const sorted = [...new Set(weekdays)].sort((a, b) => a - b);
  if (sorted.length === 7) {
    return 'Every day';
  }
  if (
    sorted.length === 5 &&
    sorted[0] === 1 &&
    sorted[1] === 2 &&
    sorted[2] === 3 &&
    sorted[3] === 4 &&
    sorted[4] === 5
  ) {
    return 'Weekdays';
  }
  if (sorted.length === 2 && sorted[0] === 0 && sorted[1] === 6) {
    return 'Weekends';
  }
  return sorted
    .map((d) => DAY_SHORT_NAMES[d] ?? '')
    .filter(Boolean)
    .join(', ');
}

/**
 * Formats a Date into a concise local date/time string for UI previews.
 */
export function formatLocalDateTime(date: Date): string {
  return date.toLocaleString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}
