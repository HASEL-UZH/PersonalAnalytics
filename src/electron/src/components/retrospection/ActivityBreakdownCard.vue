<script setup lang="ts">
import { computed, type CSSProperties, type PropType } from 'vue';
import { Color } from '../../utils/retrospection/types';
import {
  DISTRACTION_ACTIVITY_GROUPS,
  formatDuration,
  type ActivityBreakdownDataPoint
} from '../../utils/retrospection/utils';
import ChangeBadge from './monthly/ChangeBadge.vue';
import InfoTip from './monthly/InfoTip.vue';

const props = defineProps({
  title: { type: String, required: true },
  /** Optional explanation shown behind an "i" next to the title. */
  info: { type: String, default: '' },
  items: { type: Array as PropType<ActivityBreakdownDataPoint[]>, required: true },
  /** Optional change of each group's share vs. a previous period, in percentage points. */
  shareDeltas: { type: Object as PropType<Record<string, number> | null>, default: null },
  /** Show each activity's share of the tracked time instead of its duration. */
  showShares: { type: Boolean, default: false },
  formatDurationFn: {
    type: Function as PropType<(durationMs: number) => string>,
    default: formatDuration
  }
});

// Builds the donut from visible activities and leaves any dropped tail as a neutral segment.
const donutStyle = computed((): CSSProperties => {
  if (!props.items.length) return {};
  let offset = 0;
  const segments = props.items.map((activity) => {
    const start = offset;
    offset += activity.percentage * 360;
    return `${activity.color} ${start}deg ${offset}deg`;
  });
  if (offset < 360) {
    segments.push(`${Color['neutral-200']} ${offset}deg 360deg`);
  }
  return { background: `conic-gradient(${segments.join(', ')})` };
});

function getDelta(type: string): number | null {
  const delta = props.shareDeltas?.[type];
  return delta === undefined || Math.abs(delta) < 0.5 ? null : delta;
}
</script>

<template>
  <div
    class="activity-breakdown-card rounded border border-gray-200 bg-gray-100 px-4 py-3 text-gray-800 dark:border-transparent dark:bg-neutral-800 dark:text-slate-200"
  >
    <div class="flex items-center gap-1.5">
      <h2 class="primary-blue leading-4 font-bold">{{ title }}</h2>
      <InfoTip v-if="info" :text="info" :label="`About ${title}`" />
    </div>
    <div class="activity-breakdown-content">
      <div class="activity-pie" :style="donutStyle" aria-hidden="true">
        <div class="activity-pie-hole"></div>
      </div>
      <ol class="activity-breakdown-list" :class="{ 'has-deltas': shareDeltas }">
        <li
          v-for="activity in items"
          :key="activity.type"
          :title="`${activity.name}: ${formatDurationFn(activity.value)} (${Math.round(activity.percentage * 100)}%)`"
        >
          <span class="activity-breakdown-label">
            <span
              class="activity-breakdown-dot"
              :style="{ backgroundColor: activity.color }"
            ></span>
            <span class="activity-breakdown-name">{{ activity.name }}</span>
          </span>
          <span class="activity-breakdown-time text-slate-700 dark:!text-slate-100">
            {{
              showShares
                ? `${Math.round(activity.percentage * 100)}%`
                : formatDurationFn(activity.value)
            }}
          </span>
          <ChangeBadge
            v-if="shareDeltas && getDelta(activity.type) !== null"
            :value="getDelta(activity.type)!"
            unit="pp"
            :sentiment="
              DISTRACTION_ACTIVITY_GROUPS.includes(activity.type) ? 'lowerIsBetter' : 'neutral'
            "
          />
          <span v-else-if="shareDeltas" aria-hidden="true"></span>
        </li>
      </ol>
    </div>
    <p v-if="$slots.footnote" class="mt-3 text-xs text-gray-500 dark:text-gray-400">
      <slot name="footnote" />
    </p>
  </div>
</template>

<style lang="less" scoped>
@import '../../styles/variables';

.primary-blue {
  color: @primary-color;
}

.activity-breakdown-card {
  min-height: 128px;
}

.activity-breakdown-content {
  display: grid;
  grid-template-columns: 86px minmax(0, 1fr);
  align-items: center;
  gap: 1rem;
  margin-top: 1.25rem;
}

.activity-pie {
  position: relative;
  width: 86px;
  height: 86px;
  border-radius: 50%;
  flex: 0 0 auto;
}

.activity-pie-hole {
  position: absolute;
  inset: 20px;
  border-radius: 50%;
  background: #f3f4f6;
}

.activity-breakdown-list {
  display: flex;
  flex-direction: column;
  gap: 0.15rem;
  min-width: 0;
  margin: 0;
  padding: 0;
  list-style: none;
}

.activity-breakdown-list li {
  display: grid;
  grid-template-columns: minmax(0, 1fr) max-content;
  grid-auto-flow: column;
  align-items: center;
  gap: 0.75rem;
  min-width: 0;
  line-height: 1.3rem;
}

/* A fixed column for the change keeps durations aligned when some rows have no change. */
.activity-breakdown-list.has-deltas li {
  grid-template-columns: minmax(0, 1fr) max-content 3.5rem;
}

.activity-breakdown-label {
  display: flex;
  align-items: center;
  min-width: 0;
  gap: 0.45rem;
}

.activity-breakdown-dot {
  width: 0.65rem;
  height: 0.65rem;
  border-radius: 50%;
  flex: 0 0 auto;
}

.activity-breakdown-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.activity-breakdown-time {
  white-space: nowrap;
  text-align: right;
  font-variant-numeric: tabular-nums;
}

:global(.dark) .activity-breakdown-time,
:global([data-theme='dark']) .activity-breakdown-time {
  color: #f1f5f9;
}

@media (prefers-color-scheme: dark) {
  .activity-pie-hole {
    background: #262626;
  }

  .activity-breakdown-time {
    color: #f1f5f9;
  }
}

@media (max-width: 420px) {
  .activity-breakdown-content {
    grid-template-columns: 72px minmax(0, 1fr);
  }

  .activity-pie {
    width: 72px;
    height: 72px;
  }

  .activity-pie-hole {
    inset: 17px;
  }
}
</style>
