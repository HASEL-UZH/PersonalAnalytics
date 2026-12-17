import { describe, expect, jest, test } from '@jest/globals';
import type { WindowActivityEntity } from '../entities/WindowActivityEntity';
import type { UserInputSample } from '../services/retrospection/DailyAggregate';

jest.unstable_mockModule('electron', () => ({
  app: { isPackaged: false },
  default: { app: { isPackaged: false } }
}));

const { buildDailyAggregate } = await import('../services/retrospection/DailyAggregate');
const { getRetrospectionWorkdayRange } = await import('../../../shared/retrospection/Workday');
const { buildMonthlySelfReportQuestions } =
  await import('../services/retrospection/MonthlySelfReports');
const { summarizeMonth } = await import('../services/MonthlyRetrospectionService');

const DATE = '2026-07-14'; // a Tuesday
const workdayRange = getRetrospectionWorkdayRange(DATE);
const tuesdayWorkHours = { startTime: '09:00', endTime: '17:00', isWorking: true };

function at(hours: number, minutes = 0, dayOffset = 0): Date {
  return new Date(2026, 6, 14 + dayOffset, hours, minutes);
}

/** One active user-input minute per minute in `[from, to)`. */
function activeMinutes(from: Date, to: Date, keysPerMinute = 10, deletes = 0): UserInputSample[] {
  const samples: UserInputSample[] = [];
  for (let t = from.getTime(); t < to.getTime(); t += 60_000) {
    samples.push({
      tsStart: new Date(t),
      keysTotal: keysPerMinute,
      keysDelete: deletes,
      clickTotal: 1
    });
  }
  return samples;
}

function windowActivity(activity: string, ts: Date, processName = 'App'): WindowActivityEntity {
  return {
    activity,
    ts,
    processName,
    windowTitle: `${activity} window`,
    url: null
  } as WindowActivityEntity;
}

describe('buildDailyAggregate', () => {
  test('sums activity groups per day and per hour, using active minutes only', () => {
    const aggregate = buildDailyAggregate({
      date: DATE,
      workdayRange,
      workHours: tuesdayWorkHours,
      windowActivities: [
        windowActivity('DevCode', at(9, 0)),
        windowActivity('DevDebug', at(9, 30)),
        windowActivity('Email', at(10, 30))
      ],
      userInput: [...activeMinutes(at(9, 0), at(10, 45))]
    });

    expect(aggregate.weekday).toBe(2);
    expect(aggregate.activeDurationMs).toBe(105 * 60_000);
    // DevCode and DevDebug both belong to the Development group.
    expect(aggregate.groupDurationsMs.Development).toBe(90 * 60_000);
    // The last window activity counts for one minute, as in the daily view.
    expect(aggregate.groupDurationsMs.Email).toBe(60_000);
    expect(aggregate.hourlyGroupDurationsMs[9].Development).toBe(60 * 60_000);
    expect(aggregate.hourlyGroupDurationsMs[10].Development).toBe(30 * 60_000);
    expect(aggregate.hourlyActiveMinutes[10]).toBe(45);
    expect(aggregate.firstActiveMinute).toBe(9 * 60);
    expect(aggregate.lastActiveMinute).toBe(10 * 60 + 45);
    expect(aggregate.longestActivePeriodMs).toBe(105 * 60_000);
    expect(aggregate.outsideWorkHoursMs).toBe(0);
    expect(aggregate.input.keysTotal).toBe(1050);
  });

  test('assigns work after midnight (before the cutoff) to the same workday and counts it as outside work hours', () => {
    const aggregate = buildDailyAggregate({
      date: DATE,
      workdayRange,
      workHours: tuesdayWorkHours,
      windowActivities: [
        windowActivity('DevCode', at(16, 30)),
        windowActivity('DevCode', at(1, 0, 1))
      ],
      userInput: [
        ...activeMinutes(at(16, 30), at(17, 30)),
        ...activeMinutes(at(1, 0, 1), at(1, 30, 1))
      ]
    });

    expect(aggregate.activeDurationMs).toBe(90 * 60_000);
    // 17:00–17:30 plus 01:00–01:30 are outside the 09–17 work hours.
    expect(aggregate.outsideWorkHoursMs).toBe(60 * 60_000);
    expect(aggregate.lastActiveMinute).toBe(25 * 60 + 30);
    expect(aggregate.hourlyActiveMinutes[25]).toBe(30);
  });

  test('counts all active time as outside work hours on non-working days and skips it without work hours', () => {
    const input = {
      date: DATE,
      workdayRange,
      windowActivities: [windowActivity('DevCode', at(10, 0))],
      userInput: activeMinutes(at(10, 0), at(10, 20))
    };
    const dayOff = buildDailyAggregate({
      ...input,
      workHours: { ...tuesdayWorkHours, isWorking: false }
    });
    expect(dayOff.outsideWorkHoursMs).toBe(20 * 60_000);
    expect(dayOff.isWorkingDay).toBe(false);

    const withoutWorkHours = buildDailyAggregate({ ...input, workHours: null });
    expect(withoutWorkHours.outsideWorkHoursMs).toBeNull();
    expect(withoutWorkHours.isWorkingDay).toBeNull();
  });

  test('treats minutes without any input as idle', () => {
    const aggregate = buildDailyAggregate({
      date: DATE,
      workdayRange,
      workHours: null,
      windowActivities: [windowActivity('DevCode', at(9, 0))],
      userInput: [
        ...activeMinutes(at(9, 0), at(9, 10)),
        { tsStart: at(9, 10), keysTotal: 0, clickTotal: 0, movedDistance: 0, scrollDelta: 0 },
        ...activeMinutes(at(9, 11), at(9, 20))
      ]
    });
    expect(aggregate.activeDurationMs).toBe(19 * 60_000);
    expect(aggregate.longestActivePeriodMs).toBe(10 * 60_000);
  });

  test('builds distraction and collaboration visits, quick checks and what preceded them', () => {
    const aggregate = buildDailyAggregate({
      date: DATE,
      workdayRange,
      workHours: null,
      windowActivities: [
        windowActivity('DevCode', at(9, 0)),
        windowActivity('SocialMedia', at(9, 30)), // 1 min: quick check after coding
        windowActivity('DevCode', at(9, 31)),
        windowActivity('WorkUnrelatedBrowsing', at(10, 0)), // 10 min visit
        windowActivity('SocialMedia', at(10, 5)), // same visit continues
        windowActivity('InstantMessaging', at(10, 10)),
        windowActivity('Email', at(10, 20)),
        windowActivity('DevCode', at(10, 30))
      ],
      userInput: activeMinutes(at(9, 0), at(10, 31))
    });

    expect(aggregate.distraction).toEqual({
      durationMs: 11 * 60_000,
      visitCount: 2,
      quickVisitCount: 1,
      visitDurationMs: 11 * 60_000,
      quickVisitDurationMs: 60_000,
      precedingGroups: { Development: 2 }
    });
    expect(aggregate.collaboration).toEqual({
      durationMs: 20 * 60_000,
      visitCount: 1,
      quickVisitCount: 0,
      visitDurationMs: 20 * 60_000,
      quickVisitDurationMs: 0,
      // Messaging started right after the social media visit.
      precedingGroups: { SocialMedia: 1 }
    });
  });

  test('ignores windows passed for a few seconds when counting visits', () => {
    const seconds = (h: number, m: number, s: number) => new Date(2026, 6, 14, h, m, s);
    const aggregate = buildDailyAggregate({
      date: DATE,
      workdayRange,
      workHours: null,
      windowActivities: [
        windowActivity('DevCode', seconds(9, 0, 0)),
        windowActivity('Email', seconds(9, 20, 0)), // alt-tab pass-through (2 s)
        windowActivity('SocialMedia', seconds(9, 20, 2)),
        windowActivity('InstantMessaging', seconds(9, 25, 0)), // notification focus (3 s)
        windowActivity('SocialMedia', seconds(9, 25, 3)),
        windowActivity('DevCode', seconds(9, 30, 0))
      ],
      userInput: activeMinutes(at(9, 0), at(9, 31))
    });

    expect(aggregate.distraction.visitCount).toBe(1);
    expect(aggregate.distraction.quickVisitCount).toBe(0);
    expect(aggregate.distraction.precedingGroups).toEqual({ Development: 1 });
    expect(aggregate.collaboration.visitCount).toBe(0);
    // The short sessions still count toward the time totals.
    expect(aggregate.collaboration.durationMs).toBe(5_000);
  });

  test('describes the hour before each self-report and attributes input to activities', () => {
    const aggregate = buildDailyAggregate({
      date: DATE,
      workdayRange,
      workHours: null,
      windowActivities: [
        windowActivity('DevCode', at(9, 0)),
        windowActivity('SocialMedia', at(9, 40)),
        windowActivity('DevCode', at(9, 50)),
        windowActivity('Email', at(10, 10))
      ],
      userInput: [
        ...activeMinutes(at(9, 0), at(9, 40), 50, 5),
        ...activeMinutes(at(9, 40), at(10, 20), 10, 0)
      ],
      selfReportTimes: [at(10, 0)]
    });

    expect(aggregate.selfReportContexts).toEqual([
      {
        promptedAt: at(10, 0).getTime(),
        activeMinutes: 60,
        groupDurationsMs: { Development: 50 * 60_000, SocialMedia: 10 * 60_000 },
        switchCount: 2,
        distractionMs: 10 * 60_000,
        collaborationMs: 0,
        keysTotal: 40 * 50 + 20 * 10,
        keysDelete: 40 * 5
      }
    ]);
    expect(aggregate.groupInput.Development).toEqual({
      activeMinutes: 60,
      keysTotal: 40 * 50 + 20 * 10,
      clickTotal: 60,
      scrollDelta: 0,
      movedDistance: 0
    });
    expect(aggregate.groupInput.SocialMedia.activeMinutes).toBe(10);
  });

  test('handles 25-hour workdays at the end of daylight saving time', () => {
    const dstDate = '2026-10-24'; // Europe: the night of Oct 25 has an extra hour
    const range = getRetrospectionWorkdayRange(dstDate);
    const minutes = Math.round((range.end.getTime() - range.start.getTime()) / 60_000);
    const userInput = activeMinutes(range.start, range.end, 1);
    const aggregate = buildDailyAggregate({
      date: dstDate,
      workdayRange: range,
      workHours: null,
      windowActivities: [windowActivity('DevCode', range.start)],
      userInput
    });
    expect(aggregate.activeDurationMs).toBe(minutes * 60_000);
    expect(aggregate.longestActivePeriodMs).toBe(minutes * 60_000);
  });
});

describe('monthly self-reports and summaries', () => {
  test('groups Likert answers per question and workday, and counts skipped prompts', () => {
    const base = {
      answerType: 'LikertScale' as const,
      scale: 7,
      responseOptions: JSON.stringify(['low', 'mid', 'high']),
      trigger: 'auto' as const,
      createdAt: new Date(),
      updatedAt: new Date(),
      deletedAt: null
    };
    const questions = buildMonthlySelfReportQuestions([
      {
        ...base,
        id: '1',
        question: 'Productive?',
        response: '6',
        skipped: false,
        promptedAt: at(10)
      },
      {
        ...base,
        id: '2',
        question: 'Productive?',
        response: '4',
        skipped: false,
        promptedAt: at(2, 0, 1)
      },
      {
        ...base,
        id: '3',
        question: 'Productive?',
        response: null,
        skipped: true,
        promptedAt: at(14)
      },
      {
        ...base,
        id: '4',
        question: 'Which task?',
        answerType: 'SingleChoice',
        scale: null,
        response: 'Coding',
        skipped: false,
        promptedAt: at(11)
      }
    ]);

    expect(questions).toHaveLength(1);
    expect(questions[0]).toMatchObject({
      question: 'Productive?',
      scale: 7,
      responseOptions: ['low', 'mid', 'high'],
      answeredCount: 2,
      skippedCount: 1,
      // The 02:00 answer belongs to the previous workday because of the cutoff.
      dailyMeans: { [DATE]: { mean: 5, count: 2 } }
    });
  });

  test('summarizes a month for comparisons', () => {
    const day = buildDailyAggregate({
      date: DATE,
      workdayRange,
      workHours: tuesdayWorkHours,
      windowActivities: [
        windowActivity('Email', at(8, 0)),
        windowActivity('SocialMedia', at(8, 30)),
        windowActivity('DevCode', at(8, 59))
      ],
      userInput: activeMinutes(at(8, 0), at(9, 0))
    });
    expect(summarizeMonth('2026-07', [day], 13).activeDays).toBe(0);
    expect(summarizeMonth('2026-07', [day])).toEqual({
      throughDayOfMonth: null,
      month: '2026-07',
      activeDays: 1,
      workdays: 1,
      activeDurationMs: 60 * 60_000,
      groupDurationsMs: { Email: 30 * 60_000, SocialMedia: 29 * 60_000, Development: 60_000 },
      distractionMs: 29 * 60_000,
      collaborationMs: 30 * 60_000,
      outsideWorkHoursMs: 60 * 60_000,
      outsideWorkHoursDays: 1,
      scheduledWorkdayCount: 1,
      scheduledWorkdayActiveMs: 60 * 60_000
    });
  });
});
