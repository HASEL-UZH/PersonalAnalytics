/**
 * Pure derivations for the monthly retrospection. Everything is computed from the per-workday
 * aggregates delivered by the main process, so the figures stay consistent with each other.
 */
import type { WorkHoursDto } from '../../../shared/dto/WorkHoursDto';
import { parseTimeOfDayToMinutes, WEEKDAY_KEYS } from '../../../shared/retrospection/Month';
import { RETROSPECTION_WORKDAY_CUTOFF_HOUR } from '../../../shared/retrospection/Workday';
import type {
  ActivityGroupDurations,
  RetrospectionDailyAggregate,
  RetrospectionMonthSummary
} from './monthlyTypes';
import { COLLABORATION_ACTIVITY_GROUPS, DISTRACTION_ACTIVITY_GROUPS } from './utils';

/** Monday-first order used by every monthly grid. 0 = Sunday. */
export const WEEKDAY_ORDER = [1, 2, 3, 4, 5, 6, 0];
export const WEEKDAY_SHORT_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
/** Groups that are not an activity of their own and are left out of per-activity figures. */
export const NON_ACTIVITY_GROUPS: ReadonlySet<string> = new Set(['Other', 'Idle']);
/** A self-report question is only shown with at least this many answers in the month. */
export const MIN_SELF_REPORT_ANSWERS = 3;

export function sumGroupDurations(days: RetrospectionDailyAggregate[]): ActivityGroupDurations {
  const totals: ActivityGroupDurations = {};
  days.forEach((day) => {
    Object.entries(day.groupDurationsMs).forEach(([group, durationMs]) => {
      totals[group] = (totals[group] ?? 0) + durationMs;
    });
  });
  return totals;
}

export function sumGroups(durations: ActivityGroupDurations, groups: readonly string[]): number {
  return groups.reduce((sum, group) => sum + (durations[group] ?? 0), 0);
}

export function isActiveDay(day: RetrospectionDailyAggregate): boolean {
  return day.activeDurationMs > 0;
}

/** Weekdays with columns in the grids: Mon–Fri, plus Sat/Sun only if used on a weekend. */
export function getVisibleWeekdays(days: RetrospectionDailyAggregate[]): number[] {
  const usedOnWeekend = days.some(
    (day) => (day.weekday === 0 || day.weekday === 6) && isActiveDay(day)
  );
  return WEEKDAY_ORDER.filter((weekday) => usedOnWeekend || (weekday !== 0 && weekday !== 6));
}

export interface MonthlyKpis {
  activeDurationMs: number;
  activeDays: number;
  averageActiveMsPerActiveDay: number;
  mostActiveDay: RetrospectionDailyAggregate | null;
  longestActivePeriodDay: RetrospectionDailyAggregate | null;
}

export function getMonthlyKpis(days: RetrospectionDailyAggregate[]): MonthlyKpis {
  const activeDays = days.filter(isActiveDay);
  const activeDurationMs = activeDays.reduce((sum, day) => sum + day.activeDurationMs, 0);
  const maxBy = (selector: (day: RetrospectionDailyAggregate) => number) =>
    activeDays.reduce<RetrospectionDailyAggregate | null>(
      (best, day) => (!best || selector(day) > selector(best) ? day : best),
      null
    );

  return {
    activeDurationMs,
    activeDays: activeDays.length,
    averageActiveMsPerActiveDay: activeDays.length ? activeDurationMs / activeDays.length : 0,
    mostActiveDay: maxBy((day) => day.activeDurationMs),
    longestActivePeriodDay: maxBy((day) => day.longestActivePeriodMs)
  };
}

/** Change of each group's share of tracked time vs. the previous month, in percentage points. */
export function getGroupShareDeltas(
  current: ActivityGroupDurations,
  previous: RetrospectionMonthSummary | null
): Record<string, number> {
  if (!previous) return {};
  const currentTotal = Object.values(current).reduce((sum, value) => sum + value, 0);
  const previousTotal = Object.values(previous.groupDurationsMs).reduce((s, v) => s + v, 0);
  if (!currentTotal || !previousTotal) return {};

  const groups = new Set([...Object.keys(current), ...Object.keys(previous.groupDurationsMs)]);
  return Object.fromEntries(
    Array.from(groups).map((group) => [
      group,
      ((current[group] ?? 0) / currentTotal -
        (previous.groupDurationsMs[group] ?? 0) / previousTotal) *
        100
    ])
  );
}

// ---------------------------------------------------------------------------------------------
// Hour of day × weekday
// ---------------------------------------------------------------------------------------------

/**
 * Hour rows shown in the hour grids: by default the configured work hours (08–17 without a
 * schedule), widened to the earliest/latest hour with at least `minMinutesToWiden` active minutes
 * over the month. Hours after midnight up to the
 * workday cutoff come last (keys 24…27). Returns `[startHour, endHourExclusive]`.
 */
export function getHourRange(
  days: RetrospectionDailyAggregate[],
  workSchedule: WorkHoursDto | null,
  minMinutesToWiden = 10
): [number, number] {
  let start = 8;
  let end = 17;
  if (workSchedule) {
    const workingDays = WEEKDAY_KEYS.map((key) => workSchedule[key]).filter(
      (day) => day?.isWorking
    );
    if (workingDays.length) {
      start = Math.min(
        ...workingDays.map((day) => Math.floor(parseTimeOfDayToMinutes(day.startTime) / 60))
      );
      end = Math.max(
        ...workingDays.map((day) => Math.ceil(parseTimeOfDayToMinutes(day.endTime) / 60))
      );
    }
  }

  // Only hours with some regular activity widen the range, so a few stray minutes at 3am don't.
  const monthlyMinutesPerHour: Record<number, number> = {};
  days.forEach((day) => {
    Object.entries(day.hourlyActiveMinutes).forEach(([hourKey, minutes]) => {
      monthlyMinutesPerHour[Number(hourKey)] =
        (monthlyMinutesPerHour[Number(hourKey)] ?? 0) + minutes;
    });
  });
  Object.entries(monthlyMinutesPerHour).forEach(([hourKey, minutes]) => {
    if (minutes < minMinutesToWiden) return;
    const hour = Number(hourKey);
    start = Math.min(start, hour);
    end = Math.max(end, hour + 1);
  });

  start = Math.max(start, RETROSPECTION_WORKDAY_CUTOFF_HOUR);
  end = Math.min(Math.max(end, start + 1), 24 + RETROSPECTION_WORKDAY_CUTOFF_HOUR);
  return [start, end];
}

export function formatHourKey(hour: number): string {
  return `${String(hour % 24).padStart(2, '0')}:00`;
}

export interface HourWeekdayCell {
  hour: number;
  weekday: number;
  /** Number of days with this weekday in the month (so far) that values are averaged over. */
  dayCount: number;
  /** Number of those days with any activity in this hour. */
  activeDayCount: number;
  averageActiveMinutes: number;
  averageValue: number;
  /** Activity groups sorted by duration, largest first. */
  groups: Array<{ group: string; durationMs: number }>;
}

/** An hour counts as regularly active with activity on at least this many of its weekdays… */
export const MIN_REGULAR_HOUR_DAYS = 2;
/** …and at least this many active minutes on average over all of its weekdays. */
export const MIN_REGULAR_HOUR_AVERAGE_MINUTES = 10;

/**
 * Whether an hour on a weekday is regularly active, so a one-off check doesn't look like a habit.
 * Early in a month with only one such weekday so far, that single day is enough.
 */
export function isRegularHourCell(cell: HourWeekdayCell): boolean {
  return (
    cell.activeDayCount >= Math.min(MIN_REGULAR_HOUR_DAYS, cell.dayCount) &&
    cell.averageActiveMinutes >= MIN_REGULAR_HOUR_AVERAGE_MINUTES
  );
}

export function buildHourWeekdayGrid(
  days: RetrospectionDailyAggregate[],
  weekdays: number[],
  [startHour, endHour]: [number, number],
  getHourValue: (day: RetrospectionDailyAggregate, hour: number) => number = (day, hour) =>
    day.hourlyActiveMinutes[hour] ?? 0
): HourWeekdayCell[][] {
  const rows: HourWeekdayCell[][] = [];
  for (let hour = startHour; hour < endHour; hour++) {
    rows.push(
      weekdays.map((weekday) => {
        const weekdayDays = days.filter((day) => day.weekday === weekday);
        const groupTotals: ActivityGroupDurations = {};
        let activeMinutes = 0;
        let activeDayCount = 0;
        let value = 0;
        weekdayDays.forEach((day) => {
          const dayActiveMinutes = day.hourlyActiveMinutes[hour] ?? 0;
          activeMinutes += dayActiveMinutes;
          if (dayActiveMinutes > 0) activeDayCount++;
          value += getHourValue(day, hour);
          Object.entries(day.hourlyGroupDurationsMs[hour] ?? {}).forEach(([group, durationMs]) => {
            groupTotals[group] = (groupTotals[group] ?? 0) + durationMs;
          });
        });
        const dayCount = weekdayDays.length;
        return {
          hour,
          weekday,
          dayCount,
          activeDayCount,
          averageActiveMinutes: dayCount ? activeMinutes / dayCount : 0,
          averageValue: dayCount ? value / dayCount : 0,
          groups: Object.entries(groupTotals)
            .filter(([group, durationMs]) => durationMs > 0 && !NON_ACTIVITY_GROUPS.has(group))
            .map(([group, durationMs]) => ({ group, durationMs }))
            .sort((a, b) => b.durationMs - a.durationMs)
        };
      })
    );
  }
  return rows;
}

/**
 * Bounds for hour × weekday grids that only show regular patterns: the work hours (or 08–17), widened
 * only by hours with a regularly active cell, and weekend columns only with a regular weekend cell.
 * One-off late evenings then don't add rows that would stay empty.
 */
export function getRegularGridBounds(
  days: RetrospectionDailyAggregate[],
  weekdays: number[],
  hourRange: [number, number],
  workSchedule: WorkHoursDto | null
): { hourRange: [number, number]; weekdays: number[] } {
  const regularCells = buildHourWeekdayGrid(days, weekdays, hourRange)
    .flat()
    .filter(isRegularHourCell);
  let [start, end] = getHourRange([], workSchedule);
  regularCells.forEach((cell) => {
    start = Math.min(start, cell.hour);
    end = Math.max(end, cell.hour + 1);
  });
  const hasRegularWeekend = regularCells.some((cell) => cell.weekday === 0 || cell.weekday === 6);
  return {
    hourRange: [start, end],
    weekdays: weekdays.filter((weekday) => hasRegularWeekend || (weekday !== 0 && weekday !== 6))
  };
}

/** Sums a set of activity groups per hour across the month (e.g. when distraction happens). */
export function getHourlyGroupTotals(
  days: RetrospectionDailyAggregate[],
  groups: readonly string[],
  [startHour, endHour]: [number, number]
): Array<{ hour: number; durationMs: number }> {
  const result: Array<{ hour: number; durationMs: number }> = [];
  for (let hour = startHour; hour < endHour; hour++) {
    const durationMs = days.reduce(
      (sum, day) => sum + sumGroups(day.hourlyGroupDurationsMs[hour] ?? {}, groups),
      0
    );
    result.push({ hour, durationMs });
  }
  return result;
}

// ---------------------------------------------------------------------------------------------
// Weekday profile
// ---------------------------------------------------------------------------------------------

export interface WeekdayProfile {
  weekday: number;
  activeDays: number;
  /** Average active time per group on active days of this weekday. */
  averageGroupDurationsMs: ActivityGroupDurations;
  averageTotalMs: number;
  /** Median first and last active minute on these days (see `getTypicalDaySpan`). */
  typicalStart: number | null;
  typicalEnd: number | null;
  /** Average active time outside the work hours; `null` when work hours are disabled. */
  averageOutsideWorkHoursMs: number | null;
  /** Average activity per hour of the workday, sorted by hour (hours past midnight run past 23). */
  hours: WeekdayProfileHour[];
}

export interface WeekdayProfileHour {
  hour: number;
  /** Days (of the averaged ones) with any activity in this hour. */
  activeDayCount: number;
  averageActiveMinutes: number;
  averageGroupDurationsMs: ActivityGroupDurations;
}

/** Days with less active time than this share of the median active day count as days off. */
export const REGULAR_DAY_MIN_SHARE_OF_MEDIAN = 0.3;
const REGULAR_DAY_MIN_ACTIVE_MS = 30 * 60_000;

/**
 * Active days that look like regular workdays. Holidays and days off often still have a few
 * minutes of activity (e.g. a quick email check); averaging them in would understate a typical
 * day, so days below 30% of the median active day (and below 30 minutes) are left out.
 */
export function getRegularDays(days: RetrospectionDailyAggregate[]): RetrospectionDailyAggregate[] {
  const activeDays = days.filter(isActiveDay);
  if (!activeDays.length) return [];
  const threshold = Math.max(
    REGULAR_DAY_MIN_ACTIVE_MS,
    REGULAR_DAY_MIN_SHARE_OF_MEDIAN * medianOf(activeDays.map((day) => day.activeDurationMs))
  );
  return activeDays.filter((day) => day.activeDurationMs >= threshold);
}

/**
 * Days that count as workdays for averages: working days per the work schedule (all days without
 * one), leaving out days off by the same rule as `getRegularDays` (e.g. a quick check on vacation).
 */
export function getScheduledWorkdays(
  days: RetrospectionDailyAggregate[]
): RetrospectionDailyAggregate[] {
  return getRegularDays(days).filter((day) => day.isWorkingDay !== false);
}

export function buildWeekdayProfile(
  days: RetrospectionDailyAggregate[],
  weekdays: number[]
): WeekdayProfile[] {
  const regularDays = getRegularDays(days);
  return weekdays.map((weekday) => {
    const weekdayDays = regularDays.filter((day) => day.weekday === weekday);
    const totals = sumGroupDurations(weekdayDays);
    const averageGroupDurationsMs = Object.fromEntries(
      Object.entries(totals)
        .filter(([group]) => !NON_ACTIVITY_GROUPS.has(group))
        .map(([group, durationMs]) => [
          group,
          weekdayDays.length ? durationMs / weekdayDays.length : 0
        ])
    );
    // The days are already regular, so no second filter (as getTypicalDaySpan would apply).
    const spanDays = weekdayDays.filter(
      (day) => day.firstActiveMinute !== null && day.lastActiveMinute !== null
    );
    const span = spanDays.length
      ? {
          start: medianOf(spanDays.map((day) => day.firstActiveMinute!)),
          end: medianOf(spanDays.map((day) => day.lastActiveMinute!))
        }
      : null;
    const outsideValues = weekdayDays.map((day) => day.outsideWorkHoursMs);
    return {
      weekday,
      activeDays: weekdayDays.length,
      averageGroupDurationsMs,
      averageTotalMs: Object.values(averageGroupDurationsMs).reduce((sum, value) => sum + value, 0),
      typicalStart: span?.start ?? null,
      typicalEnd: span?.end ?? null,
      averageOutsideWorkHoursMs:
        weekdayDays.length && outsideValues.some((value) => value !== null)
          ? outsideValues.reduce((sum: number, value) => sum + (value ?? 0), 0) / weekdayDays.length
          : null,
      hours: averageHours(weekdayDays)
    };
  });
}

function averageHours(days: RetrospectionDailyAggregate[]): WeekdayProfileHour[] {
  if (!days.length) return [];
  const hours = new Set<number>();
  days.forEach((day) => {
    Object.keys(day.hourlyActiveMinutes).forEach((hour) => hours.add(Number(hour)));
    Object.keys(day.hourlyGroupDurationsMs).forEach((hour) => hours.add(Number(hour)));
  });
  return [...hours]
    .sort((a, b) => a - b)
    .map((hour) => {
      const groupTotals: ActivityGroupDurations = {};
      let activeMinutes = 0;
      let activeDayCount = 0;
      days.forEach((day) => {
        activeMinutes += day.hourlyActiveMinutes[hour] ?? 0;
        if ((day.hourlyActiveMinutes[hour] ?? 0) > 0) activeDayCount++;
        Object.entries(day.hourlyGroupDurationsMs[hour] ?? {}).forEach(([group, durationMs]) => {
          if (NON_ACTIVITY_GROUPS.has(group)) return;
          groupTotals[group] = (groupTotals[group] ?? 0) + durationMs;
        });
      });
      return {
        hour,
        activeDayCount,
        averageActiveMinutes: activeMinutes / days.length,
        averageGroupDurationsMs: Object.fromEntries(
          Object.entries(groupTotals).map(([group, durationMs]) => [
            group,
            durationMs / days.length
          ])
        )
      };
    });
}

// ---------------------------------------------------------------------------------------------
// Work outside core hours
// ---------------------------------------------------------------------------------------------

export interface OutsideWorkHoursSummary {
  totalMs: number;
  dayCount: number;
  nonWorkingDayCount: number;
}

export function getOutsideWorkHoursSummary(
  days: RetrospectionDailyAggregate[]
): OutsideWorkHoursSummary {
  const daysOutside = days.filter((day) => (day.outsideWorkHoursMs ?? 0) > 0);
  return {
    totalMs: daysOutside.reduce((sum, day) => sum + (day.outsideWorkHoursMs ?? 0), 0),
    dayCount: daysOutside.length,
    nonWorkingDayCount: daysOutside.filter((day) => day.isWorkingDay === false).length
  };
}

// ---------------------------------------------------------------------------------------------
// Distraction & collaboration
// ---------------------------------------------------------------------------------------------

export interface VisitSummary {
  durationMs: number;
  shareOfActiveTime: number;
  visitCount: number;
  quickVisitCount: number;
  /** Time in visits shorter than two minutes ("quick checks"). */
  quickVisitDurationMs: number;
  /** Time in visits of two minutes or longer. */
  longVisitDurationMs: number;
  averageVisitsPerActiveDay: number;
  topPrecedingGroups: Array<{ group: string; count: number }>;
  groupDurationsMs: Array<{ group: string; durationMs: number }>;
}

export function getVisitSummary(
  days: RetrospectionDailyAggregate[],
  kind: 'distraction' | 'collaboration'
): VisitSummary {
  const groups =
    kind === 'distraction' ? DISTRACTION_ACTIVITY_GROUPS : COLLABORATION_ACTIVITY_GROUPS;
  const groupTotals = sumGroupDurations(days);
  const activeMs = days.reduce((sum, day) => sum + day.activeDurationMs, 0);
  const activeDays = days.filter(isActiveDay).length;
  const preceding: Record<string, number> = {};
  let visitCount = 0;
  let quickVisitCount = 0;
  let visitDurationMs = 0;
  let quickVisitDurationMs = 0;
  days.forEach((day) => {
    visitCount += day[kind].visitCount;
    quickVisitCount += day[kind].quickVisitCount;
    visitDurationMs += day[kind].visitDurationMs ?? 0;
    quickVisitDurationMs += day[kind].quickVisitDurationMs ?? 0;
    Object.entries(day[kind].precedingGroups).forEach(([group, count]) => {
      preceding[group] = (preceding[group] ?? 0) + count;
    });
  });
  const durationMs = sumGroups(groupTotals, groups);

  return {
    durationMs,
    shareOfActiveTime: activeMs ? durationMs / activeMs : 0,
    visitCount,
    quickVisitCount,
    quickVisitDurationMs,
    longVisitDurationMs: Math.max(visitDurationMs - quickVisitDurationMs, 0),
    averageVisitsPerActiveDay: activeDays ? visitCount / activeDays : 0,
    topPrecedingGroups: Object.entries(preceding)
      .filter(([group]) => !NON_ACTIVITY_GROUPS.has(group))
      .map(([group, count]) => ({ group, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 3),
    groupDurationsMs: groups
      .map((group) => ({ group, durationMs: groupTotals[group] ?? 0 }))
      .filter((entry) => entry.durationMs > 0)
  };
}

function medianOf(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

/**
 * Typical start and end of a workday: the median first and last active minute (minutes since
 * midnight; values past midnight run beyond 1440) over the regular days only, so a day off with a
 * quick check-in doesn't pull the result (same rule as the weekday averages). `null` without
 * regular days.
 */
export function getTypicalDaySpan(
  days: RetrospectionDailyAggregate[]
): { start: number; end: number; dayCount: number } | null {
  const spans = getRegularDays(days).filter(
    (day) => day.firstActiveMinute !== null && day.lastActiveMinute !== null
  );
  if (!spans.length) return null;
  return {
    start: medianOf(spans.map((day) => day.firstActiveMinute!)),
    end: medianOf(spans.map((day) => day.lastActiveMinute!)),
    dayCount: spans.length
  };
}

export function formatMinuteOfDay(minute: number): string {
  const normalized = Math.round(minute) % (24 * 60);
  return `${String(Math.floor(normalized / 60)).padStart(2, '0')}:${String(normalized % 60).padStart(2, '0')}`;
}
