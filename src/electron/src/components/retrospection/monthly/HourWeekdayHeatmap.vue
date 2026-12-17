<script setup lang="ts">
import { computed, type PropType } from 'vue';
import type { WorkHoursDto } from '../../../../shared/dto/WorkHoursDto';
import { parseTimeOfDayToMinutes, WEEKDAY_KEYS } from '../../../../shared/retrospection/Month';
import {
  formatHourKey,
  formatMinuteOfDay,
  isRegularHourCell,
  WEEKDAY_SHORT_LABELS,
  type HourWeekdayCell
} from '../../../utils/retrospection/monthly';
import { getWeekdayPluralLabel } from '../../../utils/retrospection/monthlyInsights';
import {
  ACTIVITY_LABELS,
  formatDurationShort,
  getActivityGroupColor
} from '../../../utils/retrospection/utils';
import ChartTooltip from './ChartTooltip.vue';
import {
  formatCompactNumber,
  getEmptyCellColor,
  getSequentialColor,
  getSequentialGradient,
  useChartTooltip,
  useIsDark,
  type TooltipLine
} from './chartHelpers';

/**
 * Hour-of-day × weekday grid. In `activity` mode, each regularly active cell (see
 * `isRegularHourCell`) is colored by the activity group with the most time; other cells stay empty.
 * In `value` mode, cells use a
 * sequential ramp of `averageValue` (e.g. keystrokes). With a work schedule, an outline marks the
 * work hours in each weekday column.
 */
const props = defineProps({
  rows: { type: Array as PropType<HourWeekdayCell[][]>, required: true },
  weekdays: { type: Array as PropType<number[]>, required: true },
  mode: { type: String as PropType<'activity' | 'value'>, default: 'activity' },
  valueLabel: { type: String, default: 'Value' },
  /** Legend words at the light and dark end of the color ramp in `value` mode. */
  lowLabel: { type: String, default: 'Less' },
  highLabel: { type: String, default: 'More' },
  workSchedule: { type: Object as PropType<WorkHoursDto | null>, default: null }
});

const isDark = useIsDark();
const { tooltipEl, tooltipLines, tooltipVisible, showTooltip, hideTooltip } = useChartTooltip();

const maxValue = computed(() => Math.max(0, ...props.rows.flat().map((cell) => cell.averageValue)));

const legendGroups = computed(() => {
  const totals = new Map<string, number>();
  props.rows.flat().forEach((cell) => {
    if (!isRegularHourCell(cell)) return;
    const dominant = cell.groups[0];
    if (dominant) totals.set(dominant.group, (totals.get(dominant.group) ?? 0) + 1);
  });
  return Array.from(totals.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([group]) => group);
});

/** Work hours per weekday in minutes of the day, or `null` on days off. */
const workHoursByWeekday = computed(() => {
  const result = new Map<number, { start: number; end: number }>();
  if (!props.workSchedule) return result;
  props.weekdays.forEach((weekday) => {
    const day = props.workSchedule![WEEKDAY_KEYS[weekday]];
    if (!day?.isWorking) return;
    const start = parseTimeOfDayToMinutes(day.startTime);
    const end = parseTimeOfDayToMinutes(day.endTime);
    if (end > start) result.set(weekday, { start, end });
  });
  return result;
});
const hasWorkHours = computed(() => workHoursByWeekday.value.size > 0);

/**
 * The part of the work-hours outline that falls into this cell. Each weekday column gets one outline
 * from work start to work end: every cell draws its left/right edges, the first cell the top edge and
 * the last cell the bottom edge. Middle cells reach 2px up to bridge the row gap.
 */
function getWorkFrameStyle(cell: HourWeekdayCell): Record<string, string> | null {
  const workHours = workHoursByWeekday.value.get(cell.weekday);
  if (!workHours) return null;
  const cellStart = cell.hour * 60;
  const cellEnd = cellStart + 60;
  if (workHours.end <= cellStart || workHours.start >= cellEnd) return null;
  const startsHere = workHours.start >= cellStart;
  const endsHere = workHours.end <= cellEnd;
  const top = startsHere ? `${((workHours.start - cellStart) / 60) * 100}%` : '-2px';
  const bottom = endsHere ? `${((cellEnd - workHours.end) / 60) * 100}%` : '0';
  return {
    top,
    bottom,
    borderTopWidth: startsHere ? '2px' : '0',
    borderBottomWidth: endsHere ? '2px' : '0',
    borderTopLeftRadius: startsHere ? '4px' : '0',
    borderTopRightRadius: startsHere ? '4px' : '0',
    borderBottomLeftRadius: endsHere ? '4px' : '0',
    borderBottomRightRadius: endsHere ? '4px' : '0'
  };
}

function getCellStyle(cell: HourWeekdayCell) {
  if (props.mode === 'value') {
    return {
      backgroundColor:
        cell.averageValue > 0
          ? getSequentialColor(
              maxValue.value ? cell.averageValue / maxValue.value : 0,
              isDark.value
            )
          : getEmptyCellColor(isDark.value)
    };
  }
  const dominant = cell.groups[0];
  if (!dominant || !isRegularHourCell(cell)) {
    return { backgroundColor: getEmptyCellColor(isDark.value) };
  }
  return { backgroundColor: getActivityGroupColor(dominant.group) };
}

function onCellEnter(event: Event, cell: HourWeekdayCell) {
  const lines: TooltipLine[] = [
    {
      text: `${WEEKDAY_SHORT_LABELS[cell.weekday]}, ${formatHourKey(cell.hour)}–${formatHourKey(cell.hour + 1)}`,
      bold: true
    }
  ];
  if (props.mode === 'value') {
    lines.push({
      text: `${props.valueLabel}: ${formatCompactNumber(cell.averageValue)} on average`,
      bold: false
    });
  } else {
    lines.push({
      text: `Active ${formatDurationShort(cell.averageActiveMinutes * 60_000)} on average`,
      bold: false
    });
    if (cell.activeDayCount > 0 && !isRegularHourCell(cell)) {
      lines.push({
        text: `Not regular: active on ${cell.activeDayCount} of ${cell.dayCount} ${getWeekdayPluralLabel(cell.weekday)}`,
        bold: false
      });
    }
    const total = cell.groups.reduce((sum, g) => sum + g.durationMs, 0);
    cell.groups.slice(0, 3).forEach((entry) => {
      lines.push({
        text: `${ACTIVITY_LABELS[entry.group] ?? entry.group}: ${Math.round((entry.durationMs / total) * 100)}%`,
        color: getActivityGroupColor(entry.group),
        bold: false
      });
    });
  }
  const workHours = workHoursByWeekday.value.get(cell.weekday);
  if (workHours) {
    lines.push({
      text: `Work hours ${formatMinuteOfDay(workHours.start)}–${formatMinuteOfDay(workHours.end)}`,
      bold: false
    });
  }
  lines.push({
    text: `Averaged over ${cell.dayCount} ${getWeekdayPluralLabel(cell.weekday)}`,
    bold: false
  });
  showTooltip(event.currentTarget as Element, lines);
}
</script>

<template>
  <div>
    <div
      class="hour-grid"
      :style="{ gridTemplateColumns: `2.5rem repeat(${weekdays.length}, minmax(24px, 1fr))` }"
      role="grid"
    >
      <div></div>
      <div
        v-for="weekday in weekdays"
        :key="`h-${weekday}`"
        class="pb-1 text-center text-xs text-gray-500 dark:text-gray-400"
        role="columnheader"
      >
        {{ WEEKDAY_SHORT_LABELS[weekday] }}
      </div>
      <template v-for="row in rows" :key="row[0]?.hour">
        <div
          class="pr-1.5 text-right text-xs leading-5 text-gray-500 dark:text-gray-400"
          role="rowheader"
        >
          {{ formatHourKey(row[0]?.hour ?? 0) }}
        </div>
        <div
          v-for="cell in row"
          :key="`${cell.hour}-${cell.weekday}`"
          class="hour-cell"
          tabindex="0"
          role="gridcell"
          @mouseenter="onCellEnter($event, cell)"
          @focus="onCellEnter($event, cell)"
          @mouseleave="hideTooltip"
          @blur="hideTooltip"
        >
          <div class="cell-fill" :style="getCellStyle(cell)"></div>
          <div
            v-if="getWorkFrameStyle(cell)"
            class="work-frame"
            :style="getWorkFrameStyle(cell)!"
            aria-hidden="true"
          ></div>
        </div>
      </template>
    </div>

    <div
      class="mt-4 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-xs text-gray-600 dark:text-gray-300"
    >
      <span v-if="hasWorkHours" class="flex items-center gap-1.5">
        <span class="legend-work-frame"></span>Your work hours
      </span>
      <template v-if="mode === 'activity'">
        <span v-for="group in legendGroups" :key="group" class="flex items-center gap-1.5">
          <span
            class="legend-swatch"
            :style="{ backgroundColor: getActivityGroupColor(group) }"
          ></span>
          {{ ACTIVITY_LABELS[group] ?? group }}
        </span>
      </template>
      <template v-else>
        <span>{{ lowLabel }}</span>
        <span class="legend-ramp" :style="{ background: getSequentialGradient(isDark) }"></span>
        <span>{{ highLabel }}</span>
        <span class="text-gray-500 dark:text-gray-400"
          >(0 – {{ formatCompactNumber(maxValue) }} {{ valueLabel.toLowerCase() }} per hour)</span
        >
      </template>
    </div>

    <ChartTooltip ref="tooltipEl" :lines="tooltipLines" :visible="tooltipVisible" />
  </div>
</template>

<style scoped>
.hour-grid {
  display: grid;
  gap: 2px;
}

.hour-cell {
  position: relative;
  height: 20px;
  border-radius: 3px;
}

.cell-fill {
  position: absolute;
  inset: 0;
  border-radius: 3px;
}

.work-frame {
  position: absolute;
  left: 0;
  right: 0;
  box-sizing: border-box;
  /* Neutral, so it never looks like one of the activity colors (dark: near-white). */
  border: 0 solid #262626;
  border-left-width: 2px;
  border-right-width: 2px;
  pointer-events: none;
}

.legend-work-frame {
  display: inline-block;
  width: 12px;
  height: 12px;
  border: 2px solid #262626;
  border-radius: 3px;
}

@media (prefers-color-scheme: dark) {
  .work-frame,
  .legend-work-frame {
    border-color: #f5f5f5;
  }
}

.hour-cell:hover,
.hour-cell:focus {
  outline: 2px solid #1f2937;
  outline-offset: 1px;
  z-index: 1;
}

@media (prefers-color-scheme: dark) {
  .hour-cell:hover,
  .hour-cell:focus {
    outline-color: #f3f4f6;
  }
}

.legend-swatch {
  display: inline-block;
  width: 10px;
  height: 10px;
  border-radius: 2px;
}

.legend-ramp {
  display: inline-block;
  width: 120px;
  height: 10px;
  border-radius: 4px;
}
</style>
