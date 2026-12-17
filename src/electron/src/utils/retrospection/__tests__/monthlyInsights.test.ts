import { describe, expect, test } from '@jest/globals';
import type {
  MonthlySelfReportQuestion,
  RetrospectionDailyAggregate,
  SelfReportContext
} from '../monthlyTypes';
import {
  buildInputInsights,
  formatEquivalent,
  buildSelfReportComparisons,
  buildSelfReportInsights,
  getSelfReportHighlights,
  getSelfReportPeak,
  type SelfReportInsights
} from '../monthlyInsights';
import { formatDurationShort } from '../utils';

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

function context(promptedAt: number, overrides: Partial<SelfReportContext>): SelfReportContext {
  return {
    promptedAt,
    activeMinutes: 50,
    groupDurationsMs: { Development: 40 * 60_000 },
    switchCount: 2,
    distractionMs: 0,
    collaborationMs: 0,
    keysTotal: 1000,
    keysDelete: 50,
    ...overrides
  };
}

test('formats monthly durations without minutes from one hour on', () => {
  expect(formatDurationShort(45 * 60_000)).toBe('45 mins');
  expect(formatDurationShort(HOUR)).toBe('1 hr');
  expect(formatDurationShort(141.6 * HOUR)).toBe('142 hrs');
});

describe('self-report insights', () => {
  // Six answers on Monday 2 Nov 2026 at 09:00–14:00: high after focused coding, low after distraction.
  const times = [9, 10, 11, 12, 13, 14].map((hour) => new Date(2026, 10, 2, hour).getTime());
  const values = [6, 6, 5, 3, 2, 3];
  const question: MonthlySelfReportQuestion = {
    id: '7|Productive?',
    question: 'Productive?',
    scale: 7,
    responseOptions: ['low', 'mid', 'high'],
    answeredCount: 6,
    skippedCount: 2,
    dailyMeans: {},
    answers: times.map((promptedAt, index) => ({
      promptedAt,
      date: '2026-11-02',
      value: values[index]
    }))
  };

  test('builds the distribution, response rate and time-of-day buckets', () => {
    const insights = buildSelfReportInsights(question, [1, 2, 3, 4, 5], [8, 16]);
    expect(insights.responseRate).toBeCloseTo(0.75);
    expect(insights.mean).toBeCloseTo(25 / 6);
    expect(insights.distribution.map((entry) => entry.count)).toEqual([0, 1, 2, 0, 1, 2, 0]);
    // Each hour has a single answer, which is below the minimum, so no hourly average is shown.
    expect(insights.byHour.every((bucket) => bucket.mean === null)).toBe(true);
    expect(insights.byWeekday[0]).toMatchObject({ label: 'Mon', count: 6 });
  });
});

describe('self-report patterns', () => {
  // 16 answers over several days: calm hours (few switches, no distraction) were rated higher.
  const times = Array.from({ length: 16 }, (_, index) =>
    new Date(2026, 9, 1 + index, 10).getTime()
  );
  const values = [6, 6, 5, 6, 7, 6, 5, 6, 2, 3, 3, 2, 3, 2, 4, 3];
  const contexts = times.map((time, index) =>
    index < 8
      ? context(time, { switchCount: 1 + (index % 3) })
      : context(time, { switchCount: 20 + index, distractionMs: 15 * 60_000 })
  );
  const question: MonthlySelfReportQuestion = {
    id: '7|Productive?',
    question: 'Productive?',
    scale: 7,
    responseOptions: [],
    answeredCount: 16,
    skippedCount: 0,
    dailyMeans: {},
    answers: times.map((promptedAt, index) => ({
      promptedAt,
      date: new Date(promptedAt).toISOString().slice(0, 10),
      value: values[index]
    }))
  };

  test('tests answers against the hour before them', () => {
    const comparisons = buildSelfReportComparisons(question, contexts, true);
    const switches = comparisons.find((comparison) => comparison.id === 'switches')!;
    expect(switches.low).toEqual({ mean: 47 / 8, count: 8 });
    expect(switches.high).toEqual({ mean: 22 / 8, count: 8 });
    expect(switches.pValue).toBeLessThan(0.01);
    // Identical typing everywhere: no difference to find.
    expect(comparisons.find((comparison) => comparison.id === 'typing')).toBeUndefined();
  });

  test('only reports significant differences, most significant first', () => {
    const highlights = getSelfReportHighlights(
      buildSelfReportComparisons(question, contexts, true)
    );
    expect(highlights.map((highlight) => highlight.id)).toContain('switches');
    expect(highlights[0].higherWording.lead).toMatch(
      /^(you switched apps less than usual|you didn't use social media or browse unrelated sites)$/
    );
    highlights
      .slice(1)
      .forEach((highlight, index) =>
        expect(highlight.pValue).toBeGreaterThanOrEqual(highlights[index].pValue)
      );

    // The same answers without a relation to the hour before are not reported.
    const shuffled = {
      ...question,
      answers: question.answers.map((answer, index) => ({ ...answer, value: index % 2 ? 6 : 2 }))
    };
    expect(getSelfReportHighlights(buildSelfReportComparisons(shuffled, contexts, true))).toEqual(
      []
    );
  });

  test('needs enough answers on each side', () => {
    const few = { ...question, answers: question.answers.slice(0, 9) };
    expect(buildSelfReportComparisons(few, contexts, true)).toEqual([]);
  });

  test('leaves out key-detail comparisons when key details are not collected', () => {
    const comparisons = buildSelfReportComparisons(question, contexts, false);
    expect(comparisons.some((comparison) => comparison.id === 'corrections')).toBe(false);
  });
});

test('builds input insights with fun equivalents and per-activity rates', () => {
  const insights = buildInputInsights([
    day('2026-11-02', {
      input: {
        keysTotal: 9000,
        keysDelete: 450,
        clickTotal: 300,
        movedDistance: 96 * 1000,
        scrollDelta: 400
      },
      groupInput: {
        Development: {
          activeMinutes: 60,
          keysTotal: 6000,
          clickTotal: 60,
          scrollDelta: 0,
          movedDistance: 0
        },
        Email: {
          activeMinutes: 10,
          keysTotal: 100,
          clickTotal: 50,
          scrollDelta: 0,
          movedDistance: 0
        }
      }
    }),
    // Typing without a single delete: key details were not recorded on this day.
    day('2026-11-03', {
      input: { keysTotal: 5000, keysDelete: 0, clickTotal: 0, movedDistance: 0, scrollDelta: 0 }
    })
  ]);
  expect(insights.pages).toBeCloseTo(14000 / 1800);
  expect(insights.deleteRatio).toBeCloseTo(0.05);
  expect(insights.mouseKilometers).toBeCloseTo(0.0254); // 1,000 inches
  expect(insights.marathons).toBeCloseTo(25.4 / 42_195);
  expect(insights.scrollScreens).toBe(10);
  expect(insights.eiffelTowers).toBeCloseTo((10 * 0.3) / 330);
  expect(insights.pagesErased).toBeCloseTo(insights.keysDelete / 1800);
  // Activities with less than 30 active minutes are left out.
  expect(insights.groupRates).toEqual([
    { group: 'Development', activeMinutes: 60, keysPerMinute: 100, clicksPerMinute: 1 }
  ]);
});

test('finds when a self-report was answered highest', () => {
  const bucket = (key: string, mean: number | null) => ({ key, label: key, mean, count: 3 });
  const insights = {
    mean: 4,
    byWeekday: [bucket('1', 3.5), bucket('3', 4.4), bucket('5', null)],
    byHour: [bucket('9', 4.8), bucket('14', 3.1)]
  } as unknown as SelfReportInsights;
  const peak = getSelfReportPeak([{ ...insights, mean: null }, insights]);
  expect(peak?.insights).toBe(insights);
  expect(peak?.weekday?.key).toBe('3');
  expect(getSelfReportPeak([{ ...insights, byWeekday: [], byHour: [] }])).toBeNull();
});

test('phrases playful equivalents as shares or counts', () => {
  const novels = { singular: 'novel', plural: 'novels', ofOne: 'a novel' };
  expect(formatEquivalent(0.62, novels)).toBe('62% of a novel');
  expect(formatEquivalent(0.001, novels)).toBe('1% of a novel');
  expect(formatEquivalent(1.04, novels)).toBe('1 novel');
  expect(formatEquivalent(1.46, novels)).toBe('1.5 novels');
  expect(formatEquivalent(9.94, novels)).toBe('9.9 novels');
  expect(formatEquivalent(12.4, novels)).toBe('12 novels');
});
