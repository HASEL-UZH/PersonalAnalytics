/**
 * Condenses one workday of raw tracker data into the compact aggregate used by the monthly
 * retrospection. Pure (no database access) so it can be unit tested and cached per day.
 */
import type { WindowActivityEntity } from '../../entities/WindowActivityEntity';
import type {
  ActivityGroupDurations,
  RetrospectionDailyActivityVisits,
  RetrospectionDailyAggregate,
  RetrospectionDailyInput,
  RetrospectionGroupInput,
  SelfReportContext
} from '../../../../src/utils/retrospection/monthlyTypes';
import type { WorkHoursDayDto } from '../../../../shared/dto/WorkHoursDto';
import {
  COLLABORATION_ACTIVITY_GROUPS,
  DISTRACTION_ACTIVITY_GROUPS,
  getActivityGroupFromActivityName
} from '../../../../src/utils/retrospection/utils';
import {
  getDateFromWorkdayMinuteIndex,
  getWorkdayMinuteIndex,
  type RetrospectionWorkdayRange
} from '../../../../shared/retrospection/Workday';
import {
  getMinuteOfWorkdayDate,
  parseLocalDateKey,
  parseTimeOfDayToMinutes
} from '../../../../shared/retrospection/Month';
import { getWindowActivitySessionsByKey } from './WindowActivitySessions';
import { isActiveUserInputEntry } from './RetrospectionWorkdayData';
import { findLongestActiveMinuteRun } from './figures/ActiveHoursFigure';

/** One user-input aggregate row (one per tracker interval, usually a minute). */
export interface UserInputSample {
  tsStart: Date;
  clickTotal?: number | null;
  keysTotal?: number | null;
  keysDelete?: number | null;
  movedDistance?: number | null;
  scrollDelta?: number | null;
}

export interface DailyAggregateInput {
  /** Local `YYYY-MM-DD` of the workday. */
  date: string;
  workdayRange: RetrospectionWorkdayRange;
  windowActivities: WindowActivityEntity[];
  userInput: UserInputSample[];
  /** That weekday's work hours, or `null` when work hours are disabled. */
  workHours: WorkHoursDayDto | null;
  /** Prompt times of answered self-reports, to describe the hour before each of them. */
  selfReportTimes?: Date[];
}

interface GroupSession {
  group: string;
  from: number;
  to: number;
}

const QUICK_VISIT_MAX_MS = 2 * 60_000;
/** Sessions further apart than this are not considered to have caused the following visit. */
const PRECEDING_SESSION_MAX_GAP_MS = 5 * 60_000;
/** Shorter sessions are treated as transitions (e.g. alt-tabbing through windows). */
const MIN_MEANINGFUL_SESSION_MS = 5_000;
/** Visit sessions separated by at most this much (transitions, idle minute) form one visit. */
const VISIT_MAX_GAP_MS = 60_000;

function addTo(record: Record<string | number, number>, key: string | number, value: number): void {
  record[key] = (record[key] ?? 0) + value;
}

/** Splits a session at local hour boundaries and adds each part to its workday hour. */
function addDurationByHour(
  hourly: Record<number, ActivityGroupDurations>,
  group: string,
  from: number,
  to: number,
  date: string
): void {
  let cursor = from;
  while (cursor < to) {
    const cursorDate = new Date(cursor);
    const nextHour = new Date(cursorDate);
    nextHour.setMinutes(60, 0, 0);
    const partEnd = Math.min(nextHour.getTime(), to);
    const hour = Math.floor(getMinuteOfWorkdayDate(cursorDate, date) / 60);
    hourly[hour] ??= {};
    addTo(hourly[hour], group, partEnd - cursor);
    cursor = partEnd;
  }
}

/**
 * Groups consecutive sessions of the selected activity groups into visits. A visit ends when another
 * activity group is used (for at least a few seconds) or after a longer gap. Very short sessions,
 * such as windows passed while alt-tabbing or a notification taking focus, neither start a visit
 * nor interrupt one, but their time still counts toward the total duration.
 */
function buildVisits(
  sessions: GroupSession[],
  isVisitGroup: (group: string) => boolean
): RetrospectionDailyActivityVisits {
  const result: RetrospectionDailyActivityVisits = {
    durationMs: 0,
    visitCount: 0,
    quickVisitCount: 0,
    visitDurationMs: 0,
    quickVisitDurationMs: 0,
    precedingGroups: {}
  };
  sessions.forEach((session) => {
    if (isVisitGroup(session.group)) result.durationMs += session.to - session.from;
  });

  let visitDurationMs = 0;
  let previous: GroupSession | null = null;
  const closeVisit = (): void => {
    if (!visitDurationMs) return;
    result.visitCount++;
    result.visitDurationMs += visitDurationMs;
    if (visitDurationMs < QUICK_VISIT_MAX_MS) {
      result.quickVisitCount++;
      result.quickVisitDurationMs += visitDurationMs;
    }
    visitDurationMs = 0;
  };

  sessions
    .filter((session) => session.to - session.from >= MIN_MEANINGFUL_SESSION_MS)
    .forEach((session) => {
      const gap = previous ? session.from - previous.to : Infinity;
      if (!isVisitGroup(session.group)) {
        closeVisit();
      } else if (previous && isVisitGroup(previous.group) && gap <= VISIT_MAX_GAP_MS) {
        visitDurationMs += session.to - session.from;
      } else {
        closeVisit();
        if (previous && !isVisitGroup(previous.group) && gap <= PRECEDING_SESSION_MAX_GAP_MS) {
          addTo(result.precedingGroups, previous.group, 1);
        }
        visitDurationMs = session.to - session.from;
      }
      previous = session;
    });
  closeVisit();

  return result;
}

const SELF_REPORT_CONTEXT_MS = 60 * 60_000;

/**
 * Attributes each active input minute to the activity group that was in the foreground for most
 * of that minute. Both lists must be sorted by time.
 */
function attributeInputToGroups(
  sessions: GroupSession[],
  samples: UserInputSample[]
): Record<string, RetrospectionGroupInput> {
  const result: Record<string, RetrospectionGroupInput> = {};
  let first = 0;
  samples.forEach((sample) => {
    const from = sample.tsStart.getTime();
    const to = from + 60_000;
    while (first < sessions.length && sessions[first].to <= from) first++;

    const overlaps: Record<string, number> = {};
    for (let index = first; index < sessions.length && sessions[index].from < to; index++) {
      const overlap = Math.min(sessions[index].to, to) - Math.max(sessions[index].from, from);
      if (overlap > 0) addTo(overlaps, sessions[index].group, overlap);
    }
    const group = Object.entries(overlaps).sort((a, b) => b[1] - a[1])[0]?.[0];
    if (!group) return;

    const entry = (result[group] ??= {
      activeMinutes: 0,
      keysTotal: 0,
      clickTotal: 0,
      scrollDelta: 0,
      movedDistance: 0
    });
    entry.activeMinutes++;
    entry.keysTotal += sample.keysTotal ?? 0;
    entry.clickTotal += sample.clickTotal ?? 0;
    entry.scrollDelta += Math.abs(sample.scrollDelta ?? 0);
    entry.movedDistance += sample.movedDistance ?? 0;
  });
  return result;
}

/** Describes the 60 minutes before a self-report (limited to the same workday's data). */
function buildSelfReportContext(
  promptedAt: Date,
  sessions: GroupSession[],
  activeSamples: UserInputSample[]
): SelfReportContext {
  const to = promptedAt.getTime();
  const from = to - SELF_REPORT_CONTEXT_MS;
  const groupDurationsMs: ActivityGroupDurations = {};
  let switchCount = 0;
  let previousGroup: string | null = null;

  sessions.forEach((session) => {
    const overlap = Math.min(session.to, to) - Math.max(session.from, from);
    if (overlap <= 0) return;
    addTo(groupDurationsMs, session.group, overlap);
    if (overlap < MIN_MEANINGFUL_SESSION_MS) return;
    if (previousGroup !== null && previousGroup !== session.group) switchCount++;
    previousGroup = session.group;
  });

  const windowSamples = activeSamples.filter((sample) => {
    const time = sample.tsStart.getTime();
    return time >= from && time < to;
  });
  const sumGroups = (groups: readonly string[]) =>
    groups.reduce((sum, group) => sum + (groupDurationsMs[group] ?? 0), 0);

  return {
    promptedAt: to,
    activeMinutes: windowSamples.length,
    groupDurationsMs,
    switchCount,
    distractionMs: sumGroups(DISTRACTION_ACTIVITY_GROUPS),
    collaborationMs: sumGroups(COLLABORATION_ACTIVITY_GROUPS),
    keysTotal: windowSamples.reduce((sum, sample) => sum + (sample.keysTotal ?? 0), 0),
    keysDelete: windowSamples.reduce((sum, sample) => sum + (sample.keysDelete ?? 0), 0)
  };
}

export function buildDailyAggregate(input: DailyAggregateInput): RetrospectionDailyAggregate {
  const { date, workdayRange, workHours } = input;
  const workdayStart = workdayRange.start;
  const workdayMinuteCount = Math.round(
    (workdayRange.end.getTime() - workdayRange.start.getTime()) / 60_000
  );

  const activeMinutes = new Set<number>();
  const inputTotals: RetrospectionDailyInput = {
    keysTotal: 0,
    keysDelete: 0,
    clickTotal: 0,
    movedDistance: 0,
    scrollDelta: 0
  };
  const hourlyKeystrokes: Record<number, number> = {};
  const activeSamples: UserInputSample[] = [];

  input.userInput.forEach((sample) => {
    const minuteIndex = getWorkdayMinuteIndex(sample.tsStart, workdayStart);
    if (minuteIndex < 0 || minuteIndex >= workdayMinuteCount) return;

    inputTotals.keysTotal += sample.keysTotal ?? 0;
    inputTotals.keysDelete += sample.keysDelete ?? 0;
    inputTotals.clickTotal += sample.clickTotal ?? 0;
    inputTotals.movedDistance += sample.movedDistance ?? 0;
    inputTotals.scrollDelta += Math.abs(sample.scrollDelta ?? 0);
    if (sample.keysTotal) {
      const hour = Math.floor(getMinuteOfWorkdayDate(sample.tsStart, date) / 60);
      addTo(hourlyKeystrokes, hour, sample.keysTotal);
    }
    if (isActiveUserInputEntry(sample)) {
      activeMinutes.add(minuteIndex);
      activeSamples.push(sample);
    }
  });

  // Active minutes per hour, plus the part of active time outside the configured work hours.
  const hourlyActiveMinutes: Record<number, number> = {};
  const workStart = workHours ? parseTimeOfDayToMinutes(workHours.startTime) : 0;
  const workEnd = workHours ? parseTimeOfDayToMinutes(workHours.endTime) : 0;
  let outsideWorkHoursMinutes = 0;
  let firstActiveMinute: number | null = null;
  let lastActiveMinute: number | null = null;

  Array.from(activeMinutes)
    .sort((a, b) => a - b)
    .forEach((minuteIndex) => {
      const minuteOfDate = getMinuteOfWorkdayDate(
        getDateFromWorkdayMinuteIndex(minuteIndex, workdayStart),
        date
      );
      firstActiveMinute ??= minuteOfDate;
      lastActiveMinute = minuteOfDate + 1;
      addTo(hourlyActiveMinutes, Math.floor(minuteOfDate / 60), 1);
      if (
        workHours &&
        (!workHours.isWorking || minuteOfDate < workStart || minuteOfDate >= workEnd)
      ) {
        outsideWorkHoursMinutes++;
      }
    });

  const workdayData = {
    activeMinutes,
    windowActivities: input.windowActivities,
    workdayStart
  };
  const sessions: GroupSession[] = getWindowActivitySessionsByKey(workdayData, (activity) =>
    getActivityGroupFromActivityName(activity.activity)
  )
    .flatMap((entry) =>
      entry.sessions.map((session) => ({
        group: entry.type,
        from: new Date(session.from).getTime(),
        to: new Date(session.to).getTime()
      }))
    )
    .sort((a, b) => a.from - b.from);

  const groupDurationsMs: ActivityGroupDurations = {};
  const hourlyGroupDurationsMs: Record<number, ActivityGroupDurations> = {};
  sessions.forEach((session) => {
    addTo(groupDurationsMs, session.group, session.to - session.from);
    addDurationByHour(hourlyGroupDurationsMs, session.group, session.from, session.to, date);
  });

  const longestRun = findLongestActiveMinuteRun(activeMinutes);
  activeSamples.sort((a, b) => a.tsStart.getTime() - b.tsStart.getTime());

  return {
    date,
    weekday: parseLocalDateKey(date).getDay(),
    activeDurationMs: activeMinutes.size * 60_000,
    longestActivePeriodMs: longestRun ? (longestRun.end - longestRun.start) * 60_000 : 0,
    firstActiveMinute,
    lastActiveMinute,
    groupDurationsMs,
    hourlyGroupDurationsMs,
    hourlyActiveMinutes,
    outsideWorkHoursMs: workHours ? outsideWorkHoursMinutes * 60_000 : null,
    isWorkingDay: workHours ? workHours.isWorking : null,
    distraction: buildVisits(sessions, (group) => DISTRACTION_ACTIVITY_GROUPS.includes(group)),
    collaboration: buildVisits(sessions, (group) => COLLABORATION_ACTIVITY_GROUPS.includes(group)),
    input: inputTotals,
    hourlyKeystrokes,
    groupInput: attributeInputToGroups(sessions, activeSamples),
    selfReportContexts: (input.selfReportTimes ?? []).map((promptedAt) =>
      buildSelfReportContext(promptedAt, sessions, activeSamples)
    )
  };
}
