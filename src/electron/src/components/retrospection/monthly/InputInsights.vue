<script setup lang="ts">
import { computed, ref, type PropType } from 'vue';
import type { WorkHoursDto } from '../../../../shared/dto/WorkHoursDto';
import type { RetrospectionDailyAggregate } from '../../../utils/retrospection/monthlyTypes';
import { buildInputInsights, formatEquivalent } from '../../../utils/retrospection/monthlyInsights';
import { buildHourWeekdayGrid } from '../../../utils/retrospection/monthly';
import { ACTIVITY_LABELS, getActivityGroupColor } from '../../../utils/retrospection/utils';
import FunIcon from './FunIcon.vue';
import HourWeekdayHeatmap from './HourWeekdayHeatmap.vue';
import InfoTip from './InfoTip.vue';
import ShowMoreToggle from './ShowMoreToggle.vue';
import { formatCompactNumber } from './chartHelpers';

const props = defineProps({
  days: { type: Array as PropType<RetrospectionDailyAggregate[]>, required: true },
  weekdays: { type: Array as PropType<number[]>, required: true },
  hourRange: { type: Array as unknown as PropType<[number, number]>, required: true },
  keyDetailsEnabled: { type: Boolean, required: true },
  /** Outlines the work hours in the typing heatmap when set. */
  workSchedule: { type: Object as PropType<WorkHoursDto | null>, default: null }
});

const insights = computed(() => buildInputInsights(props.days));

const showDetails = ref(false);
const detailsLabel = computed(() =>
  insights.value.groupRates.length
    ? 'Show typing and clicking per activity, and when you type the most'
    : 'Show when you type the most'
);

// Info texts: one short paragraph per line (InfoTip shows each line as its own paragraph).
const KEYSTROKES_INFO = [
  'A playful estimate: as if every keystroke were one character.',
  'A page holds about 1,800 characters, a novel about 500,000.',
  'Keystrokes also include shortcuts, arrow keys and deletions.'
].join('\n');
const MOUSE_INFO = [
  'Estimated from the pixels your pointer moved, assuming a typical screen (96 pixels per inch).',
  'The real distance depends on your screen size and scaling.',
  'A marathon is 42.195 km.'
].join('\n');
const SCROLL_INFO = [
  'Estimated from the scrolled lines, assuming about 40 lines and 30 cm per screen height.',
  'The Eiffel Tower is about 330 m tall.'
].join('\n');
const DELETE_INFO = [
  'Backspace and delete keystrokes, as pages of about 1,800 characters. The percentage is their share of all your keystrokes.',
  'A high share can mean careful editing or refactoring, not only less focus.'
].join('\n');
const NOVELS = { singular: 'novel', plural: 'novels', ofOne: 'a novel' };
const MARATHONS = { singular: 'marathon', plural: 'marathons', ofOne: 'a marathon' };
const EIFFEL_TOWERS = {
  singular: 'Eiffel Tower',
  plural: 'Eiffel Towers',
  ofOne: 'the Eiffel Tower'
};
const PAGES = { singular: 'page', plural: 'pages', ofOne: 'a page' };
const TYPING_INFO = [
  'Average number of keystrokes in each hour of the day, per weekday.',
  'The darker a cell, the more you typed in that hour.',
  'The outline marks your work hours.'
].join('\n');
const RATES_INFO = [
  'How much you type and click per minute while doing each activity, e.g. coding is usually keyboard-heavy and browsing mouse-heavy.',
  'Each column has its own scale, so compare activities within a column. A click is not worth the same as a keystroke.',
  'Only minutes with keyboard or mouse input count, and only activities with at least 30 such minutes are shown.'
].join('\n');
const typingGrid = computed(() =>
  buildHourWeekdayGrid(
    props.days,
    props.weekdays,
    props.hourRange,
    (day, hour) => day.hourlyKeystrokes[hour] ?? 0
  )
);
// Separate columns with their own scales: clicks are far fewer, and the two aren't comparable.
const maxKeysPerMinute = computed(() =>
  Math.max(1, ...insights.value.groupRates.map((rate) => rate.keysPerMinute))
);
const maxClicksPerMinute = computed(() =>
  Math.max(0.1, ...insights.value.groupRates.map((rate) => rate.clicksPerMinute))
);

function formatNumber(value: number, digits = 0): string {
  return value.toLocaleString(undefined, { maximumFractionDigits: digits });
}
</script>

<template>
  <div>
    <!-- Playful equivalents: the comparison leads, the measured value follows in gray. -->
    <div class="fun-grid">
      <div class="tile">
        <div class="tile-header">
          <span class="tile-label">Keystrokes</span>
          <InfoTip :text="KEYSTROKES_INFO" label="About keystrokes" />
        </div>
        <div class="fun-body">
          <div class="min-w-0">
            <div class="fun-value">{{ formatEquivalent(insights.novelShare, NOVELS) }}</div>
            <div class="tile-note">{{ formatCompactNumber(insights.keysTotal) }} keystrokes</div>
          </div>
          <FunIcon name="book" class="fun-icon" />
        </div>
      </div>
      <div class="tile">
        <div class="tile-header">
          <span class="tile-label">Mouse distance</span>
          <InfoTip :text="MOUSE_INFO" label="About mouse distance" />
        </div>
        <div class="fun-body">
          <div class="min-w-0">
            <div class="fun-value">{{ formatEquivalent(insights.marathons, MARATHONS) }}</div>
            <div class="tile-note">≈ {{ formatNumber(insights.mouseKilometers, 1) }} km moved</div>
          </div>
          <FunIcon name="medal" class="fun-icon" />
        </div>
      </div>
      <div class="tile">
        <div class="tile-header">
          <span class="tile-label">Scrolling</span>
          <InfoTip :text="SCROLL_INFO" label="About scrolling" />
        </div>
        <div class="fun-body">
          <div class="min-w-0">
            <div class="fun-value">
              {{ formatEquivalent(insights.eiffelTowers, EIFFEL_TOWERS) }}
            </div>
            <div class="tile-note">
              ≈ {{ formatCompactNumber(insights.scrollScreens) }} screen heights
            </div>
          </div>
          <FunIcon name="tower" class="fun-icon" />
        </div>
      </div>
      <div v-if="keyDetailsEnabled && insights.deleteRatio !== null" class="tile">
        <div class="tile-header">
          <span class="tile-label">Backspace &amp; delete</span>
          <InfoTip :text="DELETE_INFO" label="About backspace and delete" />
        </div>
        <div class="fun-body">
          <div class="min-w-0">
            <div class="fun-value">{{ formatEquivalent(insights.pagesErased, PAGES) }}</div>
            <div class="tile-note">
              {{ formatCompactNumber(insights.keysDelete) }} keystrokes ·
              {{ (insights.deleteRatio * 100).toFixed(1) }}%
            </div>
          </div>
          <FunIcon name="eraser" class="fun-icon" />
        </div>
      </div>
    </div>

    <div>
      <ShowMoreToggle v-model="showDetails" class="mt-1" :label="detailsLabel" />
      <div v-if="showDetails" class="two-column mt-3">
        <div v-if="insights.groupRates.length" class="tile">
          <div class="tile-header mb-5">
            <h3 class="tile-label">Keystrokes and clicks per minute, by activity</h3>
            <InfoTip :text="RATES_INFO" label="About keystrokes and clicks per minute" />
          </div>
          <div class="rate-row rate-head" aria-hidden="true">
            <span></span>
            <span class="rate-keys-text col-span-2">Keystrokes</span>
            <span class="rate-clicks-text col-span-2">Clicks</span>
          </div>
          <ul class="m-0 mt-1.5 list-none space-y-2 p-0">
            <li v-for="rate in insights.groupRates" :key="rate.group" class="rate-row">
              <span class="flex min-w-0 items-center gap-1.5 text-sm">
                <span
                  class="legend-swatch"
                  :style="{ backgroundColor: getActivityGroupColor(rate.group) }"
                ></span>
                <span class="truncate">{{ ACTIVITY_LABELS[rate.group] ?? rate.group }}</span>
              </span>
              <span class="rate-track" aria-hidden="true">
                <span
                  class="rate-bar rate-keys"
                  :style="{ width: `${(rate.keysPerMinute / maxKeysPerMinute) * 100}%` }"
                ></span>
              </span>
              <span class="rate-value rate-keys-text">{{ formatNumber(rate.keysPerMinute) }}</span>
              <span class="rate-track" aria-hidden="true">
                <span
                  class="rate-bar rate-clicks"
                  :style="{ width: `${(rate.clicksPerMinute / maxClicksPerMinute) * 100}%` }"
                ></span>
              </span>
              <span class="rate-value rate-clicks-text">
                {{ formatNumber(rate.clicksPerMinute, 1) }}
              </span>
            </li>
          </ul>
        </div>

        <div class="tile">
          <div class="tile-header mb-5">
            <h3 class="tile-label">When you type the most</h3>
            <InfoTip :text="TYPING_INFO" label="About when you type the most" />
          </div>
          <HourWeekdayHeatmap
            :rows="typingGrid"
            :weekdays="weekdays"
            :work-schedule="workSchedule"
            mode="value"
            value-label="Keystrokes"
            low-label="Less typing"
            high-label="More typing"
          />
        </div>
      </div>
    </div>
  </div>
</template>

<style lang="less" scoped>
@import '../../../styles/variables';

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

.tile-note {
  font-size: 0.8rem;
  color: #4b5563;
}

.fun-body {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  margin-top: 0.6rem;
}

.fun-icon {
  flex: none;
  width: 2.25rem;
  height: 2.25rem;
  color: @primary-color;
}

.fun-value {
  font-size: 1.25rem;
  font-weight: 700;
  line-height: 1.2;
}

.fun-grid {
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

.rate-row {
  display: grid;
  /* Activity | keystroke bar + value | click bar + value; fixed value columns keep bars aligned. */
  grid-template-columns: 9rem minmax(0, 1fr) 2.25rem minmax(0, 1fr) 2.25rem;
  align-items: center;
  column-gap: 0.5rem;
}

/* Extra space between the two columns so they read as separate scales. */
.rate-row > :nth-child(4),
.rate-head > :nth-child(3) {
  margin-left: 1rem;
}

.rate-head {
  font-size: 0.75rem;
  font-weight: 600;
}

.rate-track {
  min-width: 0;
}

.rate-bar {
  display: block;
  height: 8px;
  min-width: 2px;
  border-radius: 0 3px 3px 0;
}

.rate-value {
  font-size: 0.75rem;
  font-weight: 600;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}

/* Keystrokes magenta, clicks amber: outside the activity palette and the app's blue. */
.rate-keys {
  background: #c026d3;
}

.rate-keys-text {
  color: #a21caf;
}

.rate-clicks {
  background: #f59e0b;
}

.rate-clicks-text {
  color: #b45309;
}

.legend-swatch {
  display: inline-block;
  flex: none;
  width: 10px;
  height: 10px;
  border-radius: 2px;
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

  .fun-icon {
    color: #38bdf8;
  }

  .rate-keys {
    background: #e879f9;
  }

  .rate-keys-text {
    color: #f0abfc;
  }

  .rate-clicks {
    background: #fbbf24;
  }

  .rate-clicks-text {
    color: #fcd34d;
  }
}

@media (max-width: 960px) {
  .two-column {
    grid-template-columns: 1fr;
  }
}
</style>
