<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, useTemplateRef } from "vue";

defineOptions({
  inheritAttrs: false,
});

const props = withDefaults(
  defineProps<{
    src: string;
    alt?: string;
    width?: string | number;
    fullWidth?: boolean;
  }>(),
  {
    alt: "",
    fullWidth: false,
  },
);

const MIN_SCALE = 0.5;
const MAX_SCALE = 5;
const SCALE_STEP = 1.35;

const previewOpen = ref(false);
const fallback = ref(false);
const scale = ref(1);
const rotate = ref(0);
const offsetX = ref(0);
const offsetY = ref(0);
const dragging = ref(false);

const triggerRef = useTemplateRef<HTMLButtonElement>("trigger");
const dialogRef = useTemplateRef<HTMLDialogElement>("dialog");
const stageRef = useTemplateRef<HTMLDivElement>("stage");

let dragStartX = 0;
let dragStartY = 0;
let dragOriginX = 0;
let dragOriginY = 0;

const previewStyle = computed(() => ({
  transform: `translate(${offsetX.value}px, ${offsetY.value}px) rotate(${rotate.value}deg) scale(${scale.value})`,
}));

function resetTransform() {
  scale.value = 1;
  rotate.value = 0;
  offsetX.value = 0;
  offsetY.value = 0;
}

function zoomIn() {
  scale.value = Math.min(MAX_SCALE, +(scale.value * SCALE_STEP).toFixed(3));
}

function zoomOut() {
  scale.value = Math.max(MIN_SCALE, +(scale.value / SCALE_STEP).toFixed(3));
}

function toggleZoom() {
  if (Math.abs(scale.value - 1) > 0.05) {
    scale.value = 1;
    offsetX.value = 0;
    offsetY.value = 0;
  } else {
    scale.value = 2;
  }
}

function rotateLeft() {
  rotate.value -= 90;
}

function rotateRight() {
  rotate.value += 90;
}

function downloadImage() {
  const link = document.createElement("a");
  link.href = props.src;
  link.download = "";
  link.target = "_blank";
  link.rel = "noopener";
  document.body.append(link);
  link.click();
  link.remove();
}

function cleanupFallback() {
  window.removeEventListener("keydown", onFallbackKeydown, true);
  fallback.value = false;
}

function onFallbackKeydown(e: KeyboardEvent) {
  if (e.key !== "Escape") return;
  e.preventDefault();
  e.stopImmediatePropagation();
  closePreview();
}

async function openPreview() {
  resetTransform();
  previewOpen.value = true;
  await nextTick();
  const dialog = dialogRef.value;
  if (!dialog) return;
  if (typeof dialog.showModal === "function") {
    if (!dialog.open) dialog.showModal();
  } else {
    dialog.setAttribute("open", "");
    fallback.value = true;
    window.addEventListener("keydown", onFallbackKeydown, true);
  }
}

function finishClose() {
  cleanupFallback();
  dragging.value = false;
  previewOpen.value = false;
  resetTransform();
  if (triggerRef.value?.isConnected) triggerRef.value.focus();
}

function closePreview() {
  const dialog = dialogRef.value;
  if (dialog && !fallback.value && dialog.open) {
    dialog.close();
    return;
  }
  dialog?.removeAttribute("open");
  finishClose();
}

function onDialogClose() {
  finishClose();
}

function onDialogClick(e: MouseEvent) {
  if (e.target === dialogRef.value || e.target === stageRef.value) {
    closePreview();
  }
}

function onWheel(e: WheelEvent) {
  if (e.deltaY < 0) zoomIn();
  else if (e.deltaY > 0) zoomOut();
}

function onDialogKeydown(e: KeyboardEvent) {
  switch (e.key) {
    case "ArrowUp":
    case "+":
    case "=":
      e.preventDefault();
      zoomIn();
      break;
    case "ArrowDown":
    case "-":
      e.preventDefault();
      zoomOut();
      break;
    case "0":
      e.preventDefault();
      resetTransform();
      break;
  }
}

function onImgPointerDown(e: PointerEvent) {
  if (e.button !== 0) return;
  dragging.value = true;
  dragStartX = e.clientX;
  dragStartY = e.clientY;
  dragOriginX = offsetX.value;
  dragOriginY = offsetY.value;
  (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
}

function onImgPointerMove(e: PointerEvent) {
  if (!dragging.value) return;
  offsetX.value = dragOriginX + (e.clientX - dragStartX);
  offsetY.value = dragOriginY + (e.clientY - dragStartY);
}

function onImgPointerUp(e: PointerEvent) {
  if (!dragging.value) return;
  dragging.value = false;
  (e.currentTarget as HTMLElement).releasePointerCapture?.(e.pointerId);
}

onBeforeUnmount(() => {
  cleanupFallback();
});
</script>

<template>
  <button
    v-bind="$attrs"
    ref="trigger"
    type="button"
    :class="['medal-image-trigger', { 'medal-image-trigger--full': fullWidth }]"
    :aria-label="alt ? `放大预览 ${alt}` : '放大预览图片'"
    @click="openPreview"
  >
    <img
      :src="src"
      :alt="alt"
      :width="width"
      loading="lazy"
      :class="['medal-image-thumb', { 'medal-image-thumb--full': fullWidth }]"
    />
  </button>
  <!-- 原生顶层 <dialog>：即使处于套组 AkDialog 内部，showModal() 也会压在顶层栈最上方，
       且按 Esc 只关闭最顶层的预览框，不会误关下层的套组对话框 -->
  <dialog
    v-if="previewOpen"
    ref="dialog"
    class="medal-image-dialog"
    :aria-label="alt ? `${alt} 预览` : '图片预览'"
    @close="onDialogClose"
    @click.stop="onDialogClick"
    @pointerdown.stop
    @wheel.prevent="onWheel"
    @keydown="onDialogKeydown"
  >
    <div ref="stage" class="medal-image-stage">
      <img
        :src="src"
        :alt="alt"
        draggable="false"
        :class="[
          'medal-image-preview',
          { 'medal-image-preview--dragging': dragging },
        ]"
        :style="previewStyle"
        @pointerdown="onImgPointerDown"
        @pointermove="onImgPointerMove"
        @pointerup="onImgPointerUp"
        @pointercancel="onImgPointerUp"
        @dblclick="toggleZoom"
      />
    </div>
    <div class="medal-image-toolbar" role="toolbar" aria-label="图片预览控制">
      <button
        type="button"
        class="medal-image-tool"
        title="逆时针旋转"
        aria-label="逆时针旋转"
        @click="rotateLeft"
      >
        <span class="mdi mdi-rotate-left" />
      </button>
      <button
        type="button"
        class="medal-image-tool"
        title="顺时针旋转"
        aria-label="顺时针旋转"
        @click="rotateRight"
      >
        <span class="mdi mdi-rotate-right" />
      </button>
      <button
        type="button"
        class="medal-image-tool"
        title="原始比例"
        aria-label="原始比例"
        @click="resetTransform"
      >
        <span class="mdi mdi-fit-to-screen-outline" />
      </button>
      <button
        type="button"
        class="medal-image-tool"
        title="缩小"
        aria-label="缩小"
        @click="zoomOut"
      >
        <span class="mdi mdi-magnify-minus-outline" />
      </button>
      <button
        type="button"
        class="medal-image-tool"
        title="放大"
        aria-label="放大"
        @click="zoomIn"
      >
        <span class="mdi mdi-magnify-plus-outline" />
      </button>
      <button
        type="button"
        class="medal-image-tool"
        title="下载"
        aria-label="下载"
        @click="downloadImage"
      >
        <span class="mdi mdi-download" />
      </button>
      <button
        type="button"
        class="medal-image-tool"
        title="关闭"
        aria-label="关闭"
        @click="closePreview"
      >
        <span class="mdi mdi-close" />
      </button>
    </div>
  </dialog>
</template>

<style scoped>
.medal-image-trigger {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 0;
  padding: 0;
  border: 0;
  background: transparent;
  line-height: 0;
  cursor: zoom-in;
}

.medal-image-trigger--full {
  display: block;
  width: 100%;
}

.medal-image-trigger:focus-visible {
  outline: 2px solid var(--ak-focus);
  outline-offset: 2px;
}

.medal-image-thumb {
  display: block;
  flex-shrink: 0;
  max-width: 100%;
  height: auto;
  object-fit: contain;
}

.medal-image-thumb--full {
  width: 100%;
}

.medal-image-dialog {
  position: fixed;
  inset: 0;
  width: 100vw;
  height: 100vh;
  max-width: none;
  max-height: none;
  margin: 0;
  padding: 0;
  border: 0;
  background: rgba(0, 0, 0, 0.55);
  overflow: hidden;
  z-index: 2000;
}

.medal-image-dialog::backdrop {
  background: transparent;
}

.medal-image-stage {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  height: 100%;
  padding: var(--ak-space-6) var(--ak-space-6) 88px;
  box-sizing: border-box;
}

.medal-image-preview {
  max-width: calc(100vw - 48px);
  max-height: calc(100vh - 112px);
  object-fit: contain;
  padding: var(--ak-space-5);
  background: #2f2f2fdb;
  border-radius: 5px;
  user-select: none;
  touch-action: none;
  cursor: grab;
  transition: transform 0.15s ease;
}

.medal-image-preview--dragging {
  cursor: grabbing;
  transition: none;
}

.medal-image-toolbar {
  position: fixed;
  left: 50%;
  bottom: 32px;
  transform: translateX(-50%);
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px var(--ak-space-3);
  background: #000000b3;
  border-radius: 5px;
  box-shadow: 0 2px 10px rgba(0, 0, 0, 0.35);
}

.medal-image-tool {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  padding: 0;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: rgba(255, 255, 255, 0.9);
  font-size: 20px;
  line-height: 1;
  cursor: pointer;
}

.medal-image-tool:hover {
  background: rgba(255, 255, 255, 0.14);
  color: #fff;
}

.medal-image-tool:focus-visible {
  outline: 2px solid var(--ak-focus);
  outline-offset: 1px;
}
</style>
