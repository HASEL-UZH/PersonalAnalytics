import type { RetrospectionTrackerAvailability } from './availability';
import type { WorkHoursDto } from '../../../shared/dto/WorkHoursDto';

/** Active milliseconds per activity group (see `ACTIVITY_GROUPS` in utils.ts). */
export type ActivityGroupDurations = Record<string, number>;

export interface RetrospectionDailyInput {
  keysTotal: number;
  keysDelete: number;
  clickTotal: number;
  movedDistance: number;
  scrollDelta: number;
}

/** Back-to-back sessions of one kind of activity (e.g. distraction or collaboration). */
export interface RetrospectionDailyActivityVisits {
  durationMs: number;
  visitCount: number;
  /** Visits shorter than two minutes. */
  quickVisitCount: number;
  /** Time spent in all visits (sessions shorter than a few seconds are not counted). */
  visitDurationMs: number;
  /** Time spent in visits shorter than two minutes. */
  quickVisitDurationMs: number;
  /** Activity group that was active right before a visit started, counted per group. */
  precedingGroups: Record<string, number>;
}

/** User input attributed to the activity group that was in the foreground at that minute. */
export interface RetrospectionGroupInput {
  activeMinutes: number;
  keysTotal: number;
  clickTotal: number;
  scrollDelta: number;
  movedDistance: number;
}

/** What happened in the 60 minutes before a self-report was prompted. */
export interface SelfReportContext {
  promptedAt: number;
  activeMinutes: number;
  groupDurationsMs: ActivityGroupDurations;
  /** Changes between activity groups (ignoring sessions of a few seconds). */
  switchCount: number;
  distractionMs: number;
  collaborationMs: number;
  keysTotal: number;
  keysDelete: number;
}

/**
 * Compact per-workday aggregate. Monthly figures are derived from these in the renderer so the IPC
 * payload stays small and past days can be cached in the main process.
 *
 * Hour keys are hours since the local midnight that starts the workday's date: 0-23 is the date
 * itself, 24-27 is the night after midnight up to the workday cutoff.
 */
export interface RetrospectionDailyAggregate {
  date: string;
  /** 0 = Sunday … 6 = Saturday. */
  weekday: number;
  activeDurationMs: number;
  longestActivePeriodMs: number;
  /** Minute of the workday date (can exceed 1440 for work after midnight). */
  firstActiveMinute: number | null;
  lastActiveMinute: number | null;
  groupDurationsMs: ActivityGroupDurations;
  hourlyGroupDurationsMs: Record<number, ActivityGroupDurations>;
  hourlyActiveMinutes: Record<number, number>;
  /** `null` when work hours are disabled in the study config or the user's settings. */
  outsideWorkHoursMs: number | null;
  isWorkingDay: boolean | null;
  distraction: RetrospectionDailyActivityVisits;
  collaboration: RetrospectionDailyActivityVisits;
  input: RetrospectionDailyInput;
  hourlyKeystrokes: Record<number, number>;
  groupInput: Record<string, RetrospectionGroupInput>;
  selfReportContexts: SelfReportContext[];
}

export interface RetrospectionMonthSummary {
  month: string;
  /** Set when only days 1…N were summarized, to match a month that is still in progress. */
  throughDayOfMonth: number | null;
  activeDays: number;
  /** Days with at least 30 minutes of activity. */
  workdays: number;
  activeDurationMs: number;
  groupDurationsMs: ActivityGroupDurations;
  distractionMs: number;
  collaborationMs: number;
  outsideWorkHoursMs: number | null;
  /** Days with any activity outside the work hours. */
  outsideWorkHoursDays: number;
  /** Workdays per the work schedule without days off (see `getScheduledWorkdays`), and their activity. */
  scheduledWorkdayCount: number;
  scheduledWorkdayActiveMs: number;
}

export interface MonthlySelfReportDailyMean {
  mean: number;
  count: number;
}

/** One configured Likert question, identified by its text and scale as stored with each answer. */
export interface MonthlySelfReportQuestion {
  id: string;
  question: string;
  scale: number;
  responseOptions: string[];
  answeredCount: number;
  skippedCount: number;
  dailyMeans: Record<string, MonthlySelfReportDailyMean>;
  /** Every answer, so the renderer can relate answers to time of day and prior activity. */
  answers: MonthlySelfReportAnswer[];
}

export interface MonthlySelfReportAnswer {
  promptedAt: number;
  /** Workday (`YYYY-MM-DD`) the answer belongs to. */
  date: string;
  value: number;
}

export type MonthlyRetrospectionSection =
  'activities' | 'previousMonth' | 'workHours' | 'selfReports' | 'dashboard';

/**
 * Self-report answers and the hour before each of them over several months (the selected month
 * and the ones before it), so patterns can be tested on enough answers.
 */
export interface MonthlySelfReportPatterns {
  /** First and last month covered, as `YYYY-MM`. */
  fromMonth: string;
  toMonth: string;
  questions: MonthlySelfReportQuestion[];
  contexts: SelfReportContext[];
}

export interface MonthlyRetrospectionDashboard {
  month: string;
  days: RetrospectionDailyAggregate[];
  previousMonth: RetrospectionMonthSummary | null;
  /** Present only when work hours are enabled in the study config and by the user. */
  workSchedule: WorkHoursDto | null;
  selfReportQuestions: MonthlySelfReportQuestion[];
  /** `null` without self-reports or activity tracking. */
  selfReportPatterns: MonthlySelfReportPatterns | null;
  keyDetailsEnabled: boolean;
  trackerAvailability: RetrospectionTrackerAvailability;
  errors: MonthlyRetrospectionSection[];
}
