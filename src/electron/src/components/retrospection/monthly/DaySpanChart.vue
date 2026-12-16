<script setup lang="ts">
import { computed, type PropType } from 'vue';
import type { WorkHoursDto } from '../../../../shared/dto/WorkHoursDto';
import type { RetrospectionDailyAggregate } from '../../../utils/retrospection/monthlyTypes';
import { parseTimeOfDayToMinutes, WEEKDAY_KEYS } from '../../../../shared/retrospection/Month';
import { formatHourKey, formatMinuteOfDay } from '../../../utils/retrospection/monthly';
import { formatDurationShort } from '../../../utils/retrospection/utils';
import ChartTooltip from './ChartTooltip.vue';
import { formatDateKey, useChartTooltip, type TooltipLine } from './chartHelpers';

/**
 * One row per active day: a line from the first to the last active minute, drawn over the work
 * hours of that weekday. Parts outside the work hours are highlighted.
 */
const props = defineProps({
  days: { type: Array as PropType<RetrospectionDailyAggregate[]>, required: true },
  workSchedule: { type: Object as PropType<WorkHoursDto>, required: true },
  hourRange: { type: Array as unknown as PropType<[number, number]>, required: true }
});

const { tooltipEl, tooltipLines, tooltipVisible, showTooltip, hideTooltip } = useChartTooltip();

interface SpanRow {
  day: RetrospectionDailyAggregate;
  first: number;
  last: number;
  workStart: number | null;
  workEnd: number | null;
}

const rangeStart = computed(() => props.hourRange[0] * 60);
const rangeEnd = computed(() => props.hourRange[1] * 60);

const rows = computed((): SpanRow[] =>
  props.days
    .filter((day) => day.firstActiveMinute !== null && day.lastActiveMinute !== null)
    .map((day) => {
      const workHours = props.workSchedule[WEEKDAY_KEYS[day.weekday]];
      const working = workHours?.isWorking;
      return {
        day,
        first: day.firstActiveMinute!,
        last: day.lastActiveMinute!,
        workStart: working ? parseTimeOfDayToMinutes(workHours.startTime) : null,
        workEnd: working ? parseTimeOfDayToMinutes(workHours.endTime) : null
      };
    })
);

const hourTicks = computed(() => {
  const ticks: number[] = [];
  const step = props.hourRange[1] - props.hourRange[0] > 12 ? 3 : 2;
  for (let hour = props.hourRange[0]; hour <= props.hourRange[1]; hour += step) ticks.push(hour);
  return ticks;
});

function toPercent(minute: number): number {
  const span = rangeEnd.value - rangeStart.value;
  return (
    ((Math.min(Math.max(minute, rangeStart.value), rangeEnd.value) - rangeStart.value) / span) * 100
  );
}

function segment(from: number, to: number) {
  return { left: `${toPercent(from)}%`, width: `${Math.max(toPercent(to) - toPercent(from), 0)}%` };
}

/** Parts of the first→last span that fall inside the work hours (at most one). */
function insideSegment(row: SpanRow): { from: number; to: number } | null {
  if (row.workStart === null || row.workEnd === null) return null;
  const from = Math.max(row.first, row.workStart);
  const to = Math.min(row.last, row.workEnd);
  return to > from ? { from, to } : null;
}

/** Per-day time outside the work hours; "–" when there was none. */
function formatOutside(durationMs: number | null): string {
  return durationMs ? formatDurationShort(durationMs) : '–';
}

function onRowEnter(event: Event, row: SpanRow) {
  const lines: TooltipLine[] = [
    {
      text: formatDateKey(row.day.date, { weekday: 'long', month: 'short', day: 'numeric' }),
      bold: true
    },
    { text: `First activity ${formatMinuteOfDay(row.first)}, last ${formatMinuteOfDay(row.last)}` },
    {
      text:
        row.workStart === null
          ? 'Not a working day'
          : `Work hours ${formatMinuteOfDay(row.workStart)}–${formatMinuteOfDay(row.workEnd!)}`
    },
    { text: `Active outside work hours: ${formatDurationShort(row.day.outsideWorkHoursMs ?? 0)}` }
  ];
  showTooltip(event.currentTarget as Element, lines);
}
</script>

<template>
  <div>
    <div class="span-axis mr-16 ml-14 text-xs text-gray-500 dark:text-gray-400" aria-hidden="true">
      <span
        v-for="hour in hourTicks"
        :key="hour"
        class="span-tick"
        :style="{ left: `${toPercent(hour * 60)}%` }"
        >{{ formatHourKey(hour) }}</span
      >
    </div>
    <ul class="m-0 list-none p-0" aria-label="First and last activity per day">
      <li
        v-for="row in rows"
        :key="row.day.date"
        class="flex items-center"
        tabindex="0"
        @mouseenter="onRowEnter($event, row)"
        @focus="onRowEnter($event, row)"
        @mouseleave="hideTooltip"
        @blur="hideTooltip"
      >
        <span
          class="w-14 flex-none pr-2 text-right text-xs whitespace-nowrap text-gray-600 dark:text-gray-300"
        >
          {{ formatDateKey(row.day.date, { weekday: 'short', day: 'numeric' }) }}
        </span>
        <div class="span-track mr-2">
          <div
            v-if="row.workStart !== null"
            class="span-band"
            :style="segment(row.workStart, row.workEnd!)"
          ></div>
          <div class="span-line span-outside" :style="segment(row.first, row.last)"></div>
          <div
            v-if="insideSegment(row)"
            class="span-line span-inside"
            :style="segment(insideSegment(row)!.from, insideSegment(row)!.to)"
          ></div>
        </div>
        <span
          class="w-14 flex-none text-right text-xs tabular-nums"
          :class="
            row.day.outsideWorkHoursMs
              ? 'span-outside-text font-semibold'
              : 'text-gray-400 dark:text-gray-500'
          "
          :aria-label="`${formatOutside(row.day.outsideWorkHoursMs)} outside work hours`"
          >{{ formatOutside(row.day.outsideWorkHoursMs) }}</span
        >
      </li>
    </ul>
    <div
      class="mt-4 flex flex-wrap items-center justify-center gap-4 text-xs text-gray-600 dark:text-gray-300"
    >
      <span class="flex items-center gap-1.5"><span class="legend-band"></span>Work hours</span>
      <span class="flex items-center gap-1.5"
        ><span class="legend-line span-inside"></span>Active span within work hours</span
      >
      <span class="flex items-center gap-1.5"
        ><span class="legend-line span-outside"></span>Outside work hours</span
      >
    </div>
    <ChartTooltip ref="tooltipEl" :lines="tooltipLines" :visible="tooltipVisible" />
  </div>
</template>

<style scoped>
.span-axis {
  position: relative;
  height: 1.1rem;
}

.span-tick {
  position: absolute;
  transform: translateX(-50%);
  white-space: nowrap;
}

.span-track {
  position: relative;
  flex: 1 1 auto;
  height: 16px;
}

li:hover .span-track,
li:focus .span-track {
  background: rgba(0, 122, 204, 0.08);
}

.span-band {
  position: absolute;
  top: 1px;
  bottom: 1px;
  border-radius: 3px;
  background: rgba(0, 122, 204, 0.14);
}

.span-line {
  position: absolute;
  top: 6px;
  height: 4px;
  border-radius: 4px;
}

.span-inside {
  background: #007acc;
}

.span-outside {
  background: #ea580c;
}

.span-outside-text {
  color: #c2410c;
}

.legend-band {
  display: inline-block;
  width: 18px;
  height: 12px;
  border-radius: 3px;
  background: rgba(0, 122, 204, 0.18);
}

.legend-line {
  position: static;
  display: inline-block;
  width: 18px;
  height: 4px;
  border-radius: 4px;
}

@media (prefers-color-scheme: dark) {
  .span-band {
    background: rgba(56, 189, 248, 0.16);
  }

  .span-inside {
    background: #38bdf8;
  }

  .span-outside {
    background: #fb923c;
  }

  .span-outside-text {
    color: #fb923c;
  }
}
</style>
