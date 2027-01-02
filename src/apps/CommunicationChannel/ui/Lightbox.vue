<script setup lang="ts">
import { onMounted, ref, useTemplateRef } from "vue";

import { ui } from "../data";
import { canFly, contain, fly, onScreen } from "../engine/flight";
import { useCarousel } from "../state/carousel";

const props = defineProps<{
  pictures: string[];
  title: string;
  /** 详情中当前显示的图片，用作飞入和飞回的位置。 */
  origin: () => HTMLImageElement | undefined;
}>();
const emit = defineEmits<{ close: [] }>();
const index = defineModel<number>({ required: true });
const dialog = useTemplateRef("dialog");
const stage = useTemplateRef("stage");
const proxy = useTemplateRef("proxy");
const phase = ref<"opening" | "open" | "closing">("opening");
const cover = ref("");
const carousel = useCarousel(stage, index, () => props.pictures.length);
const DURATION = 380;

function flight(back = false) {
  const image = props.origin();
  const box = image?.getBoundingClientRect();
  if (!image || !box || !onScreen(box) || !stage.value || !canFly(proxy.value))
    return;
  const area = stage.value.getBoundingClientRect();
  cover.value = image.currentSrc || image.src;
  const radius = Number.parseFloat(getComputedStyle(image).borderRadius) || 0;
  return fly(
    proxy.value!,
    box,
    contain(area, image.naturalWidth / image.naturalHeight || 1),
    {
      duration: DURATION,
      easing: "cubic-bezier(.2,.8,.2,1)",
      radius: [radius, 0],
      back,
    },
  ).finished;
}
onMounted(async () => {
  dialog.value?.showModal();
  await flight()?.catch(() => {});
  if (phase.value === "opening") phase.value = "open";
});
async function close() {
  if (phase.value === "closing") return;
  phase.value = "closing";
  await flight(true)?.catch(() => {});
  dialog.value?.close();
}
function tap() {
  if (!carousel.dragged()) close();
}
let wheeled = 0;
function wheel(e: WheelEvent) {
  if (e.ctrlKey || e.metaKey) return;
  const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
  const idle = e.timeStamp - wheeled > 240;
  wheeled = e.timeStamp;
  if (idle && Math.abs(delta) >= 1) carousel.step(Math.sign(delta));
}
</script>

<template>
  <dialog
    ref="dialog"
    class="lightbox"
    :class="phase"
    aria-label="大图浏览"
    @close.self="emit('close')"
    @cancel.self.prevent="close"
    @keydown.left.stop="carousel.step(-1)"
    @keydown.right.stop="carousel.step(1)"
    @wheel.prevent.stop="wheel"
  >
    <div class="veil" @click="close" />
    <div
      ref="stage"
      class="stage"
      :class="{ dragging: carousel.dragging.value }"
      v-on="carousel.handlers"
      @click="tap"
    >
      <div class="reel" :style="carousel.style()">
        <div v-for="(src, i) in pictures" :key="src" class="slide">
          <img
            v-if="Math.abs(i - index) <= 1"
            :src="src"
            :alt="title"
            draggable="false"
          />
        </div>
      </div>
    </div>
    <div ref="proxy" class="proxy">
      <img v-if="cover" :src="cover" alt="" />
    </div>
    <button
      type="button"
      class="dismiss"
      aria-label="关闭大图"
      @click="close"
    />
    <div class="pager">
      <button
        type="button"
        aria-label="上一张"
        :disabled="index === 0"
        @click="carousel.step(-1)"
      >
        <img :src="ui('back')" alt="" />
      </button>
      <i />
      <span aria-live="polite">{{ index + 1 }}/{{ pictures.length }}</span>
      <i />
      <button
        type="button"
        aria-label="下一张"
        :disabled="index === pictures.length - 1"
        @click="carousel.step(1)"
      >
        <img :src="ui('back')" alt="" />
      </button>
    </div>
  </dialog>
</template>

<style scoped>
.lightbox {
  position: fixed;
  inset: 0;
  width: 100vw;
  height: 100dvh;
  max-width: none;
  max-height: none;
  margin: 0;
  padding: 0;
  border: none;
  background: none;
  overflow: hidden;
  overscroll-behavior: contain;
}
.lightbox::backdrop {
  background: none;
}
button {
  margin: 0;
  padding: 0;
  border: none;
  background: none;
  cursor: pointer;
  font: inherit;
}
.veil {
  position: absolute;
  inset: 0;
  cursor: pointer;
  background: rgb(255 255 255 / 0.18);
  backdrop-filter: blur(1.75em);
  animation: appear 0.2s cubic-bezier(0.16, 1, 0.3, 1) both;
}
.closing .veil {
  opacity: 0;
  animation: none;
  transition: opacity 0.2s cubic-bezier(0.4, 0, 0.2, 1);
}
.stage {
  position: absolute;
  inset: 2.5em 7.5em 8.4375em;
  overflow: hidden;
  touch-action: pinch-zoom;
  cursor: zoom-out;
}
.dragging {
  cursor: grabbing;
}
.reel {
  display: flex;
  width: 100%;
  height: 100%;
  opacity: 0;
  transition: transform 0s cubic-bezier(0.2, 0.8, 0.2, 1);
}
.open .reel {
  opacity: 1;
}
.slide {
  flex: 0 0 100%;
  width: 100%;
  height: 100%;
  padding: 0 0.5em;
}
.slide img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: contain;
}
.proxy {
  position: fixed;
  z-index: 2;
  overflow: hidden;
  pointer-events: none;
  transform-origin: 0 0;
  will-change: transform;
}
.open .proxy {
  visibility: hidden;
}
.proxy img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.pager {
  position: absolute;
  z-index: 3;
  bottom: 1.1875em;
  left: 50%;
  display: flex;
  align-items: center;
  height: 6.25em;
  max-width: calc(100% - 2.375em);
  border-radius: 3.125em;
  overflow: hidden;
  background: rgb(0 0 0 / 0.48);
  backdrop-filter: blur(0.75em);
  transform: translateX(-50%);
  animation: rise 0.28s cubic-bezier(0.2, 0.8, 0.2, 1) 0.22s both;
}
.closing :is(.pager, .dismiss) {
  opacity: 0;
  animation: none;
  transition:
    opacity 0.28s cubic-bezier(0.2, 0.8, 0.2, 1),
    transform 0.28s cubic-bezier(0.2, 0.8, 0.2, 1);
}
.closing .pager {
  transform: translate(-50%, 1.5em);
}
.pager button,
.pager span {
  width: 10.9375em;
  min-width: 0;
  height: 6.25em;
}
.pager button {
  transition: opacity 0.18s cubic-bezier(0.16, 1, 0.3, 1);
}
.pager button:disabled {
  opacity: 0.2;
  cursor: default;
}
.pager img {
  display: block;
  width: 5.0625em;
  max-width: 100%;
  height: 3.25em;
  margin: 0 auto;
  object-fit: contain;
  filter: brightness(0) invert(1);
}
.pager button:last-child img {
  transform: scaleX(-1);
}
.pager i {
  flex: none;
  height: 3.5em;
  border-left: 0.0625em solid rgb(255 255 255 / 0.6);
}
.pager span {
  display: grid;
  place-items: center;
  width: calc(10.9375 * var(--du));
  height: calc(6.25 * var(--du));
  color: #e4e4e4;
  font: 2.1875em/1 var(--mono);
}
.dismiss {
  position: absolute;
  z-index: 4;
  top: 2.125em;
  right: 2.5em;
  width: 4em;
  height: 4em;
  border-radius: 50%;
  color: white;
  background: #5d5d5d;
  animation: appear 0.28s cubic-bezier(0.2, 0.8, 0.2, 1) 0.22s both;
}
.dismiss::before,
.dismiss::after {
  content: "";
  position: absolute;
  top: calc(50% - 0.125em);
  left: calc(50% - 1.125em);
  width: 2.25em;
  height: 0.25em;
  border-radius: 0.125em;
  background: currentColor;
  transform: rotate(45deg);
}
.dismiss::after {
  transform: rotate(-45deg);
}
@keyframes appear {
  from {
    opacity: 0;
  }
}
@keyframes rise {
  from {
    opacity: 0;
    transform: translate(-50%, 1.5em);
  }
}
@media (max-width: 767px) {
  .stage {
    inset: 1.5em 1em 8.4375em;
  }
}
@media (prefers-reduced-motion: reduce) {
  .veil,
  .pager,
  .dismiss {
    animation-duration: 80ms;
    animation-delay: 0s;
  }
}
</style>
