import type { WorkHoursDto } from '../dto/WorkHoursDto';
import type { StudyConfiguration } from '../StudyConfiguration';
import { formatLocalDateKey, parseLocalDateKey, parseMonthKey, WEEKDAY_KEYS } from './Month';

/** A week of the weekly badges, identified by the date of its Monday (`YYYY-MM-DD`). */
export type RetrospectionWeekKey = string;

const WEEK_KEY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/** Weekdays from Monday to Sunday (0 = Sunday, as in `Date.getDay()`). */
export const WEEKDAYS_MONDAY_FIRST = [1, 2, 3, 4, 5, 6, 0] as const;

/**
 * Weekly badges need the retrospection and activity tracking, and researchers can switch them off
 * for a study. Participants can switch them off in the settings (`userDisabledWeeklyBadges`).
 */
export function areWeeklyBadgesEnabledInStudy(config: StudyConfiguration): boolean {
  return (
    (config.enableRetrospection ?? true) &&
    (config.enableWeeklyBadges ?? true) &&
    config.trackers.windowActivityTracker.enabled &&
    config.trackers.userInputTracker.enabled
  );
}

export function isWeekKey(value: unknown): value is RetrospectionWeekKey {
  return (
    typeof value === 'string' &&
    WEEK_KEY_PATTERN.test(value) &&
    formatLocalDateKey(parseLocalDateKey(value)) === value &&
    parseLocalDateKey(value).getDay() === 1
  );
}

/** Returns the week (its Monday) that a day (`YYYY-MM-DD`) belongs to. */
export function getWeekKey(dateKey: string): RetrospectionWeekKey {
  const date = parseLocalDateKey(dateKey);
  date.setDate(date.getDate() - ((date.getDay() + 6) % 7));
  return formatLocalDateKey(date);
}

export function shiftWeekKey(weekKey: RetrospectionWeekKey, delta: number): RetrospectionWeekKey {
  const date = parseLocalDateKey(weekKey);
  date.setDate(date.getDate() + delta * 7);
  return formatLocalDateKey(date);
}

/** The seven days of a week, Monday to Sunday. */
export function getWeekDateKeys(weekKey: RetrospectionWeekKey): string[] {
  return Array.from({ length: 7 }, (_, index) => {
    const date = parseLocalDateKey(weekKey);
    date.setDate(date.getDate() + index);
    return formatLocalDateKey(date);
  });
}

/** Weeks with at least one day in the month, oldest first. */
export function getWeekKeysOfMonth(monthKey: string): RetrospectionWeekKey[] {
  const { year, month } = parseMonthKey(monthKey);
  const lastDay = formatLocalDateKey(new Date(year, month + 1, 0));
  const weekKeys: RetrospectionWeekKey[] = [];
  for (
    let weekKey = getWeekKey(formatLocalDateKey(new Date(year, month, 1)));
    weekKey <= lastDay;
    weekKey = shiftWeekKey(weekKey, 1)
  ) {
    weekKeys.push(weekKey);
  }
  return weekKeys;
}

/**
 * The last working weekday (0 = Sunday … 6 = Saturday) of a week that starts on Monday, e.g. 5 for
 * Monday–Friday. `null` without any working day.
 */
export function getLastWorkingWeekday(workSchedule: WorkHoursDto): number | null {
  const working = WEEKDAYS_MONDAY_FIRST.filter(
    (weekday) => workSchedule[WEEKDAY_KEYS[weekday]]?.isWorking
  );
  return working.length ? working[working.length - 1] : null;
}

/** The weekly badge is revealed this many minutes before the end of the week's last workday. */
export const WEEKLY_BADGE_MINUTES_BEFORE_END = 10;

/**
 * When a week's badge is revealed (with a notification, and from then on in the retrospection):
 * shortly before the end of the week's last workday. `null` without any workday.
 */
export function getWeeklyBadgeRevealTime(
  weekKey: RetrospectionWeekKey,
  workSchedule: WorkHoursDto
): Date | null {
  const weekday = getLastWorkingWeekday(workSchedule);
  if (weekday === null) return null;
  const [hours, minutes] = workSchedule[WEEKDAY_KEYS[weekday]].endTime.split(':').map(Number);
  const date = parseLocalDateKey(getWeekDateKeys(weekKey)[(weekday + 6) % 7]);
  date.setHours(0, Math.max(0, hours * 60 + minutes - WEEKLY_BADGE_MINUTES_BEFORE_END), 0, 0);
  return date;
}

/** E.g. "Dec 14–20" or "Nov 30 – Dec 6". */
export function formatWeekRange(weekKey: RetrospectionWeekKey, locale = 'en-US'): string {
  const keys = getWeekDateKeys(weekKey);
  const start = parseLocalDateKey(keys[0]);
  const end = parseLocalDateKey(keys[6]);
  const month = (date: Date) => date.toLocaleString(locale, { month: 'short' });
  return start.getMonth() === end.getMonth()
    ? `${month(start)} ${start.getDate()}–${end.getDate()}`
    : `${month(start)} ${start.getDate()} – ${month(end)} ${end.getDate()}`;
}
