<script setup lang="ts">
import { computed, type PropType } from 'vue';

/**
 * Change vs. a previous period. Colored only where the direction has a clear meaning (e.g. less
 * distraction is good); neutral measures stay gray. The arrow keeps it readable without color.
 */
const props = defineProps({
  /** Relative change (0.21 = +21%) for `percent`, percentage points for `pp`. */
  value: { type: Number, required: true },
  unit: { type: String as PropType<'percent' | 'pp'>, default: 'percent' },
  sentiment: {
    type: String as PropType<'neutral' | 'lowerIsBetter' | 'higherIsBetter'>,
    default: 'neutral'
  },
  comparisonLabel: { type: String, default: '' }
});

const magnitude = computed(() =>
  props.unit === 'percent'
    ? Math.round(Math.abs(props.value) * 100)
    : Math.round(Math.abs(props.value))
);
const direction = computed(() => (magnitude.value === 0 ? 0 : Math.sign(props.value)));
const text = computed(() => {
  const amount = props.unit === 'percent' ? `${magnitude.value}%` : `${magnitude.value} pp`;
  const suffix = props.comparisonLabel ? ` ${props.comparisonLabel}` : '';
  return direction.value === 0 ? `no change${suffix}` : `${amount}${suffix}`;
});
const tone = computed(() => {
  if (direction.value === 0 || props.sentiment === 'neutral') return 'neutral';
  const isGood = props.sentiment === 'higherIsBetter' ? direction.value > 0 : direction.value < 0;
  return isGood ? 'good' : 'bad';
});
const description = computed(() => {
  const verb = direction.value > 0 ? 'Up' : direction.value < 0 ? 'Down' : 'Unchanged';
  const meaning =
    tone.value === 'good' ? ' (an improvement)' : tone.value === 'bad' ? ' (a deterioration)' : '';
  return `${verb} ${text.value}${meaning}`;
});
</script>

<template>
  <span class="change-badge" :class="`change-${tone}`" :title="description">
    <span aria-hidden="true">{{ direction > 0 ? '▲' : direction < 0 ? '▼' : '–' }}</span>
    <span class="sr-only">{{ description }}</span>
    <span aria-hidden="true">{{ text }}</span>
  </span>
</template>

<style scoped>
/* `position: relative` anchors the absolutely positioned sr-only text. Without it, that text is
   positioned against the page and enlarges it beyond the view's own scroll container. */
.change-badge {
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 0.2rem;
  white-space: nowrap;
  font-size: 0.75rem;
}

.change-neutral {
  color: #6b7280;
}

.change-good {
  color: #15803d;
}

.change-bad {
  color: #dc2626;
}

@media (prefers-color-scheme: dark) {
  .change-neutral {
    color: #9ca3af;
  }

  .change-good {
    color: #4ade80;
  }

  .change-bad {
    color: #f87171;
  }
}
</style>
