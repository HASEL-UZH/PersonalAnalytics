<script setup lang="ts">
import { computed, type PropType } from 'vue';
import ChartTooltip from './ChartTooltip.vue';
import { useChartTooltip, type TooltipLine } from './chartHelpers';

export interface ValueBarItem {
  key: string;
  label: string;
  /** `null` renders an empty slot (e.g. too few answers). */
  value: number | null;
  color?: string;
  tooltip: TooltipLine[];
}

/** Small column chart with one bar per item and a hover tooltip per bar. */
const props = defineProps({
  items: { type: Array as PropType<ValueBarItem[]>, required: true },
  color: { type: String, default: '#007acc' },
  /** Fixed domain, e.g. `[0, 7]` for a 7-point scale. Defaults to `[0, max]`. */
  domain: { type: Array as unknown as PropType<[number, number] | null>, default: null },
  height: { type: Number, default: 72 },
  /** Show every n-th axis label (0 = automatic). */
  labelEvery: { type: Number, default: 0 },
  chartLabel: { type: String, required: true }
});

const { tooltipEl, tooltipLines, tooltipVisible, showTooltip, hideTooltip } = useChartTooltip();

const range = computed((): [number, number] => {
  if (props.domain) return props.domain;
  return [0, Math.max(0, ...props.items.map((item) => item.value ?? 0)) || 1];
});
const every = computed(
  () => props.labelEvery || (props.items.length > 16 ? 3 : props.items.length > 10 ? 2 : 1)
);

function getHeight(value: number | null): string {
  if (value === null) return '0%';
  const [min, max] = range.value;
  return `${Math.max(((value - min) / (max - min)) * 100, value > min ? 2 : 0)}%`;
}
</script>

<template>
  <div>
    <div class="value-bars" :style="{ height: `${height}px` }" role="list" :aria-label="chartLabel">
      <div
        v-for="item in items"
        :key="item.key"
        class="value-bar-slot"
        role="listitem"
        tabindex="0"
        :aria-label="item.tooltip.map((line) => line.text).join(', ')"
        @mouseenter="showTooltip($event.currentTarget as Element, item.tooltip)"
        @focus="showTooltip($event.currentTarget as Element, item.tooltip)"
        @mouseleave="hideTooltip"
        @blur="hideTooltip"
      >
        <div
          v-if="item.value !== null"
          class="value-bar"
          :style="{ height: getHeight(item.value), backgroundColor: item.color ?? color }"
        ></div>
        <div v-else class="value-bar-missing" aria-hidden="true"></div>
      </div>
    </div>
    <div class="value-labels text-xs text-gray-500 dark:text-gray-400" aria-hidden="true">
      <span v-for="(item, index) in items" :key="item.key">
        {{ index % every === 0 ? item.label : '' }}
      </span>
    </div>
    <ChartTooltip ref="tooltipEl" :lines="tooltipLines" :visible="tooltipVisible" />
  </div>
</template>

<style scoped>
.value-bars,
.value-labels {
  display: grid;
  grid-auto-columns: minmax(0, 1fr);
  grid-auto-flow: column;
  gap: 2px;
}

.value-bars {
  align-items: end;
  border-bottom: 1px solid rgba(128, 128, 128, 0.35);
}

.value-bar-slot {
  display: flex;
  height: 100%;
  align-items: flex-end;
}

.value-bar-slot:hover,
.value-bar-slot:focus {
  background: rgba(0, 122, 204, 0.08);
  outline: none;
}

.value-bar {
  width: 100%;
  border-radius: 4px 4px 0 0;
}

.value-bar-missing {
  width: 100%;
  height: 2px;
  background: repeating-linear-gradient(90deg, rgba(128, 128, 128, 0.5) 0 3px, transparent 3px 6px);
}

.value-labels span {
  overflow: hidden;
  text-align: center;
  white-space: nowrap;
}
</style>
