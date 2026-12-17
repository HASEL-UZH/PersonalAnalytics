<script setup lang="ts">
import { computed, type PropType } from 'vue';
import { WEEKDAY_SHORT_LABELS, type WeekdayProfile } from '../../../utils/retrospection/monthly';
import { getWeekdayPluralLabel } from '../../../utils/retrospection/monthlyInsights';
import {
  ACTIVITY_LABELS,
  formatDurationShort,
  getActivityGroupColor
} from '../../../utils/retrospection/utils';
import ChartTooltip from './ChartTooltip.vue';
import { useChartTooltip } from './chartHelpers';

/** Average active time per activity group for each weekday, as horizontal stacked bars. */
const props = defineProps({
  profiles: { type: Array as PropType<WeekdayProfile[]>, required: true },
  /** Group order (largest first) so colors and stacking stay stable across weekdays. */
  groupOrder: { type: Array as PropType<string[]>, required: true }
});

const { tooltipEl, tooltipLines, tooltipVisible, showTooltip, hideTooltip } = useChartTooltip();

const maxTotal = computed(() => Math.max(1, ...props.profiles.map((p) => p.averageTotalMs)));

function getSegments(profile: WeekdayProfile) {
  return props.groupOrder
    .map((group) => ({ group, durationMs: profile.averageGroupDurationsMs[group] ?? 0 }))
    .filter((segment) => segment.durationMs > 0);
}

function onSegmentEnter(event: Event, profile: WeekdayProfile, group: string, durationMs: number) {
  showTooltip(event.currentTarget as Element, [
    {
      text: `${getWeekdayPluralLabel(profile.weekday)} (average of ${profile.activeDays} ${profile.activeDays === 1 ? 'day' : 'days'})`,
      bold: true
    },
    {
      text: `${ACTIVITY_LABELS[group] ?? group}: ${formatDurationShort(durationMs)} on average (${Math.round((durationMs / profile.averageTotalMs) * 100)}%)`,
      color: getActivityGroupColor(group)
    }
  ]);
}
</script>

<template>
  <div>
    <ul class="m-0 list-none space-y-1.5 p-0">
      <li v-for="profile in profiles" :key="profile.weekday" class="flex items-center gap-2">
        <span class="w-10 flex-none text-xs text-gray-600 dark:text-gray-300">
          {{ WEEKDAY_SHORT_LABELS[profile.weekday] }}
        </span>
        <div class="flex h-4 flex-1 items-center">
          <div
            class="profile-bar"
            :style="{ width: `${(profile.averageTotalMs / maxTotal) * 100}%` }"
          >
            <div
              v-for="segment in getSegments(profile)"
              :key="segment.group"
              class="profile-segment"
              tabindex="0"
              :style="{
                flexGrow: segment.durationMs,
                backgroundColor: getActivityGroupColor(segment.group)
              }"
              :aria-label="`${ACTIVITY_LABELS[segment.group] ?? segment.group}: ${formatDurationShort(segment.durationMs)}`"
              @mouseenter="onSegmentEnter($event, profile, segment.group, segment.durationMs)"
              @focus="onSegmentEnter($event, profile, segment.group, segment.durationMs)"
              @mouseleave="hideTooltip"
              @blur="hideTooltip"
            ></div>
          </div>
        </div>
        <span class="w-24 flex-none text-right text-xs text-gray-600 dark:text-gray-300">
          {{ profile.activeDays ? formatDurationShort(profile.averageTotalMs) : '–' }}
        </span>
      </li>
    </ul>
    <div
      class="mt-4 flex flex-wrap justify-center gap-x-4 gap-y-1 text-xs text-gray-600 dark:text-gray-300"
    >
      <span v-for="group in groupOrder" :key="group" class="flex items-center gap-1.5">
        <span
          class="legend-swatch"
          :style="{ backgroundColor: getActivityGroupColor(group) }"
        ></span>
        {{ ACTIVITY_LABELS[group] ?? group }}
      </span>
    </div>
    <ChartTooltip ref="tooltipEl" :lines="tooltipLines" :visible="tooltipVisible" />
  </div>
</template>

<style scoped>
.profile-bar {
  display: flex;
  gap: 2px;
  height: 100%;
  min-width: 2px;
}

.profile-segment {
  flex-basis: 0;
  min-width: 2px;
  height: 100%;
}

.profile-segment:first-child {
  border-radius: 4px 0 0 4px;
}

.profile-segment:last-child {
  border-radius: 0 4px 4px 0;
}

.profile-segment:only-child {
  border-radius: 4px;
}

.profile-segment:hover,
.profile-segment:focus {
  outline: 2px solid #007acc;
  outline-offset: 1px;
}

.legend-swatch {
  display: inline-block;
  width: 10px;
  height: 10px;
  border-radius: 2px;
}
</style>
