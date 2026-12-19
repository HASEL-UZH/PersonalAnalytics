<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import typedIpcRenderer from '../../../utils/typedIpcRenderer';
import type {
  MonthlyRetrospectionDashboard,
  MonthlyRetrospectionSection
} from '../../../utils/retrospection/monthlyTypes';
import {
  buildHourWeekdayGrid,
  buildWeekdayProfile,
  formatMinuteOfDay,
  getGroupShareDeltas,
  getHourRange,
  getRegularGridBounds,
  getScheduledWorkdays,
  getMonthlyKpis,
  getOutsideWorkHoursSummary,
  getTypicalDaySpan,
  isRegularHourCell,
  getVisibleWeekdays,
  getVisitSummary,
  NON_ACTIVITY_GROUPS,
  sumGroupDurations
} from '../../../utils/retrospection/monthly';
import {
  buildSelfReportComparisons,
  buildSelfReportInsights,
  getSelfReportHighlights,
  getSelfReportPeak,
  getVisibleSelfReportQuestions,
  getWeekdayPluralLabel
} from '../../../utils/retrospection/monthlyInsights';
import type { SelfReportHighlight } from '../../../utils/retrospection/monthlyInsights';
import {
  buildActivityBreakdown,
  formatDurationOneDecimal,
  formatDurationShort,
  getWorkModeColor
} from '../../../utils/retrospection/utils';
import { useIsDark } from './chartHelpers';
import {
  countWorkdays,
  formatMonthKey,
  MIN_MONTH_WORKDAYS,
  shiftMonthKey
} from '../../../../shared/retrospection/Month';
import ActivityBreakdownCard from '../ActivityBreakdownCard.vue';
import ChangeBadge from './ChangeBadge.vue';
import HourWeekdayHeatmap from './HourWeekdayHeatmap.vue';
import InfoTip from './InfoTip.vue';
import InputInsights from './InputInsights.vue';
import SelfReportPanel from './SelfReportPanel.vue';
import VisitSplit from './VisitSplit.vue';
import WeekdayTimeline from './WeekdayTimeline.vue';
import ShowMoreToggle from './ShowMoreToggle.vue';
import WeeklyBadgeShelf from '../weekly/WeeklyBadgeShelf.vue';

const props = defineProps({
  month: { type: String, required: true }
});

const emit = defineEmits<{
  (e: 'update:month', value: string): void;
  (e: 'show-today'): void;
}>();

const SECTION_LABELS: Record<MonthlyRetrospectionSection, string> = {
  activities: 'activity insights',
  previousMonth: 'previous month comparison',
  workHours: 'work hours',
  selfReports: 'self-reports',
  dashboard: 'monthly retrospection'
};

const isLoading = ref(false);
const dashboard = ref<MonthlyRetrospectionDashboard | null>(null);
const loadErrors = ref<MonthlyRetrospectionSection[]>([]);
let loadRequestVersion = 0;

const currentMonth = computed(() => formatMonthKey(new Date()));
const isCurrentMonth = computed(() => props.month === currentMonth.value);
const monthLabel = computed(() =>
  formatMonthLabel(props.month, { month: 'long', year: 'numeric' })
);
/** e.g. "vs. November", or "vs. Nov 1–16" while the current month is still in progress. */
const comparisonLabel = computed(() => {
  const throughDay = previousMonth.value?.throughDayOfMonth;
  return throughDay
    ? `vs. ${formatMonthLabel(shiftMonthKey(props.month, -1), { month: 'short' })} 1–${throughDay}`
    : `vs. ${previousMonthLabel.value}`;
});
const previousMonthLabel = computed(() =>
  formatMonthLabel(shiftMonthKey(props.month, -1), { month: 'long' })
);

const days = computed(() => dashboard.value?.days ?? []);
const availability = computed(() => dashboard.value?.trackerAvailability ?? null);
const userInputEnabled = computed(() => availability.value?.activityInsightsEnabled ?? false);
const kpis = computed(() => getMonthlyKpis(days.value));
const hasActivityData = computed(() => kpis.value.activeDays > 0);
const workdayCount = computed(() => countWorkdays(days.value));
/** A couple of short days show no patterns, only empty figures: wait for enough workdays. */
const showActivityInsights = computed(
  () => hasActivityData.value && workdayCount.value >= MIN_MONTH_WORKDAYS
);
const tooLittleActivityMessage = `Monthly activity insights need at least ${MIN_MONTH_WORKDAYS} days with 30 minutes or more on the computer.`;
const previousMonth = computed(() => dashboard.value?.previousMonth ?? null);
const failedSectionLabels = computed(() =>
  loadErrors.value.map((section) => SECTION_LABELS[section]).join(', ')
);

const weekdays = computed(() => getVisibleWeekdays(days.value));
const hourRange = computed(() => getHourRange(days.value, dashboard.value?.workSchedule ?? null));
const groupTotals = computed(() => sumGroupDurations(days.value));
// A month has more room (and more activities worth showing) than a single day.
const MONTHLY_BREAKDOWN_MAX_ITEMS = 8;
const MONTHLY_BREAKDOWN_COVERAGE = 0.98;
const breakdown = computed(() =>
  buildActivityBreakdown(
    new Map(Object.entries(groupTotals.value)),
    MONTHLY_BREAKDOWN_MAX_ITEMS,
    MONTHLY_BREAKDOWN_COVERAGE
  )
);
const shareDeltas = computed(() => getGroupShareDeltas(groupTotals.value, previousMonth.value));
// Weekends without a regular day would only add empty rows; a weekday off stays visible as "–".
const weekdayProfiles = computed(() =>
  buildWeekdayProfile(days.value, weekdays.value).filter(
    (profile) => profile.activeDays > 0 || (profile.weekday !== 0 && profile.weekday !== 6)
  )
);
const showTimeDetails = ref(false);
const timeDetailsLabel = computed(() =>
  hasRegularHours.value
    ? 'Show activity breakdown, solo work vs. collaboration per hour, distraction and collaboration'
    : 'Show activity breakdown, distraction and collaboration'
);
const weekdayTimelineTitle = computed(() =>
  dashboard.value?.workSchedule
    ? 'Your typical day per weekday, within and outside your work hours'
    : 'Your typical day per weekday'
);
/** Activities below this share of the month's activity are left out of the weekday legend. */
const MIN_WEEKDAY_GROUP_SHARE = 0.005;
const weekdayGroupOrder = computed(() => {
  const entries = Object.entries(groupTotals.value).filter(
    ([group, durationMs]) => durationMs > 0 && !NON_ACTIVITY_GROUPS.has(group)
  );
  const total = entries.reduce((sum, [, durationMs]) => sum + durationMs, 0);
  return entries
    .filter(([, durationMs]) => durationMs >= total * MIN_WEEKDAY_GROUP_SHARE)
    .sort((a, b) => b[1] - a[1])
    .map(([group]) => group);
});
/** Rows and columns for the pattern grids: no empty rows for one-off late evenings. */
const gridBounds = computed(() =>
  getRegularGridBounds(
    days.value,
    weekdays.value,
    hourRange.value,
    dashboard.value?.workSchedule ?? null
  )
);
const hourGrid = computed(() =>
  buildHourWeekdayGrid(days.value, gridBounds.value.weekdays, gridBounds.value.hourRange)
);
const hasRegularHours = computed(
  () => showActivityInsights.value && hourGrid.value.some((row) => row.some(isRegularHourCell))
);

const outsideWorkHours = computed(() => getOutsideWorkHoursSummary(days.value));
const distraction = computed(() => getVisitSummary(days.value, 'distraction'));
const collaboration = computed(() => getVisitSummary(days.value, 'collaboration'));

const selfReportInsights = computed(() =>
  dashboard.value
    ? getVisibleSelfReportQuestions(dashboard.value).map((question) =>
        buildSelfReportInsights(question, weekdays.value, hourRange.value)
      )
    : []
);
/** Significant patterns per question id, tested over several months of answers. */
const selfReportHighlights = computed(() => {
  const patterns = dashboard.value?.selfReportPatterns;
  if (!patterns) return new Map<string, SelfReportHighlight[]>();
  return new Map(
    patterns.questions.map((question) => [
      question.id,
      getSelfReportHighlights(
        buildSelfReportComparisons(question, patterns.contexts, dashboard.value!.keyDetailsEnabled)
      )
    ])
  );
});
/** e.g. "Oct–Dec 2026" (or "Nov 2026–Jan 2027" across a year). */
const patternPeriod = computed(() => {
  const patterns = dashboard.value?.selfReportPatterns;
  if (!patterns) return '';
  const sameYear = patterns.fromMonth.slice(0, 4) === patterns.toMonth.slice(0, 4);
  const from = formatMonthLabel(
    patterns.fromMonth,
    sameYear ? { month: 'short' } : { month: 'short', year: 'numeric' }
  );
  return `${from}–${formatMonthLabel(patterns.toMonth, { month: 'short', year: 'numeric' })}`;
});
const hasSelfReportData = computed(() => selfReportInsights.value.length > 0);
const hasData = computed(() => showActivityInsights.value || hasSelfReportData.value);
const selfReportPeak = computed(() => getSelfReportPeak(selfReportInsights.value));
const typicalDay = computed(() => getTypicalDaySpan(days.value));

const isDark = useIsDark();
const distractionColor = computed(() => getWorkModeColor('distraction', isDark.value));
const collaborationColor = computed(() => getWorkModeColor('collaboration', isDark.value));
/** Change in the share of active time vs. the previous month, in percentage points. */
const distractionShareDelta = computed(() =>
  shareDelta(distraction.value.shareOfActiveTime, previousMonth.value?.distractionMs)
);
const collaborationShareDelta = computed(() =>
  shareDelta(collaboration.value.shareOfActiveTime, previousMonth.value?.collaborationMs)
);
const showWorkHoursSection = computed(
  () => showActivityInsights.value && dashboard.value?.workSchedule != null
);

// Info texts: one short paragraph per line (InfoTip shows each line as its own paragraph).
const breakdownInfo = computed(() =>
  [
    'Share of your tracked time per activity, for your top activities.',
    "'Other' and unknown activities are left out. Hover over an activity to see the hours.",
    previousMonth.value
      ? `▲/▼ shows how many percentage points (pp) an activity's share changed (${comparisonLabel.value}).`
      : ''
  ].join('\n')
);
const TYPICAL_DAY_INFO = [
  'The median time of your first and last activity on the computer.',
  'Only regular workdays count: days off with just a quick check are left out.'
].join('\n');
const WEEKDAY_PROFILE_INFO = [
  'Your typical day for each weekday, from your usual first to your usual last activity (median).',
  'Colors show what you did in each hour. The taller an hour, the more active minutes it had on average (full height from 40 minutes).',
  'The vertical lines mark the start and end of your work hours; activity outside them (and on days off) is faded. On the right: your average active time within your work hours, plus (+) the time outside them.',
  'Click an activity in the legend to show only that one (in full color, also outside your work hours); the numbers on the right then show its average time.',
  'Days with only a little activity (less than 30% of your typical day, e.g. a holiday with a quick email check) are left out, so they do not pull the average down.',
  'Weekends only appear if you were active on them.'
].join('\n');
const WORK_MODE_GRID_INFO = [
  'Each cell is one hour on one weekday, split by how you spent that hour on average this month.',
  'Solo work: coding, planning, reading and writing documents, design, generative AI, work-related browsing and file management.',
  'Collaboration: email, instant messaging and meetings. Distraction: social media and work-unrelated browsing.',
  'Other and idle time are left out. Only hours you were regularly active are shown (on at least 2 of those weekdays, and for at least 10 minutes on average); hours with less than 30 active minutes on average are shown lighter, the fewer minutes the lighter.',
  'The All day row adds up all hours shown for that weekday.',
  'The outline marks your work hours.'
].join('\n');
const VISITS_NOTE =
  'A visit is a stretch of time in these activities; switching between them counts as one visit. Quick checks are visits under 2 minutes.';
const CLASSIFICATION_NOTE =
  'Activities are classified automatically from app names and window titles, so some may be assigned to the wrong category.';
const DISTRACTION_INFO = [
  'Time on social media and work-unrelated websites.',
  VISITS_NOTE,
  CLASSIFICATION_NOTE
].join('\n');
const COLLABORATION_INFO = [
  'Time in email, instant messaging and meetings.',
  VISITS_NOTE,
  CLASSIFICATION_NOTE,
  'Meetings are currently underrepresented: they only count while a meeting app is in the foreground on this computer, and calendar data is not used yet.'
].join('\n');
function formatMonthLabel(monthKey: string, options: Intl.DateTimeFormatOptions): string {
  const [year, month] = monthKey.split('-').map(Number);
  return new Date(year, month - 1, 1).toLocaleDateString(undefined, options);
}

function formatPercent(value: number): string {
  return `${Math.round(value * 100)}%`;
}

/** Relative change vs. the previous month, or `null` without a baseline. */
function relativeChange(current: number, previous: number | null | undefined): number | null {
  return previous ? (current - previous) / previous : null;
}

// The highlight tiles lead with averages per day; their changes compare averages too.
const scheduledWorkdays = computed(() => getScheduledWorkdays(days.value));
const activePerWorkdayMs = computed(() =>
  scheduledWorkdays.value.length
    ? scheduledWorkdays.value.reduce((sum, day) => sum + day.activeDurationMs, 0) /
      scheduledWorkdays.value.length
    : 0
);
const activePerDayChange = computed(() => {
  const previous = previousMonth.value;
  return relativeChange(
    activePerWorkdayMs.value,
    previous?.scheduledWorkdayCount
      ? previous.scheduledWorkdayActiveMs / previous.scheduledWorkdayCount
      : null
  );
});
const outsidePerDayMs = computed(() =>
  outsideWorkHours.value.dayCount
    ? outsideWorkHours.value.totalMs / outsideWorkHours.value.dayCount
    : 0
);
const outsidePerDayChange = computed(() => {
  const previous = previousMonth.value;
  return relativeChange(
    outsidePerDayMs.value,
    previous?.outsideWorkHoursMs && previous.outsideWorkHoursDays
      ? previous.outsideWorkHoursMs / previous.outsideWorkHoursDays
      : null
  );
});

function shareDelta(currentShare: number, previousMs: number | undefined): number | null {
  const previousActiveMs = previousMonth.value?.activeDurationMs;
  if (previousMs === undefined || !previousActiveMs) return null;
  return (currentShare - previousMs / previousActiveMs) * 100;
}

async function loadData() {
  const requestVersion = ++loadRequestVersion;
  isLoading.value = true;
  loadErrors.value = [];
  try {
    const result = await typedIpcRenderer.invoke('retrospectionGetMonthlyDashboard', props.month);
    if (requestVersion !== loadRequestVersion) return;
    dashboard.value = result;
    loadErrors.value = result.errors;
  } catch (error) {
    console.error('Unexpected error loading the monthly retrospection', error);
    if (requestVersion === loadRequestVersion) {
      dashboard.value = null;
      loadErrors.value = ['dashboard'];
    }
  } finally {
    if (requestVersion === loadRequestVersion) isLoading.value = false;
  }
}

function navigateMonth(delta: number) {
  const next = shiftMonthKey(props.month, delta);
  if (next > currentMonth.value) return;
  emit('update:month', next);
}

function onMonthInput(event: Event) {
  const value = (event.target as HTMLInputElement).value;
  if (value && value <= currentMonth.value) emit('update:month', value);
}

watch(() => props.month, loadData);
onMounted(loadData);
</script>

<template>
  <div class="view flex h-screen flex-col overflow-y-auto">
    <!-- view & month picker -->
    <div class="absolute top-6 right-6 z-10 flex items-center gap-1">
      <button
        aria-label="Show today"
        class="h-8 rounded border border-gray-300 bg-white px-3 text-sm text-gray-800 dark:border-neutral-600 dark:bg-neutral-700 dark:text-slate-200"
        title="Show today"
        @click="emit('show-today')"
      >
        Today
      </button>
      <button
        aria-pressed="true"
        class="h-8 rounded border border-sky-600 bg-sky-50 px-3 text-sm font-semibold text-sky-800 dark:border-sky-400 dark:bg-sky-950 dark:text-sky-200"
        title="Monthly insights"
        disabled
      >
        Month
      </button>
      <button
        aria-label="Show previous month"
        class="h-8 rounded border border-gray-300 bg-white px-2 text-gray-800 dark:border-neutral-600 dark:bg-neutral-700 dark:text-slate-200"
        title="Show previous month"
        @click="navigateMonth(-1)"
      >
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2.5"
          stroke-linecap="round"
          stroke-linejoin="round"
          class="h-4 w-4"
        >
          <polyline points="15 18 9 12 15 6" />
        </svg>
      </button>
      <input
        type="month"
        :value="month"
        :max="currentMonth"
        aria-label="Select month"
        class="h-8 rounded border border-gray-300 bg-white px-2 text-gray-800 dark:border-neutral-600 dark:bg-neutral-700 dark:text-slate-200"
        style="min-width: 150px"
        @change="onMonthInput"
      />
      <button
        :disabled="isCurrentMonth"
        aria-label="Show next month"
        class="h-8 rounded border border-gray-300 bg-white px-2 text-gray-800 disabled:opacity-40 dark:border-neutral-600 dark:bg-neutral-700 dark:text-slate-200"
        title="Show next month"
        @click="navigateMonth(1)"
      >
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2.5"
          stroke-linecap="round"
          stroke-linejoin="round"
          class="h-4 w-4"
        >
          <polyline points="9 18 15 12 9 6" />
        </svg>
      </button>
    </div>

    <h1 class="primary-blue mb-6 text-2xl font-bold">{{ monthLabel }} in Review</h1>

    <div v-if="isLoading" class="py-16 text-center text-gray-600 dark:text-gray-300" role="status">
      Loading monthly insights…
    </div>

    <template v-else>
      <div
        v-if="loadErrors.length"
        role="alert"
        class="mb-6 rounded border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200"
      >
        One or more insights could not be loaded: {{ failedSectionLabels }}.
        <button type="button" class="ml-1 underline" @click="loadData">Try again</button>
      </div>

      <div
        v-if="availability?.messages.length"
        class="mb-6 rounded border border-gray-200 bg-gray-50 px-4 py-3 text-sm text-gray-600 dark:border-neutral-700 dark:bg-neutral-800 dark:text-gray-300"
      >
        <p v-for="message in availability.messages" :key="message">{{ message }}</p>
      </div>

      <div v-if="dashboard && !hasData" class="py-16 text-center text-gray-700 dark:text-gray-300">
        <template v-if="hasActivityData">
          <h2 class="mb-3 text-xl font-bold">Not enough data for {{ monthLabel }} yet.</h2>
          <p class="text-gray-600 dark:text-gray-400">{{ tooLittleActivityMessage }}</p>
        </template>
        <template v-else>
          <h2 class="mb-3 text-xl font-bold">No data for {{ monthLabel }}.</h2>
          <p class="text-gray-600 dark:text-gray-400">
            There is no activity or self-report data recorded for this month. Please select a
            different month.
          </p>
        </template>
      </div>

      <template v-if="dashboard && hasData">
        <!-- Self-reports only: say why the activity insights are missing. -->
        <div
          v-if="hasActivityData && !showActivityInsights"
          class="mb-6 rounded border border-gray-200 bg-gray-50 px-4 py-3 text-sm text-gray-600 dark:border-neutral-700 dark:bg-neutral-800 dark:text-gray-300"
        >
          <span class="font-semibold">Not enough activity data yet.</span>
          {{ tooLittleActivityMessage }}
        </div>

        <!-- Highlights -->
        <div v-if="showActivityInsights || selfReportPeak" class="kpi-grid">
          <div v-if="showActivityInsights" class="tile">
            <div class="tile-label">Active on the computer</div>
            <div class="value-row">
              <span class="tile-value">{{
                scheduledWorkdays.length ? formatDurationOneDecimal(activePerWorkdayMs) : '–'
              }}</span>
              <span class="text-sm">per workday</span>
            </div>
            <div v-if="activePerDayChange !== null">
              <ChangeBadge :value="activePerDayChange" :comparison-label="comparisonLabel" />
            </div>
            <div class="tile-note">
              on {{ scheduledWorkdays.length }}
              {{ scheduledWorkdays.length === 1 ? 'workday' : 'workdays' }} ·
              {{ formatDurationShort(kpis.activeDurationMs) }} in total this month
            </div>
          </div>

          <div v-if="showWorkHoursSection" class="tile">
            <div class="tile-label">Outside your work hours</div>
            <div class="value-row">
              <span class="tile-value">{{
                outsideWorkHours.dayCount ? formatDurationOneDecimal(outsidePerDayMs) : 'None'
              }}</span>
              <span v-if="outsideWorkHours.dayCount" class="text-sm">per day</span>
            </div>
            <div v-if="outsidePerDayChange !== null">
              <ChangeBadge
                :value="outsidePerDayChange"
                sentiment="lowerIsBetter"
                :comparison-label="comparisonLabel"
              />
            </div>
            <div class="tile-note">
              <template v-if="outsideWorkHours.dayCount">
                {{ formatDurationShort(outsideWorkHours.totalMs) }} in total on
                {{ outsideWorkHours.dayCount }}
                {{ outsideWorkHours.dayCount === 1 ? 'day' : 'days'
                }}<template v-if="outsideWorkHours.nonWorkingDayCount">
                  ({{ outsideWorkHours.nonWorkingDayCount }}
                  {{ outsideWorkHours.nonWorkingDayCount === 1 ? 'day' : 'days' }} off)</template
                >
              </template>
              <template v-else>You stayed within your work hours</template>
            </div>
          </div>

          <div v-if="selfReportPeak" class="tile">
            <div class="tile-label">Highest self-reports</div>
            <div class="tile-value">
              {{ getWeekdayPluralLabel(Number(selfReportPeak.weekday.key)) }}
            </div>
            <div class="tile-note line-clamp-2" :title="selfReportPeak.insights.question.question">
              “{{ selfReportPeak.insights.question.question }}”:
              {{ selfReportPeak.weekday.mean!.toFixed(1) }} vs.
              {{ selfReportPeak.insights.mean!.toFixed(1) }} on average (1–{{
                selfReportPeak.insights.question.scale
              }})
            </div>
          </div>

          <div v-if="showActivityInsights && typicalDay" class="tile">
            <div class="kpi-header">
              <span class="tile-label">Your typical day</span>
              <InfoTip :text="TYPICAL_DAY_INFO" label="About your typical day" />
            </div>
            <div class="tile-value">
              {{ formatMinuteOfDay(typicalDay.start) }}–{{ formatMinuteOfDay(typicalDay.end) }}
            </div>
            <div class="tile-note">First and last activity</div>
          </div>
        </div>

        <WeeklyBadgeShelf v-if="showActivityInsights" :month="month" />

        <!-- Time split -->
        <template v-if="showActivityInsights && breakdown.length">
          <h2 class="section-title">Where your time went</h2>
          <div class="tile">
            <div class="tile-header mb-5">
              <h3 class="tile-label">{{ weekdayTimelineTitle }}</h3>
              <InfoTip :text="WEEKDAY_PROFILE_INFO" label="About your typical day per weekday" />
            </div>
            <WeekdayTimeline
              :profiles="weekdayProfiles"
              :group-order="weekdayGroupOrder"
              :work-schedule="dashboard.workSchedule"
            />
          </div>
          <ShowMoreToggle v-model="showTimeDetails" class="mt-1" :label="timeDetailsLabel" />
          <div v-if="showTimeDetails" class="mt-3">
            <div class="two-column">
              <ActivityBreakdownCard
                :title="`Activity Breakdown (top ${breakdown.length} activities)`"
                :info="breakdownInfo"
                :items="breakdown"
                :share-deltas="previousMonth ? shareDeltas : null"
                :format-duration-fn="formatDurationShort"
                show-shares
              />
              <div v-if="hasRegularHours" class="tile">
                <div class="tile-header mb-5">
                  <h3 class="tile-label">
                    Solo work, collaboration and distraction per hour of day
                  </h3>
                  <InfoTip
                    :text="WORK_MODE_GRID_INFO"
                    label="About solo work, collaboration and distraction per hour of day"
                  />
                </div>
                <HourWeekdayHeatmap
                  :rows="hourGrid"
                  :weekdays="gridBounds.weekdays"
                  :work-schedule="dashboard.workSchedule"
                  mode="workMode"
                />
              </div>
            </div>
            <!-- Distraction & collaboration -->
            <div class="two-column mt-5">
              <div class="tile flex flex-col">
                <div class="tile-header">
                  <h3 class="tile-label">
                    Distraction from social media and work-unrelated browsing
                  </h3>
                  <InfoTip :text="DISTRACTION_INFO" label="About distraction" />
                </div>
                <p v-if="!distraction.durationMs" class="tile-note mt-2">
                  No time on social media or work-unrelated browsing this month.
                </p>
                <div v-else class="mt-2 flex flex-wrap items-baseline gap-x-2">
                  <span class="tile-value">{{ formatPercent(distraction.shareOfActiveTime) }}</span>
                  <span class="text-sm">of your active time</span>
                  <ChangeBadge
                    v-if="distractionShareDelta !== null"
                    :value="distractionShareDelta"
                    unit="pp"
                    sentiment="lowerIsBetter"
                    :comparison-label="comparisonLabel"
                  />
                </div>
                <div v-if="distraction.durationMs" class="tile-note">
                  {{ formatDurationOneDecimal(distraction.durationMs) }} in total<template
                    v-if="distraction.visitCount"
                  >
                    · on average {{ distraction.averageVisitsPerActiveDay.toFixed(1) }} visits per
                    day you used the computer</template
                  >
                </div>

                <template v-if="distraction.visitCount">
                  <VisitSplit
                    class="mt-4"
                    :quick-count="distraction.quickVisitCount"
                    :long-count="distraction.visitCount - distraction.quickVisitCount"
                    :quick-duration-ms="distraction.quickVisitDurationMs"
                    :long-duration-ms="distraction.longVisitDurationMs"
                    :color="distractionColor"
                  />
                </template>
              </div>

              <div class="tile flex flex-col">
                <div class="tile-header">
                  <h3 class="tile-label">
                    Collaboration through email, instant messaging and meetings
                  </h3>
                  <InfoTip :text="COLLABORATION_INFO" label="About collaboration" />
                </div>
                <p v-if="!collaboration.durationMs" class="tile-note mt-2">
                  No time on email, instant messaging or meetings this month.
                </p>
                <div v-else class="mt-2 flex flex-wrap items-baseline gap-x-2">
                  <span class="tile-value">{{
                    formatPercent(collaboration.shareOfActiveTime)
                  }}</span>
                  <span class="text-sm">of your active time</span>
                  <ChangeBadge
                    v-if="collaborationShareDelta !== null"
                    :value="collaborationShareDelta"
                    unit="pp"
                    :comparison-label="comparisonLabel"
                  />
                </div>
                <div v-if="collaboration.durationMs" class="tile-note">
                  {{ formatDurationOneDecimal(collaboration.durationMs) }} in total<template
                    v-if="collaboration.visitCount"
                  >
                    · on average {{ Math.round(collaboration.averageVisitsPerActiveDay) }} visits
                    per day you used the computer</template
                  >
                </div>

                <template v-if="collaboration.visitCount">
                  <VisitSplit
                    class="mt-4"
                    :quick-count="collaboration.quickVisitCount"
                    :long-count="collaboration.visitCount - collaboration.quickVisitCount"
                    :quick-duration-ms="collaboration.quickVisitDurationMs"
                    :long-duration-ms="collaboration.longVisitDurationMs"
                    :color="collaborationColor"
                  />
                </template>
              </div>
            </div>
          </div>
        </template>

        <!-- Self-reports -->
        <template v-if="hasSelfReportData">
          <h2 class="section-title">Your self-reports</h2>
          <div class="space-y-5">
            <SelfReportPanel
              v-for="insights in selfReportInsights"
              :key="insights.question.id"
              :insights="insights"
              :highlights="selfReportHighlights.get(insights.question.id) ?? []"
              :pattern-period="patternPeriod"
            />
          </div>
        </template>

        <!-- User input -->
        <template v-if="showActivityInsights && userInputEnabled">
          <h2 class="section-title">Keyboard and mouse</h2>
          <InputInsights
            :days="days"
            :weekdays="gridBounds.weekdays"
            :hour-range="gridBounds.hourRange"
            :key-details-enabled="dashboard.keyDetailsEnabled"
            :work-schedule="dashboard.workSchedule"
          />
        </template>
      </template>
    </template>
  </div>
</template>

<style lang="less" scoped>
@import '../../../styles/variables';

.primary-blue {
  color: @primary-color;
}

.view {
  padding: 25px;
}

.section-title {
  margin: 2rem 0 0.5rem;
  font-size: 1.25rem;
  font-weight: 700;
  color: #111827;
}

.tile {
  border-radius: 0.25rem;
  border: 1px solid #e5e7eb;
  background: #f3f4f6;
  padding: 0.75rem 1rem;
  color: #1f2937;
  min-width: 0;
}

.tile-label {
  color: @primary-color;
  font-weight: 700;
}

.tile-value {
  margin-top: 0.25rem;
  font-size: 1.5rem;
  font-weight: 700;
}

.kpi-header {
  display: flex;
  align-items: center;
  gap: 0.4rem;
}

.value-row {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  column-gap: 0.5rem;
}

.tile-note {
  font-size: 0.8rem;
  color: #4b5563;
  min-height: 1rem;
}

.two-column-wide {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 1.2rem;
  align-items: stretch;
}

.kpi-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
  gap: 1.2rem;
}

.two-column {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 1.2rem;
  /* Side-by-side tiles share the height of the taller one. */
  align-items: stretch;
}

.tile-header {
  display: flex;
  align-items: flex-start;
  gap: 0.4rem;
}

.tile-header .tile-label {
  margin: 0;
  font-size: 1rem;
  line-height: 1rem;
}

/* From the default window width (1120px) on. */
@media (min-width: 1024px) {
  .two-column-wide {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@media (prefers-color-scheme: dark) {
  .tile {
    border-color: transparent;
    background: #262626;
    color: #e2e8f0;
  }

  .tile-note {
    color: #9ca3af;
  }

  .section-title {
    color: #f3f4f6;
  }
}

@media (max-width: 960px) {
  .two-column {
    grid-template-columns: 1fr;
  }
}
</style>
