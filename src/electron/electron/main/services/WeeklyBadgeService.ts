/**
 * Loads what the weekly badges need (daily aggregates, self-reports and how often the user opened
 * the retrospection) and picks each week's badge with `selectWeeklyBadge`.
 */
import { getMainLogger } from '../../config/Logger';
import studyConfig from '../../../shared/study.config';
import type ExperienceSamplingDto from '../../../shared/dto/ExperienceSamplingDto';
import type { WorkHoursDto } from '../../../shared/dto/WorkHoursDto';
import { formatLocalDateKey, getWorkdayDateKey } from '../../../shared/retrospection/Month';
import {
  areWeeklyBadgesEnabledInStudy,
  getWeekDateKeys,
  getWeeklyBadgeRevealTime,
  getWeekKey,
  shiftWeekKey,
  type RetrospectionWeekKey
} from '../../../shared/retrospection/Week';
import {
  formatSqliteUtcDateTime,
  getRetrospectionWorkdayRange,
  parseSqliteUtcDateTime
} from '../../../shared/retrospection/Workday';
import {
  BADGE_RULES_VERSION,
  selectWeeklyBadge,
  WEEKLY_BADGE_HISTORY_WEEKS,
  type WeeklyBadge,
  type WeeklyBadgeWeek
} from '../../../src/utils/retrospection/weeklyBadges';
import { UsageDataEventType } from '../../enums/UsageDataEventType.enum';
import { Settings } from '../entities/Settings';
import { UsageDataEntity } from '../entities/UsageDataEntity';
import { getDailyAggregates } from './MonthlyRetrospectionService';
import { getAnsweredLikertPromptTimesByDate } from './retrospection/MonthlySelfReports';

const LOG = getMainLogger('WeeklyBadgeService');

/** Whether the study shows weekly badges (see `areWeeklyBadgesEnabledInStudy`). */
export function areWeeklyBadgesEnabled(): boolean {
  return areWeeklyBadgesEnabledInStudy(studyConfig);
}

/** Self-reports count for the badges only when they are enabled. */
export function getSelfReportLoader(service: {
  getExperienceSamplingDtosForRange: (range: {
    start: Date;
    end: Date;
  }) => Promise<ExperienceSamplingDto[]>;
}): WeeklyBadgeOptions['loadSelfReports'] {
  return studyConfig.trackers.experienceSamplingTracker.enabled
    ? (range) => service.getExperienceSamplingDtosForRange(range)
    : null;
}

export interface WeeklyBadgeOptions {
  /** Same work schedule as the monthly view, so cached daily aggregates are reused. */
  workSchedule: WorkHoursDto | null;
  /** Loads self-reports, or `null` when self-reports are disabled. */
  loadSelfReports: ((range: { start: Date; end: Date }) => Promise<ExperienceSamplingDto[]>) | null;
  /** The participant's work schedule, which sets when a week's badge is revealed. */
  revealSchedule: WorkHoursDto | null;
  /** Also return the badge of a week whose reveal time hasn't come yet. */
  includeUnrevealed?: boolean;
  /** Where a badge is revealed for the first time, logged with it. */
  revealedBy: 'notification' | 'retrospection';
  now?: Date;
}

/** Self-report prompts per week; several questions of one prompt share its time. */
function countSelfReportsByWeek(
  selfReports: ExperienceSamplingDto[]
): Map<RetrospectionWeekKey, { prompted: number; answered: number; manual: number }> {
  const prompts = new Map<number, { weekKey: string; answered: boolean; manual: boolean }>();
  selfReports.forEach((report) => {
    const promptedAt = new Date(report.promptedAt);
    const prompt = prompts.get(promptedAt.getTime()) ?? {
      weekKey: getWeekKey(getWorkdayDateKey(promptedAt)),
      answered: false,
      manual: false
    };
    prompt.answered ||= !report.skipped && report.response !== null;
    prompt.manual ||= report.trigger === 'manual';
    prompts.set(promptedAt.getTime(), prompt);
  });
  const byWeek = new Map<
    RetrospectionWeekKey,
    { prompted: number; answered: number; manual: number }
  >();
  prompts.forEach(({ weekKey, answered, manual }) => {
    const counts = byWeek.get(weekKey) ?? { prompted: 0, answered: 0, manual: 0 };
    counts.prompted++;
    if (answered) counts.answered++;
    if (manual) counts.manual++;
    byWeek.set(weekKey, counts);
  });
  return byWeek;
}

/** How often the user opened the retrospection per week (not counting the scheduled openings). */
async function countRetrospectionOpensByWeek(range: {
  start: Date;
  end: Date;
}): Promise<Map<RetrospectionWeekKey, number>> {
  const rows = await UsageDataEntity.createQueryBuilder('usage')
    .select(['usage.created_at AS createdAt', 'usage.additionalInformation AS openedBy'])
    .where('usage.type = :type', { type: UsageDataEventType.RetrospectionOpened })
    .andWhere('usage.created_at >= :start', { start: formatSqliteUtcDateTime(range.start) })
    .andWhere('usage.created_at < :end', { end: formatSqliteUtcDateTime(range.end) })
    .getRawMany<{ createdAt: string; openedBy: string | null }>();
  const byWeek = new Map<RetrospectionWeekKey, number>();
  rows
    .filter((row) => !row.openedBy?.startsWith('scheduled'))
    .forEach((row) => {
      const weekKey = getWeekKey(getWorkdayDateKey(parseSqliteUtcDateTime(row.createdAt)));
      byWeek.set(weekKey, (byWeek.get(weekKey) ?? 0) + 1);
    });
  return byWeek;
}

/** What a `WEEKLY_BADGE_REVEALED` usage event stores as its additional information. */
interface RevealedBadgeRecord {
  badge: WeeklyBadge;
  revealedBy: WeeklyBadgeOptions['revealedBy'];
  rulesVersion: number;
}

/**
 * Badges revealed before, by week. Once revealed, a badge stays the same, even if the data or the
 * badge rules change later; the first reveal of a week counts.
 */
async function loadRevealedBadges(
  weekKeys: RetrospectionWeekKey[]
): Promise<Map<RetrospectionWeekKey, WeeklyBadge>> {
  const rows = await UsageDataEntity.createQueryBuilder('usage')
    .select(['usage.additionalInformation AS record'])
    .where('usage.type = :type', { type: UsageDataEventType.WeeklyBadgeRevealed })
    .orderBy('usage.created_at', 'ASC')
    .getRawMany<{ record: string | null }>();
  const wanted = new Set(weekKeys);
  const byWeek = new Map<RetrospectionWeekKey, WeeklyBadge>();
  rows.forEach(({ record }) => {
    try {
      const { badge } = JSON.parse(record ?? '') as RevealedBadgeRecord;
      if (badge?.weekKey && wanted.has(badge.weekKey) && !byWeek.has(badge.weekKey)) {
        byWeek.set(badge.weekKey, badge);
      }
    } catch {
      LOG.warn('Skipping an unreadable weekly badge record');
    }
  });
  return byWeek;
}

async function saveRevealedBadge(
  badge: WeeklyBadge,
  revealedBy: WeeklyBadgeOptions['revealedBy']
): Promise<void> {
  const record: RevealedBadgeRecord = { badge, revealedBy, rulesVersion: BADGE_RULES_VERSION };
  await UsageDataEntity.save({
    type: UsageDataEventType.WeeklyBadgeRevealed,
    additionalInformation: JSON.stringify(record)
  });
}

/**
 * The badges of the given weeks, in the same order; weeks before tracking started, and (unless
 * `includeUnrevealed`) the current week before its badge was announced, are left out. A badge
 * revealed before is returned as it was; a badge revealed now is stored as a usage event.
 */
export async function getWeeklyBadges(
  weekKeys: RetrospectionWeekKey[],
  options: WeeklyBadgeOptions
): Promise<WeeklyBadge[]> {
  const now = options.now ?? new Date();
  const settings = await Settings.findOneBy({ onlyOneEntityShouldExist: 1 });
  if (!settings || !weekKeys.length) return [];

  const todayKey = formatLocalDateKey(now);
  const trackingStartKey = formatLocalDateKey(new Date(settings.createdAt));
  const stored = await loadRevealedBadges(weekKeys).catch((error) => {
    LOG.error('Error loading the revealed weekly badges', error);
    return new Map<RetrospectionWeekKey, WeeklyBadge>();
  });
  // Revealed at the notification time, even if the notification was missed (e.g. the computer was off).
  const isRevealed = (weekKey: string) => {
    const revealTime = options.revealSchedule
      ? getWeeklyBadgeRevealTime(weekKey, options.revealSchedule)
      : null;
    return (
      options.includeUnrevealed ||
      stored.has(weekKey) ||
      getWeekDateKeys(weekKey)[6] < todayKey ||
      (settings.lastWeeklyBadgeAnnounced ?? '') >= weekKey ||
      (revealTime !== null && now >= revealTime)
    );
  };
  const requested = [...new Set(weekKeys)]
    .sort()
    .filter(
      (weekKey) =>
        weekKey <= todayKey &&
        getWeekDateKeys(weekKey)[6] >= trackingStartKey &&
        isRevealed(weekKey)
    );
  const toCompute = requested.filter((weekKey) => !stored.has(weekKey));
  const computed = toCompute.length
    ? await computeBadges(toCompute, options, settings.subjectId, trackingStartKey, now)
    : new Map<RetrospectionWeekKey, WeeklyBadge>();
  for (const badge of computed.values()) {
    await saveRevealedBadge(badge, options.revealedBy).catch((error) =>
      LOG.error('Error storing the weekly badge', error)
    );
  }
  return requested.flatMap((weekKey) => {
    const badge = stored.get(weekKey) ?? computed.get(weekKey);
    return badge ? [badge] : [];
  });
}

/** Picks the badges of weeks that were not revealed yet. */
async function computeBadges(
  requested: RetrospectionWeekKey[],
  options: WeeklyBadgeOptions,
  seed: string,
  trackingStartKey: string,
  now: Date
): Promise<Map<RetrospectionWeekKey, WeeklyBadge>> {
  const todayKey = formatLocalDateKey(now);
  const firstWeek = shiftWeekKey(requested[0], -WEEKLY_BADGE_HISTORY_WEEKS);
  const lastWeek = requested[requested.length - 1];
  const dateKeys: string[] = [];
  for (let weekKey = firstWeek; weekKey <= lastWeek; weekKey = shiftWeekKey(weekKey, 1)) {
    dateKeys.push(
      ...getWeekDateKeys(weekKey).filter((key) => key >= trackingStartKey && key <= todayKey)
    );
  }
  const range = {
    start: getRetrospectionWorkdayRange(getWeekDateKeys(firstWeek)[0]).start,
    end: getRetrospectionWorkdayRange(getWeekDateKeys(lastWeek)[6]).end
  };

  const [selfReports, retrospectionOpens] = await Promise.all([
    options.loadSelfReports
      ? options.loadSelfReports(range).catch((error) => {
          LOG.error('Error loading self-reports for the weekly badges', error);
          return null;
        })
      : Promise.resolve(null),
    countRetrospectionOpensByWeek(range).catch((error) => {
      LOG.error('Error loading retrospection openings for the weekly badges', error);
      return new Map<RetrospectionWeekKey, number>();
    })
  ]);
  const days = dateKeys.length
    ? await getDailyAggregates(
        dateKeys,
        options.workSchedule,
        now,
        selfReports ? getAnsweredLikertPromptTimesByDate(selfReports) : new Map()
      )
    : [];
  const selfReportsByWeek = selfReports ? countSelfReportsByWeek(selfReports) : null;

  const weeks: WeeklyBadgeWeek[] = [];
  for (let weekKey = firstWeek; weekKey <= lastWeek; weekKey = shiftWeekKey(weekKey, 1)) {
    const weekDates = new Set(getWeekDateKeys(weekKey));
    const reports = selfReportsByWeek?.get(weekKey);
    weeks.push({
      weekKey,
      tracked: getWeekDateKeys(weekKey)[6] >= trackingStartKey,
      partial:
        getWeekDateKeys(weekKey)[0] < trackingStartKey &&
        getWeekDateKeys(weekKey)[6] >= trackingStartKey,
      days: days.filter((day) => weekDates.has(day.date)),
      selfReports: selfReportsByWeek
        ? { prompted: reports?.prompted ?? 0, answered: reports?.answered ?? 0 }
        : null,
      usage: {
        retrospectionOpens: retrospectionOpens.get(weekKey) ?? 0,
        manualSelfReports: reports?.manual ?? 0
      }
    });
  }

  const badges = new Map<RetrospectionWeekKey, WeeklyBadge>();
  requested.forEach((weekKey) => {
    const index = weeks.findIndex((week) => week.weekKey === weekKey);
    const badge = selectWeeklyBadge(
      weeks.slice(Math.max(0, index - WEEKLY_BADGE_HISTORY_WEEKS), index + 1),
      seed
    );
    if (badge) badges.set(weekKey, badge);
  });
  return badges;
}
