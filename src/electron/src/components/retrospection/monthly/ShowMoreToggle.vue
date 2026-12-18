<script setup lang="ts">
/**
 * Button that reveals more details of a section. The label names what will appear, so it is clear
 * what is behind it. Starts collapsed; the choice is not remembered (yet).
 */
const expanded = defineModel<boolean>({ default: false });

defineProps({
  /** What expanding shows, e.g. "Show activity breakdown and hourly patterns". */
  label: { type: String, required: true },
  collapseLabel: { type: String, default: 'Show less' }
});
</script>

<template>
  <button type="button" class="show-more" :aria-expanded="expanded" @click="expanded = !expanded">
    <svg
      class="chevron"
      :class="{ 'chevron-open': expanded }"
      viewBox="0 0 16 16"
      width="14"
      height="14"
      aria-hidden="true"
    >
      <path
        d="M4 6l4 4 4-4"
        fill="none"
        stroke="currentColor"
        stroke-width="1.75"
        stroke-linecap="round"
        stroke-linejoin="round"
      />
    </svg>
    {{ expanded ? collapseLabel : label }}
  </button>
</template>

<style scoped>
.show-more {
  display: inline-flex;
  align-items: center;
  gap: 0.375rem;
  padding: 0.25rem 0;
  border: 0;
  background: none;
  font-size: 0.875rem;
  font-weight: 500;
  color: #4b5563;
  cursor: pointer;
}

.show-more:hover {
  text-decoration: underline;
}

.show-more:focus-visible {
  outline: 2px solid #4b5563;
  outline-offset: 2px;
  border-radius: 3px;
}

.chevron {
  transition: transform 0.15s ease;
}

.chevron-open {
  transform: rotate(180deg);
}

@media (prefers-color-scheme: dark) {
  .show-more {
    color: #9ca3af;
  }

  .show-more:focus-visible {
    outline-color: #9ca3af;
  }
}
</style>
