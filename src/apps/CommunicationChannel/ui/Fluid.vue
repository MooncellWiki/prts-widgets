<script setup lang="ts">
import { onMounted, onScopeDispose, useTemplateRef, watch } from "vue";

import { usePreferredReducedMotion } from "@vueuse/core";

import { fluidRenderer } from "../engine/fluid";

import type { FluidParams } from "../model";

const props = defineProps<{ params: FluidParams; playing: boolean }>();
const emit = defineEmits<{ failed: [] }>();
const canvas = useTemplateRef("canvas");
const motion = usePreferredReducedMotion();
let frame = 0;
let dispose: (() => void) | undefined;

onMounted(() => {
  const renderer = canvas.value && fluidRenderer(canvas.value);
  if (!renderer) {
    emit("failed");
    return;
  }
  dispose = renderer.dispose;
  let time = 0;
  let speed = 0;
  let last = 0;
  const tick = (now: number) => {
    // 流动按 30 帧更新，播放和暂停时速度渐变而不是突变。
    if (last && now - last < 1000 / 30 - 2) {
      frame = requestAnimationFrame(tick);
      return;
    }
    const delta = last ? Math.min(0.1, (now - last) / 1000) : 0;
    last = now;
    const target = props.playing && motion.value !== "reduce" ? 1 : 0;
    const change = delta / (target ? 0.6 : 0.45);
    const before = speed;
    speed =
      target > speed
        ? Math.min(target, speed + change)
        : Math.max(target, speed - change);
    time += (delta * (before + speed)) / 2;
    renderer.render(props.params, time);
    if (speed || target) frame = requestAnimationFrame(tick);
    else last = 0;
  };
  watch(
    [() => props.playing, () => props.params, motion],
    () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(tick);
    },
    { immediate: true },
  );
});
onScopeDispose(() => {
  cancelAnimationFrame(frame);
  dispose?.();
});
</script>

<template>
  <canvas ref="canvas" width="360" height="360" aria-hidden="true" />
</template>
