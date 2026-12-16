<script setup lang="ts">
import { ref, type PropType } from 'vue';
import type { TooltipLine } from './chartHelpers';

defineProps({
  lines: { type: Array as PropType<TooltipLine[]>, required: true },
  visible: { type: Boolean, required: true }
});

const root = ref<HTMLElement | null>(null);
defineExpose({ root });
</script>

<template>
  <Teleport to="body">
    <div
      ref="root"
      role="tooltip"
      class="monthly-tooltip rounded border border-gray-200 bg-white px-3 py-2 text-xs text-gray-700 shadow-lg dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-200"
      :style="{ opacity: visible ? 1 : 0 }"
    >
      <div
        v-for="(line, index) in lines"
        :key="index"
        class="flex items-center gap-2"
        :class="{ 'font-semibold': line.bold, 'mt-1.5': line.paragraph && index > 0 }"
      >
        <span
          v-if="line.color"
          class="inline-block h-2 w-2 flex-none rounded-full"
          :style="{ backgroundColor: line.color }"
        ></span>
        <span>{{ line.text }}</span>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.monthly-tooltip {
  position: fixed;
  left: 0;
  top: 0;
  z-index: 50;
  max-width: 320px;
  pointer-events: none;
  transition: opacity 120ms ease-in-out;
}
</style>
