import { RETROSPECTION_WORKDAY_CUTOFF_HOUR } from './Workday';

/** A calendar month in the `YYYY-MM` format used by the monthly retrospection. */
export type RetrospectionMonthKey = string;

/** A workday is a day with at least this much activity on the computer. */
export const MIN_WORKDAY_ACTIVE_MS = 30 * 60_000;
/**
 * Monthly patterns (and comparisons with a previous month) need at least this many workdays, e.g.
 * not the month in which tracking started or the first days of a new month.
 */
export const MIN_MONTH_WORKDAYS = 5;

export function countWorkdays(days: Array<{ activeDurationMs: number }>): number {
  return days.filter((day) => day.activeDurationMs >= MIN_WORKDAY_ACTIVE_MS).length;
}

const MONTH_KEY_PATTERN = /^(\d{4})-(\d{2})$/;

export function formatLocalDateKey(date: Date): string {
  const year = date.getFullYear();
  const month = `${date.getMonth() + 1}`.padStart(2, '0');
  const day = `${date.getDate()}`.padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function parseLocalDateKey(dateKey: string): Date {
  const [year, month, day] = dateKey.split('-').map(Number);
  return new Date(year, month - 1, day);
}

export function formatMonthKey(date: Date): RetrospectionMonthKey {
  return `${date.getFullYear()}-${`${date.getMonth() + 1}`.padStart(2, '0')}`;
}

export function parseMonthKey(monthKey: RetrospectionMonthKey): { year: number; month: number } {
  const match = MONTH_KEY_PATTERN.exec(monthKey);
  const year = match ? Number(match[1]) : NaN;
  const month = match ? Number(match[2]) : NaN;
  if (!match || month < 1 || month > 12) {
    throw new TypeError(`Invalid retrospection month: ${monthKey}`);
  }
  return { year, month: month - 1 };
}

export function shiftMonthKey(
  monthKey: RetrospectionMonthKey,
  delta: number
): RetrospectionMonthKey {
  const { year, month } = parseMonthKey(monthKey);
  return formatMonthKey(new Date(year, month + delta, 1));
}

/**
 * Returns the local workday a timestamp belongs to. Activity before the workday cutoff hour
 * (e.g. 01:30) still counts toward the previous calendar day, like in the daily retrospection.
 */
export function getWorkdayDateKey(date: Date): string {
  const day = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  if (date.getHours() < RETROSPECTION_WORKDAY_CUTOFF_HOUR) {
    day.setDate(day.getDate() - 1);
  }
  return formatLocalDateKey(day);
}

/** Lists every calendar day of the month up to and including `today` (future days are omitted). */
export function getMonthDateKeys(monthKey: RetrospectionMonthKey, today = new Date()): string[] {
  const { year, month } = parseMonthKey(monthKey);
  const todayKey = formatLocalDateKey(today);
  const dateKeys: string[] = [];
  for (
    let day = new Date(year, month, 1);
    day.getMonth() === month;
    day.setDate(day.getDate() + 1)
  ) {
    const dateKey = formatLocalDateKey(day);
    if (dateKey > todayKey) break;
    dateKeys.push(dateKey);
  }
  return dateKeys;
}

/**
 * Minutes since the local midnight that starts the workday's calendar date. Minutes after the next
 * midnight (before the cutoff hour) continue past 1440, so 01:30 of the following night is 1530.
 */
export function getMinuteOfWorkdayDate(date: Date, workdayDateKey: string): number {
  const minuteOfDay = date.getHours() * 60 + date.getMinutes();
  return formatLocalDateKey(date) === workdayDateKey ? minuteOfDay : minuteOfDay + 24 * 60;
}

/** Parses an `HH:MM` work-hours value into minutes since midnight. */
export function parseTimeOfDayToMinutes(value: string): number {
  const [hours, minutes] = value.split(':').map(Number);
  return (hours || 0) * 60 + (minutes || 0);
}

export const WEEKDAY_KEYS = [
  'sunday',
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday'
] as const;
