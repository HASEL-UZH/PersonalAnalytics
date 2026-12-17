import { onBeforeUnmount, onMounted, ref, nextTick } from 'vue';
import * as d3 from 'd3';
import { positionTooltipWithinViewport } from '../../../utils/tooltipPosition';

/** Tracks the OS color scheme, which also drives Tailwind's `dark:` variants in this app. */
export function useIsDark() {
  const query = window.matchMedia('(prefers-color-scheme: dark)');
  const isDark = ref(query.matches);
  const onChange = (event: MediaQueryListEvent) => {
    isDark.value = event.matches;
  };
  onMounted(() => query.addEventListener('change', onChange));
  onBeforeUnmount(() => query.removeEventListener('change', onChange));
  return isDark;
}

export interface TooltipLine {
  text: string;
  color?: string;
  bold?: boolean;
  /** Adds space above the line, to separate paragraphs of an explanation. */
  paragraph?: boolean;
}

/** One floating tooltip per chart, positioned inside the viewport like the daily charts. */
export function useChartTooltip() {
  /** Bind with `ref="tooltipEl"` on the chart's `<ChartTooltip>`. */
  const tooltipEl = ref<{ root: HTMLElement | null } | null>(null);
  const tooltipLines = ref<TooltipLine[]>([]);
  const tooltipVisible = ref(false);

  async function showTooltip(target: Element, lines: TooltipLine[]) {
    tooltipLines.value = lines;
    tooltipVisible.value = true;
    await nextTick();
    const element = tooltipEl.value?.root;
    if (!element) return;
    const rect = target.getBoundingClientRect();
    positionTooltipWithinViewport(element, {
      x: rect.left + rect.width / 2,
      top: rect.top,
      bottom: rect.bottom
    });
  }

  function hideTooltip() {
    tooltipVisible.value = false;
  }

  return { tooltipEl, tooltipLines, tooltipVisible, showTooltip, hideTooltip };
}

// Keyboard and mouse measures have their own hues: magenta for keystrokes, amber for clicks. They
// are outside the activity palette (blue, teal, green, orange, violet, red) and differ from the
// app's primary blue, which marks work hours and titles.

// Single-hue sequential ramp for keystroke counts (light → dark in light mode, dark → light in
// dark mode). Zero values use the neutral "empty" color instead of the ramp.
const SEQUENTIAL_LIGHT = d3.interpolateRgb('#fae8ff', '#86198f');
const SEQUENTIAL_DARK = d3.interpolateRgb('#3b0f3f', '#f0abfc');

export function getSequentialColor(t: number, isDark: boolean): string {
  const clamped = Math.min(Math.max(t, 0), 1);
  return (isDark ? SEQUENTIAL_DARK : SEQUENTIAL_LIGHT)(clamped);
}

export function getEmptyCellColor(isDark: boolean): string {
  return isDark ? '#333333' : '#ececec';
}

export function getSequentialGradient(isDark: boolean): string {
  const stops = [0, 0.25, 0.5, 0.75, 1].map((t) => `${getSequentialColor(t, isDark)} ${t * 100}%`);
  return `linear-gradient(to right, ${stops.join(', ')})`;
}

export function formatCompactNumber(value: number): string {
  return new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 }).format(
    value
  );
}

export function formatDateKey(dateKey: string, options: Intl.DateTimeFormatOptions): string {
  const [year, month, day] = dateKey.split('-').map(Number);
  return new Date(year, month - 1, day).toLocaleDateString(undefined, options);
}
