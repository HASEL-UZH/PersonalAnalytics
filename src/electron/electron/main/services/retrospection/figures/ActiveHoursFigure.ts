/** Builds the active-hours total and longest uninterrupted active period figures. */
import type { ActiveHoursInsight, TimeActive } from '../../../../../src/utils/retrospection/types';
import { getDateFromWorkdayMinuteIndex } from '../../../../../shared/retrospection/Workday';
import type { RetrospectionWorkdayData } from '../RetrospectionWorkdayData';

export function buildActiveHoursFigure(workdayData: RetrospectionWorkdayData): ActiveHoursInsight {
  return { activeDurationMs: workdayData.activeMinutes.size * 60_000 };
}

/**
 * Finds the longest run of consecutive active minute indexes. Works for any range length, so it
 * covers 23/25-hour DST workdays as well as longer ranges. The earliest run wins on ties.
 */
export function findLongestActiveMinuteRun(
  activeMinutes: Set<number>
): { start: number; end: number } | null {
  const minutes = Array.from(activeMinutes).sort((a, b) => a - b);
  let longest: { start: number; end: number } | null = null;
  let runStart: number | undefined;

  minutes.forEach((minute, index) => {
    runStart ??= minute;
    const next = minutes[index + 1];
    if (next !== minute + 1) {
      const run = { start: runStart, end: minute + 1 };
      if (!longest || run.end - run.start > longest.end - longest.start) {
        longest = run;
      }
      runStart = undefined;
    }
  });

  return longest;
}

export function buildLongestActivePeriodFigure(workdayData: RetrospectionWorkdayData): TimeActive {
  const run = findLongestActiveMinuteRun(workdayData.activeMinutes);
  if (!run) {
    return { from: new Date(), to: new Date(), duration: -1 };
  }

  return {
    from: getDateFromWorkdayMinuteIndex(run.start, workdayData.workdayStart),
    to: getDateFromWorkdayMinuteIndex(run.end, workdayData.workdayStart),
    duration: run.end - run.start
  };
}
