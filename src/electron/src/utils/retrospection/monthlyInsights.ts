/**
 * Derivations for the monthly retrospection: self-report insights (including a statistical
 * comparison with what happened in the hour before each answer), user-input insights and the
 * highlight tiles. Nothing here implies causality.
 */
import { getMinuteOfWorkdayDate, parseLocalDateKey } from '../../../shared/retrospection/Month';
import type {
  MonthlyRetrospectionDashboard,
  MonthlySelfReportQuestion,
  RetrospectionDailyAggregate,
  SelfReportContext
} from './monthlyTypes';
import {
  formatHourKey,
  MIN_SELF_REPORT_ANSWERS,
  NON_ACTIVITY_GROUPS,
  WEEKDAY_SHORT_LABELS
} from './monthly';
import { mannWhitneyU } from './statistics';
import { formatDurationShort } from './utils';

const WEEKDAY_LONG_LABELS = [
  'Sundays',
  'Mondays',
  'Tuesdays',
  'Wednesdays',
  'Thursdays',
  'Fridays',
  'Saturdays'
];

/** Buckets with fewer answers than this are not shown, to avoid over-reading a few answers. */
export const MIN_ANSWERS_PER_BUCKET = 3;

export interface RatingBucket {
  key: string;
  label: string;
  mean: number | null;
  count: number;
}

export interface SelfReportInsights {
  question: MonthlySelfReportQuestion;
  mean: number | null;
  responseRate: number | null;
  distribution: Array<{ value: number; count: number }>;
  byHour: RatingBucket[];
  byWeekday: RatingBucket[];
}

function mean(values: number[]): number | null {
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function toBucket(key: string, label: string, values: number[]): RatingBucket {
  return {
    key,
    label,
    count: values.length,
    mean: values.length >= MIN_ANSWERS_PER_BUCKET ? mean(values) : null
  };
}

/** How one question was answered this month: distribution and averages by hour and weekday. */
export function buildSelfReportInsights(
  question: MonthlySelfReportQuestion,
  weekdays: number[],
  [startHour, endHour]: [number, number]
): SelfReportInsights {
  const answers = question.answers;
  const total = question.answeredCount + question.skippedCount;

  const distribution = Array.from({ length: question.scale }, (_, index) => ({
    value: index + 1,
    count: answers.filter((answer) => Math.round(answer.value) === index + 1).length
  }));

  const valuesByHour = new Map<number, number[]>();
  const valuesByWeekday = new Map<number, number[]>();
  answers.forEach((answer) => {
    const hour = Math.floor(getMinuteOfWorkdayDate(new Date(answer.promptedAt), answer.date) / 60);
    valuesByHour.set(hour, [...(valuesByHour.get(hour) ?? []), answer.value]);
    const weekday = parseLocalDateKey(answer.date).getDay();
    valuesByWeekday.set(weekday, [...(valuesByWeekday.get(weekday) ?? []), answer.value]);
  });
  const byHour: RatingBucket[] = [];
  for (let hour = startHour; hour < endHour; hour++) {
    byHour.push(toBucket(String(hour), formatHourKey(hour), valuesByHour.get(hour) ?? []));
  }
  const byWeekday = weekdays.map((weekday) =>
    toBucket(String(weekday), WEEKDAY_SHORT_LABELS[weekday], valuesByWeekday.get(weekday) ?? [])
  );

  return {
    question,
    mean: mean(answers.map((answer) => answer.value)),
    responseRate: total ? question.answeredCount / total : null,
    distribution,
    byHour,
    byWeekday
  };
}

// ---------------------------------------------------------------------------------------------
// Self-reports vs. the hour before each answer
// ---------------------------------------------------------------------------------------------

/** Each half of a comparison needs at least this many answers to be tested. */
export const MIN_ANSWERS_PER_SIDE = 5;
/** Differences are only reported when a Mann-Whitney U test gives p below this. */
export const SIGNIFICANCE_LEVEL = 0.05;
export const MAX_SELF_REPORT_HIGHLIGHTS = 4;
/** Hours with less activity than this have too little behavior to describe. */
const MIN_ACTIVE_MINUTES_FOR_CONTEXT = 15;

/**
 * How one side of a comparison is described: `lead` opens the sentence ("When you typed more than
 * usual, …"), `trail` names it at the end ("… compared to 4.4 when typing less").
 */
export interface ComparisonSideWording {
  lead: string;
  trail: string;
}

export interface RatingComparison {
  id: string;
  low: { mean: number; count: number };
  high: { mean: number; count: number };
  wording: { low: ComparisonSideWording; high: ComparisonSideWording };
  /** Where the answers were split, e.g. "81 keystrokes per active minute"; `null` for none vs. some. */
  splitLabel: string | null;
  /** Two-sided p-value of a Mann-Whitney U test between both halves. */
  pValue: number;
}

/**
 * Splits the answers into a "low" and "high" half of a measure of the hour before (at its median,
 * or at a fixed threshold) and tests whether the answers differ between both halves.
 */
function compare(
  id: string,
  wording: RatingComparison['wording'],
  formatSplit: ((split: number) => string) | null,
  pairs: Array<{ measure: number; value: number }>,
  threshold?: number
): RatingComparison | null {
  if (pairs.length < MIN_ANSWERS_PER_SIDE * 2) return null;
  const split = threshold ?? median(pairs.map((pair) => pair.measure));
  const low = pairs.filter((pair) => pair.measure <= split).map((pair) => pair.value);
  const high = pairs.filter((pair) => pair.measure > split).map((pair) => pair.value);
  if (low.length < MIN_ANSWERS_PER_SIDE || high.length < MIN_ANSWERS_PER_SIDE) return null;
  return {
    id,
    low: { mean: mean(low)!, count: low.length },
    high: { mean: mean(high)!, count: high.length },
    wording,
    splitLabel: formatSplit ? formatSplit(split) : null,
    pValue: mannWhitneyU(low, high)
  };
}

const formatRounded = (value: number): string => Math.round(value).toLocaleString();

/** Often half the hours have no email, chat or meetings at all: then it's none vs. some. */
function collaborationComparison(
  pairs: Array<{ measure: number; value: number }>
): RatingComparison | null {
  const usual = pairs.length ? median(pairs.map((pair) => pair.measure)) : 0;
  return usual > 0
    ? compare(
        'collaboration',
        {
          high: {
            lead: 'you spent more time than usual on email, chat or meetings',
            trail: 'spending more time on them'
          },
          low: {
            lead: 'you spent less time than usual on email, chat or meetings',
            trail: 'spending less time on them'
          }
        },
        (splitMs) => formatDurationShort(splitMs),
        pairs
      )
    : compare(
        'collaboration',
        {
          high: { lead: 'you had email, chat or meetings', trail: 'having some' },
          low: { lead: 'you had no email, chat or meetings', trail: 'having none' }
        },
        null,
        pairs
      );
}

/**
 * Compares the answers to a question by what happened in the hour before each of them. Meant to
 * run over several months of answers (see `MonthlySelfReportPatterns`), as a single month rarely
 * has enough answers for a reliable test.
 */
export function buildSelfReportComparisons(
  question: MonthlySelfReportQuestion,
  contexts: SelfReportContext[],
  keyDetailsEnabled: boolean
): RatingComparison[] {
  const contextByPrompt = new Map(contexts.map((context) => [context.promptedAt, context]));
  const withContext = question.answers.flatMap((answer) => {
    const context = contextByPrompt.get(answer.promptedAt);
    return context ? [{ value: answer.value, context }] : [];
  });

  const pairs = (measure: (context: SelfReportContext) => number | null) =>
    withContext
      .map(({ value, context }) => ({ measure: measure(context), value }))
      .filter((pair): pair is { measure: number; value: number } => pair.measure !== null);
  const activeOnly = (measure: (context: SelfReportContext) => number) => (c: SelfReportContext) =>
    c.activeMinutes >= MIN_ACTIVE_MINUTES_FOR_CONTEXT ? measure(c) : null;

  return [
    compare(
      'switches',
      {
        high: { lead: 'you switched apps more than usual', trail: 'switching more' },
        low: { lead: 'you switched apps less than usual', trail: 'switching less' }
      },
      (perMinute) => `${formatRounded(perMinute * 60)} app switches per active hour`,
      pairs(activeOnly((c) => c.switchCount / c.activeMinutes))
    ),
    compare(
      'distraction',
      {
        high: { lead: 'you used social media or browsed unrelated sites', trail: 'using them' },
        low: {
          lead: "you didn't use social media or browse unrelated sites",
          trail: 'not using them'
        }
      },
      null,
      pairs(activeOnly((c) => c.distractionMs)),
      0
    ),
    collaborationComparison(pairs(activeOnly((c) => c.collaborationMs))),
    compare(
      'activeTime',
      {
        high: { lead: 'you were at the computer more than usual', trail: 'being at it more' },
        low: { lead: 'you were at the computer less than usual', trail: 'being at it less' }
      },
      (minutes) => `${formatDurationShort(minutes * 60_000)} active`,
      pairs((c) => c.activeMinutes)
    ),
    compare(
      'typing',
      {
        high: { lead: 'you typed more than usual', trail: 'typing more' },
        low: { lead: 'you typed less than usual', trail: 'typing less' }
      },
      (perMinute) => `${formatRounded(perMinute)} keystrokes per active minute`,
      pairs(activeOnly((c) => c.keysTotal / c.activeMinutes))
    ),
    keyDetailsEnabled
      ? compare(
          'corrections',
          {
            high: { lead: 'you corrected more than usual', trail: 'correcting more' },
            low: { lead: 'you corrected less than usual', trail: 'correcting less' }
          },
          (ratio) => `${formatRounded(ratio * 100)}% of keystrokes being backspace or delete`,
          pairs((c) => (c.keysTotal >= 100 && c.keysDelete > 0 ? c.keysDelete / c.keysTotal : null))
        )
      : null
  ].filter((comparison): comparison is RatingComparison => comparison !== null);
}

/** One statistically significant finding, phrased from the side with the higher answers. */
export interface SelfReportHighlight {
  id: string;
  higherWording: ComparisonSideWording;
  lowerWording: ComparisonSideWording;
  splitLabel: string | null;
  higher: { mean: number; count: number };
  lower: { mean: number; count: number };
  pValue: number;
}

/** The significant comparisons (p < 0.05), most significant first. */
export function getSelfReportHighlights(comparisons: RatingComparison[]): SelfReportHighlight[] {
  return comparisons
    .filter((comparison) => comparison.pValue < SIGNIFICANCE_LEVEL)
    .sort((a, b) => a.pValue - b.pValue)
    .slice(0, MAX_SELF_REPORT_HIGHLIGHTS)
    .map((comparison) => {
      const lowIsHigher = comparison.low.mean >= comparison.high.mean;
      return {
        id: comparison.id,
        higherWording: lowIsHigher ? comparison.wording.low : comparison.wording.high,
        lowerWording: lowIsHigher ? comparison.wording.high : comparison.wording.low,
        splitLabel: comparison.splitLabel,
        higher: lowIsHigher ? comparison.low : comparison.high,
        lower: lowIsHigher ? comparison.high : comparison.low,
        pValue: comparison.pValue
      };
    });
}

export function getVisibleSelfReportQuestions(
  dashboard: MonthlyRetrospectionDashboard
): MonthlySelfReportQuestion[] {
  return dashboard.selfReportQuestions.filter(
    (question) => question.answeredCount >= MIN_SELF_REPORT_ANSWERS
  );
}

// ---------------------------------------------------------------------------------------------
// User input
// ---------------------------------------------------------------------------------------------

/** A standard manuscript page has about 1,800 characters. */
const CHARACTERS_PER_PAGE = 1_800;
/** An average novel has about 90,000 words, roughly 500,000 characters. */
const CHARACTERS_PER_NOVEL = 500_000;
/** Assumes ~96 pixels per inch, so the distance is a rough approximation. */
const CENTIMETERS_PER_PIXEL = 2.54 / 96;
/** Lines scrolled per screen height (approximation). */
const LINES_PER_SCREEN = 40;
/** A marathon is 42.195 km. */
const MARATHON_METERS = 42_195;
/** The Eiffel Tower is about 330 m tall. */
const EIFFEL_TOWER_METERS = 330;
/** Physical height of one screen (approximation for a typical laptop or monitor). */
const SCREEN_HEIGHT_METERS = 0.3;

export interface GroupInputRate {
  group: string;
  activeMinutes: number;
  keysPerMinute: number;
  clicksPerMinute: number;
}

export interface InputInsights {
  keysTotal: number;
  keysDelete: number;
  clickTotal: number;
  pages: number;
  novelShare: number;
  mouseKilometers: number;
  /** Mouse distance in marathons. */
  marathons: number;
  scrollScreens: number;
  /** Scrolled screen heights stacked up, in Eiffel Towers. */
  eiffelTowers: number;
  /** Backspace and delete keystrokes as pages of text. */
  pagesErased: number;
  deleteRatio: number | null;
  groupRates: GroupInputRate[];
}

/**
 * A playful equivalent: below one as a share ("62% of a marathon"), from one on as a count, with
 * one decimal below ten ("1.5 novels") and whole numbers from ten on ("12 pages").
 */
export function formatEquivalent(
  value: number,
  { singular, plural, ofOne }: { singular: string; plural: string; ofOne: string }
): string {
  if (value < 1) return `${Math.max(1, Math.round(value * 100))}% of ${ofOne}`;
  const rounded = value < 10 ? Math.round(value * 10) / 10 : Math.round(value);
  return `${rounded.toLocaleString('en-US')} ${rounded === 1 ? singular : plural}`;
}

export function buildInputInsights(days: RetrospectionDailyAggregate[]): InputInsights {
  const totals = days.reduce(
    (sum, day) => ({
      keysTotal: sum.keysTotal + day.input.keysTotal,
      keysDelete: sum.keysDelete + day.input.keysDelete,
      clickTotal: sum.clickTotal + day.input.clickTotal,
      movedDistance: sum.movedDistance + day.input.movedDistance,
      scrollDelta: sum.scrollDelta + day.input.scrollDelta
    }),
    { keysTotal: 0, keysDelete: 0, clickTotal: 0, movedDistance: 0, scrollDelta: 0 }
  );

  const groupTotals = new Map<string, { activeMinutes: number; keys: number; clicks: number }>();
  days.forEach((day) =>
    Object.entries(day.groupInput).forEach(([group, input]) => {
      const entry = groupTotals.get(group) ?? { activeMinutes: 0, keys: 0, clicks: 0 };
      entry.activeMinutes += input.activeMinutes;
      entry.keys += input.keysTotal;
      entry.clicks += input.clickTotal;
      groupTotals.set(group, entry);
    })
  );

  // Days with typing but not a single backspace/delete were recorded without key details.
  const daysWithKeyDetails = days.filter((day) => day.input.keysDelete > 0);
  const keysWithDetails = daysWithKeyDetails.reduce((sum, day) => sum + day.input.keysTotal, 0);

  return {
    keysTotal: totals.keysTotal,
    keysDelete: totals.keysDelete,
    clickTotal: totals.clickTotal,
    pages: totals.keysTotal / CHARACTERS_PER_PAGE,
    novelShare: totals.keysTotal / CHARACTERS_PER_NOVEL,
    mouseKilometers: (totals.movedDistance * CENTIMETERS_PER_PIXEL) / 100_000,
    marathons: (totals.movedDistance * CENTIMETERS_PER_PIXEL) / 100 / MARATHON_METERS,
    scrollScreens: totals.scrollDelta / LINES_PER_SCREEN,
    eiffelTowers:
      ((totals.scrollDelta / LINES_PER_SCREEN) * SCREEN_HEIGHT_METERS) / EIFFEL_TOWER_METERS,
    pagesErased: totals.keysDelete / CHARACTERS_PER_PAGE,
    deleteRatio: keysWithDetails ? totals.keysDelete / keysWithDetails : null,
    groupRates: Array.from(groupTotals.entries())
      .filter(([group, entry]) => entry.activeMinutes >= 30 && !NON_ACTIVITY_GROUPS.has(group))
      .map(([group, entry]) => ({
        group,
        activeMinutes: entry.activeMinutes,
        keysPerMinute: entry.keys / entry.activeMinutes,
        clicksPerMinute: entry.clicks / entry.activeMinutes
      }))
      .sort((a, b) => b.keysPerMinute - a.keysPerMinute)
  };
}

// ---------------------------------------------------------------------------------------------
// Highlights
// ---------------------------------------------------------------------------------------------

export interface SelfReportPeak {
  insights: SelfReportInsights;
  /** Weekday with the highest average answer (key = weekday index). */
  weekday: RatingBucket;
}

function highestBucket(buckets: RatingBucket[]): RatingBucket | null {
  return (
    buckets.filter((bucket) => bucket.mean !== null).sort((a, b) => b.mean! - a.mean!)[0] ?? null
  );
}

/** The weekday on which the first rated question was answered highest. */
export function getSelfReportPeak(insights: SelfReportInsights[]): SelfReportPeak | null {
  const rated = insights.find((entry) => entry.mean !== null);
  if (!rated) return null;
  const weekday = highestBucket(rated.byWeekday);
  return weekday ? { insights: rated, weekday } : null;
}

export function getWeekdayPluralLabel(weekday: number): string {
  return WEEKDAY_LONG_LABELS[weekday];
}
