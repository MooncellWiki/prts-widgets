<script setup lang="ts">
import { onScopeDispose, ref, watch } from "vue";

import { usePreferredReducedMotion } from "@vueuse/core";

import type { Note } from "./source";

const props = defineProps<{ notes?: Note[]; leaving?: boolean }>();
const emit = defineEmits<{ ready: [] }>();
const progress = ref(0);
const motion = usePreferredReducedMotion();
const start = performance.now();
let frame = 0;
let done = false;
let settled = 0;
let total = 1;
// 慢资源不应卡住页面；失败的图片仍保留各自的加载失败状态。
let timer = window.setTimeout(finish, 10000);

function finish() {
  if (done) return;
  done = true;
  clearTimeout(timer);
  timer = window.setTimeout(
    () => emit("ready"),
    motion.value === "reduce" ? 0 : 280,
  );
}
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
    total = resources.size + 1;
    settled = 0;
    const settle = () => {
      settled++;
    };
    for (const src of resources) {
      const image = new Image();
      image.onload = image.onerror = settle;
      image.src = src!;
    }
    (document.fonts?.ready ?? Promise.resolve()).then(settle, settle);
  },
  { immediate: true },
);

let last = start;
function tick(now: number) {
  const reduce = motion.value === "reduce";
  const time = reduce ? 1 : Math.min(1, Math.max(0, (now - start) / 1600));
  const loaded = props.notes ? 35 + (65 * settled) / total : 20;
  const target =
    time === 1 && loaded >= 100
      ? 100
      : Math.min(99, loaded * time * time * (3 - 2 * time));
  // 数字平滑追赶真实进度，加载停滞时仍缓慢前进，全部完成后快速走满。
  const delta = Math.min(64, Math.max(0, now - last));
  last = now;
  const value = progress.value;
  if (reduce) progress.value = target;
  else if (target === 100) progress.value = Math.min(100, value + delta / 2);
  else {
    const goal = Math.max(value, target);
    const next = goal - (goal - value) * Math.exp(-delta / 100);
    progress.value = Math.min(99, 99 - (99 - next) * Math.exp(-delta / 20000));
  }
  if (target === 100) finish();
  if (progress.value < 100) frame = requestAnimationFrame(tick);
}
frame = requestAnimationFrame(tick);
onScopeDispose(() => {
  done = true;
  clearTimeout(timer);
  cancelAnimationFrame(frame);
});
const shown = () =>
  progress.value >= 100 ? 100 : Math.min(99, Math.round(progress.value));
</script>

<template>
  <div
    class="loading"
    :class="{ leaving }"
    role="progressbar"
    aria-label="正在加载动态"
    :aria-valuenow="shown()"
  >
    <div class="panel">
      <div class="text">
        <span>Loading</span><span>{{ shown() }}</span>
      </div>
      <i><b :style="{ transform: `scaleX(${progress / 100})` }" /></i>
    </div>
  </div>
</template>

<style scoped>
.loading {
  position: absolute;
  inset: 0;
  z-index: 5;
  overflow: hidden;
  pointer-events: none;
  transition: opacity 1s cubic-bezier(0.5, 0, 0, 1);
}
.leaving {
  opacity: 0;
}
.panel {
  position: absolute;
  top: 50%;
  left: 0;
  right: 0;
  transform: translateY(-50%);
}
.text {
  padding: 0 2.25em 0.875em 3em;
  display: flex;
  justify-content: space-between;
  align-items: flex-end;
  line-height: 1;
  color: #29ddd7;
  font-family: RICCLoading, sans-serif;
}
.text span {
  flex: none;
  white-space: nowrap;
  font-size: 13.5em;
}
.text span:first-child {
  font-size: 10.625em;
  margin-bottom: var(--u);
}
.panel i {
  display: block;
  height: 0.5em;
  overflow: hidden;
}
.panel b {
  display: block;
  height: 100%;
  background: #29ddd7;
  transform-origin: 0;
}
/* 原页的入场闪动只应用于两个文字节点，且只执行一轮。 */
@media (prefers-reduced-motion: no-preference) {
  .text span {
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
@media (prefers-reduced-motion: reduce) {
  .loading {
    transition-duration: 0.01ms;
  }
}
</style>
