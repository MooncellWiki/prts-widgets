<script setup lang="ts">
import { onMounted, onScopeDispose, ref, useTemplateRef, watch } from "vue";

import {
  useDocumentVisibility,
  useElementSize,
  useElementVisibility,
  usePreferredReducedMotion,
} from "@vueuse/core";

import { drawScene } from "./scene";
import { ui } from "./source";

const props = defineProps<{ paused: boolean; still?: boolean }>();
const scene = useTemplateRef("scene");
const canvas = useTemplateRef("canvas");
const { width, height } = useElementSize(scene);
const visible = useElementVisibility(scene);
const doc = useDocumentVisibility();
const reduce = usePreferredReducedMotion();
const active = ref(false);
let frame = 0;

onMounted(() => {
  const el = canvas.value;
  if (!el || props.still || !window.CanvasRenderingContext2D) return;
  const ctx = el.getContext("2d", { alpha: false });
  if (!ctx) return;
  const draw = drawScene(ctx);
  let elapsed = 0;
  watch(
    [width, height, visible, doc, reduce, () => props.paused],
    () => {
      cancelAnimationFrame(frame);
      if (reduce.value === "reduce") {
        active.value = false;
        return;
      }
      if (
        !width.value ||
        !height.value ||
        !visible.value ||
        doc.value !== "visible" ||
        props.paused
      )
        return;
      const ratio = Math.min(
        devicePixelRatio || 1,
        2560 / width.value,
        1440 / height.value,
      );
      const w = Math.round(width.value * ratio);
      const h = Math.round(height.value * ratio);
      let last = 0;
      const render = (now: number) => {
        if (!last || now - last > 15) {
          // 调整画布大小会清空缓冲区，必须在同一帧完成重绘。
          if (el.width !== w) el.width = w;
          if (el.height !== h) el.height = h;
          if (last) elapsed += Math.min(now - last, 100);
          last = now;
          const { panX, panY } = draw(elapsed, el.width, el.height);
          scene.value?.style.setProperty("--pan-x", String(panX));
          scene.value?.style.setProperty("--pan-y", String(panY));
          active.value = true;
        }
        frame = requestAnimationFrame(render);
      };
      frame = requestAnimationFrame(render);
    },
    { immediate: true },
  );
});
onScopeDispose(() => cancelAnimationFrame(frame));
</script>

<template>
  <div ref="scene" class="backdrop" aria-hidden="true">
    <img v-if="!active" :src="ui('static-1080p')" alt="" />
    <canvas v-show="active" ref="canvas" />
    <svg
      v-if="active"
      class="stars"
      viewBox="0 0 481 232"
      stroke="#222"
      stroke-width="1.4"
      fill="white"
    >
      <path d="M0 114H271L476 28l1 3-200 84 200 84-1 3-205-85H0z" />
      <path d="M269 80h3v72h-3z" />
      <g v-for="side in [-1, 1]" :key="side">
        <path
          v-for="i in 11"
          :key="i"
          d="M-2-12H2V-3L11-6 12-2 3 1 9 9 6 11 0 4-6 11-9 9-3 1-12-2-11-6-2-3Z"
          :transform="`translate(${14 + 45 * (i - 1)} ${
            116 + side * (24 + Math.max(0, i - 7) * 20)
          }) rotate(${i > 6 ? side * 23 : 0})`"
        />
      </g>
    </svg>
    <svg
      v-if="active"
      class="orbit"
      viewBox="0 0 540 595"
      fill="none"
      stroke="#222"
    >
      <g v-for="(color, i) in ['#222', 'white']" :key="i" :stroke="color">
        <circle cx="102" cy="102" r="100" :stroke-width="i ? 3.5 : 5.5" />
        <circle cx="295" cy="350" r="244" :stroke-width="i ? 1.5 : 3.5" />
      </g>
      <text
        x="435"
        y="132"
        fill="white"
        style="
          font:
            50px RICCMono,
            monospace;
        "
      >
        &gt;:D
      </text>
    </svg>
  </div>
</template>

<style scoped>
.backdrop,
.backdrop canvas,
.backdrop img {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
  pointer-events: none;
}
.backdrop {
  z-index: -1;
  overflow: hidden;
}
.backdrop svg {
  position: absolute;
  will-change: transform;
}
.stars {
  width: 30.0625em;
  left: calc(50% - 66.8125em);
  top: 4.75em;
  transform: translate(
    calc(-1.5em * var(--pan-x)),
    calc(0.75em * var(--pan-y))
  );
}
.orbit {
  width: 33.75em;
  left: calc(50% + 9.6875em);
  top: 39.3125em;
  transform: translate(
    calc(-2.5em * var(--pan-x)),
    calc(1.25em * var(--pan-y))
  );
}
</style>
