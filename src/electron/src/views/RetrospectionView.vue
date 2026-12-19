<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import {
  Activity,
  DataPointType,
  type ActiveHoursInsight,
  type ActivitySessions,
  type ChartDataPoint,
  type RetrospectionDataSection,
  type TimeActive
} from '../utils/retrospection/types';
import {
  buildActivityBreakdown,
  formatDuration,
  getTailwindClassFromActivity,
  sumDurationsByActivityGroup
} from '../utils/retrospection/utils';
import StackedBarChart from '../components/StackedBarChart.vue';
import ActivityBreakdownCard from '../components/retrospection/ActivityBreakdownCard.vue';
import MonthlyRetrospection from '../components/retrospection/monthly/MonthlyRetrospection.vue';
import { formatMonthKey } from '../../shared/retrospection/Month';
import { isWeekKey } from '../../shared/retrospection/Week';
import type { WeeklyBadge } from '../utils/retrospection/weeklyBadges';
import WeeklyBadgeDialog from '../components/retrospection/weekly/WeeklyBadgeDialog.vue';
import SelfReportTimelineChart from '../components/SelfReportTimelineChart.vue';
import RetrospectionTopItemsCard from '../components/RetrospectionTopItemsCard.vue';
import type ExperienceSamplingDto from '../../shared/dto/ExperienceSamplingDto';
import typedIpcRenderer from '../utils/typedIpcRenderer';
import type { RetrospectionTrackerAvailability } from '../utils/retrospection/availability';
import {
  getRetrospectionTimelineBoundsForRange,
  getRetrospectionWorkdayRange,
  type RetrospectionWorkdayRange
} from '../../shared/retrospection/Workday';

const isLoading = ref(false);
// `?month=YYYY-MM` opens the monthly view of that month, e.g. from the monthly notification.
const route = useRoute();
function getRequestedMonth(): string | null {
  const month = route.query.month;
  return typeof month === 'string' && /^\d{4}-\d{2}$/.test(month) ? month : null;
}
const initialMonth = getRequestedMonth();
const viewMode = ref<'day' | 'month'>(initialMonth ? 'month' : 'day');
const selectedMonth = ref(initialMonth ?? formatMonthKey(new Date()));
// An open window may get a new month without a reload (only the URL fragment changes).
watch(
  () => route.query.month,
  () => {
    const month = getRequestedMonth();
    if (!month) return;
    selectedMonth.value = month;
    viewMode.value = 'month';
  }
);
// `?week=YYYY-MM-DD` (its Monday) reveals that week's badge, e.g. from the weekly badge notification.
const revealedBadge = ref<WeeklyBadge | null>(null);
async function revealRequestedBadge(): Promise<void> {
  const week = route.query.week;
  if (!isWeekKey(week)) return;
  try {
    const [badge] = await typedIpcRenderer.invoke('retrospectionGetWeeklyBadges', [week]);
    revealedBadge.value = badge ?? null;
  } catch (error) {
    console.error('Error loading the weekly badge', error);
  }
}
watch(() => route.query.week, revealRequestedBadge, { immediate: true });
const selectedDay = ref(formatDateInputValue(new Date()));
const timezoneVersion = ref(0);
const allWindowActivities = ref<ActivitySessions[]>([]);
const chartDataWindowActivities = ref<ChartDataPoint[]>([]);
const longestTimeActive = ref<TimeActive | undefined>(undefined);
const activeHoursInsight = ref<ActiveHoursInsight | undefined>(undefined);
const topApps = ref<ActivitySessions[]>([]);
const topWebsites = ref<ActivitySessions[]>([]);
const topWindowTitles = ref<ActivitySessions[]>([]);
const selfReports = ref<ExperienceSamplingDto[]>([]);
const loadErrors = ref<RetrospectionDataSection[]>([]);
const selectedWorkdayRange = computed<RetrospectionWorkdayRange>(() => {
  void timezoneVersion.value;
  return getRetrospectionWorkdayRange(selectedDay.value);
});
const trackerAvailability = ref<RetrospectionTrackerAvailability | null>(null);
const activityInsightsEnabled = computed(
  () => trackerAvailability.value?.activityInsightsEnabled ?? false
);
const experienceSamplingEnabled = computed(
  () => trackerAvailability.value?.selfReportsEnabled ?? false
);
const trackerAvailabilityMessages = computed(() => trackerAvailability.value?.messages ?? []);
const activityInsightMessages = computed(
  () => trackerAvailability.value?.activityInsightMessages ?? []
);
const selfReportMessages = computed(() => trackerAvailability.value?.selfReportMessages ?? []);
let loadRequestVersion = 0;

const SECTION_LABELS: Record<RetrospectionDataSection, string> = {
  activities: 'activity timeline',
  activeHours: 'active hours',
  longestActivePeriod: 'longest active period',
  topApps: 'top apps',
  topWebsites: 'top websites',
  topWindowTitles: 'top window titles',
  selfReports: 'self-reports',
  dashboard: 'retrospection dashboard'
};
const SECTION_ORDER = Object.keys(SECTION_LABELS) as RetrospectionDataSection[];

const earliestUserComputerActivity = computed((): number => {
  return (
    chartDataWindowActivities.value?.reduce((acc, activity) => {
      if (activity.start.getTime() < acc) {
        return activity.start.getTime();
      }
      return acc;
    }, Number.MAX_SAFE_INTEGER) ?? Number.MAX_SAFE_INTEGER
  );
});

const latestUserComputerActivity = computed((): number => {
  return (
    chartDataWindowActivities.value?.reduce((acc, activity) => {
      if (!activity.end) {
        return Date.now();
      }
      if (activity.end.getTime() > acc) {
        return activity.end.getTime();
      }
      return acc;
    }, 0) ?? 0
  );
});

const topItemsAvailable = computed((): boolean => {
  return (
    topApps.value.length > 0 || topWebsites.value.length > 0 || topWindowTitles.value.length > 0
  );
});

const hasActivityData = computed((): boolean => {
  return (chartDataWindowActivities.value?.length ?? 0) > 0;
});

function isVisibleLikertSelfReport(report: ExperienceSamplingDto): boolean {
  return (
    report.answerType === 'LikertScale' &&
    !report.skipped &&
    report.response !== null &&
    report.scale !== null &&
    Number.isFinite(Number(report.response))
  );
}

const hasLikertSelfReports = computed((): boolean => {
  return selfReports.value.some(isVisibleLikertSelfReport);
});

const hasLongestActivePeriod = computed((): boolean => {
  return (longestTimeActive.value?.duration ?? -1) > 0;
});

const hasActivityInsightData = computed((): boolean => {
  return (
    hasActivityData.value ||
    (activeHoursInsight.value?.activeDurationMs ?? 0) > 0 ||
    hasLongestActivePeriod.value ||
    topApps.value.length > 0 ||
    topItemsAvailable.value
  );
});

const hasRetrospectionData = computed((): boolean => {
  return hasActivityInsightData.value || hasLikertSelfReports.value;
});

const hasLoadErrors = computed((): boolean => loadErrors.value.length > 0);

const failedSectionLabels = computed((): string => {
  return loadErrors.value.map((section) => SECTION_LABELS[section]).join(', ');
});

const emptyStateTitle = computed((): string => {
  if (hasLoadErrors.value) {
    return 'Retrospection data could not be loaded.';
  }
  if (!activityInsightsEnabled.value && !experienceSamplingEnabled.value) {
    return 'No retrospection data can be visualized.';
  }
  return 'No data for this day.';
});

const emptyStateDescription = computed((): string => {
  if (hasLoadErrors.value) {
    return `The following sections failed to load: ${failedSectionLabels.value}. Please try again or select a different day.`;
  }
  if (!activityInsightsEnabled.value && !experienceSamplingEnabled.value) {
    return trackerAvailabilityMessages.value.join(' ');
  }
  if (!activityInsightsEnabled.value) {
    return `No visualizable self-reports were recorded for this date. ${activityInsightMessages.value.join(' ')}`;
  }
  if (!experienceSamplingEnabled.value) {
    return `No activity data was recorded for this date. ${selfReportMessages.value.join(' ')}`;
  }
  return 'There is no activity or visualizable self-report data recorded for this date. Please select a different day.';
});

const timelineBounds = computed(() => {
  const activityTimestamps =
    chartDataWindowActivities.value?.flatMap((activity) => [activity.start, activity.end]) ?? [];
  const selfReportTimestamps = selfReports.value
    .filter(isVisibleLikertSelfReport)
    .map((report) => report.promptedAt);

  return getRetrospectionTimelineBoundsForRange(selectedWorkdayRange.value, [
    ...activityTimestamps,
    ...selfReportTimestamps
  ]);
});

const timelineStartDate = computed((): number => {
  return timelineBounds.value?.start ?? selectedWorkdayRange.value.start.getTime();
});

const timelineEndDate = computed((): number => {
  return timelineBounds.value?.end ?? selectedWorkdayRange.value.end.getTime();
});

// Groups raw activities into the same activity categories and colors used by the timeline.
const activityBreakdownData = computed(() =>
  buildActivityBreakdown(
    sumDurationsByActivityGroup(
      allWindowActivities.value.map((session) => [session.type, session.totalDurationMs])
    )
  )
);

const activityBreakdownTitle = computed((): string => {
  const shownActivities = activityBreakdownData.value.length;
  return shownActivities
    ? `Activity Breakdown (top ${shownActivities} activities)`
    : 'Activity Breakdown';
});

onMounted(async () => {
  window.addEventListener('focus', refreshForTimezoneChange);
  document.addEventListener('visibilitychange', refreshForTimezoneChange);
  await loadData();
});

onBeforeUnmount(() => {
  window.removeEventListener('focus', refreshForTimezoneChange);
  document.removeEventListener('visibilitychange', refreshForTimezoneChange);
});

async function loadData() {
  const requestVersion = ++loadRequestVersion;
  const workdayRange = selectedWorkdayRange.value;

  isLoading.value = true;
  loadErrors.value = [];
  resetRetrospectionData();

  try {
    const dashboard = await typedIpcRenderer.invoke('retrospectionGetDashboard', workdayRange);

    if (requestVersion !== loadRequestVersion) {
      return;
    }

    allWindowActivities.value = dashboard.activities;
    chartDataWindowActivities.value = windowActivitiesToChartData(dashboard.activities);
    activeHoursInsight.value = dashboard.activeHours;
    longestTimeActive.value = dashboard.longestActivePeriod;
    topApps.value = dashboard.topApps;
    topWebsites.value = dashboard.topWebsites;
    topWindowTitles.value = dashboard.topWindowTitles;
    selfReports.value = dashboard.selfReports;
    trackerAvailability.value = dashboard.trackerAvailability;
    const errors = new Set(dashboard.errors);
    loadErrors.value = SECTION_ORDER.filter((section) => errors.has(section));
  } catch (error) {
    console.error('Unexpected error loading the retrospection dashboard', error);
    if (requestVersion === loadRequestVersion) {
      resetRetrospectionData();
      loadErrors.value = ['dashboard'];
    }
  } finally {
    if (requestVersion === loadRequestVersion) {
      isLoading.value = false;
    }
  }
}

function resetRetrospectionData() {
  allWindowActivities.value = [];
  chartDataWindowActivities.value = [];
  longestTimeActive.value = undefined;
  activeHoursInsight.value = undefined;
  topApps.value = [];
  topWebsites.value = [];
  topWindowTitles.value = [];
  selfReports.value = [];
}

function windowActivitiesToChartData(activities: ActivitySessions[]): ChartDataPoint[] {
  const dataPoints: ChartDataPoint[] = [];

  activities.forEach((activitySession: ActivitySessions) => {
    activitySession.sessions.forEach((session: TimeActive) => {
      dataPoints.push({
        type: DataPointType.WINDOW_ACTIVITY,
        activity: activitySession.type as Activity,
        start: session.from,
        end: session.to,
        color: getTailwindClassFromActivity(activitySession.type),
        details: session.details,
        hiddenDetailCount: session.hiddenDetailCount
      });
    });
  });

  return dataPoints;
}

function hasSectionLoadError(section: RetrospectionDataSection): boolean {
  return loadErrors.value.includes(section);
}

async function handleDayChange(event: Event) {
  const value = (event.target as HTMLInputElement).value;
  if (!value) return;
  selectedDay.value = value;
  await loadData();
}

function parseDateInputValue(value: string): Date {
  const [year, month, day] = value.split('-').map(Number);
  return new Date(year, month - 1, day);
}

function formatDateInputValue(date: Date): string {
  const year = date.getFullYear();
  const month = `${date.getMonth() + 1}`.padStart(2, '0');
  const day = `${date.getDate()}`.padStart(2, '0');
  return `${year}-${month}-${day}`;
}

const isToday = computed(() => {
  return selectedDay.value === formatDateInputValue(new Date());
});

async function navigateToPreviousDay() {
  const newDate = parseDateInputValue(selectedDay.value);
  newDate.setDate(newDate.getDate() - 1);
  selectedDay.value = formatDateInputValue(newDate);
  await loadData();
}

async function navigateToNextDay() {
  if (isToday.value) return;
  const newDate = parseDateInputValue(selectedDay.value);
  newDate.setDate(newDate.getDate() + 1);
  selectedDay.value = formatDateInputValue(newDate);
  await loadData();
}

async function navigateToToday() {
  const wasMonthView = viewMode.value === 'month';
  viewMode.value = 'day';
  if (isToday.value && !wasMonthView) return;
  selectedDay.value = formatDateInputValue(new Date());
  await loadData();
}

function showMonth() {
  selectedMonth.value = selectedDay.value.slice(0, 7);
  viewMode.value = 'month';
}

let currentTimezoneKey = getTimezoneKey();
let currentLocalDay = formatDateInputValue(new Date());

function getTimezoneKey(): string {
  return `${Intl.DateTimeFormat().resolvedOptions().timeZone}|${new Date().getTimezoneOffset()}`;
}

async function refreshForTimezoneChange(): Promise<void> {
  if (document.visibilityState === 'hidden') return;

  const nextTimezoneKey = getTimezoneKey();
  if (nextTimezoneKey === currentTimezoneKey) return;

  const wasShowingToday = selectedDay.value === currentLocalDay;
  currentTimezoneKey = nextTimezoneKey;
  currentLocalDay = formatDateInputValue(new Date());
  timezoneVersion.value++;
  if (wasShowingToday) {
    selectedDay.value = currentLocalDay;
  }
  await loadData();
}

function getTimeString(date: Date | string | number): string {
  const d = new Date(date);
  const hours = d.getHours().toString().padStart(2, '0');
  const minutes = d.getMinutes().toString().padStart(2, '0');
  return `${hours}:${minutes}`;
}

function getDayLabel(day: string): string {
  const date = parseDateInputValue(day);
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);

  if (
    date.getDate() === today.getDate() &&
    date.getMonth() === today.getMonth() &&
    date.getFullYear() === today.getFullYear()
  ) {
    return 'Today';
  } else if (
    date.getDate() === yesterday.getDate() &&
    date.getMonth() === yesterday.getMonth() &&
    date.getFullYear() === yesterday.getFullYear()
  ) {
    return 'Yesterday';
  } else {
    return date.toLocaleDateString(undefined, {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      year: 'numeric'
    });
  }
}
</script>

<template>
  <WeeklyBadgeDialog v-if="revealedBadge" :badge="revealedBadge" @close="revealedBadge = null" />

  <MonthlyRetrospection
    v-if="viewMode === 'month'"
    v-model:month="selectedMonth"
    @show-today="navigateToToday"
  />

  <template v-else-if="isLoading">
    <div
      class="flex h-screen items-center justify-center text-gray-600 dark:text-gray-300"
      role="status"
      aria-live="polite"
    >
      Loading retrospection…
    </div>
  </template>

  <!-- No data for this day -->
  <template v-else-if="!hasRetrospectionData">
    <div class="flex h-screen items-center justify-center">
      <!-- day picker -->
      <div class="absolute top-6 right-6 z-10 flex items-center gap-1">
        <button
          :disabled="isToday"
          aria-label="Show today"
          class="h-8 rounded border border-gray-300 bg-white px-3 text-sm text-gray-800 disabled:opacity-40 dark:border-neutral-600 dark:bg-neutral-700 dark:text-slate-200"
          title="Show today"
          @click="navigateToToday"
        >
          Today
        </button>
        <button
          aria-label="Show monthly insights"
          class="h-8 rounded border border-gray-300 bg-white px-3 text-sm text-gray-800 dark:border-neutral-600 dark:bg-neutral-700 dark:text-slate-200"
          title="Show monthly insights"
          @click="showMonth"
        >
          Month
        </button>
        <button
          aria-label="Show previous day"
          class="h-8 rounded border border-gray-300 bg-white px-2 text-gray-800 dark:border-neutral-600 dark:bg-neutral-700 dark:text-slate-200"
          title="Show previous day"
          @click="navigateToPreviousDay"
        >
          <svg
            xmlns="http://www.w3.org/2000/svg"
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
          type="date"
          :value="selectedDay"
          :max="formatDateInputValue(new Date())"
          class="h-8 rounded border border-gray-300 bg-white px-2 text-gray-800 dark:border-neutral-600 dark:bg-neutral-700 dark:text-slate-200"
          style="min-width: 140px"
          @change="handleDayChange"
        />
        <button
          :disabled="isToday"
          aria-label="Show next day"
          class="h-8 rounded border border-gray-300 bg-white px-2 text-gray-800 disabled:opacity-40 dark:border-neutral-600 dark:bg-neutral-700 dark:text-slate-200"
          title="Show next day"
          @click="navigateToNextDay"
        >
          <svg
            xmlns="http://www.w3.org/2000/svg"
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
      <div
        class="max-w-xl px-8 text-center text-gray-800 dark:text-gray-200"
        :role="hasLoadErrors ? 'alert' : undefined"
      >
        <h1 class="mb-8 text-2xl font-bold">{{ emptyStateTitle }}</h1>
        <p class="text-gray-600 dark:text-gray-400">{{ emptyStateDescription }}</p>
        <button
          v-if="hasLoadErrors"
          type="button"
          class="mt-6 rounded border border-gray-300 bg-white px-4 py-2 text-sm text-gray-800 dark:border-neutral-600 dark:bg-neutral-700 dark:text-slate-200"
          @click="loadData"
        >
          Try again
        </button>
      </div>
    </div>
  </template>

  <!-- Retrospection dashboard -->
  <template v-else>
    <div class="view flex h-screen flex-col overflow-y-auto">
      <!-- day picker -->
      <div class="absolute top-6 right-6 z-10 flex items-center gap-1">
        <button
          :disabled="isToday"
          aria-label="Show today"
          class="h-8 rounded border border-gray-300 bg-white px-3 text-sm text-gray-800 disabled:opacity-40 dark:border-neutral-600 dark:bg-neutral-700 dark:text-slate-200"
          title="Show today"
          @click="navigateToToday"
        >
          Today
        </button>
        <button
          aria-label="Show monthly insights"
          class="h-8 rounded border border-gray-300 bg-white px-3 text-sm text-gray-800 dark:border-neutral-600 dark:bg-neutral-700 dark:text-slate-200"
          title="Show monthly insights"
          @click="showMonth"
        >
          Month
        </button>
        <button
          aria-label="Show previous day"
          class="h-8 rounded border border-gray-300 bg-white px-2 text-gray-800 dark:border-neutral-600 dark:bg-neutral-700 dark:text-slate-200"
          title="Show previous day"
          @click="navigateToPreviousDay"
        >
          <svg
            xmlns="http://www.w3.org/2000/svg"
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
          type="date"
          :value="selectedDay"
          :max="formatDateInputValue(new Date())"
          class="h-8 rounded border border-gray-300 bg-white px-2 text-gray-800 dark:border-neutral-600 dark:bg-neutral-700 dark:text-slate-200"
          style="min-width: 140px"
          @change="handleDayChange"
        />
        <button
          :disabled="isToday"
          aria-label="Show next day"
          class="h-8 rounded border border-gray-300 bg-white px-2 text-gray-800 disabled:opacity-40 dark:border-neutral-600 dark:bg-neutral-700 dark:text-slate-200"
          title="Show next day"
          @click="navigateToNextDay"
        >
          <svg
            xmlns="http://www.w3.org/2000/svg"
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

      <div>
        <h1 class="primary-blue mb-3 text-2xl font-bold">
          {{ getDayLabel(selectedDay) }} in Review
        </h1>
        <div class="subline mb-8 text-gray-600 dark:text-gray-400">
          Take a moment to reflect on your workday.
        </div>

        <div
          v-if="hasLoadErrors"
          role="alert"
          class="mb-6 rounded border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200"
        >
          One or more visualizations could not be loaded: {{ failedSectionLabels }}.
          <button type="button" class="ml-1 underline" @click="loadData">Try again</button>
        </div>

        <div
          v-if="trackerAvailabilityMessages.length"
          class="mb-6 rounded border border-gray-200 bg-gray-50 px-4 py-3 text-sm text-gray-600 dark:border-neutral-700 dark:bg-neutral-800 dark:text-gray-300"
        >
          <p v-for="message in trackerAvailabilityMessages" :key="message">{{ message }}</p>
        </div>

        <!-- Timeline Visualization -->
        <template v-if="hasActivityData">
          <h1 class="mt-8 mb-2 text-xl font-bold text-gray-900 dark:text-gray-100">
            Activities over time
          </h1>
          <StackedBarChart
            v-if="!isLoading && chartDataWindowActivities"
            :data="chartDataWindowActivities"
            :start-date="timelineStartDate"
            :end-date="timelineEndDate"
            type="WINDOW_ACTIVITY"
          />
        </template>

        <!-- Info Tiles -->
        <h1
          v-if="hasActivityInsightData"
          class="mt-8 mb-2 text-xl font-bold text-gray-900 dark:text-gray-100"
        >
          Insights of your day
        </h1>
        <div v-if="hasActivityInsightData" class="tile-grid">
          <!-- Tile 1: Longest active period -->
          <div
            v-if="hasLongestActivePeriod && longestTimeActive"
            class="rounded border border-gray-200 bg-gray-100 px-4 py-3 text-gray-800 dark:border-transparent dark:bg-neutral-800 dark:text-slate-200"
          >
            <h2 class="primary-blue leading-4 font-bold">Longest active period</h2>
            <p class="mt-2">
              Your longest active streak was
              <b>{{ formatDuration(longestTimeActive!.duration * 60000) }}</b> (between
              {{ getTimeString(longestTimeActive!.from) }} and
              {{ getTimeString(longestTimeActive!.to) }}).
            </p>
          </div>

          <!-- Tile 2: Active hours -->
          <div
            v-if="
              activeHoursInsight && (activeHoursInsight.activeDurationMs > 0 || hasActivityData)
            "
            class="rounded border border-gray-200 bg-gray-100 px-4 py-3 text-gray-800 dark:border-transparent dark:bg-neutral-800 dark:text-slate-200"
          >
            <h2 class="primary-blue leading-4 font-bold">Active hours</h2>
            <dl class="mt-2 space-y-1">
              <div>
                <dt class="inline">Active on the computer:</dt>
                <dd class="ml-1 inline">
                  <b>{{ formatDuration(activeHoursInsight?.activeDurationMs ?? 0) }}</b>
                </dd>
              </div>
              <div v-if="hasActivityData">
                <dt class="inline">Spanning work:</dt>
                <dd class="ml-1 inline">
                  <b>{{
                    formatDuration(latestUserComputerActivity - earliestUserComputerActivity)
                  }}</b>
                  (between {{ getTimeString(earliestUserComputerActivity) }} and
                  {{ getTimeString(latestUserComputerActivity) }})
                </dd>
              </div>
            </dl>
          </div>

          <!-- Tile 3: Activity breakdown -->
          <ActivityBreakdownCard
            v-if="activityBreakdownData.length"
            :title="activityBreakdownTitle"
            :items="activityBreakdownData"
          />
        </div>

        <h1
          v-if="topItemsAvailable"
          class="mt-8 mb-2 text-xl font-bold text-gray-900 dark:text-gray-100"
        >
          Time spent
        </h1>
        <div v-if="topItemsAvailable" class="top-item-grid tile-grid">
          <RetrospectionTopItemsCard v-if="topApps.length" title="Top apps" :items="topApps" />
          <RetrospectionTopItemsCard
            v-if="topWebsites.length"
            title="Top websites"
            :items="topWebsites"
          />
          <RetrospectionTopItemsCard
            v-if="topWindowTitles.length"
            title="Top window titles"
            :items="topWindowTitles"
          />
        </div>

        <!-- Self-report Visualization -->
        <template v-if="experienceSamplingEnabled">
          <h1 class="mt-8 mb-2 text-xl font-bold text-gray-900 dark:text-gray-100">
            Self-reports over time
          </h1>
          <SelfReportTimelineChart
            v-if="!isLoading && hasLikertSelfReports"
            :data="selfReports"
            :start-date="timelineStartDate"
            :end-date="timelineEndDate"
          />
          <div
            v-else-if="!isLoading && hasSectionLoadError('selfReports')"
            class="rounded border border-red-200 bg-red-50 px-4 py-3 text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200"
          >
            Self-reports could not be loaded for this day.
          </div>
          <div
            v-else-if="!isLoading"
            class="rounded border border-gray-200 bg-gray-100 px-4 py-3 text-gray-700 dark:border-transparent dark:bg-neutral-800 dark:text-slate-300"
          >
            No self-reports that can be visualized were recorded for this day.
          </div>
        </template>
      </div>
    </div>
  </template>
</template>

<style lang="less" scoped>
@import '../styles/variables';

h2.primary-blue {
  color: @primary-color;
}

.primary-blue {
  color: @primary-color;
}

.view {
  padding: 25px;
}

.tile-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  align-items: stretch;
  gap: 1.2rem;
  width: 100%;
}

.top-item-grid {
  margin-top: 0;
}

@media (max-width: 960px) {
  .tile-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@media (max-width: 680px) {
  .tile-grid {
    grid-template-columns: 1fr;
  }
}
</style>
