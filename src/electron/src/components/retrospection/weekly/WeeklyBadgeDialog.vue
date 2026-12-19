<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, type PropType } from 'vue';
import type { WeeklyBadge } from '../../../utils/retrospection/weeklyBadges';
import WeeklyBadgeCard from './WeeklyBadgeCard.vue';

/** Shows a week's badge above the retrospection; closes with the button, Escape or a backdrop click. */
defineProps({
  badge: { type: Object as PropType<WeeklyBadge>, required: true }
});
const emit = defineEmits<{ (e: 'close'): void }>();

const closeButton = ref<HTMLButtonElement | null>(null);

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape') emit('close');
}

onMounted(() => {
  closeButton.value?.focus();
  window.addEventListener('keydown', onKeydown);
});
onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown));
</script>

<template>
  <div class="backdrop" @click.self="emit('close')">
    <div
      class="dialog"
      role="dialog"
      aria-modal="true"
      :aria-label="`Badge of the week: ${badge.name}`"
    >
      <button
        ref="closeButton"
        type="button"
        class="close"
        aria-label="Close"
        @click="emit('close')"
      >
        <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
          <path
            d="M6 6l12 12M18 6L6 18"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
          />
        </svg>
      </button>
      <WeeklyBadgeCard :badge="badge" />
    </div>
  </div>
</template>

<style scoped>
.backdrop {
  position: fixed;
  inset: 0;
  z-index: 50;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 1.5rem;
  background: rgba(17, 24, 39, 0.45);
}

.dialog {
  position: relative;
  width: min(720px, 100%);
  border-radius: 1rem;
  background: #ffffff;
  box-shadow: 0 20px 50px rgba(17, 24, 39, 0.3);
}

.close {
  position: absolute;
  top: 0.5rem;
  right: 0.5rem;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 44px;
  height: 44px;
  border-radius: 50%;
  color: #4b5563;
}

.close:hover {
  background: #f3f4f6;
  color: #111827;
}

@media (prefers-color-scheme: dark) {
  .dialog {
    background: #262626;
  }

  .close {
    color: #9ca3af;
  }

  .close:hover {
    background: #404040;
    color: #f3f4f6;
  }
}
</style>
