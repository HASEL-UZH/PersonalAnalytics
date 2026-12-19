/**
 * Weekly badges: one playful, neutral badge per week that sums up what stood out compared with the
 * user's own usual week (e.g. "AI Wizard" for more time with generative AI than usual). Badges
 * describe and never judge, so there are none for overtime, weekend work or "most hours".
 *
 * When several badges fit a week, one is drawn by a weighted lottery, seeded with the week and the
 * participant so that a week always shows the same badge. A badge that won in the weeks before is
 * less likely to win again.
 */
import { MIN_WORKDAY_ACTIVE_MS } from '../../../shared/retrospection/Month';
import type { RetrospectionWeekKey } from '../../../shared/retrospection/Week';
import type { RetrospectionDailyAggregate } from './monthlyTypes';
import { formatMinuteOfDay, NON_ACTIVITY_GROUPS } from './monthly';
import { buildInputInsights, formatEquivalent } from './monthlyInsights';
import { ACTIVITY_LABELS, formatDuration, formatDurationOneDecimal } from './utils';

/** What is known about one week. */
export interface WeeklyBadgeWeek {
  weekKey: RetrospectionWeekKey;
  /** `false` for weeks before tracking started: they are neither described nor compared with. */
  tracked: boolean;
  /**
   * Tracking started during this week (after its Monday), so little activity says nothing about
   * the week: it's neither Beach Mode nor followed by Back from the Beach.
   */
  partial?: boolean;
  /** The week's days so far (days without activity may be missing). */
  days: RetrospectionDailyAggregate[];
  /** Self-report prompts of the week; `null` when self-reports are disabled. */
  selfReports: { prompted: number; answered: number } | null;
  /** How often the user opened the retrospection or a self-report themselves. */
  usage: { retrospectionOpens: number; manualSelfReports: number };
}

export interface WeeklyBadge {
  weekKey: RetrospectionWeekKey;
  id: WeeklyBadgeId;
  name: string;
  emoji: string;
  /** Accent color of the badge (name, sticker background). */
  color: string;
  /** One-liner about the week, with the number behind the badge. */
  text: string;
  /** How the badge is awarded, for the info tip. */
  info: string;
  /** A rare, purely cosmetic golden variant. */
  shiny: boolean;
}

/**
 * Version of the badge rules, stored with each revealed badge. Increase it when the badges or
 * their rules change, so researchers can tell which rules a participant's badge came from.
 */
export const BADGE_RULES_VERSION = 1;
/** Weeks before the described one that are needed: 4 to compare with, 3 more for the cooldown. */
export const WEEKLY_BADGE_HISTORY_WEEKS = 7;
/** The usual week is the median of up to this many previous weeks. */
export const BASELINE_WEEKS = 4;
/** A previous week only counts as a usual week with at least this many workdays. */
const MIN_BASELINE_WORKDAYS = 2;
/** Comparisons need at least this many usual weeks; before that, fixed thresholds apply. */
const MIN_BASELINE_WEEK_COUNT = 2;
/** About 1 in 15 badges is shiny. */
export const SHINY_PROBABILITY = 1 / 15;

const HOUR_MS = 60 * 60_000;
/** "More than usual" needs at least this ratio to the usual week. */
const MIN_RATIO = 1.3;
/** Scores are capped so one extreme value doesn't always win the lottery. */
const MAX_SCORE = Math.log(4);
/** Score of a badge awarded by a fixed threshold (no usual week to compare with yet). */
const THRESHOLD_SCORE = 0.3;
/** Weight factors of a badge that won 1 or 2–3 weeks before. */
const COOLDOWN_LAST_WEEK = 0.3;
const COOLDOWN_EARLIER = 0.6;
const BEACH_MAX_ACTIVE_MS = 2 * HOUR_MS;

// ---------------------------------------------------------------------------------------------
// Metrics of a week
// ---------------------------------------------------------------------------------------------

interface WeekMetrics {
  tracked: boolean;
  partial: boolean;
  activeMs: number;
  workdays: number;
  groupMs: Record<string, number>;
  keys: number;
  clicks: number;
  novels: number;
  marathons: number;
  eiffelTowers: number;
  keysPerWorkday: number | null;
  clicksPerWorkday: number | null;
  mouseKmPerWorkday: number | null;
  scrollScreensPerWorkday: number | null;
  keysPerActiveMinute: number | null;
  medianLongestMs: number | null;
  longestMs: number;
  longStretchDays: number;
  quickVisits: number;
  quickVisitsPerWorkday: number | null;
  medianFirstMinute: number | null;
  medianLastMinute: number | null;
  firstMinuteSpread: number | null;
  medianMiddayGap: number | null;
  activeMsPerWorkday: number | null;
  selfReports: { prompted: number; answered: number } | null;
  usageCount: number;
  retrospectionOpens: number;
}

function median(values: number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function perWorkday(value: number, workdays: number): number | null {
  return workdays ? value / workdays : null;
}

/** Minutes without activity between 12:00 and 14:00 on a day active both before and after. */
function getMiddayGap(day: RetrospectionDailyAggregate): number | null {
  const minutes = (from: number, to: number) => {
    let sum = 0;
    for (let hour = from; hour < to; hour++) sum += day.hourlyActiveMinutes[hour] ?? 0;
    return sum;
  };
  if (!minutes(0, 12) || !minutes(14, 28)) return null;
  return 120 - minutes(12, 14);
}

function buildWeekMetrics(week: WeeklyBadgeWeek): WeekMetrics {
  const workdays = week.days.filter((day) => day.activeDurationMs >= MIN_WORKDAY_ACTIVE_MS);
  const count = workdays.length;
  const groupMs: Record<string, number> = {};
  week.days.forEach((day) =>
    Object.entries(day.groupDurationsMs).forEach(([group, ms]) => {
      groupMs[group] = (groupMs[group] ?? 0) + ms;
    })
  );
  const input = buildInputInsights(week.days);
  const inputMinutes = week.days.reduce(
    (sum, day) =>
      sum +
      Object.values(day.groupInput).reduce((daySum, group) => daySum + group.activeMinutes, 0),
    0
  );
  const quickVisits = week.days.reduce(
    (sum, day) => sum + day.distraction.quickVisitCount + day.collaboration.quickVisitCount,
    0
  );
  const firstMinutes = workdays
    .map((day) => day.firstActiveMinute)
    .filter((minute): minute is number => minute !== null);
  const lastMinutes = workdays
    .map((day) => day.lastActiveMinute)
    .filter((minute): minute is number => minute !== null);
  const activeMs = week.days.reduce((sum, day) => sum + day.activeDurationMs, 0);

  return {
    tracked: week.tracked,
    partial: week.partial ?? false,
    activeMs,
    workdays: count,
    groupMs,
    keys: input.keysTotal,
    clicks: input.clickTotal,
    novels: input.novelShare,
    marathons: input.marathons,
    eiffelTowers: input.eiffelTowers,
    keysPerWorkday: perWorkday(input.keysTotal, count),
    clicksPerWorkday: perWorkday(input.clickTotal, count),
    mouseKmPerWorkday: perWorkday(input.mouseKilometers, count),
    scrollScreensPerWorkday: perWorkday(input.scrollScreens, count),
    keysPerActiveMinute: inputMinutes >= 60 ? input.keysTotal / inputMinutes : null,
    medianLongestMs: median(workdays.map((day) => day.longestActivePeriodMs)),
    longestMs: Math.max(0, ...week.days.map((day) => day.longestActivePeriodMs)),
    longStretchDays: workdays.filter((day) => day.longestActivePeriodMs >= 90 * 60_000).length,
    quickVisits,
    quickVisitsPerWorkday: perWorkday(quickVisits, count),
    medianFirstMinute: median(firstMinutes),
    medianLastMinute: median(lastMinutes),
    firstMinuteSpread:
      firstMinutes.length >= 3 ? Math.max(...firstMinutes) - Math.min(...firstMinutes) : null,
    medianMiddayGap: median(
      workdays.map(getMiddayGap).filter((gap): gap is number => gap !== null)
    ),
    activeMsPerWorkday: perWorkday(
      workdays.reduce((sum, day) => sum + day.activeDurationMs, 0),
      count
    ),
    selfReports: week.selfReports,
    usageCount: week.usage.retrospectionOpens + week.usage.manualSelfReports,
    retrospectionOpens: week.usage.retrospectionOpens
  };
}

// ---------------------------------------------------------------------------------------------
// Badge definitions
// ---------------------------------------------------------------------------------------------

interface BadgeContext {
  week: WeekMetrics;
  /** Usual weeks to compare with; empty until there are enough. */
  baseline: WeekMetrics[];
}

type TextVars = Record<string, string>;

interface Evaluation {
  score: number;
  vars: TextVars;
}

interface BadgeDefinition {
  id: WeeklyBadgeId;
  name: string;
  emoji: string;
  color: string;
  info: string;
  texts: Array<(vars: TextVars) => string>;
  evaluate?: (context: BadgeContext) => Evaluation | null;
}

export type WeeklyBadgeId =
  | 'web-surfer'
  | 'ai-wizard'
  | 'influencer'
  | 'deep-diver'
  | 'code-whisperer'
  | 'chatterbox'
  | 'inbox-wrangler'
  | 'meeting-marathoner'
  | 'wordsmith'
  | 'master-planner'
  | 'pixel-picasso'
  | 'file-librarian'
  | 'night-owl'
  | 'early-bird'
  | 'juggler'
  | 'novelist'
  | 'mouse-marathoner'
  | 'eiffel-climber'
  | 'keyboard-pianist'
  | 'click-collector'
  | 'reflective-sage'
  | 'data-detective'
  | 'variety-pack'
  | 'one-track-mind'
  | 'siesta-fan'
  | 'clockwork'
  | 'sprinter'
  | 'beach-mode'
  | 'back-from-the-beach'
  | 'steady-metronome';

const COMPARED_INFO = 'Compared with your usual week: the median of your previous 4 weeks.';

function baselineMedian(
  context: BadgeContext,
  get: (metrics: WeekMetrics) => number | null
): number | null {
  return median(
    context.baseline.map(get).filter((value): value is number => value !== null && value > 0)
  );
}

function ratioScore(value: number, usual: number): number | null {
  const ratio = value / usual;
  return ratio >= MIN_RATIO ? Math.min(Math.log(ratio), MAX_SCORE) : null;
}

function formatMore(value: number, usual: number): string {
  const ratio = value / usual;
  return ratio >= 2
    ? `${(Math.round(ratio * 10) / 10).toLocaleString('en-US')}× as much as usual`
    : `about ${Math.round((ratio - 1) * 100)}% more than usual`;
}

function formatCount(value: number): string {
  return Math.round(value).toLocaleString('en-US');
}

/** More of the week's active time than usual in some activity groups. */
function moreTimeIn(groups: string[], fixedShare: number) {
  return ({ week, baseline }: BadgeContext): Evaluation | null => {
    const ms = groups.reduce((sum, group) => sum + (week.groupMs[group] ?? 0), 0);
    if (!week.activeMs || ms < HOUR_MS) return null;
    const share = ms / week.activeMs;
    if (share < 0.05) return null;
    const vars: TextVars = { duration: formatDurationOneDecimal(ms), more: '' };
    if (baseline.length) {
      const shares = baseline.map((metrics) =>
        metrics.activeMs
          ? groups.reduce((sum, group) => sum + (metrics.groupMs[group] ?? 0), 0) / metrics.activeMs
          : 0
      );
      const usual = Math.max(median(shares) ?? 0, 0.02);
      const score = ratioScore(share, usual);
      if (score === null) return null;
      return { score, vars: { ...vars, more: `, ${formatMore(share, usual)}` } };
    }
    if (share < fixedShare) return null;
    return { score: THRESHOLD_SCORE + Math.min(Math.log(share / fixedShare), 0.5), vars };
  };
}

/** A per-workday value above the usual week (only once there is a usual week). */
function morePerWorkday(
  get: (metrics: WeekMetrics) => number | null,
  minValue: number,
  vars: (week: WeekMetrics) => TextVars
) {
  return (context: BadgeContext): Evaluation | null => {
    const value = get(context.week);
    if (value === null || value < minValue || !context.baseline.length) return null;
    const usual = baselineMedian(context, get);
    if (!usual) return null;
    const score = ratioScore(value, usual);
    return score === null
      ? null
      : { score, vars: { ...vars(context.week), more: formatMore(value, usual) } };
  };
}

const BADGES: BadgeDefinition[] = [
  {
    id: 'web-surfer',
    name: 'Web Surfer',
    emoji: '🏄',
    color: '#0e9f8e',
    info: `More of your active time than usual went to browsing the web (work-related or not). ${COMPARED_INFO}`,
    texts: [
      (v) => `Rode the waves of the web for ${v.duration} this week${v.more}.`,
      (v) => `Surf's up! ${v.duration} of browsing this week${v.more}.`,
      (v) => `Caught ${v.duration} of web waves this week${v.more}.`
    ],
    evaluate: moreTimeIn(['WorkRelatedBrowsing', 'WorkUnrelatedBrowsing'], 0.3)
  },
  {
    id: 'ai-wizard',
    name: 'AI Wizard',
    emoji: '🧙',
    color: '#6247c9',
    info: `More of your active time than usual went to generative AI tools. ${COMPARED_INFO}`,
    texts: [
      (v) => `You cast ${v.duration} of spells with AI this week${v.more}.`,
      (v) => `Abracadabra: ${v.duration} with AI this week${v.more}.`,
      (v) => `${v.duration} of AI wizardry this week${v.more}.`
    ],
    evaluate: moreTimeIn(['GenerativeAI'], 0.1)
  },
  {
    id: 'influencer',
    name: 'Influencer',
    emoji: '🤳',
    color: '#d6457a',
    info: `More of your active time than usual went to social media. ${COMPARED_INFO}`,
    texts: [
      (v) => `Kept the feeds busy: ${v.duration} on social media${v.more}.`,
      (v) => `${v.duration} of scrolling, liking and sharing this week${v.more}.`,
      (v) => `Your followers saw you for ${v.duration} this week${v.more}.`
    ],
    evaluate: moreTimeIn(['SocialMedia'], 0.1)
  },
  {
    id: 'deep-diver',
    name: 'Deep Diver',
    emoji: '🤿',
    color: '#1d6fb8',
    info: `Your longest stretches at the computer without a break were longer than usual. ${COMPARED_INFO}`,
    texts: [
      (v) => `Longest dive: ${v.longest} without coming up for air.`,
      (v) => `Went deep this week, with stretches of up to ${v.longest}.`,
      (v) => `Your deepest dive lasted ${v.longest}.`
    ],
    evaluate: (context) => {
      const { week } = context;
      const vars = { longest: formatDuration(week.longestMs) };
      if (!context.baseline.length) {
        return week.longStretchDays >= 2
          ? { score: THRESHOLD_SCORE + 0.1 * (week.longStretchDays - 2), vars }
          : null;
      }
      const value = week.medianLongestMs;
      const usual = baselineMedian(context, (metrics) => metrics.medianLongestMs);
      if (value === null || !usual || value < 45 * 60_000) return null;
      // Stretches vary less from week to week than time shares, so a smaller increase counts.
      const ratio = value / usual;
      if (ratio < 1.25) return null;
      const score = Math.min(Math.log(ratio), MAX_SCORE);
      const usualVisits = baselineMedian(context, (metrics) => metrics.quickVisitsPerWorkday);
      const calmer =
        usualVisits !== null && (week.quickVisitsPerWorkday ?? Infinity) < usualVisits ? 0.1 : 0;
      return { score: score + calmer, vars };
    }
  },
  {
    id: 'code-whisperer',
    name: 'Code Whisperer',
    emoji: '🐍',
    color: '#0284c7',
    info: `More of your active time than usual went to coding. ${COMPARED_INFO}`,
    texts: [
      (v) => `Whispered to the code for ${v.duration} this week${v.more}.`,
      (v) => `${v.duration} of coding this week${v.more}.`,
      (v) => `The compiler heard from you for ${v.duration}${v.more}.`
    ],
    evaluate: moreTimeIn(['Development'], 0.5)
  },
  {
    id: 'chatterbox',
    name: 'Chatterbox',
    emoji: '💬',
    color: '#e0484f',
    info: `More of your active time than usual went to instant messaging. ${COMPARED_INFO}`,
    texts: [
      (v) => `${v.duration} of chatting this week${v.more}.`,
      (v) => `Lots to talk about: ${v.duration} in chats${v.more}.`,
      (v) => `Your messages kept flying for ${v.duration}${v.more}.`
    ],
    evaluate: moreTimeIn(['InstantMessaging'], 0.2)
  },
  {
    id: 'inbox-wrangler',
    name: 'Inbox Wrangler',
    emoji: '🤠',
    color: '#7c3aed',
    info: `More of your active time than usual went to email. ${COMPARED_INFO}`,
    texts: [
      (v) => `Wrangled email for ${v.duration} this week${v.more}.`,
      (v) => `Yeehaw! ${v.duration} rounding up email${v.more}.`,
      (v) => `${v.duration} in the inbox corral this week${v.more}.`
    ],
    evaluate: moreTimeIn(['Email'], 0.2)
  },
  {
    id: 'meeting-marathoner',
    name: 'Meeting Marathoner',
    emoji: '🎤',
    color: '#8b5cf6',
    info: `More of your time than usual went to meetings. ${COMPARED_INFO}`,
    texts: [
      (v) => `${v.duration} of meetings this week${v.more}.`,
      (v) => `Mic check: ${v.duration} in meetings${v.more}.`,
      (v) => `On stage for ${v.duration} of meetings${v.more}.`
    ],
    evaluate: moreTimeIn(['Meeting'], 0.3)
  },
  {
    id: 'wordsmith',
    name: 'Wordsmith',
    emoji: '✒️',
    color: '#0f9a8a',
    info: `More of your active time than usual went to reading and writing documents. ${COMPARED_INFO}`,
    texts: [
      (v) => `Crafted words for ${v.duration} this week${v.more}.`,
      (v) => `${v.duration} with documents this week${v.more}.`,
      (v) => `The ink flowed for ${v.duration}${v.more}.`
    ],
    evaluate: moreTimeIn(['ReadWriteDocument'], 0.3)
  },
  {
    id: 'master-planner',
    name: 'Master Planner',
    emoji: '🗺️',
    color: '#ea7a1c',
    info: `More of your active time than usual went to planning. ${COMPARED_INFO}`,
    texts: [
      (v) => `Charted the course for ${v.duration} this week${v.more}.`,
      (v) => `${v.duration} of planning this week${v.more}.`,
      (v) => `X marks the spot: ${v.duration} of planning${v.more}.`
    ],
    evaluate: moreTimeIn(['Planning'], 0.15)
  },
  {
    id: 'pixel-picasso',
    name: 'Pixel Picasso',
    emoji: '🎨',
    color: '#16a34a',
    info: `More of your active time than usual went to design. ${COMPARED_INFO}`,
    texts: [
      (v) => `Painted pixels for ${v.duration} this week${v.more}.`,
      (v) => `${v.duration} of design this week${v.more}.`,
      (v) => `A true artist: ${v.duration} of design${v.more}.`
    ],
    evaluate: moreTimeIn(['Design'], 0.2)
  },
  {
    id: 'file-librarian',
    name: 'File Librarian',
    emoji: '🗂️',
    color: '#a16207',
    info: `More of your active time than usual went to managing files. ${COMPARED_INFO}`,
    texts: [
      (v) => `Sorted and shelved files for ${v.duration} this week${v.more}.`,
      (v) => `${v.duration} among your folders${v.more}.`,
      (v) => `Every file in its place: ${v.duration} of file management${v.more}.`
    ],
    evaluate: moreTimeIn(['FileManagement'], 0.1)
  },
  {
    id: 'night-owl',
    name: 'Night Owl',
    emoji: '🦉',
    color: '#3730a3',
    info: `Your days ended later than usual (median end of your workdays). ${COMPARED_INFO}`,
    texts: [
      (v) => `Your typical day ended around ${v.end}.`,
      (v) => `Hoo-hoo! The lights stayed on until about ${v.end}.`,
      (v) => `Usually wrapped up around ${v.end} this week.`
    ],
    evaluate: (context) => {
      const value = context.week.medianLastMinute;
      if (value === null) return null;
      const vars = { end: formatMinuteOfDay(value) };
      if (!context.baseline.length) {
        return value >= 21.5 * 60 ? { score: THRESHOLD_SCORE, vars } : null;
      }
      const usual = baselineMedian(context, (metrics) => metrics.medianLastMinute);
      if (usual === null || value < 19 * 60 || value - usual < 60) return null;
      return { score: Math.min(THRESHOLD_SCORE + (value - usual) / 200, 1), vars };
    }
  },
  {
    id: 'early-bird',
    name: 'Early Bird',
    emoji: '🐦',
    color: '#f59e0b',
    info: `Your days started earlier than usual (median start of your workdays). ${COMPARED_INFO}`,
    texts: [
      (v) => `Your typical day started around ${v.start}.`,
      (v) => `Up with the sun: usually started around ${v.start}.`,
      (v) => `Caught the early worm around ${v.start}.`
    ],
    evaluate: (context) => {
      const value = context.week.medianFirstMinute;
      if (value === null) return null;
      const vars = { start: formatMinuteOfDay(value) };
      if (!context.baseline.length) {
        return value <= 7 * 60 ? { score: THRESHOLD_SCORE, vars } : null;
      }
      const usual = baselineMedian(context, (metrics) => metrics.medianFirstMinute);
      if (usual === null || value > 9 * 60 || usual - value < 60) return null;
      return { score: Math.min(THRESHOLD_SCORE + (usual - value) / 200, 1), vars };
    }
  },
  {
    id: 'juggler',
    name: 'Juggler',
    emoji: '🤹',
    color: '#db2777',
    info: `More quick visits (under 2 minutes) to messages, email, social media and other browsing than usual. ${COMPARED_INFO}`,
    texts: [
      (v) => `Kept ${v.visits} balls in the air: quick hops to chats, email and the web.`,
      (v) => `${v.visits} quick visits to messages and the web this week, ${v.more}.`,
      (v) => `Juggled ${v.visits} quick check-ins this week.`
    ],
    evaluate: (context) => {
      const vars = { visits: formatCount(context.week.quickVisits) };
      const perDay = context.week.quickVisitsPerWorkday;
      if (!context.baseline.length) {
        return perDay !== null && perDay >= 40
          ? { score: THRESHOLD_SCORE, vars: { ...vars, more: 'quite a few' } }
          : null;
      }
      return morePerWorkday(
        (metrics) => metrics.quickVisitsPerWorkday,
        10,
        () => vars
      )(context);
    }
  },
  {
    id: 'novelist',
    name: 'Novelist',
    emoji: '📚',
    color: '#b45309',
    info: 'You typed more than usual, counted as if each keystroke were one character (a novel is about 500,000). Compared per workday with your usual week.',
    texts: [
      (v) => `Typed ${v.novels} this week, ${v.more}.`,
      (v) => `${v.keys} keystrokes, enough for ${v.novels}.`,
      (v) => `Your keyboard wrote ${v.novels} this week.`
    ],
    evaluate: morePerWorkday(
      (metrics) => metrics.keysPerWorkday,
      3_000,
      (week) => ({
        novels: formatEquivalent(week.novels, {
          singular: 'novel',
          plural: 'novels',
          ofOne: 'a novel'
        }),
        keys: formatCount(week.keys)
      })
    )
  },
  {
    id: 'mouse-marathoner',
    name: 'Mouse Marathoner',
    emoji: '🏅',
    color: '#ca8a04',
    info: 'Your mouse pointer traveled farther than usual (a marathon is 42.195 km). Compared per workday with your usual week.',
    texts: [
      (v) => `Your pointer ran ${v.marathons} this week, ${v.more}.`,
      (v) => `On your marks: the mouse covered ${v.marathons}.`,
      (v) => `Ran ${v.marathons} without leaving your desk.`
    ],
    evaluate: morePerWorkday(
      (metrics) => metrics.mouseKmPerWorkday,
      0.05,
      (week) => ({
        marathons: formatEquivalent(week.marathons, {
          singular: 'marathon',
          plural: 'marathons',
          ofOne: 'a marathon'
        })
      })
    )
  },
  {
    id: 'eiffel-climber',
    name: 'Eiffel Climber',
    emoji: '🗼',
    color: '#64748b',
    info: 'You scrolled more than usual (the Eiffel Tower is about 330 m tall). Compared per workday with your usual week.',
    texts: [
      (v) => `Scrolled the height of ${v.towers} this week, ${v.more}.`,
      (v) => `Climbed ${v.towers}, one scroll at a time.`,
      (v) => `Your scroll wheel went up ${v.towers}.`
    ],
    evaluate: morePerWorkday(
      (metrics) => metrics.scrollScreensPerWorkday,
      20,
      (week) => ({
        towers: formatEquivalent(week.eiffelTowers, {
          singular: 'Eiffel Tower',
          plural: 'Eiffel Towers',
          ofOne: 'the Eiffel Tower'
        })
      })
    )
  },
  {
    id: 'keyboard-pianist',
    name: 'Keyboard Pianist',
    emoji: '🎹',
    color: '#334155',
    info: 'You typed faster than usual: keystrokes per minute with keyboard or mouse input. Compared with your usual week.',
    texts: [
      (v) => `Played ${v.keys} notes… er, keys this week.`,
      (v) => `${v.rate} keystrokes a minute, ${v.more}.`,
      (v) => `Allegro! ${v.keys} keystrokes this week.`
    ],
    evaluate: morePerWorkday(
      (metrics) => metrics.keysPerActiveMinute,
      10,
      (week) => ({
        keys: formatCount(week.keys),
        rate: formatCount(week.keysPerActiveMinute ?? 0)
      })
    )
  },
  {
    id: 'click-collector',
    name: 'Click Collector',
    emoji: '🖱️',
    color: '#0891b2',
    info: 'You clicked more than usual. Compared per workday with your usual week.',
    texts: [
      (v) => `Collected ${v.clicks} clicks this week, ${v.more}.`,
      (v) => `Click, click, click… ${v.clicks} times this week.`,
      (v) => `${v.clicks} clicks for the collection this week.`
    ],
    evaluate: morePerWorkday(
      (metrics) => metrics.clicksPerWorkday,
      300,
      (week) => ({
        clicks: formatCount(week.clicks)
      })
    )
  },
  {
    id: 'reflective-sage',
    name: 'Reflective Sage',
    emoji: '🧘',
    color: '#059669',
    info: 'You answered many self-reports this week: at least 5, and most of the ones you were asked, or more than usual.',
    texts: [
      (v) => `Paused to reflect ${v.answered} times this week.`,
      (v) => `${v.answered} moments of reflection this week.`,
      (v) => `Checked in with yourself ${v.answered} times.`
    ],
    evaluate: (context) => {
      const reports = context.week.selfReports;
      if (!reports || reports.answered < 5) return null;
      const vars = { answered: formatCount(reports.answered) };
      const rate = reports.answered / Math.max(reports.prompted, reports.answered);
      const usual = baselineMedian(context, (metrics) => metrics.selfReports?.answered ?? null);
      const more = usual ? ratioScore(reports.answered, usual) : null;
      if (more !== null) return { score: more, vars };
      return rate >= 0.8 && reports.answered >= 8 ? { score: THRESHOLD_SCORE, vars } : null;
    }
  },
  {
    id: 'data-detective',
    name: 'Data Detective',
    emoji: '🔎',
    color: '#2563eb',
    info: 'You opened your retrospection or a self-report yourself several times this week.',
    texts: [
      (v) => `Took ${v.count} looks at your own data this week. Curious mind!`,
      (v) => `Investigated your own data ${v.count} times this week.`,
      (v) => `On the case: ${v.count} looks at your own data this week.`
    ],
    evaluate: (context) => {
      const { usageCount, retrospectionOpens } = context.week;
      if (usageCount < 4) return null;
      const usual = baselineMedian(context, (metrics) => metrics.usageCount);
      if (usual && usageCount < usual * MIN_RATIO) return null;
      return {
        score: Math.min(THRESHOLD_SCORE + 0.1 * (usageCount - 4), 1),
        vars: {
          count: formatCount(usageCount),
          opens: retrospectionOpens === 1 ? 'once' : `${formatCount(retrospectionOpens)} times`
        }
      };
    }
  },
  {
    id: 'variety-pack',
    name: 'Variety Pack',
    emoji: '🍱',
    color: '#e11d48',
    info: 'You spent at least 30 minutes on each of 6 or more kinds of activities this week.',
    texts: [
      (v) => `A bit of everything: ${v.kinds} kinds of activities this week.`,
      (v) => `${v.kinds} flavors of work in one week.`,
      (v) => `Mixed it up with ${v.kinds} kinds of activities.`
    ],
    evaluate: ({ week }) => {
      const kinds = Object.entries(week.groupMs).filter(
        ([group, ms]) => !NON_ACTIVITY_GROUPS.has(group) && ms >= 30 * 60_000
      ).length;
      return kinds >= 6
        ? { score: THRESHOLD_SCORE + 0.15 * (kinds - 6), vars: { kinds: String(kinds) } }
        : null;
    }
  },
  {
    id: 'one-track-mind',
    name: 'One-Track Mind',
    emoji: '🚂',
    color: '#b91c1c',
    info: 'One kind of activity took more than half of your active time this week.',
    texts: [
      (v) => `Full steam ahead on ${v.activity}: ${v.share} of your time.`,
      (v) => `${v.share} of the week on one track: ${v.activity}.`,
      (v) => `Next stop: ${v.activity}, ${v.share} of your week.`
    ],
    evaluate: ({ week }) => {
      if (week.activeMs < 5 * HOUR_MS) return null;
      const [group, ms] = Object.entries(week.groupMs)
        .filter(([name]) => !NON_ACTIVITY_GROUPS.has(name))
        .sort((a, b) => b[1] - a[1])[0] ?? ['', 0];
      const share = ms / week.activeMs;
      if (share <= 0.5) return null;
      return {
        score: THRESHOLD_SCORE + (share - 0.5) * 2,
        vars: {
          activity: (ACTIVITY_LABELS[group] ?? group).toLowerCase(),
          share: `${Math.round(share * 100)}%`
        }
      };
    }
  },
  {
    id: 'siesta-fan',
    name: 'Siesta Fan',
    emoji: '😴',
    color: '#0d9488',
    info: `Your midday breaks (12:00–14:00) were longer than usual. ${COMPARED_INFO}`,
    texts: [
      (v) => `Your midday break lasted about ${v.gap} minutes.`,
      (v) => `Siesta time: about ${v.gap} minutes off at midday.`,
      (v) => `Recharged for about ${v.gap} minutes at midday.`
    ],
    evaluate: (context) => {
      const value = context.week.medianMiddayGap;
      if (value === null) return null;
      const vars = { gap: formatCount(value) };
      if (!context.baseline.length) {
        return value >= 100 ? { score: THRESHOLD_SCORE, vars } : null;
      }
      const usual = baselineMedian(context, (metrics) => metrics.medianMiddayGap) ?? 0;
      if (value < 60 || value - usual < 25) return null;
      return { score: Math.min(THRESHOLD_SCORE + (value - usual) / 100, 1), vars };
    }
  },
  {
    id: 'clockwork',
    name: 'Clockwork',
    emoji: '🕰️',
    color: '#92400e',
    info: 'You started your workdays within 20 minutes of the same time (at least 3 days).',
    texts: [
      (v) => `Started within ${v.spread} minutes of the same time every day.`,
      (v) => `Tick, tock: your days began within ${v.spread} minutes of each other.`,
      (v) => `Like clockwork: start times ${v.spread} minutes apart at most.`
    ],
    evaluate: ({ week }) => {
      const spread = week.firstMinuteSpread;
      if (spread === null || spread > 20) return null;
      return {
        score: THRESHOLD_SCORE + (20 - spread) / 50,
        vars: { spread: String(Math.max(1, Math.round(spread))) }
      };
    }
  },
  {
    id: 'sprinter',
    name: 'Sprinter',
    emoji: '🏃',
    color: '#ea580c',
    info: 'A short week (3 workdays or fewer, usually more), with as much activity per day as usual.',
    texts: [
      (v) => `A short week of ${v.days} days, at full speed.`,
      (v) => `Sprinted through ${v.days} workdays this week.`,
      (v) => `${v.days} days, full pace.`
    ],
    evaluate: (context) => {
      const { week } = context;
      if (week.workdays < 1 || week.workdays > 3 || week.activeMsPerWorkday === null) return null;
      const usualDays = median(context.baseline.map((metrics) => metrics.workdays));
      const usualPerDay = baselineMedian(context, (metrics) => metrics.activeMsPerWorkday);
      if (usualDays === null || usualDays < 4 || !usualPerDay) return null;
      if (week.activeMsPerWorkday < usualPerDay * 0.8) return null;
      return { score: THRESHOLD_SCORE, vars: { days: String(week.workdays) } };
    }
  },
  {
    id: 'beach-mode',
    name: 'Beach Mode',
    emoji: '🏖️',
    color: '#f59e0b',
    info: 'Hardly any computer activity this week (less than 2 hours).',
    texts: [
      () => 'Laptop closed, flip-flops on.',
      () => 'Out of office: sun, sand and no keyboard.',
      () => 'A quiet week for your computer.'
    ]
  },
  {
    id: 'back-from-the-beach',
    name: 'Back from the Beach',
    emoji: '🐚',
    color: '#0ea5e9',
    info: 'Back at the computer after a week with hardly any activity.',
    texts: [
      () => 'Welcome back! The sand is still in the keyboard.',
      () => 'Back at the desk, tan included.',
      () => 'Welcome back! Your computer missed you.'
    ]
  },
  {
    id: 'steady-metronome',
    name: 'Steady Metronome',
    emoji: '🎵',
    color: '#4f46e5',
    info: 'Nothing stood out this week compared with your usual week.',
    texts: [
      () => 'A week in your usual rhythm.',
      () => 'Steady as she goes: a week like most.',
      () => 'In the groove: nothing out of the ordinary.'
    ]
  }
];

const BADGES_BY_ID = new Map(BADGES.map((badge) => [badge.id, badge]));

export function getWeeklyBadgeDefinitions(): ReadonlyArray<
  Pick<BadgeDefinition, 'id' | 'name' | 'emoji' | 'color'>
> {
  return BADGES;
}

// ---------------------------------------------------------------------------------------------
// Selection
// ---------------------------------------------------------------------------------------------

/** cyrb53: a small, well-distributed string hash. */
function hashString(value: string): number {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let index = 0; index < value.length; index++) {
    const char = value.charCodeAt(index);
    h1 = Math.imul(h1 ^ char, 2654435761);
    h2 = Math.imul(h2 ^ char, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 4294967296 * (2097151 & h2) + (h1 >>> 0);
}

/** mulberry32: a seeded random generator returning numbers in [0, 1). */
export function createRandom(seed: string): () => number {
  let state = hashString(seed) >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface BadgePick {
  id: WeeklyBadgeId;
  vars: TextVars;
}

function isBeachWeek(metrics: WeekMetrics): boolean {
  return metrics.workdays === 0 || metrics.activeMs < BEACH_MAX_ACTIVE_MS;
}

/** All badges that fit a week, with their scores. */
export function getQualifyingBadges(
  weeks: WeeklyBadgeWeek[]
): Array<{ id: WeeklyBadgeId; score: number }> {
  const metrics = weeks.map(buildWeekMetrics);
  const context = getContext(metrics, metrics.length - 1);
  return evaluateBadges(context).map(({ id, score }) => ({ id, score }));
}

function getContext(metrics: WeekMetrics[], index: number): BadgeContext {
  const baseline = metrics
    .slice(Math.max(0, index - BASELINE_WEEKS), index)
    .filter((week) => week.tracked && week.workdays >= MIN_BASELINE_WORKDAYS);
  return {
    week: metrics[index],
    baseline: baseline.length >= MIN_BASELINE_WEEK_COUNT ? baseline : []
  };
}

function evaluateBadges(context: BadgeContext): Array<BadgePick & { score: number }> {
  return BADGES.flatMap((badge) => {
    const evaluation = badge.evaluate?.(context);
    return evaluation && evaluation.score > 0
      ? [{ id: badge.id, score: evaluation.score, vars: evaluation.vars }]
      : [];
  });
}

/**
 * Picks the badge of week `index`. Without `cooldown`, this is the week's "raw" pick, which the
 * following weeks use for their cooldown: it doesn't depend on earlier picks, so a week's badge
 * only depends on the weeks just before it and stays the same however far back data is loaded.
 */
function pickBadge(
  weeks: WeeklyBadgeWeek[],
  metrics: WeekMetrics[],
  index: number,
  seed: string,
  cooldown: Map<WeeklyBadgeId, number> = new Map()
): BadgePick | null {
  const week = metrics[index];
  if (!week?.tracked) return null;
  if (isBeachWeek(week)) return week.partial ? null : { id: 'beach-mode', vars: {} };
  const previous = metrics[index - 1];
  if (previous?.tracked && !previous.partial && isBeachWeek(previous) && week.workdays >= 2) {
    return { id: 'back-from-the-beach', vars: {} };
  }

  const candidates = evaluateBadges(getContext(metrics, index));
  if (!candidates.length) return { id: 'steady-metronome', vars: {} };
  const weights = candidates.map(
    (candidate) => candidate.score * (cooldown.get(candidate.id) ?? 1)
  );
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  let draw = createRandom(`${seed}|${weeks[index].weekKey}|badge`)() * total;
  const winner =
    candidates.find((_, candidateIndex) => (draw -= weights[candidateIndex]) < 0) ??
    candidates[candidates.length - 1];
  return { id: winner.id, vars: winner.vars };
}

/**
 * The badge of the last week in `weeks`, which holds that week and the
 * `WEEKLY_BADGE_HISTORY_WEEKS` consecutive weeks before it (oldest first; fewer at the start of
 * tracking). `seed` makes the draw differ between participants. `null` for an untracked week.
 */
export function selectWeeklyBadge(weeks: WeeklyBadgeWeek[], seed: string): WeeklyBadge | null {
  if (!weeks.length) return null;
  const metrics = weeks.map(buildWeekMetrics);
  const index = weeks.length - 1;

  const cooldown = new Map<WeeklyBadgeId, number>();
  for (let weeksAgo = 1; weeksAgo <= 3; weeksAgo++) {
    const earlier = pickBadge(weeks, metrics, index - weeksAgo, seed);
    if (!earlier) continue;
    const factor = weeksAgo === 1 ? COOLDOWN_LAST_WEEK : COOLDOWN_EARLIER;
    cooldown.set(earlier.id, Math.min(cooldown.get(earlier.id) ?? 1, factor));
  }

  const pick = pickBadge(weeks, metrics, index, seed, cooldown);
  if (!pick) return null;
  const badge = BADGES_BY_ID.get(pick.id)!;
  const weekKey = weeks[index].weekKey;
  const random = createRandom(`${seed}|${weekKey}|text`);
  const text = badge.texts[Math.floor(random() * badge.texts.length)](pick.vars);
  return {
    weekKey,
    id: badge.id,
    name: badge.name,
    emoji: badge.emoji,
    color: badge.color,
    text,
    info: badge.info,
    shiny: createRandom(`${seed}|${weekKey}|shiny`)() < SHINY_PROBABILITY
  };
}
