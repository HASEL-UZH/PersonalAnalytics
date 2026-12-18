import { Color, Activity } from './types';

export function formatDuration(durationInMs: number): string {
  if (!Number.isFinite(durationInMs) || durationInMs <= 0) {
    return '0 mins';
  }

  const totalMinutes = Math.round(durationInMs / 60_000);
  if (totalMinutes < 1) {
    return '< 1 min';
  }
  if (totalMinutes < 60) {
    return `${totalMinutes} ${totalMinutes === 1 ? 'min' : 'mins'}`;
  }

  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  const formattedHours = `${hours} ${hours === 1 ? 'hr' : 'hrs'}`;
  return minutes === 0
    ? formattedHours
    : `${formattedHours} ${minutes} ${minutes === 1 ? 'min' : 'mins'}`;
}

const ACTIVITY_GROUPS: Record<string, Activity[]> = {
  Development: [Activity.DevCode, Activity.DevDebug, Activity.DevReview, Activity.DevVc],
  Planning: [Activity.Planning],
  ReadWriteDocument: [Activity.ReadWriteDocument],
  Design: [Activity.Design],
  GenerativeAI: [Activity.GenerativeAI],
  Meeting: [Activity.PlannedMeeting, Activity.InformalMeeting],
  Email: [Activity.Email],
  InstantMessaging: [Activity.InstantMessaging],
  WorkRelatedBrowsing: [Activity.WorkRelatedBrowsing],
  WorkUnrelatedBrowsing: [Activity.WorkUnrelatedBrowsing],
  SocialMedia: [Activity.SocialMedia],
  FileManagement: [Activity.FileManagement],
  Other: [Activity.Unknown, Activity.Other, Activity.OtherRdp],
  Idle: [Activity.Idle]
};

export const TW_CLASS_ACTIVITY_MAPPINGS: Record<string, string> = {
  Development: 'sky-400',
  Planning: 'orange-400',
  ReadWriteDocument: 'teal-400',
  Design: 'green-300',
  GenerativeAI: 'orange-300',
  Meeting: 'violet-400',
  Email: 'violet-600',
  InstantMessaging: 'red-400',
  WorkRelatedBrowsing: 'green-600',
  WorkUnrelatedBrowsing: 'red-600',
  SocialMedia: 'pink-400',
  FileManagement: 'teal-600',
  Other: 'neutral-400',
  Idle: 'neutral-400'
};

export const ACTIVITY_LABELS: Record<string, string> = {
  Development: 'Coding',
  Planning: 'Planning',
  ReadWriteDocument: 'Read/Write Document',
  Design: 'Design',
  GenerativeAI: 'Generative AI',
  Meeting: 'Meeting',
  Email: 'Email',
  InstantMessaging: 'Instant Messaging',
  WorkRelatedBrowsing: 'Work Related Browsing',
  WorkUnrelatedBrowsing: 'Work Unrelated Browsing',
  SocialMedia: 'Social Media',
  FileManagement: 'File Management',
  Other: 'Other',
  Idle: 'Idle'
};

export function getBarColorFromDataPoint(tailwindColorClass: string): string {
  return (Color as any)[tailwindColorClass];
}

export function getActivityGroupFromActivityName(activityName: string): string {
  const activityGroup: string | undefined = Object.keys(ACTIVITY_GROUPS).find((group) =>
    ACTIVITY_GROUPS[group].includes(activityName as Activity)
  );
  return activityGroup || 'Other';
}

export function getTailwindClassFromActivity(activityName: string, isGroup = false): string {
  if (isGroup) {
    return TW_CLASS_ACTIVITY_MAPPINGS[activityName];
  }
  const activityGroup = getActivityGroupFromActivityName(activityName);
  return TW_CLASS_ACTIVITY_MAPPINGS[activityGroup];
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

/** Activity groups summed up as distraction time in the monthly retrospection. */
export const DISTRACTION_ACTIVITY_GROUPS: readonly string[] = [
  'SocialMedia',
  'WorkUnrelatedBrowsing'
];

/**
 * Activity groups summed up as collaboration time. Meetings are empty until calendar or meeting
 * data is collected, then they are included automatically.
 */
export const COLLABORATION_ACTIVITY_GROUPS: readonly string[] = [
  'Email',
  'InstantMessaging',
  'Meeting'
];

/**
 * Activity groups counted as solo work: work activities that are neither collaboration nor
 * distraction. Only the apps are known, not whether the time was focused, hence not "focus".
 */
export const SOLO_WORK_ACTIVITY_GROUPS: readonly string[] = [
  'Development',
  'Planning',
  'ReadWriteDocument',
  'Design',
  'GenerativeAI',
  'WorkRelatedBrowsing',
  'FileManagement'
];

export type WorkMode = 'solo' | 'collaboration' | 'distraction';

/** Solo work, collaboration and distraction; Other and Idle belong to none of them. */
export const WORK_MODES: ReadonlyArray<{
  mode: WorkMode;
  label: string;
  groups: readonly string[];
}> = [
  { mode: 'solo', label: 'Solo work', groups: SOLO_WORK_ACTIVITY_GROUPS },
  { mode: 'collaboration', label: 'Collaboration', groups: COLLABORATION_ACTIVITY_GROUPS },
  { mode: 'distraction', label: 'Distraction', groups: DISTRACTION_ACTIVITY_GROUPS }
];

/**
 * Colors of the three work modes, shared by the hour grid and the distraction and collaboration
 * cards. Distraction keeps the red of the distraction card; lighter variants for dark mode.
 */
const WORK_MODE_COLORS: Record<WorkMode, { light: string; dark: string }> = {
  solo: { light: '#0072b2', dark: '#56b4e9' },
  collaboration: { light: '#009e73', dark: '#2fc79a' },
  distraction: { light: '#e52e3e', dark: '#f05a66' }
};

export function getWorkModeColor(mode: WorkMode, isDark: boolean): string {
  return WORK_MODE_COLORS[mode][isDark ? 'dark' : 'light'];
}

export interface ActivityBreakdownDataPoint {
  name: string;
  value: number;
  color: string;
  type: string;
  percentage: number;
}

export const ACTIVITY_BREAKDOWN_COVERAGE = 0.9;
export const ACTIVITY_BREAKDOWN_MAX_ITEMS = 6;
const EXCLUDED_ACTIVITY_BREAKDOWN_GROUPS = new Set(['Other', 'Unknown']);

export function getActivityGroupColor(activityGroup: string): string {
  const colorKey = getTailwindClassFromActivity(activityGroup, true) as keyof typeof Color;
  return Color[colorKey] ?? Color['neutral-400'];
}

/** Sums activity durations (keyed by raw activity or activity group) into activity groups. */
export function sumDurationsByActivityGroup(
  durations: Iterable<[string, number]>
): Map<string, number> {
  const groupTotals = new Map<string, number>();
  for (const [activity, durationMs] of durations) {
    const activityGroup = ACTIVITY_LABELS[activity]
      ? activity
      : getActivityGroupFromActivityName(activity);
    groupTotals.set(activityGroup, (groupTotals.get(activityGroup) ?? 0) + durationMs);
  }
  return groupTotals;
}

/**
 * Builds the activity breakdown shown in the donut: the largest groups until they cover 90% of the
 * total or six groups are listed. Other/Unknown are left out; percentages use the full total.
 */
export function buildActivityBreakdown(
  groupTotals: Map<string, number>,
  maxItems = ACTIVITY_BREAKDOWN_MAX_ITEMS,
  coverage = ACTIVITY_BREAKDOWN_COVERAGE
): ActivityBreakdownDataPoint[] {
  const totalDurationMs = Array.from(groupTotals.values()).reduce((sum, value) => sum + value, 0);
  if (!totalDurationMs) {
    return [];
  }

  const sortedActivities = Array.from(groupTotals.entries())
    .filter(
      ([activityGroup, value]) =>
        !EXCLUDED_ACTIVITY_BREAKDOWN_GROUPS.has(activityGroup) && value > 0
    )
    .map(([activityGroup, value]) => ({
      name: ACTIVITY_LABELS[activityGroup] ?? activityGroup,
      value,
      color: getActivityGroupColor(activityGroup),
      type: activityGroup,
      percentage: value / totalDurationMs
    }))
    .sort((a, b) => b.value - a.value);

  let includedDurationMs = 0;
  const visibleActivities: ActivityBreakdownDataPoint[] = [];
  for (const activity of sortedActivities) {
    if (visibleActivities.length >= maxItems || includedDurationMs / totalDurationMs >= coverage) {
      break;
    }
    visibleActivities.push(activity);
    includedDurationMs += activity.value;
  }
  return visibleActivities;
}

/** Durations from one hour on with one decimal (e.g. "2.4 hrs"), shorter ones in minutes. */
export function formatDurationOneDecimal(durationInMs: number): string {
  if (!Number.isFinite(durationInMs) || durationInMs < 60 * 60_000) {
    return formatDuration(durationInMs);
  }
  return `${(durationInMs / (60 * 60_000)).toFixed(1)} hrs`;
}

/**
 * Compact duration for monthly figures: whole hours from one hour on ("141 hrs"), minutes below.
 */
export function formatDurationShort(durationInMs: number): string {
  if (!Number.isFinite(durationInMs) || durationInMs < 60 * 60_000) {
    return formatDuration(durationInMs);
  }
  const hours = Math.round(durationInMs / (60 * 60_000));
  return `${hours} ${hours === 1 ? 'hr' : 'hrs'}`;
}
