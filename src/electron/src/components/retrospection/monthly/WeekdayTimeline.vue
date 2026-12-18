<script setup lang="ts">
import { computed, ref, watch, type PropType } from 'vue';
import type { WorkHoursDto } from '../../../../shared/dto/WorkHoursDto';
import { parseTimeOfDayToMinutes, WEEKDAY_KEYS } from '../../../../shared/retrospection/Month';
import {
  formatHourKey,
  formatMinuteOfDay,
  WEEKDAY_SHORT_LABELS,
  type WeekdayProfile,
  type WeekdayProfileHour
} from '../../../utils/retrospection/monthly';
import { getWeekdayPluralLabel } from '../../../utils/retrospection/monthlyInsights';
import {
  ACTIVITY_LABELS,
  formatDurationOneDecimal,
  formatDurationShort,
  getActivityGroupColor
} from '../../../utils/retrospection/utils';
import ChartTooltip from './ChartTooltip.vue';
import { useChartTooltip, type TooltipLine } from './chartHelpers';

/**
 * A typical day per weekday on a clock axis: from the usual first to the usual last activity,
 * each hour colored by what was done in it and faded when there was little activity (breaks).
 * The outline marks the work hours of that weekday.
 */
const props = defineProps({
  profiles: { type: Array as PropType<WeekdayProfile[]>, required: true },
  /** Group order (largest first) so colors and stacking stay stable across weekdays. */
  groupOrder: { type: Array as PropType<string[]>, required: true },
  workSchedule: { type: Object as PropType<WorkHoursDto | null>, default: null }
});

/** Average active minutes in an hour at which it is drawn at full height. */
const FULL_HOUR_MINUTES = 40;
/** Lowest bar height, so an hour with a few minutes stays visible and hoverable. */
const MIN_HOUR_HEIGHT = 0.15;
/** Outside work hours below this are shown as "–", so a minute of overlap isn't news. */
const MIN_OUTSIDE_MS = 5 * 60_000;

const { tooltipEl, tooltipLines, tooltipVisible, showTooltip, hideTooltip } = useChartTooltip();

/** Activity picked in the legend: the others are dimmed, as in the daily timeline. */
const selectedGroup = ref<string | null>(null);
watch(
  () => props.groupOrder,
  (groups) => {
    if (selectedGroup.value && !groups.includes(selectedGroup.value)) selectedGroup.value = null;
  }
);

function toggleGroup(group: string) {
  selectedGroup.value = selectedGroup.value === group ? null : group;
}

function isDimmed(group: string): boolean {
  return selectedGroup.value !== null && selectedGroup.value !== group;
}

function getWorkHours(weekday: number): { start: number; end: number } | null {
  const day = props.workSchedule?.[WEEKDAY_KEYS[weekday]];
  if (!day?.isWorking) return null;
  return {
    start: parseTimeOfDayToMinutes(day.startTime),
    end: parseTimeOfDayToMinutes(day.endTime)
  };
}

/** Axis in minutes: whole hours covering every typical day and every work-hours frame. */
const axis = computed(() => {
  const starts: number[] = [];
  const ends: number[] = [];
  props.profiles.forEach((profile) => {
    if (profile.typicalStart !== null && profile.typicalEnd !== null) {
      starts.push(profile.typicalStart);
      ends.push(profile.typicalEnd);
    }
    const workHours = getWorkHours(profile.weekday);
    if (workHours) {
      starts.push(workHours.start);
      ends.push(workHours.end);
    }
  });
  if (!starts.length) return { start: 8 * 60, end: 17 * 60 };
  return {
    start: Math.floor(Math.min(...starts) / 60) * 60,
    end: Math.max(
      Math.ceil(Math.max(...ends) / 60) * 60,
      Math.floor(Math.min(...starts) / 60) * 60 + 60
    )
  };
});

const hourTicks = computed(() => {
  const first = axis.value.start / 60;
  const last = axis.value.end / 60;
  const step = last - first > 12 ? 3 : 2;
  const ticks: number[] = [];
  for (let hour = first; hour <= last; hour += step) ticks.push(hour);
  return ticks;
});

function toPercent(minute: number): number {
  const { start, end } = axis.value;
  return ((Math.min(Math.max(minute, start), end) - start) / (end - start)) * 100;
}

function segmentStyle(from: number, to: number) {
  return { left: `${toPercent(from)}%`, width: `${Math.max(toPercent(to) - toPercent(from), 0)}%` };
}

interface HourBlock {
  hour: WeekdayProfileHour;
  from: number;
  to: number;
  segments: Array<{ group: string; durationMs: number }>;
  /** Outside the work hours (or on a day off): drawn faded. */
  outside: boolean;
}

/**
 * Hours within the typical day, clipped to its start and end; hours without activity are gaps.
 * An hour that crosses the start or end of the work hours is split there, so only the part
 * outside is faded.
 */
function getHourBlocks(profile: WeekdayProfile): HourBlock[] {
  if (profile.typicalStart === null || profile.typicalEnd === null) return [];
  const start = profile.typicalStart;
  const end = profile.typicalEnd;
  const workHours = getWorkHours(profile.weekday);
  const isOutside = (from: number, to: number) =>
    props.workSchedule !== null && (!workHours || to <= workHours.start || from >= workHours.end);
  return profile.hours.flatMap((hour) => {
    const from = Math.max(hour.hour * 60, start);
    const to = Math.min(hour.hour * 60 + 60, end);
    const segments = props.groupOrder
      .map((group) => ({ group, durationMs: hour.averageGroupDurationsMs[group] ?? 0 }))
      .filter((segment) => segment.durationMs > 0);
    if (to <= from || !segments.length) return [];
    const cuts = [from];
    if (workHours) {
      [workHours.start, workHours.end].forEach((cut) => {
        if (cut > from && cut < to) cuts.push(cut);
      });
    }
    cuts.push(to);
    return cuts.slice(0, -1).map((cutFrom, index) => ({
      hour,
      from: cutFrom,
      to: cuts[index + 1],
      segments,
      outside: isOutside(cutFrom, cuts[index + 1])
    }));
  });
}

/** Light vertical lines at every hour of the axis; the labelled hours are a bit stronger. */
const gridHours = computed(() => {
  const hours: Array<{ hour: number; isTick: boolean }> = [];
  for (let hour = axis.value.start / 60; hour <= axis.value.end / 60; hour++) {
    hours.push({ hour, isTick: hourTicks.value.includes(hour) });
  }
  return hours;
});

/** Bar height grows with the average active minutes (a full hour from FULL_HOUR_MINUTES on). */
function getHourHeight(hour: WeekdayProfileHour): string {
  const share = Math.min(1, hour.averageActiveMinutes / FULL_HOUR_MINUTES);
  return `${(MIN_HOUR_HEIGHT + (1 - MIN_HOUR_HEIGHT) * share) * 100}%`;
}

/** Average outside the work hours, when there is enough to mention. */
function getOutsideMs(profile: WeekdayProfile): number | null {
  if (profile.averageOutsideWorkHoursMs === null || !profile.activeDays) return null;
  return profile.averageOutsideWorkHoursMs >= MIN_OUTSIDE_MS
    ? profile.averageOutsideWorkHoursMs
    : null;
}

/** Active time within the work hours ("8.4 hrs"); `null` when all of it was outside. */
function formatInside(profile: WeekdayProfile): string | null {
  if (!profile.activeDays) return '–';
  const insideMs = profile.averageTotalMs - (getOutsideMs(profile) ?? 0);
  return insideMs >= MIN_OUTSIDE_MS ? formatDurationOneDecimal(insideMs) : null;
}

function getDaysLabel(profile: WeekdayProfile): string {
  return `${getWeekdayPluralLabel(profile.weekday)} (average of ${profile.activeDays} ${profile.activeDays === 1 ? 'day' : 'days'})`;
}

function onHourEnter(event: Event, profile: WeekdayProfile, block: HourBlock) {
  const total = block.segments.reduce((sum, segment) => sum + segment.durationMs, 0);
  const lines: TooltipLine[] = [
    { text: getDaysLabel(profile), bold: true },
    {
      text: `${formatHourKey(block.hour.hour)}–${formatHourKey(block.hour.hour + 1)}: ${Math.round(block.hour.averageActiveMinutes)} min active on average`
    },
    {
      text: `Active in this hour on ${block.hour.activeDayCount} of ${profile.activeDays} ${getWeekdayPluralLabel(profile.weekday)}`
    },
    ...[...block.segments]
      .sort((a, b) => b.durationMs - a.durationMs)
      .slice(0, 3)
      .map((segment) => ({
        text: `${ACTIVITY_LABELS[segment.group] ?? segment.group}: ${Math.round((segment.durationMs / total) * 100)}%`,
        color: getActivityGroupColor(segment.group)
      }))
  ];
  showTooltip(event.currentTarget as Element, lines);
}

function onSummaryEnter(event: Event, profile: WeekdayProfile) {
  const workHours = getWorkHours(profile.weekday);
  const lines: TooltipLine[] = [{ text: getDaysLabel(profile), bold: true }];
  if (profile.typicalStart !== null && profile.typicalEnd !== null) {
    lines.push({
      text: `Usually from ${formatMinuteOfDay(profile.typicalStart)} to ${formatMinuteOfDay(profile.typicalEnd)}`
    });
  }
  lines.push({ text: `${formatDurationShort(profile.averageTotalMs)} active on average` });
  if (profile.averageOutsideWorkHoursMs !== null) {
    lines.push({
      text: workHours
        ? `${formatDurationShort(profile.averageOutsideWorkHoursMs)} of it outside your work hours (${formatMinuteOfDay(workHours.start)}–${formatMinuteOfDay(workHours.end)})`
        : 'Not a working day'
    });
  }
  showTooltip(event.currentTarget as Element, lines);
}
</script>

<template>
  <div>
    <div
      class="timeline-axis mr-28 ml-10 text-xs text-gray-500 dark:text-gray-400"
      aria-hidden="true"
    >
      <span
        v-for="hour in hourTicks"
        :key="hour"
        class="timeline-tick"
        :style="{ left: `${toPercent(hour * 60)}%` }"
        >{{ formatHourKey(hour) }}</span
      >
    </div>
    <ul class="m-0 list-none space-y-2 p-0">
      <li v-for="profile in profiles" :key="profile.weekday" class="flex items-center">
        <span class="w-10 flex-none text-xs text-gray-600 dark:text-gray-300">
          {{ WEEKDAY_SHORT_LABELS[profile.weekday] }}
        </span>
        <div class="timeline-track">
          <div
            v-for="gridHour in gridHours"
            :key="`grid-${gridHour.hour}`"
            class="grid-line"
            :class="{ 'grid-line-tick': gridHour.isTick }"
            :style="{ left: `${toPercent(gridHour.hour * 60)}%` }"
            aria-hidden="true"
          ></div>
          <div
            v-for="block in getHourBlocks(profile)"
            :key="`${block.hour.hour}-${block.from}`"
            class="timeline-hour"
            :class="{ 'timeline-hour-outside': block.outside && !selectedGroup }"
            tabindex="0"
            :style="{ ...segmentStyle(block.from, block.to), height: getHourHeight(block.hour) }"
            :aria-label="`${formatHourKey(block.hour.hour)}: ${Math.round(block.hour.averageActiveMinutes)} min active on average`"
            @mouseenter="onHourEnter($event, profile, block)"
            @focus="onHourEnter($event, profile, block)"
            @mouseleave="hideTooltip"
            @blur="hideTooltip"
          >
            <div
              v-for="segment in block.segments"
              :key="segment.group"
              class="timeline-segment"
              :style="{
                flexGrow: segment.durationMs,
                backgroundColor: getActivityGroupColor(segment.group),
                opacity: isDimmed(segment.group) ? 0.15 : undefined
              }"
            ></div>
          </div>
          <template v-if="getWorkHours(profile.weekday)">
            <div
              class="work-line"
              :style="{ left: `${toPercent(getWorkHours(profile.weekday)!.start)}%` }"
              aria-hidden="true"
            ></div>
            <div
              class="work-line"
              :style="{ left: `${toPercent(getWorkHours(profile.weekday)!.end)}%` }"
              aria-hidden="true"
            ></div>
          </template>
        </div>
        <span
          class="summary w-28 flex-none pl-2 text-right text-xs leading-tight whitespace-nowrap text-gray-600 tabular-nums dark:text-gray-300"
          tabindex="0"
          @mouseenter="onSummaryEnter($event, profile)"
          @focus="onSummaryEnter($event, profile)"
          @mouseleave="hideTooltip"
          @blur="hideTooltip"
        >
          <span
            v-if="selectedGroup"
            class="font-semibold"
            :style="{ color: getActivityGroupColor(selectedGroup) }"
            >{{
              profile.activeDays
                ? formatDurationOneDecimal(profile.averageGroupDurationsMs[selectedGroup] ?? 0)
                : '–'
            }}</span
          >
          <template v-else>
            {{ formatInside(profile) }}
            <span v-if="getOutsideMs(profile) !== null" class="outside-text"
              >{{ formatInside(profile) ? '(' : '' }}+{{
                formatDurationOneDecimal(getOutsideMs(profile)!)
              }}{{ formatInside(profile) ? ')' : '' }}</span
            >
          </template>
        </span>
      </li>
    </ul>
    <div
      class="mt-7 flex flex-wrap justify-center gap-x-4 gap-y-1 text-xs text-gray-600 dark:text-gray-300"
    >
      <button
        v-for="group in groupOrder"
        :key="group"
        type="button"
        class="legend-item flex items-center gap-1.5"
        :class="{ 'legend-dimmed': isDimmed(group) }"
        :aria-pressed="selectedGroup === group"
        :title="selectedGroup === group ? 'Show all activities' : 'Show only this activity'"
        @click="toggleGroup(group)"
      >
        <span
          class="legend-swatch"
          :style="{ backgroundColor: getActivityGroupColor(group) }"
        ></span>
        {{ ACTIVITY_LABELS[group] ?? group }}
      </button>
      <span v-if="workSchedule" class="flex items-center gap-1.5">
        <span class="legend-work-line"></span>Start and end of your work hours
      </span>
    </div>
    <ChartTooltip ref="tooltipEl" :lines="tooltipLines" :visible="tooltipVisible" />
  </div>
</template>

<style scoped>
.timeline-axis {
  position: relative;
  height: 1.1rem;
}

.timeline-tick {
  position: absolute;
  transform: translateX(-50%);
  white-space: nowrap;
}

.timeline-track {
  position: relative;
  flex: 1 1 auto;
  height: 22px;
}

.timeline-hour {
  position: absolute;
  /* Hours share a baseline; the height shows how active the hour was. */
  bottom: 1px;
  display: flex;
  overflow: hidden;
  /* A hairline between hours keeps low hours readable as separate blocks. */
  border-right: 1px solid transparent;
  background-clip: padding-box;
}

.timeline-hour-outside {
  opacity: 0.4;
}

.timeline-hour-outside:hover,
.timeline-hour-outside:focus {
  opacity: 1;
}

.grid-line {
  position: absolute;
  top: -4px;
  bottom: -4px;
  width: 0;
  border-left: 1px solid #f3f4f6;
  pointer-events: none;
}

.grid-line-tick {
  border-left-color: #e5e7eb;
}

.timeline-segment {
  flex-basis: 0;
  height: 100%;
}

.timeline-hour:hover,
.timeline-hour:focus {
  outline: 2px solid #007acc;
  outline-offset: 1px;
  z-index: 2;
}

/* Start and end of the work hours: gold, like the time outside them (no activity is gold). */
.work-line {
  position: absolute;
  top: -4px;
  bottom: -4px;
  width: 0;
  margin-left: -1px;
  border-left: 2px solid #ca8a04;
  pointer-events: none;
  z-index: 1;
}

.outside-text {
  color: #a16207;
}

.legend-item {
  cursor: pointer;
  background: none;
  border: 0;
  padding: 0;
  color: inherit;
  font: inherit;
}

.legend-dimmed {
  opacity: 0.3;
}

.legend-swatch {
  display: inline-block;
  width: 10px;
  height: 10px;
  border-radius: 2px;
}

.legend-work-line {
  display: inline-block;
  width: 0;
  height: 12px;
  border-left: 2px solid #ca8a04;
}

@media (prefers-color-scheme: dark) {
  .grid-line {
    border-left-color: #2f3640;
  }

  .grid-line-tick {
    border-left-color: #4b5563;
  }

  .work-line,
  .legend-work-line {
    border-color: #facc15;
  }

  .outside-text {
    color: #facc15;
  }
}
</style>
