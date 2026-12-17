<script setup lang="ts">
import { computed, type PropType } from 'vue';
import type {
  RatingBucket,
  SelfReportHighlight,
  SelfReportInsights
} from '../../../utils/retrospection/monthlyInsights';
import {
  MIN_ANSWERS_PER_BUCKET,
  MIN_ANSWERS_PER_SIDE
} from '../../../utils/retrospection/monthlyInsights';
import InfoTip from './InfoTip.vue';
import ValueBars, { type ValueBarItem } from './ValueBars.vue';

const props = defineProps({
  insights: { type: Object as PropType<SelfReportInsights>, required: true },
  /** Significant patterns over several months (see `MonthlySelfReportPatterns`). */
  highlights: { type: Array as PropType<SelfReportHighlight[]>, default: () => [] },
  /** e.g. "Oct–Dec 2026". */
  patternPeriod: { type: String, default: '' },
  patternMonthCount: { type: Number, default: 3 }
});

const scale = computed(() => props.insights.question.scale);
const options = computed(() => props.insights.question.responseOptions);

const scaleCaption = computed(() => {
  const labels = options.value;
  if (!labels.length) return `1 = lowest, ${scale.value} = highest`;
  return `1 = ${labels[0]} · ${scale.value} = ${labels.at(-1)}`;
});

const distributionItems = computed((): ValueBarItem[] =>
  props.insights.distribution.map((entry) => ({
    key: String(entry.value),
    label: String(entry.value),
    value: entry.count,
    tooltip: [
      { text: `Answer ${entry.value}`, bold: true },
      { text: `${entry.count} ${entry.count === 1 ? 'time' : 'times'}` }
    ]
  }))
);

function ratingItems(
  buckets: RatingBucket[],
  title: (bucket: RatingBucket) => string
): ValueBarItem[] {
  return buckets.map((bucket) => ({
    key: bucket.key,
    label: bucket.label.replace(':00', ''),
    value: bucket.mean,
    tooltip: [
      { text: title(bucket), bold: true },
      bucket.mean === null
        ? {
            text: bucket.count
              ? `Only ${bucket.count} ${bucket.count === 1 ? 'answer' : 'answers'} (at least ${MIN_ANSWERS_PER_BUCKET} needed)`
              : 'No answers'
          }
        : { text: `Average ${bucket.mean.toFixed(1)} of ${scale.value} (${bucket.count} answers)` }
    ]
  }));
}

const hourItems = computed(() =>
  ratingItems(
    props.insights.byHour,
    (bucket) => `Answered between ${bucket.label} and the next hour`
  )
);
const weekdayItems = computed(() =>
  ratingItems(props.insights.byWeekday, (bucket) => `Answered on ${bucket.label}s`)
);
const hasTimeData = computed(
  () =>
    props.insights.byHour.some((bucket) => bucket.mean !== null) ||
    props.insights.byWeekday.some((bucket) => bucket.mean !== null)
);

const PANEL_INFO = [
  'How you answered this question this month.',
  'Left: how often you gave each answer. Middle and right: your average answer by hour of day and by weekday.',
  `Hours and weekdays with fewer than ${MIN_ANSWERS_PER_BUCKET} answers are left empty.`
].join('\n');
/** Hover details: where "usual" lies and how many answers each side has. */
function highlightDetail(highlight: SelfReportHighlight): string {
  const counts = `${highlight.higher.count} vs. ${highlight.lower.count} answers`;
  return highlight.splitLabel
    ? `Usual: ${highlight.splitLabel} in the hour before · ${counts}`
    : counts;
}
const highlightsInfo = computed(() =>
  [
    `Based on all your answers to this question in ${props.patternPeriod}, as a single month rarely has enough answers.`,
    'For each answer, we look at the hour before it, e.g. how often you switched between apps.',
    'The answers are split into two halves at your usual (median) value, so "more than usual" means more than in half of the hours before your answers. Hover over a pattern to see the value and the number of answers.',
    'Both halves are compared with a statistical test (Mann-Whitney U).',
    `Only differences that are unlikely to be chance (p < 0.05), with at least ${MIN_ANSWERS_PER_SIDE} answers on each side, are listed.`,
    'These are patterns in your own answers, not causes. Since several measures are tested, one of them may still occasionally be a coincidence.'
  ].join('\n')
);
</script>

<template>
  <div class="tile">
    <div class="tile-header">
      <h3 class="tile-label m-0">{{ insights.question.question }}</h3>
      <InfoTip :text="PANEL_INFO" label="About this question" />
    </div>
    <p class="mt-1 text-xs text-gray-600 dark:text-gray-400">
      {{ insights.question.answeredCount }} answers
      <template v-if="insights.responseRate !== null">
        · answered {{ Math.round(insights.responseRate * 100) }}% of the prompts</template
      >
      <template v-if="insights.mean !== null">
        · average <b>{{ insights.mean.toFixed(1) }}</b> of {{ scale }}</template
      >
      · {{ scaleCaption }}
    </p>

    <div class="panel-grid mt-4">
      <div>
        <div class="sub-label">How you answered</div>
        <ValueBars :items="distributionItems" chart-label="Distribution of answers" />
      </div>
      <div v-if="hasTimeData">
        <div class="sub-label">Average by time of day</div>
        <ValueBars
          :items="hourItems"
          :domain="[0, scale]"
          chart-label="Average answer by hour of day"
        />
      </div>
      <div v-if="hasTimeData">
        <div class="sub-label">Average by weekday</div>
        <ValueBars
          :items="weekdayItems"
          :domain="[0, scale]"
          chart-label="Average answer by weekday"
        />
      </div>
    </div>

    <div v-if="highlights.length" class="highlights mt-6">
      <div class="tile-header">
        <h4 class="sub-label">
          Statistically significant patterns over the last {{ patternMonthCount }} months
        </h4>
        <InfoTip :text="highlightsInfo" label="About the statistically significant patterns" />
      </div>
      <p class="mt-1 mb-3 text-xs text-gray-500 dark:text-gray-400">
        {{ patternPeriod }} · your answers compared with what you did in the hour before
      </p>
      <ul class="m-0 list-none space-y-2 p-0 text-sm">
        <li
          v-for="highlight in highlights"
          :key="highlight.id"
          class="highlight"
          :title="highlightDetail(highlight)"
        >
          <span class="highlight-arrow" aria-hidden="true">▲</span>
          <span>
            When {{ highlight.higherWording.lead }}, you self-reported a higher average of
            <b>{{ highlight.higher.mean.toFixed(1) }}</b> compared to
            <b>{{ highlight.lower.mean.toFixed(1) }}</b> when {{ highlight.lowerWording.trail }}.
          </span>
        </li>
      </ul>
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

.sub-label {
  margin-bottom: 0.5rem;
  font-size: 0.8rem;
  font-weight: 600;
}

.panel-grid {
  display: grid;
  grid-template-columns: minmax(0, 0.8fr) minmax(0, 1.4fr) minmax(0, 0.9fr);
  gap: 1.5rem;
}

.tile-header {
  display: flex;
  align-items: flex-start;
  gap: 0.4rem;
}

.tile-header .sub-label {
  margin: 0;
}

.tile-header .tile-label {
  font-size: 1rem;
  line-height: 1rem;
}

.highlights {
  padding-top: 1rem;
  border-top: 1px solid rgba(128, 128, 128, 0.25);
}

.highlight {
  display: flex;
  align-items: baseline;
  gap: 0.5rem;
}

.highlight-arrow {
  flex: none;
  font-size: 0.7rem;
  color: @primary-color;
}

@media (prefers-color-scheme: dark) {
  .tile {
    border-color: transparent;
    background: #262626;
    color: #e2e8f0;
  }

  .highlight-arrow {
    color: #38bdf8;
  }
}

@media (max-width: 960px) {
  .panel-grid {
    grid-template-columns: 1fr;
  }
}
</style>
