import { describe, expect, it } from 'vitest';
import {
  computeLatestDueOccurrence,
  computeNextOccurrence,
  formatOccurrenceKey,
  formatRepeatSummary,
  isValidWeekdays,
  parseTimeOfDay,
} from '@/src/features/scheduler/recurrence';

describe('scheduler recurrence calculator', () => {
  it('parses valid 24-hour times and rejects invalid ones', () => {
    expect(parseTimeOfDay('00:00')).toEqual({ hour: 0, minute: 0 });
    expect(parseTimeOfDay('12:00')).toEqual({ hour: 12, minute: 0 });
    expect(parseTimeOfDay('23:59')).toEqual({ hour: 23, minute: 59 });

    expect(parseTimeOfDay('24:00')).toBeNull();
    expect(parseTimeOfDay('9:30')).toBeNull();
    expect(parseTimeOfDay('12:60')).toBeNull();
    expect(parseTimeOfDay('invalid')).toBeNull();
  });

  it('validates weekday arrays (non-empty, unique, 0..6)', () => {
    expect(isValidWeekdays([0, 6])).toBe(true);
    expect(isValidWeekdays([1, 2, 3, 4, 5])).toBe(true);

    expect(isValidWeekdays([])).toBe(false);
    expect(isValidWeekdays([1, 1])).toBe(false);
    expect(isValidWeekdays([-1])).toBe(false);
    expect(isValidWeekdays([7])).toBe(false);
  });

  it('schedules future time today vs already-passed time today', () => {
    // Saturday 2026-11-28 08:00 local
    const morning = new Date(2026, 10, 28, 8, 0, 0, 0);
    const sameDay = computeNextOccurrence({ weekdays: [6, 0], timeOfDay: '09:30' }, morning);
    expect(sameDay).toEqual(new Date(2026, 10, 28, 9, 30, 0, 0));

    // Already passed today -> advances to Sunday 2026-11-29
    const lateMorning = new Date(2026, 10, 28, 10, 0, 0, 0);
    const nextDay = computeNextOccurrence({ weekdays: [6, 0], timeOfDay: '09:30' }, lateMorning);
    expect(nextDay).toEqual(new Date(2026, 10, 29, 9, 30, 0, 0));
  });

  it('handles midnight (00:00), noon (12:00), weekday-only, and weekend-only schedules', () => {
    // Friday 2026-11-27 13:00
    const fridayAfternoon = new Date(2026, 10, 27, 13, 0, 0, 0);

    // Weekday-only noon -> skips Sat/Sun, lands on Monday 2026-11-30 12:00
    const nextWeekdayNoon = computeNextOccurrence(
      { weekdays: [1, 2, 3, 4, 5], timeOfDay: '12:00' },
      fridayAfternoon,
    );
    expect(nextWeekdayNoon).toEqual(new Date(2026, 10, 30, 12, 0, 0, 0));

    // Weekend-only midnight -> lands on Saturday 2026-11-28 00:00
    const nextWeekendMidnight = computeNextOccurrence(
      { weekdays: [0, 6], timeOfDay: '00:00' },
      fridayAfternoon,
    );
    expect(nextWeekendMidnight).toEqual(new Date(2026, 10, 28, 0, 0, 0, 0));
  });

  it('handles month boundaries, year boundaries, and leap years', () => {
    // 2026-12-31 23:00 -> next daily 09:00 is 2027-01-01 09:00
    const nye = new Date(2026, 11, 31, 23, 0, 0, 0);
    const newYear = computeNextOccurrence(
      { weekdays: [0, 1, 2, 3, 4, 5, 6], timeOfDay: '09:00' },
      nye,
    );
    expect(newYear).toEqual(new Date(2027, 0, 1, 9, 0, 0, 0));

    // Leap year 2028-02-28 10:00 -> 2028-02-29 09:00
    const feb28 = new Date(2028, 1, 28, 10, 0, 0, 0);
    const feb29 = computeNextOccurrence(
      { weekdays: [0, 1, 2, 3, 4, 5, 6], timeOfDay: '09:00' },
      feb28,
    );
    expect(feb29).toEqual(new Date(2028, 1, 29, 9, 0, 0, 0));
  });

  it('computes latest due occurrence for missed-run recovery and formats keys/summaries', () => {
    // Saturday 2026-11-28 09:45
    const now = new Date(2026, 10, 28, 9, 45, 0, 0);
    const due = computeLatestDueOccurrence({ weekdays: [6], timeOfDay: '09:30' }, now);
    expect(due).toEqual(new Date(2026, 10, 28, 9, 30, 0, 0));
    if (due) {
      expect(formatOccurrenceKey('task-1', due)).toBe('task-1:2026-11-28:09:30');
    }

    expect(formatRepeatSummary([0, 1, 2, 3, 4, 5, 6])).toBe('Every day');
    expect(formatRepeatSummary([1, 2, 3, 4, 5])).toBe('Weekdays');
    expect(formatRepeatSummary([0, 6])).toBe('Weekends');
    expect(formatRepeatSummary([1, 3, 5])).toBe('Mon, Wed, Fri');
  });
});
