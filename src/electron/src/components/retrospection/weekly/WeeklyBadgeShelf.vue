<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import typedIpcRenderer from '../../../utils/typedIpcRenderer';
import type { WeeklyBadge } from '../../../utils/retrospection/weeklyBadges';
import { formatLocalDateKey } from '../../../../shared/retrospection/Month';
import {
  formatWeekRange,
  getWeekKey,
  getWeekKeysOfMonth
} from '../../../../shared/retrospection/Week';
import BadgeSticker from './BadgeSticker.vue';
import WeeklyBadgeDialog from './WeeklyBadgeDialog.vue';

/** The badges of the weeks of a month, as a row of stickers; a click opens the badge. */
const props = defineProps({
  month: { type: String, required: true }
});

const badges = ref<WeeklyBadge[]>([]);
const openBadge = ref<WeeklyBadge | null>(null);
let requestVersion = 0;

async function load() {
  const version = ++requestVersion;
  try {
    const result = await typedIpcRenderer.invoke(
      'retrospectionGetWeeklyBadges',
      getWeekKeysOfMonth(props.month)
    );
    if (version === requestVersion) badges.value = result;
  } catch (error) {
    console.error('Error loading the weekly badges', error);
    if (version === requestVersion) badges.value = [];
  }
}

watch(() => props.month, load, { immediate: true });

const currentWeek = getWeekKey(formatLocalDateKey(new Date()));
/** Weeks with a badge, plus the current and later weeks of the month as placeholders. */
const slots = computed(() =>
  getWeekKeysOfMonth(props.month).flatMap(
    (
      weekKey
    ): Array<{
      weekKey: string;
      badge: WeeklyBadge | null;
    }> => {
      const badge = badges.value.find((entry) => entry.weekKey === weekKey) ?? null;
      if (badge) return [{ weekKey, badge }];
      return weekKey >= currentWeek ? [{ weekKey, badge: null }] : [];
    }
  )
);
const hasBadges = computed(() => badges.value.length > 0);
</script>

<template>
  <template v-if="hasBadges">
    <h2 class="section-title">Your weekly badges</h2>
    <div class="shelf">
      <template v-for="slot in slots" :key="slot.weekKey">
        <button
          v-if="slot.badge"
          type="button"
          class="slot"
          :title="slot.badge.text"
          @click="openBadge = slot.badge"
        >
          <BadgeSticker :badge="slot.badge" />
          <span class="slot-name">{{ slot.badge.name }}</span>
          <span class="slot-week">{{ formatWeekRange(slot.weekKey) }}</span>
        </button>
        <div v-else class="slot upcoming">
          <span class="mystery" aria-hidden="true">?</span>
          <span class="slot-name">{{
            slot.weekKey === currentWeek ? 'This week' : 'Coming up'
          }}</span>
          <span class="slot-week">{{ formatWeekRange(slot.weekKey) }}</span>
        </div>
      </template>
    </div>
    <WeeklyBadgeDialog v-if="openBadge" :badge="openBadge" @close="openBadge = null" />
  </template>
</template>

<style scoped>
.section-title {
  margin: 2rem 0 0.5rem;
  color: #111827;
  font-size: 1.25rem;
  font-weight: 700;
}

.shelf {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
  gap: 1.2rem;
}

.slot {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.4rem;
  border: 1px solid #e5e7eb;
  border-radius: 0.25rem;
  background: #f3f4f6;
  padding: 1rem 0.75rem 0.75rem;
  color: #1f2937;
  text-align: center;
}

button.slot:hover {
  border-color: #9ca3af;
}

.slot .sticker {
  margin-bottom: 0.35rem;
}

.slot-name {
  font-weight: 700;
}

.slot-week {
  color: #4b5563;
  font-size: 0.8rem;
}

.upcoming {
  border: 2px dashed #c5c9d3;
  background: transparent;
}

.mystery {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 64px;
  height: 64px;
  margin-bottom: 0.35rem;
  border: 2px dashed #c5c9d3;
  border-radius: 50%;
  color: #6b7280;
  font-size: 1.5rem;
  font-weight: 700;
}

@media (prefers-color-scheme: dark) {
  .section-title {
    color: #f3f4f6;
  }

  .slot {
    border-color: transparent;
    background: #262626;
    color: #e2e8f0;
  }

  .slot-week {
    color: #9ca3af;
  }

  .upcoming {
    border-color: #525252;
    background: transparent;
  }

  .mystery {
    border-color: #525252;
    color: #9ca3af;
  }
}
</style>
