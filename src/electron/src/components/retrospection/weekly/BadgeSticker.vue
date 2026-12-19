<script setup lang="ts">
import { computed, type PropType } from 'vue';
import type { WeeklyBadge } from '../../../utils/retrospection/weeklyBadges';
import { hasBadgeArt, renderBadgeSvg } from '../../../utils/retrospection/badgeArt';

/**
 * A badge as a round sticker with its illustration (the logo creature in the badge's costume).
 * A badge without an illustration (e.g. one stored by a newer version) shows its emoji instead.
 * Shiny badges get a golden rim.
 */
const props = defineProps({
  badge: { type: Object as PropType<WeeklyBadge>, required: true },
  size: { type: String as PropType<'large' | 'small'>, default: 'small' }
});

// The markup comes from badgeArt.ts, not from data, so rendering it as HTML is safe.
const svg = computed(() => (hasBadgeArt(props.badge.id) ? renderBadgeSvg(props.badge.id) : null));

/** A slight tilt per week, so a shelf of stickers looks hand-placed. */
const tilt = computed(() => {
  const day = Number(props.badge.weekKey.slice(8, 10));
  return ((day * 7) % 11) - 5;
});
</script>

<template>
  <div
    class="sticker"
    :class="[size, { shiny: badge.shiny }]"
    :style="{ '--badge-color': badge.color, '--tilt': `${tilt}deg` }"
  >
    <!-- eslint-disable-next-line vue/no-v-html -->
    <div v-if="svg" class="art" role="img" :aria-label="badge.name" v-html="svg" />
    <div v-else class="art fallback" role="img" :aria-label="badge.name">
      <span aria-hidden="true">{{ badge.emoji }}</span>
    </div>
    <span v-if="badge.shiny && size === 'large'" class="rare">Rare!</span>
  </div>
</template>

<style scoped>
.sticker {
  position: relative;
  flex: none;
  border-radius: 50%;
  background: #ffffff;
  box-shadow:
    0 0 0 var(--rim, 4px) #ffffff,
    0 8px 20px rgba(20, 24, 40, 0.18);
  transform: rotate(var(--tilt));
}

.sticker.large {
  --rim: 6px;
  width: 200px;
  height: 200px;
  padding: 8px;
}

.sticker.small {
  --rim: 3px;
  width: 64px;
  height: 64px;
  padding: 3px;
}

.sticker.shiny {
  box-shadow:
    0 0 0 var(--rim, 4px) #f5c542,
    0 0 18px rgba(245, 197, 66, 0.6),
    0 8px 20px rgba(20, 24, 40, 0.18);
}

.art {
  display: block;
  width: 100%;
  height: 100%;
  overflow: hidden;
  border-radius: 50%;
}

.art :deep(svg) {
  display: block;
  width: 100%;
  height: 100%;
}

.fallback {
  display: flex;
  align-items: center;
  justify-content: center;
  background: color-mix(in srgb, var(--badge-color) 22%, #ffffff);
  line-height: 1;
}

.large .fallback {
  font-size: 96px;
}

.small .fallback {
  font-size: 30px;
}

.rare {
  position: absolute;
  top: 4px;
  right: -10px;
  transform: rotate(14deg);
  border: 2px solid #3b2a1a;
  border-radius: 999px;
  background: #f5c542;
  padding: 6px 10px;
  color: #3b2a1a;
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 0.06em;
  line-height: 1;
  text-transform: uppercase;
}
</style>
