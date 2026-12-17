<script setup lang="ts">
import ChartTooltip from './ChartTooltip.vue';
import { useChartTooltip } from './chartHelpers';

/** Small "i" next to a figure title that explains how to read the figure on hover or focus. */
const props = defineProps({
  text: { type: String, required: true },
  /** Names the figure for screen readers, e.g. "About the activity breakdown". */
  label: { type: String, default: 'About this figure' }
});

const { tooltipEl, tooltipLines, tooltipVisible, showTooltip, hideTooltip } = useChartTooltip();

function show(event: Event) {
  // Each line of the text becomes its own paragraph, which keeps longer explanations readable.
  const paragraphs = props.text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
  showTooltip(
    event.currentTarget as Element,
    paragraphs.map((text) => ({ text, paragraph: true }))
  );
}
</script>

<template>
  <button
    type="button"
    class="info-tip"
    :aria-label="`${label}: ${text.replace(/\n/g, ' ')}`"
    @mouseenter="show"
    @focus="show"
    @mouseleave="hideTooltip"
    @blur="hideTooltip"
  >
    <span aria-hidden="true">i</span>
  </button>
  <ChartTooltip ref="tooltipEl" :lines="tooltipLines" :visible="tooltipVisible" />
</template>

<style scoped>
.info-tip {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 15px;
  height: 15px;
  border: 1px solid currentColor;
  border-radius: 50%;
  color: #6b7280;
  font-family: Georgia, 'Times New Roman', serif;
  font-size: 10px;
  font-style: italic;
  font-weight: 700;
  line-height: 1;
  cursor: help;
}

.info-tip:hover,
.info-tip:focus-visible {
  color: #007acc;
  outline: none;
}

@media (prefers-color-scheme: dark) {
  .info-tip {
    color: #9ca3af;
  }

  .info-tip:hover,
  .info-tip:focus-visible {
    color: #38bdf8;
  }
}
</style>
