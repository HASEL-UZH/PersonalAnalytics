<script setup lang="ts">
import { computed, ref, type PropType } from 'vue';
import type { WorkHoursDto } from '../../../../shared/dto/WorkHoursDto';
import { parseTimeOfDayToMinutes, WEEKDAY_KEYS } from '../../../../shared/retrospection/Month';
import {
  formatHourKey,
  formatMinuteOfDay,
  isRegularHourCell,
  MIN_REGULAR_HOUR_AVERAGE_MINUTES,
  WEEKDAY_SHORT_LABELS,
  type HourWeekdayCell
} from '../../../utils/retrospection/monthly';
import { getWeekdayPluralLabel } from '../../../utils/retrospection/monthlyInsights';
import {
  formatDurationShort,
  getWorkModeColor as getWorkModeColorFor,
  WORK_MODES,
  type WorkMode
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
 * Hour-of-day × weekday grid. In `workMode` mode, each regularly active cell (see
 * `isRegularHourCell`) is split by its share of solo work, collaboration and distraction; other
 * cells stay empty. In `value` mode, cells use a sequential ramp of `averageValue` (e.g.
 * keystrokes). With a work schedule, an outline marks the work hours in each weekday column.
 */
const props = defineProps({
  rows: { type: Array as PropType<HourWeekdayCell[][]>, required: true },
  weekdays: { type: Array as PropType<number[]>, required: true },
  mode: { type: String as PropType<'value' | 'workMode'>, default: 'value' },
  valueLabel: { type: String, default: 'Value' },
  /** Legend words at the light and dark end of the color ramp in `value` mode. */
  lowLabel: { type: String, default: 'Less' },
  highLabel: { type: String, default: 'More' },
  workSchedule: { type: Object as PropType<WorkHoursDto | null>, default: null }
});

const isDark = useIsDark();

/** In `workMode`, hours fade gradually below this activity (half the hour)… */
const MIN_FULL_HOUR_MINUTES = 30;
/** …down to this opacity at the minimum average of a regular hour. */
const MIN_LOW_ACTIVITY_OPACITY = 0.5;

function isLowActivity(cell: HourWeekdayCell): boolean {
  return cell.averageActiveMinutes < MIN_FULL_HOUR_MINUTES;
}

function getActivityOpacity(cell: HourWeekdayCell): number | undefined {
  if (!isLowActivity(cell)) return undefined;
  const share = Math.max(
    0,
    (cell.averageActiveMinutes - MIN_REGULAR_HOUR_AVERAGE_MINUTES) /
      (MIN_FULL_HOUR_MINUTES - MIN_REGULAR_HOUR_AVERAGE_MINUTES)
  );
  return MIN_LOW_ACTIVITY_OPACITY + (1 - MIN_LOW_ACTIVITY_OPACITY) * share;
}

function getWorkModeColor(mode: WorkMode): string {
  return getWorkModeColorFor(mode, isDark.value);
}

type GroupDurations = Array<{ group: string; durationMs: number }>;

/** Time per work mode, in the order of WORK_MODES; Other and Idle are left out. */
function getWorkModeShares(groupDurations: GroupDurations) {
  const durations = WORK_MODES.map(({ mode, label, groups }) => ({
    mode,
    label,
    durationMs: groupDurations
      .filter((entry) => groups.includes(entry.group))
      .reduce((sum, entry) => sum + entry.durationMs, 0)
  }));
  const total = durations.reduce((sum, entry) => sum + entry.durationMs, 0);
  return durations.map((entry) => ({ ...entry, share: total ? entry.durationMs / total : 0 }));
}

/** Work mode picked in the legend: the others are dimmed, as in the daily timeline. */
const selectedWorkMode = ref<WorkMode | null>(null);

function toggleWorkMode(mode: WorkMode) {
  selectedWorkMode.value = selectedWorkMode.value === mode ? null : mode;
}

function isWorkModeDimmed(mode: WorkMode): boolean {
  return selectedWorkMode.value !== null && selectedWorkMode.value !== mode;
}

/** One cell per weekday with the whole day (all hours of the grid) added up. */
const overallCells = computed(() =>
  props.weekdays.map((weekday, index) => {
    const totals = new Map<string, number>();
    let activeMinutes = 0;
    props.rows.forEach((row) => {
      const cell = row[index];
      if (!cell) return;
      activeMinutes += cell.averageActiveMinutes;
      cell.groups.forEach(({ group, durationMs }) =>
        totals.set(group, (totals.get(group) ?? 0) + durationMs)
      );
    });
    return {
      weekday,
      activeMinutes,
      dayCount: props.rows[0]?.[index]?.dayCount ?? 0,
      groups: Array.from(totals.entries()).map(([group, durationMs]) => ({ group, durationMs }))
    };
  })
);

function onOverallEnter(event: Event, cell: (typeof overallCells.value)[number]) {
  const lines: TooltipLine[] = [
    { text: `${getWeekdayPluralLabel(cell.weekday)}, all day`, bold: true },
    { text: `Active ${formatDurationShort(cell.activeMinutes * 60_000)} on average` },
    ...getWorkModeShares(cell.groups)
      .filter((entry) => entry.durationMs > 0)
      .map((entry) => ({
        text: `${entry.label}: ${Math.round(entry.share * 100)}%`,
        color: getWorkModeColor(entry.mode)
      })),
    { text: `Averaged over ${cell.dayCount} ${getWeekdayPluralLabel(cell.weekday)}` }
  ];
  showTooltip(event.currentTarget as Element, lines);
}
const { tooltipEl, tooltipLines, tooltipVisible, showTooltip, hideTooltip } = useChartTooltip();

const maxValue = computed(() => Math.max(0, ...props.rows.flat().map((cell) => cell.averageValue)));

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

/** Cell color in `value` mode; `workMode` cells are drawn as a split instead. */
function getCellStyle(cell: HourWeekdayCell) {
  if (props.mode === 'workMode' || cell.averageValue <= 0) {
    return { backgroundColor: getEmptyCellColor(isDark.value) };
  }
  return {
    backgroundColor: getSequentialColor(
      maxValue.value ? cell.averageValue / maxValue.value : 0,
      isDark.value
    )
  };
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
      text: `Active ${formatDurationShort(cell.averageActiveMinutes * 60_000)} on average${
        isRegularHourCell(cell) && isLowActivity(cell)
          ? ' (less than half the hour, shown lighter)'
          : ''
      }`,
      bold: false
    });
    if (cell.activeDayCount > 0 && !isRegularHourCell(cell)) {
      lines.push({
        text: `Not regular: active on ${cell.activeDayCount} of ${cell.dayCount} ${getWeekdayPluralLabel(cell.weekday)}`,
        bold: false
      });
    }
    getWorkModeShares(cell.groups)
      .filter((entry) => entry.durationMs > 0)
      .forEach((entry) => {
        lines.push({
          text: `${entry.label}: ${Math.round(entry.share * 100)}%`,
          color: getWorkModeColor(entry.mode),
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
      :style="{
        gridTemplateColumns: `${mode === 'workMode' ? '3.25rem' : '2.5rem'} repeat(${weekdays.length}, minmax(24px, 1fr))`
      }"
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
      <template v-if="mode === 'workMode'">
        <div
          class="pr-1.5 text-right text-xs leading-5 whitespace-nowrap text-gray-500 dark:text-gray-400"
          role="rowheader"
        >
          All day
        </div>
        <div
          v-for="cell in overallCells"
          :key="`overall-${cell.weekday}`"
          class="hour-cell"
          tabindex="0"
          role="gridcell"
          @mouseenter="onOverallEnter($event, cell)"
          @focus="onOverallEnter($event, cell)"
          @mouseleave="hideTooltip"
          @blur="hideTooltip"
        >
          <div class="cell-fill cell-split">
            <div
              v-for="entry in getWorkModeShares(cell.groups).filter((e) => e.share > 0)"
              :key="entry.mode"
              :style="{
                flexGrow: entry.share,
                backgroundColor: getWorkModeColor(entry.mode),
                opacity: isWorkModeDimmed(entry.mode) ? 0.15 : undefined
              }"
            ></div>
          </div>
        </div>
        <div class="overall-separator" aria-hidden="true"></div>
      </template>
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
          <div
            v-if="mode === 'workMode' && isRegularHourCell(cell)"
            class="cell-fill cell-split"
            :style="{ opacity: getActivityOpacity(cell) }"
          >
            <div
              v-for="entry in getWorkModeShares(cell.groups).filter((e) => e.share > 0)"
              :key="entry.mode"
              :style="{
                flexGrow: entry.share,
                backgroundColor: getWorkModeColor(entry.mode),
                opacity: isWorkModeDimmed(entry.mode) ? 0.15 : undefined
              }"
            ></div>
          </div>
          <div v-else class="cell-fill" :style="getCellStyle(cell)"></div>
          <div
            v-if="getWorkFrameStyle(cell)"
            class="work-frame"
            :class="{ 'work-gold': mode === 'workMode' }"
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
        <span class="legend-work-frame" :class="{ 'work-gold': mode === 'workMode' }"></span>Your
        work hours
      </span>
      <template v-if="mode === 'workMode'">
        <button
          v-for="entry in WORK_MODES"
          :key="entry.mode"
          type="button"
          class="legend-item flex items-center gap-1.5"
          :class="{ 'legend-dimmed': isWorkModeDimmed(entry.mode) }"
          :aria-pressed="selectedWorkMode === entry.mode"
          :title="selectedWorkMode === entry.mode ? 'Show all' : 'Show only this one'"
          @click="toggleWorkMode(entry.mode)"
        >
          <span
            class="legend-swatch"
            :style="{ backgroundColor: getWorkModeColor(entry.mode) }"
          ></span>
          {{ entry.label }}
        </button>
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

.overall-separator {
  grid-column: 1 / -1;
  height: 1px;
  margin: 4px 0;
  background: #e5e7eb;
}

@media (prefers-color-scheme: dark) {
  .overall-separator {
    background: #4b5563;
  }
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

/* Work hours in gold, as in the typical-day timeline. */
.work-frame.work-gold,
.legend-work-frame.work-gold {
  border-color: #ca8a04;
}

@media (prefers-color-scheme: dark) {
  .work-frame.work-gold,
  .legend-work-frame.work-gold {
    border-color: #facc15;
  }
}

.cell-split {
  display: flex;
  overflow: hidden;
}

.cell-split > div {
  flex-basis: 0;
  height: 100%;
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
