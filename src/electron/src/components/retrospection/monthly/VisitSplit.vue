<script setup lang="ts">
import { computed } from 'vue';
import { formatDurationOneDecimal } from '../../../utils/retrospection/utils';

/**
 * Quick checks (< 2 min) vs. longer visits, compared by number of visits and by time. Many quick
 * checks usually add up to little time; reading the two rows side by side makes that visible.
 * Each cell shows the share (bold), the absolute value and a bar of the share on a common 0–100%
 * scale, so all bars have the same width.
 */
const props = defineProps({
  quickCount: { type: Number, required: true },
  longCount: { type: Number, required: true },
  quickDurationMs: { type: Number, required: true },
  longDurationMs: { type: Number, required: true },
  color: { type: String, required: true }
});

/** Quick checks use a lighter tint of the same hue. */
const quickColor = computed(() => `color-mix(in srgb, ${props.color} 45%, transparent)`);

const rows = computed(() => {
  const totalCount = props.quickCount + props.longCount;
  const totalDurationMs = props.quickDurationMs + props.longDurationMs;
  const share = (part: number, total: number) => (total ? part / total : 0);
  return [
    {
      key: 'visits',
      label: 'Visits',
      quick: { share: share(props.quickCount, totalCount), text: String(props.quickCount) },
      long: { share: share(props.longCount, totalCount), text: String(props.longCount) }
    },
    {
      key: 'time',
      label: 'Time',
      quick: {
        share: share(props.quickDurationMs, totalDurationMs),
        text: formatDurationOneDecimal(props.quickDurationMs)
      },
      long: {
        share: share(props.longDurationMs, totalDurationMs),
        text: formatDurationOneDecimal(props.longDurationMs)
      }
    }
  ];
});

const kinds = ['quick', 'long'] as const;

function formatPercent(share: number): string {
  return `${Math.round(share * 100)}%`;
}
</script>

<template>
  <div>
    <table class="visit-split">
      <thead>
        <tr>
          <th scope="col"><span class="sr-only">Measure</span></th>
          <th scope="col">
            <span class="swatch" :style="{ backgroundColor: quickColor }"></span>Quick checks
            <span class="font-normal">(under 2 min)</span>
          </th>
          <th scope="col">
            <span class="swatch" :style="{ backgroundColor: color }"></span>Longer visits
          </th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="row in rows" :key="row.key">
          <th scope="row" class="row-label">{{ row.label }}</th>
          <td v-for="kind in kinds" :key="kind">
            <div class="cell-values">
              <b>{{ formatPercent(row[kind].share) }}</b>
              <span class="cell-absolute">{{ row[kind].text }}</span>
            </div>
            <div class="share-track" aria-hidden="true">
              <div
                class="share-fill"
                :style="{
                  width: `${row[kind].share * 100}%`,
                  backgroundColor: kind === 'quick' ? quickColor : color
                }"
              ></div>
            </div>
          </td>
        </tr>
      </tbody>
    </table>
  </div>
</template>

<style scoped>
/* `position: relative` keeps the absolutely positioned sr-only text inside the table. Negative
   margins offset the border spacing so the table lines up with the text around it. */
.visit-split {
  position: relative;
  width: calc(100% + 1.5rem);
  margin: -0.35rem -0.75rem;
  table-layout: fixed;
  border-collapse: separate;
  border-spacing: 0.75rem 0.35rem;
  font-size: 0.8rem;
}

.visit-split th,
.visit-split td {
  padding: 0;
  text-align: left;
  vertical-align: top;
}

.visit-split thead th {
  font-size: 0.75rem;
  font-weight: 600;
}

.visit-split thead th:first-child {
  width: 2.75rem;
}

.row-label {
  font-weight: 400;
  color: #4b5563;
}

.cell-values {
  display: flex;
  align-items: baseline;
  gap: 0.4rem;
  font-variant-numeric: tabular-nums;
}

.cell-values b {
  font-size: 0.95rem;
}

.cell-absolute {
  color: #4b5563;
}

.share-track {
  margin-top: 0.2rem;
  height: 6px;
  border-radius: 3px;
  background: rgba(107, 114, 128, 0.15);
  overflow: hidden;
}

.share-fill {
  height: 100%;
  border-radius: 3px;
}

.swatch {
  display: inline-block;
  width: 10px;
  height: 10px;
  margin-right: 0.35rem;
  border-radius: 2px;
  vertical-align: -1px;
}

@media (prefers-color-scheme: dark) {
  .row-label,
  .cell-absolute {
    color: #9ca3af;
  }

  .share-track {
    background: rgba(156, 163, 175, 0.18);
  }
}
</style>
