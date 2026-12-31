<script setup lang="ts">
import { onMounted, onScopeDispose, ref, useTemplateRef, watch } from "vue";

import {
  useDocumentVisibility,
  useElementSize,
  useElementVisibility,
  usePreferredReducedMotion,
} from "@vueuse/core";

import { ui } from "../data";

import type { createScene } from "../engine/scene";

const props = defineProps<{ paused: boolean; still?: boolean }>();
const root = useTemplateRef("root");
const canvas = useTemplateRef("canvas");
const { width, height } = useElementSize(root);
const visible = useElementVisibility(root);
const page = useDocumentVisibility();
const motion = usePreferredReducedMotion();
const shown = ref(false);
const fallback = ref(!!props.still);
let frame = 0;
let disposed = false;
let scene: Awaited<ReturnType<typeof createScene>> | undefined;

onMounted(async () => {
  const el = canvas.value;
  if (!el || props.still) return;
  try {
    scene = await (await import("../engine/scene")).createScene(el);
  } catch (error) {
    // 设备不支持 WebGL 时退回网页自带的静态图。
    console.warn("频道背景改用静态图", error);
    fallback.value = true;
    return;
  }
  if (disposed) {
    scene.dispose();
    return;
  }
  let elapsed = 0;
  const draw = () => {
    if (!width.value || !height.value) return;
    const still = motion.value === "reduce";
    const { panX, panY } = scene!.render(still ? 2200 : elapsed);
    root.value?.style.setProperty("--pan-x", String(still ? 0 : panX));
    root.value?.style.setProperty("--pan-y", String(still ? 0 : panY));
    shown.value = true;
  };
  watch(
    [width, height],
    ([w, h]) => {
      if (!w || !h) return;
      scene!.resize(w, h);
      draw();
    },
    { immediate: true },
  );
  watch(
    [visible, page, motion, () => props.paused],
    () => {
      cancelAnimationFrame(frame);
      draw();
      if (
        !visible.value ||
        page.value !== "visible" ||
        motion.value === "reduce" ||
        props.paused
      )
        return;
      let last = 0;
      const tick = (now: number) => {
        frame = requestAnimationFrame(tick);
        // 高刷新率屏幕上保持 60 帧，与网页一致。
        if (last && now - last < 1000 / 60 - 2) return;
        if (last) elapsed += now - last;
        last = now;
        draw();
      };
      frame = requestAnimationFrame(tick);
    },
    { immediate: true },
  );
});
onScopeDispose(() => {
  disposed = true;
  cancelAnimationFrame(frame);
  scene?.dispose();
});
</script>

<template>
  <div
    ref="root"
    class="backdrop"
    :class="{ shown: shown || fallback }"
    aria-hidden="true"
  >
    <img v-if="fallback" class="fill" :src="ui('static-1080p')" alt="" />
    <template v-else>
      <canvas ref="canvas" class="fill" />
      <img class="starburst" :src="ui('starburst')" alt="" />
      <img class="orbit" :src="ui('orbit')" alt="" />
    </template>
  </div>
</template>

<style scoped>
.backdrop {
  position: absolute;
  inset: 0;
  z-index: -1;
  overflow: hidden;
  pointer-events: none;
  opacity: 0.01;
  transition: opacity 0.6s cubic-bezier(0.5, 0, 0, 1);
}
.shown {
  opacity: 1;
}
.fill {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
  background: #bababa;
}
.starburst,
.orbit {
  position: absolute;
  height: auto;
  max-width: none;
  will-change: transform;
}
.starburst {
  width: 30.0625em;
  top: 4.75em;
  left: calc(50% - 66.8125em);
  transform: translate3d(
    calc(-1.5em * var(--pan-x, 0)),
    calc(0.75em * var(--pan-y, 0)),
    0
  );
}
.orbit {
  width: 33.75em;
  top: 39.3125em;
  left: calc(50% + 9.6875em);
  transform: translate3d(
    calc(-2.5em * var(--pan-x, 0)),
    calc(1.25em * var(--pan-y, 0)),
    0
  );
}
@media (prefers-reduced-motion: reduce) {
  .backdrop {
    transition-duration: 0.01ms;
  }
}
</style>
