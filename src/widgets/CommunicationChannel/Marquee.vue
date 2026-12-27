<script setup lang="ts">
import { ref, useTemplateRef, watchEffect } from "vue";

import { usePreferredReducedMotion, useResizeObserver } from "@vueuse/core";

defineProps<{ text: string }>();
const root = useTemplateRef("root");
const label = useTemplateRef("label");
const track = useTemplateRef("track");
const motion = usePreferredReducedMotion();
// 首尾两份文字的间距，也是循环一次移动的距离。
const distance = ref(0);

useResizeObserver([root, label], () => {
  const width = label.value?.getBoundingClientRect().width ?? 0;
  const gap = Number.parseFloat(
    getComputedStyle(label.value!).paddingRight || "0",
  );
  const overflow = width - gap - (root.value?.clientWidth ?? 0) > 1;
  distance.value = overflow ? width : 0;
});
watchEffect((onCleanup) => {
  if (!distance.value || motion.value === "reduce") return;
  const animation = track.value?.animate?.(
    [
      { transform: "translate3d(0, 0, 0)" },
      { transform: `translate3d(${-distance.value}px, 0, 0)` },
    ],
    { duration: distance.value * 50, iterations: Infinity },
  );
  onCleanup(() => animation?.cancel());
});
</script>

<template>
  <span
    ref="root"
    class="marquee"
    :class="{ moving: distance && motion !== 'reduce' }"
  >
    <span ref="track" class="track">
      <span ref="label" class="label">{{ text }}</span>
      <span v-if="distance" class="label" aria-hidden="true">{{ text }}</span>
    </span>
  </span>
</template>

<style scoped>
.marquee {
  display: block;
  overflow: hidden;
  white-space: nowrap;
}
.moving {
  mask-image: linear-gradient(
    90deg,
    transparent 0,
    #000 calc(1.5 * var(--du)),
    #000 calc(100% - 1.5 * var(--du)),
    transparent 100%
  );
}
.track {
  display: inline-flex;
}
.label {
  flex-shrink: 0;
  padding-right: calc(3 * var(--du));
}
</style>
