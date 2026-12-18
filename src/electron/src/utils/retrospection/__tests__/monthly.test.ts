import { describe, expect, test } from '@jest/globals';
import type { RetrospectionDailyAggregate } from '../monthlyTypes';
import {
  buildHourWeekdayGrid,
  buildWeekdayProfile,
  getGroupShareDeltas,
  getHourRange,
  getMonthlyKpis,
  getOutsideWorkHoursSummary,
  getVisibleWeekdays,
  getRegularDays,
  getRegularGridBounds,
  getScheduledWorkdays,
  getTypicalDaySpan,
  isRegularHourCell,
  getVisitSummary
} from '../monthly';
import { buildActivityBreakdown } from '../utils';
import {
  getMonthDateKeys,
  getWorkdayDateKey,
  shiftMonthKey
} from '../../../../shared/retrospection/Month';
import type { WorkHoursDto } from '../../../../shared/dto/WorkHoursDto';

const HOUR = 60 * 60_000;

function day(
  date: string,
  overrides: Partial<RetrospectionDailyAggregate> = {}
): RetrospectionDailyAggregate {
  const [y, m, d] = date.split('-').map(Number);
  return {
    date,
    weekday: new Date(y, m - 1, d).getDay(),
    activeDurationMs: 0,
    longestActivePeriodMs: 0,
    firstActiveMinute: null,
    lastActiveMinute: null,
    groupDurationsMs: {},
    hourlyGroupDurationsMs: {},
    hourlyActiveMinutes: {},
    outsideWorkHoursMs: null,
    isWorkingDay: null,
    distraction: {
      durationMs: 0,
      visitCount: 0,
      quickVisitCount: 0,
      visitDurationMs: 0,
      quickVisitDurationMs: 0,
      precedingGroups: {}
    },
    collaboration: {
      durationMs: 0,
      visitCount: 0,
      quickVisitCount: 0,
      visitDurationMs: 0,
      quickVisitDurationMs: 0,
      precedingGroups: {}
    },
    input: { keysTotal: 0, keysDelete: 0, clickTotal: 0, movedDistance: 0, scrollDelta: 0 },
    hourlyKeystrokes: {},
    groupInput: {},
    selfReportContexts: [],
    ...overrides
  };
}

const schedule: WorkHoursDto = {
  monday: { startTime: '09:00', endTime: '17:30', isWorking: true },
  tuesday: { startTime: '08:00', endTime: '17:00', isWorking: true },
  wednesday: { startTime: '09:00', endTime: '17:00', isWorking: true },
  thursday: { startTime: '09:00', endTime: '17:00', isWorking: true },
  friday: { startTime: '09:00', endTime: '17:00', isWorking: true },
  saturday: { startTime: '06:00', endTime: '22:00', isWorking: false },
  sunday: { startTime: '06:00', endTime: '22:00', isWorking: false }
};

describe('month helpers', () => {
  test('lists days up to today and shifts months across years', () => {
    expect(getMonthDateKeys('2026-11', new Date(2026, 10, 3, 12))).toEqual([
      '2026-11-01',
      '2026-11-02',
      '2026-11-03'
    ]);
    expect(getMonthDateKeys('2026-12', new Date(2026, 10, 3))).toEqual([]);
    expect(getMonthDateKeys('2026-02', new Date(2027, 0, 1))).toHaveLength(28);
    expect(shiftMonthKey('2026-01', -1)).toBe('2025-12');
    expect(shiftMonthKey('2026-12', 1)).toBe('2027-01');
  });

  test('assigns timestamps before the cutoff hour to the previous workday', () => {
    expect(getWorkdayDateKey(new Date(2026, 10, 3, 1, 30))).toBe('2026-11-02');
    expect(getWorkdayDateKey(new Date(2026, 10, 3, 4, 0))).toBe('2026-11-03');
  });
});

describe('monthly derivations', () => {
  test('shows weekend columns only when the weekend was used', () => {
    const weekdaysOnly = [day('2026-11-02', { activeDurationMs: HOUR }), day('2026-11-07')];
    expect(getVisibleWeekdays(weekdaysOnly)).toEqual([1, 2, 3, 4, 5]);
    const withWeekend = [...weekdaysOnly, day('2026-11-08', { activeDurationMs: HOUR })];
    expect(getVisibleWeekdays(withWeekend)).toEqual([1, 2, 3, 4, 5, 6, 0]);
  });

  test('uses work hours as the default hour range and widens it to hours with activity', () => {
    expect(getHourRange([], null)).toEqual([8, 17]);
    expect(getHourRange([], schedule)).toEqual([8, 18]);
    const strayMinutes = day('2026-11-03', { hourlyActiveMinutes: { 7: 5, 25: 10 } });
    expect(getHourRange([strayMinutes], schedule)).toEqual([8, 26]);
    const earlyBird = day('2026-11-04', { hourlyActiveMinutes: { 6: 12 } });
    expect(getHourRange([earlyBird], schedule)).toEqual([6, 18]);
  });

  test('computes KPIs, weekday profiles and the dominant activity per hour', () => {
    const days = [
      day('2026-11-02', {
        activeDurationMs: 6 * HOUR,
        longestActivePeriodMs: 2 * HOUR,
        groupDurationsMs: { Development: 4 * HOUR, Email: 2 * HOUR },
        hourlyActiveMinutes: { 9: 60 },
        hourlyGroupDurationsMs: { 9: { Development: 40 * 60_000, Email: 20 * 60_000 } }
      }),
      day('2026-11-09', {
        activeDurationMs: 2 * HOUR,
        longestActivePeriodMs: 3 * HOUR,
        groupDurationsMs: { Development: 2 * HOUR },
        hourlyActiveMinutes: { 9: 30 },
        hourlyGroupDurationsMs: { 9: { Email: 30 * 60_000 } }
      }),
      day('2026-11-03')
    ];

    const kpis = getMonthlyKpis(days);
    expect(kpis.activeDays).toBe(2);
    expect(kpis.averageActiveMsPerActiveDay).toBe(4 * HOUR);
    expect(kpis.mostActiveDay?.date).toBe('2026-11-02');
    expect(kpis.longestActivePeriodDay?.date).toBe('2026-11-09');

    const [monday, tuesday] = buildWeekdayProfile(days, [1, 2]);
    expect(monday.activeDays).toBe(2);
    expect(monday.averageGroupDurationsMs).toEqual({ Development: 3 * HOUR, Email: HOUR });
    expect(tuesday.activeDays).toBe(0);

    const [[cell]] = buildHourWeekdayGrid(days, [1], [9, 10]);
    expect(cell.averageActiveMinutes).toBe(45);
    expect(cell.groups[0]).toEqual({ group: 'Email', durationMs: 50 * 60_000 });
  });

  test('summarizes outside work hours, distraction and collaboration', () => {
    const days = [
      day('2026-11-02', {
        activeDurationMs: 4 * HOUR,
        outsideWorkHoursMs: HOUR,
        isWorkingDay: true,
        groupDurationsMs: { SocialMedia: HOUR / 2, Email: HOUR, Meeting: HOUR },
        distraction: {
          durationMs: HOUR / 2,
          visitCount: 3,
          quickVisitCount: 2,
          visitDurationMs: HOUR / 2,
          quickVisitDurationMs: 2 * 60_000,
          precedingGroups: { Development: 2, Email: 1 }
        }
      }),
      day('2026-11-07', { activeDurationMs: HOUR, outsideWorkHoursMs: HOUR, isWorkingDay: false }),
      day('2026-11-03', { outsideWorkHoursMs: 0, isWorkingDay: true })
    ];

    expect(getOutsideWorkHoursSummary(days)).toEqual({
      totalMs: 2 * HOUR,
      dayCount: 2,
      nonWorkingDayCount: 1
    });
    const distraction = getVisitSummary(days, 'distraction');
    expect(distraction.durationMs).toBe(HOUR / 2);
    expect(distraction.shareOfActiveTime).toBeCloseTo(0.1);
    expect(distraction.quickVisitDurationMs).toBe(2 * 60_000);
    expect(distraction.longVisitDurationMs).toBe(HOUR / 2 - 2 * 60_000);
    expect(distraction.topPrecedingGroups[0]).toEqual({ group: 'Development', count: 2 });
    const collaboration = getVisitSummary(days, 'collaboration');
    expect(collaboration.durationMs).toBe(2 * HOUR);
    expect(collaboration.groupDurationsMs.map((g) => g.group)).toEqual(['Email', 'Meeting']);
  });

  test('compares activity shares with the previous month in percentage points', () => {
    const deltas = getGroupShareDeltas(
      { Development: 3 * HOUR, Email: HOUR },
      {
        month: '2026-10',
        throughDayOfMonth: null,
        activeDays: 1,
        workdays: 1,
        activeDurationMs: 4 * HOUR,
        groupDurationsMs: { Development: 2 * HOUR, Email: 2 * HOUR },
        distractionMs: 0,
        collaborationMs: 2 * HOUR,
        outsideWorkHoursMs: null,
        outsideWorkHoursDays: 0,
        scheduledWorkdayCount: 0,
        scheduledWorkdayActiveMs: 0
      }
    );
    expect(deltas.Development).toBeCloseTo(25);
    expect(deltas.Email).toBeCloseTo(-25);
    expect(getGroupShareDeltas({ Development: HOUR }, null)).toEqual({});
  });

  test('builds the activity breakdown from group totals', () => {
    const breakdown = buildActivityBreakdown(
      new Map([
        ['Development', 6 * HOUR],
        ['Email', 3 * HOUR],
        ['Other', HOUR]
      ])
    );
    expect(breakdown.map((entry) => entry.type)).toEqual(['Development', 'Email']);
    expect(breakdown[0].percentage).toBeCloseTo(0.6);
  });
});

test('derives the typical start and end of an active day', () => {
  const days = [
    day('2026-11-02', {
      firstActiveMinute: 8 * 60,
      lastActiveMinute: 17 * 60,
      activeDurationMs: 6 * HOUR
    }),
    day('2026-11-03', {
      firstActiveMinute: 9 * 60,
      lastActiveMinute: 25 * 60,
      activeDurationMs: 6 * HOUR
    }),
    day('2026-11-04', {
      firstActiveMinute: 7 * 60,
      lastActiveMinute: 18 * 60,
      activeDurationMs: 6 * HOUR
    }),
    day('2026-11-05')
  ];
  expect(getTypicalDaySpan(days)).toEqual({ start: 8 * 60, end: 18 * 60, dayCount: 3 });
  expect(getTypicalDaySpan([day('2026-11-05')])).toBeNull();
});

test('leaves short days out of the typical day', () => {
  const workday = (date: string, first: number, last: number, hours: number) =>
    day(date, {
      activeDurationMs: hours * HOUR,
      firstActiveMinute: first * 60,
      lastActiveMinute: last * 60
    });
  const days = [
    workday('2026-11-02', 8, 17, 7),
    workday('2026-11-03', 9, 18, 7),
    workday('2026-11-04', 8, 18, 6),
    // Quick evening check-ins on days off.
    workday('2026-11-07', 20, 21, 0.3),
    workday('2026-11-08', 21, 22, 0.2)
  ];
  expect(getTypicalDaySpan(days)).toEqual({ start: 8 * 60, end: 18 * 60, dayCount: 3 });
});

test('leaves days off with only a little activity out of the weekday averages', () => {
  const monday = (date: string, hours: number) =>
    day(date, { activeDurationMs: hours * HOUR, groupDurationsMs: { Development: hours * HOUR } });
  // May 2026: two regular Mondays, plus a day off and a holiday with a quick check-in.
  const days = [
    monday('2026-05-04', 0.7),
    monday('2026-05-11', 8.6),
    monday('2026-05-18', 6.8),
    monday('2026-05-25', 1.2),
    day('2026-05-12', { activeDurationMs: 6 * HOUR }),
    day('2026-05-13', { activeDurationMs: 7 * HOUR })
  ];
  expect(getRegularDays(days).map((entry) => entry.date)).toEqual([
    '2026-05-11',
    '2026-05-18',
    '2026-05-12',
    '2026-05-13'
  ]);
  const [mondayProfile] = buildWeekdayProfile(days, [1]);
  expect(mondayProfile.activeDays).toBe(2);
  expect(mondayProfile.averageTotalMs).toBeCloseTo(7.7 * HOUR);
});

test('colors only hours that are regularly active', () => {
  const tuesday = (date: string, minutesAt22: number) =>
    day(date, { hourlyActiveMinutes: { 22: minutesAt22 } });
  const once = buildHourWeekdayGrid(
    [tuesday('2026-11-03', 45), tuesday('2026-11-10', 0), tuesday('2026-11-17', 0)],
    [2],
    [22, 23]
  )[0][0];
  expect(once.activeDayCount).toBe(1);
  expect(isRegularHourCell(once)).toBe(false);

  const brief = buildHourWeekdayGrid(
    [tuesday('2026-11-03', 5), tuesday('2026-11-10', 5), tuesday('2026-11-17', 5)],
    [2],
    [22, 23]
  )[0][0];
  expect(isRegularHourCell(brief)).toBe(false);

  const regular = buildHourWeekdayGrid(
    [tuesday('2026-11-03', 30), tuesday('2026-11-10', 20), tuesday('2026-11-17', 0)],
    [2],
    [22, 23]
  )[0][0];
  expect(isRegularHourCell(regular)).toBe(true);

  // Early in the month a single Tuesday so far is enough.
  const firstWeek = buildHourWeekdayGrid([tuesday('2026-11-03', 30)], [2], [22, 23])[0][0];
  expect(isRegularHourCell(firstWeek)).toBe(true);
});

test('pattern grids only widen for regularly active hours and weekends', () => {
  const active = (date: string, minutes: Record<number, number>) =>
    day(date, { hourlyActiveMinutes: minutes });
  const days = [
    // Regular early starts on Thursdays …
    active('2026-11-05', { 7: 30, 10: 40 }),
    active('2026-11-12', { 7: 20, 10: 40 }),
    // … but only a one-off late evening and a single Saturday.
    active('2026-11-03', { 22: 50, 25: 30 }),
    active('2026-11-07', { 11: 45 }),
    // The other Tuesdays and Saturdays of the month, without activity at those hours.
    active('2026-11-10', {}),
    active('2026-11-17', {}),
    active('2026-11-14', {}),
    active('2026-11-21', {})
  ];
  const bounds = getRegularGridBounds(days, [1, 2, 3, 4, 5, 6, 0], [7, 26], null);
  expect(bounds.hourRange).toEqual([7, 17]);
  expect(bounds.weekdays).toEqual([1, 2, 3, 4, 5]);
});

test('averages workdays per the work schedule, without days off', () => {
  const days = [
    day('2026-05-11', { activeDurationMs: 8 * HOUR, isWorkingDay: true }),
    day('2026-05-12', { activeDurationMs: 7 * HOUR, isWorkingDay: true }),
    // A quick check on a vacation day and some weekend work.
    day('2026-05-13', { activeDurationMs: 0.2 * HOUR, isWorkingDay: true }),
    day('2026-05-16', { activeDurationMs: 3 * HOUR, isWorkingDay: false })
  ];
  expect(getScheduledWorkdays(days).map((entry) => entry.date)).toEqual([
    '2026-05-11',
    '2026-05-12'
  ]);
  // Without a work schedule, all regular days count.
  const withoutSchedule = days.map((entry) => ({ ...entry, isWorkingDay: null }));
  expect(getScheduledWorkdays(withoutSchedule)).toHaveLength(3);
});

test('weekday profile has the typical span, hourly mix and outside work hours', () => {
  const mondays = [
    day('2026-11-02', {
      activeDurationMs: 6 * HOUR,
      firstActiveMinute: 8 * 60,
      lastActiveMinute: 18 * 60,
      outsideWorkHoursMs: HOUR,
      hourlyActiveMinutes: { 8: 40, 12: 10 },
      hourlyGroupDurationsMs: { 8: { Development: 30 * 60_000, Idle: 5 * 60_000 } }
    }),
    day('2026-11-09', {
      activeDurationMs: 6 * HOUR,
      firstActiveMinute: 9 * 60,
      lastActiveMinute: 17 * 60,
      outsideWorkHoursMs: 0,
      hourlyActiveMinutes: { 8: 20 },
      hourlyGroupDurationsMs: { 8: { Email: 20 * 60_000 } }
    })
  ];
  const [profile] = buildWeekdayProfile(mondays, [1]);
  expect(profile.typicalStart).toBe(8.5 * 60);
  expect(profile.typicalEnd).toBe(17.5 * 60);
  expect(profile.averageOutsideWorkHoursMs).toBe(HOUR / 2);
  expect(profile.hours.map((hour) => hour.hour)).toEqual([8, 12]);
  expect(profile.hours[0].averageActiveMinutes).toBe(30);
  expect(profile.hours[0].averageGroupDurationsMs).toEqual({
    Development: 15 * 60_000,
    Email: 10 * 60_000
  });

  const [withoutWorkHours] = buildWeekdayProfile(
    mondays.map((entry) => ({ ...entry, outsideWorkHoursMs: null })),
    [1]
  );
  expect(withoutWorkHours.averageOutsideWorkHoursMs).toBeNull();
});
