/**
 * Builds the monthly retrospection: one compact aggregate per workday of the month (reusing the
 * daily session logic), plus a summary of the previous month for comparisons. Raw data is loaded
 * with one query per tracker for the whole month and then split into workdays.
 */
import { getMainLogger } from '../../config/Logger';
import { countWorkdays, MIN_MONTH_WORKDAYS } from '../../../shared/retrospection/Month';
import { UserInputEntity } from '../entities/UserInputEntity';
import type { WindowActivityEntity } from '../entities/WindowActivityEntity';
import type { WorkHoursDto } from '../../../shared/dto/WorkHoursDto';
import type {
  RetrospectionDailyAggregate,
  RetrospectionMonthSummary
} from '../../../src/utils/retrospection/monthlyTypes';
import {
  formatSqliteUtcDateTime,
  getRetrospectionWorkdayRange,
  parseSqliteUtcDateTime,
  type RetrospectionWorkdayRange
} from '../../../shared/retrospection/Workday';
import {
  formatLocalDateKey,
  getMonthDateKeys,
  parseLocalDateKey,
  WEEKDAY_KEYS,
  type RetrospectionMonthKey
} from '../../../shared/retrospection/Month';
import { getWindowActivitiesForWorkday } from './retrospection/RetrospectionWorkdayData';
import { buildDailyAggregate, type UserInputSample } from './retrospection/DailyAggregate';
import {
  COLLABORATION_ACTIVITY_GROUPS,
  DISTRACTION_ACTIVITY_GROUPS
} from '../../../src/utils/retrospection/utils';
import { getScheduledWorkdays } from '../../../src/utils/retrospection/monthly';

const LOG = getMainLogger('MonthlyRetrospectionService');

interface RawUserInput {
  tsStart: Date | string;
  clickTotal?: number | null;
  keysTotal?: number | null;
  keysDelete?: number | null;
  movedDistance?: number | null;
  scrollDelta?: number | null;
}

/** Past workdays don't change anymore, so their aggregates are cached for the app session. */
const aggregateCache = new Map<string, RetrospectionDailyAggregate>();
const MAX_CACHED_AGGREGATES = 400;

export function clearMonthlyRetrospectionCache(): void {
  aggregateCache.clear();
}

async function getUserInputForRange(range: RetrospectionWorkdayRange): Promise<UserInputSample[]> {
  const rows = await UserInputEntity.createQueryBuilder('userInput')
    .select(['userInput.*'])
    .where('userInput.tsStart >= :start', { start: formatSqliteUtcDateTime(range.start) })
    .andWhere('userInput.tsStart < :end', { end: formatSqliteUtcDateTime(range.end) })
    .orderBy('userInput.tsStart', 'ASC')
    .getRawMany<RawUserInput>();

  return rows.map((row) => ({ ...row, tsStart: parseSqliteUtcDateTime(row.tsStart) }));
}

/** Returns the rows within `[range.start, range.end)` from a list sorted by timestamp. */
function sliceByRange<T>(
  rows: T[],
  getTime: (row: T) => number,
  range: RetrospectionWorkdayRange
): T[] {
  const start = range.start.getTime();
  const end = range.end.getTime();
  return rows.filter((row) => {
    const time = getTime(row);
    return time >= start && time < end;
  });
}

function getWorkHoursForDate(dateKey: string, workSchedule: WorkHoursDto | null) {
  if (!workSchedule) return null;
  return workSchedule[WEEKDAY_KEYS[parseLocalDateKey(dateKey).getDay()]] ?? null;
}

function getCacheKey(
  dateKey: string,
  workSchedule: WorkHoursDto | null,
  selfReportTimes: Date[]
): string {
  const range = getRetrospectionWorkdayRange(dateKey);
  return [
    dateKey,
    range.start.getTime(),
    JSON.stringify(getWorkHoursForDate(dateKey, workSchedule)),
    selfReportTimes.map((time) => time.getTime()).join(',')
  ].join('|');
}

/** Builds (or reuses cached) aggregates for the given workdays; today is always recomputed. */
export async function getDailyAggregates(
  dateKeys: string[],
  workSchedule: WorkHoursDto | null,
  now = new Date(),
  selfReportTimesByDate: Map<string, Date[]> = new Map()
): Promise<RetrospectionDailyAggregate[]> {
  const timesFor = (dateKey: string) => selfReportTimesByDate.get(dateKey) ?? [];
  const todayKey = formatLocalDateKey(now);
  const result = new Map<string, RetrospectionDailyAggregate>();
  const missing: string[] = [];

  dateKeys.forEach((dateKey) => {
    const cached =
      dateKey < todayKey
        ? aggregateCache.get(getCacheKey(dateKey, workSchedule, timesFor(dateKey)))
        : undefined;
    if (cached) result.set(dateKey, cached);
    else missing.push(dateKey);
  });

  if (missing.length) {
    const ranges = missing.map((dateKey) => ({
      dateKey,
      range: getRetrospectionWorkdayRange(dateKey)
    }));
    const loadRange: RetrospectionWorkdayRange = {
      start: ranges[0].range.start,
      end: ranges[ranges.length - 1].range.end
    };
    const [windowActivities, userInput] = await Promise.all([
      getWindowActivitiesForWorkday(loadRange),
      getUserInputForRange(loadRange)
    ]);

    ranges.forEach(({ dateKey, range }) => {
      const aggregate = buildDailyAggregate({
        date: dateKey,
        workdayRange: range,
        windowActivities: sliceByRange<WindowActivityEntity>(
          windowActivities,
          (row) => new Date(row.ts).getTime(),
          range
        ),
        userInput: sliceByRange(userInput, (row) => row.tsStart.getTime(), range),
        workHours: getWorkHoursForDate(dateKey, workSchedule),
        selfReportTimes: timesFor(dateKey)
      });
      result.set(dateKey, aggregate);
      if (dateKey < todayKey) {
        if (aggregateCache.size >= MAX_CACHED_AGGREGATES) aggregateCache.clear();
        aggregateCache.set(getCacheKey(dateKey, workSchedule, timesFor(dateKey)), aggregate);
      }
    });
  }

  return dateKeys.map((dateKey) => result.get(dateKey)!);
}

export async function getMonthlyDailyAggregates(
  month: RetrospectionMonthKey,
  workSchedule: WorkHoursDto | null,
  now = new Date(),
  selfReportTimesByDate: Map<string, Date[]> = new Map()
): Promise<RetrospectionDailyAggregate[]> {
  const dateKeys = getMonthDateKeys(month, now);
  if (!dateKeys.length) return [];
  LOG.debug(`Building monthly retrospection aggregates for ${month} (${dateKeys.length} days)`);
  return getDailyAggregates(dateKeys, workSchedule, now, selfReportTimesByDate);
}

/** Self-report patterns are tested over the selected month and the months before it. */
export const SELF_REPORT_PATTERN_MONTHS = 3;

/** A previous month is only compared against with at least this many workdays. */
export const MIN_COMPARISON_WORKDAYS = MIN_MONTH_WORKDAYS;

/**
 * Totals of a month. With `throughDayOfMonth`, only days 1…N count, so a month still in progress
 * can be compared with the same days of the previous month (e.g. Dec 1–16 with Nov 1–16).
 */
export function summarizeMonth(
  month: RetrospectionMonthKey,
  allDays: RetrospectionDailyAggregate[],
  throughDayOfMonth: number | null = null
): RetrospectionMonthSummary {
  const days =
    throughDayOfMonth === null
      ? allDays
      : allDays.filter((day) => Number(day.date.slice(8, 10)) <= throughDayOfMonth);
  const groupDurationsMs: Record<string, number> = {};
  const scheduledWorkdays = getScheduledWorkdays(days);
  let outsideWorkHoursMs: number | null = null;
  days.forEach((day) => {
    Object.entries(day.groupDurationsMs).forEach(([group, durationMs]) => {
      groupDurationsMs[group] = (groupDurationsMs[group] ?? 0) + durationMs;
    });
    if (day.outsideWorkHoursMs !== null) {
      outsideWorkHoursMs = (outsideWorkHoursMs ?? 0) + day.outsideWorkHoursMs;
    }
  });
  const sumGroups = (groups: readonly string[]): number =>
    groups.reduce((sum, group) => sum + (groupDurationsMs[group] ?? 0), 0);

  return {
    month,
    throughDayOfMonth,
    activeDays: days.filter((day) => day.activeDurationMs > 0).length,
    workdays: countWorkdays(days),
    activeDurationMs: days.reduce((sum, day) => sum + day.activeDurationMs, 0),
    groupDurationsMs,
    distractionMs: sumGroups(DISTRACTION_ACTIVITY_GROUPS),
    collaborationMs: sumGroups(COLLABORATION_ACTIVITY_GROUPS),
    outsideWorkHoursMs,
    outsideWorkHoursDays: days.filter((day) => (day.outsideWorkHoursMs ?? 0) > 0).length,
    scheduledWorkdayCount: scheduledWorkdays.length,
    scheduledWorkdayActiveMs: scheduledWorkdays.reduce((sum, day) => sum + day.activeDurationMs, 0)
  };
}
