<script setup lang="ts">
import { computed, type PropType } from 'vue';
import type { WeeklyBadge } from '../../../utils/retrospection/weeklyBadges';
import { formatWeekRange } from '../../../../shared/retrospection/Week';
import BadgeSticker from './BadgeSticker.vue';
import InfoTip from '../monthly/InfoTip.vue';

/** The badge of a week, as revealed from the notification or the badge shelf. */
const props = defineProps({
  badge: { type: Object as PropType<WeeklyBadge>, required: true }
});

const info = computed(() =>
  [props.badge.info, 'Badges describe your week. None of them is better than another.'].join('\n')
);
</script>

<template>
  <div class="badge-card">
    <BadgeSticker :badge="badge" size="large" class="pop" />
    <div class="details">
      <div class="eyebrow">Your badge of the week · {{ formatWeekRange(badge.weekKey) }}</div>
      <div class="name-row">
        <h2 class="name">{{ badge.name }}</h2>
        <InfoTip :text="info" :label="`About the ${badge.name} badge`" />
      </div>
      <p class="text">{{ badge.text }}</p>
    </div>
  </div>
</template>

<style scoped>
.badge-card {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 2.5rem;
  padding: 2rem 2.25rem;
}

.details {
  display: flex;
  flex: 1 1 260px;
  flex-direction: column;
  gap: 0.6rem;
  min-width: 0;
}

.eyebrow {
  color: #4b5563;
  font-size: 0.8rem;
  font-weight: 600;
  letter-spacing: 0.08em;
  text-transform: uppercase;
}

.name-row {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}

.name {
  margin: 0;
  color: #111827;
  font-size: 2.5rem;
  font-weight: 800;
  line-height: 1.05;
}

.text {
  margin: 0;
  color: #1f2937;
  font-size: 1.15rem;
  line-height: 1.5;
}

.pop {
  animation: pop 0.7s cubic-bezier(0.34, 1.56, 0.64, 1) both;
}

@keyframes pop {
  from {
    transform: rotate(calc(var(--tilt) - 12deg)) scale(0.6);
  }
  to {
    transform: rotate(var(--tilt)) scale(1);
  }
}

@media (prefers-reduced-motion: reduce) {
  .pop {
    animation: none;
  }
}

@media (prefers-color-scheme: dark) {
  .eyebrow {
    color: #9ca3af;
  }

  .name {
    color: #f3f4f6;
  }

  .text {
    color: #e2e8f0;
  }
}
</style>
