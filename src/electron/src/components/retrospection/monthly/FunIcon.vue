<script setup lang="ts">
import type { PropType } from 'vue';

/** Simple line icons for the playful keyboard and mouse equivalents. */
defineProps({
  name: { type: String as PropType<'book' | 'medal' | 'tower' | 'eraser'>, required: true }
});
</script>

<template>
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="1.6"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <template v-if="name === 'book'">
      <path
        d="M12 6.5C10.5 5 8 4.5 3.5 4.5v13c4.5 0 7 .5 8.5 2 1.5-1.5 4-2 8.5-2v-13c-4.5 0-7 .5-8.5 2z"
      />
      <path d="M12 6.5v13" />
    </template>
    <template v-else-if="name === 'medal'">
      <path d="M7.5 2.5l3 7M16.5 2.5l-3 7" />
      <circle cx="12" cy="15" r="5.5" />
      <path d="M12 12.5v5M10.5 13.5l1.5-1" />
    </template>
    <template v-else-if="name === 'tower'">
      <path d="M12 2v3M10.3 5h3.4" />
      <path d="M10.3 5L6.5 21M13.7 5l3.8 16" />
      <path d="M9.4 10h5.2M8.2 15h7.6" />
      <path d="M9.5 21a2.5 2.5 0 0 1 5 0" />
      <path d="M4.5 21h15" />
    </template>
    <template v-else>
      <path
        d="M8.5 20.5L3.5 15.5a1.5 1.5 0 0 1 0-2.1L13.4 3.5a1.5 1.5 0 0 1 2.1 0l5 5a1.5 1.5 0 0 1 0 2.1L10.6 20.5z"
      />
      <path d="M8.5 8.5l7 7" />
      <path d="M10.6 20.5h9.9" />
    </template>
  </svg>
</template>
