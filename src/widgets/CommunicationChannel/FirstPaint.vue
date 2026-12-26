<script setup lang="ts">
import { onScopeDispose, ref, watch } from "vue";

import { usePreferredReducedMotion } from "@vueuse/core";

import type { Note } from "./source";

const props = defineProps<{ notes?: Note[] }>();
const emit = defineEmits<{ ready: [] }>();
const progress = ref(0);
const motion = usePreferredReducedMotion();
let frame = 0;
let done = false;
const start = performance.now();
const finish = () => {
  if (done) return;
  done = true;
  cancelAnimationFrame(frame);
  progress.value = 100;
  timer = window.setTimeout(
    () => emit("ready"),
    motion.value === "reduce" ? 0 : 280,
  );
};
// 慢资源不应卡住页面；失败的图片仍保留各自的加载失败状态。
let timer = window.setTimeout(finish, 10000);
watch(
  () => props.notes,
  (notes) => {
    if (!notes) return;
    const resources = new Set(
      notes
        .slice(0, 6)
        .flatMap((n) => [n.cover, n.author.avatar])
        .filter(Boolean),
    );
    let completed = 0;
    const jobs = Array.from(
      resources,
      (src) =>
        new Promise<void>((resolve) => {
          const image = new Image();
          image.onload = image.onerror = () => {
            completed++;
            resolve();
          };
          image.src = src!;
        }),
    );
    const fonts = document.fonts?.ready || Promise.resolve();
    Promise.all([fonts, ...jobs]).then(() => {
      completed = resources.size + 1;
    });
    const tick = (now: number) => {
      if (done) return;
      const time =
        motion.value === "reduce"
          ? 1
          : Math.min(1, Math.max(0, (now - start) / 1600));
      const ratio = completed / (resources.size + 1);
      if (time === 1 && ratio === 1) {
        clearTimeout(timer);
        finish();
        return;
      }
      progress.value = Math.min(
        99,
        Math.round((35 + 65 * ratio) * time * time * (3 - 2 * time)),
      );
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
  },
  { immediate: true },
);
onScopeDispose(() => {
  done = true;
  clearTimeout(timer);
  cancelAnimationFrame(frame);
});
</script>

<template>
  <div
    class="loading"
    role="progressbar"
    aria-label="正在加载动态"
    :aria-valuenow="progress"
  >
    <div>
      <span>Loading</span><span>{{ progress }}</span>
    </div>
    <i :style="{ transform: `scaleX(${progress / 100})` }" />
  </div>
</template>

<style scoped>
.loading {
  position: absolute;
  top: 50%;
  width: 100%;
  transform: translateY(-50%);
  color: #29ddd7;
  font-family: RICCLoading, sans-serif;
  pointer-events: none;
}
.loading div {
  padding: 0 2.25em 0.875em 3em;
  display: flex;
  justify-content: space-between;
  align-items: flex-end;
  line-height: 1;
}
.loading span:first-child {
  font-size: 10.625em;
  margin-bottom: var(--u);
}
.loading span + span {
  font-size: 13.5em;
}
.loading i {
  display: block;
  transform-origin: left;
  height: 0.5em;
  background: currentColor;
}
/* 原页的入场闪动只应用于两个文字节点，且只执行一轮。 */
@media (prefers-reduced-motion: no-preference) {
  .loading span {
    animation: label-in 360ms step-end 400ms both;
  }
  @keyframes label-in {
    0%,
    25%,
    50%,
    75% {
      opacity: 0;
    }
    8.333%,
    33.333%,
    58.333%,
    83.333%,
    100% {
      opacity: 1;
    }
  }
}
</style>
