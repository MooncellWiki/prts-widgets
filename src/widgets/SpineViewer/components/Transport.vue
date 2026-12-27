<script setup lang="ts">
import {
  computed,
  nextTick,
  ref,
  useId,
  useTemplateRef,
  type ComponentPublicInstance,
} from "vue";

import {
  AkButton,
  AkButtonGroup,
  AkIcon,
  AkSelect,
  AkSwitch,
} from "@mooncellwiki/prts-design-vue";
import { useEventListener, useResizeObserver } from "@vueuse/core";

import { EVENT_LABEL, FPS, type AnimSummary } from "../engine/anims";
import { GIF_SCALE, type GifKind } from "../engine/gif";
import { EXPORT } from "../engine/stage";

import SvIcon from "./SvIcon.vue";

/**
 * 时间轴 + 播放条。时间轴可拖、吸附到整帧，标出骨骼数据里的事件帧（OnAttack 黄色菱形，其余细竖线）；
 * 播放 / 暂停、逐帧、循环、连播、速度，对应游戏 UI 小人的三种播法 PlayAnimOption.LOOP / PLAY_ONCE / STOP
 */
const props = defineProps<{
  anim: AnimSummary | null;
  t: number;
  playing: boolean;
  canWebm: boolean;
  /** 背景选了透明：提示 GIF 透明底的毛病 */
  transparent: boolean;
}>();
const emit = defineEmits<{
  seek: [time: number];
  step: [delta: number];
  toggle: [];
  export: [kind: "png" | "webm" | GifKind];
}>();
const loop = defineModel<boolean>("loop", { required: true });
const chain = defineModel<boolean>("chain", { required: true });
const speed = defineModel<number>("speed", { required: true });

const SPEEDS = [0.1, 0.25, 0.5, 0.75, 1, 1.5, 2].map((v) => ({
  label: `×${v}`,
  value: v,
}));

// 2x 的文件约为 GIF 的 3 倍：像素是 4 倍，底色大片相同、压得动（史尔特尔 Skill_3_Idle 实测 2.0 → 6.3 MB）
const gifTip = (kind: GifKind) => {
  const n = EXPORT * GIF_SCALE[kind];
  return `尺寸：${n} × ${n}${kind === "gif2x" ? "，导出文件大小约为 GIF 的 3 倍" : ""}`;
};

const exportButtons = computed(() => {
  const sizeTip = `尺寸：${EXPORT} × ${EXPORT}`;
  return [
    { kind: "png" as const, label: "PNG", tip: sizeTip },
    ...(props.canWebm
      ? [{ kind: "webm" as const, label: "WebM", tip: sizeTip }]
      : []),
    { kind: "gif" as const, label: "GIF", tip: gifTip("gif") },
    { kind: "gif2x" as const, label: "GIF 2x", tip: gifTip("gif2x") },
  ];
});

/*
 * 导出按钮提示：Minerva / Vector 不加载皮肤的 fitTips 脚本，纯 CSS [data-ak-tip] 在窄屏右缘（GIF 2x）
 * 会撑宽布局视口，且折行后第二行提示会盖住第一行按钮；参考同目录 AnimList.vue 按视口 fixed 定位，
 * 水平对齐当前按钮、垂直贴在整个导出按钮组上方（放不下时放下方），仅响应非触屏悬停与键盘 :focus-visible。
 */
const exportTipId = useId();
const exportGroup = useTemplateRef<ComponentPublicInstance>("exportGroup");
const exportBubble = useTemplateRef<HTMLElement>("exportBubble");
const exportTip = ref<{
  key: string;
  text: string;
  left: number;
  top: number;
  ready: boolean;
} | null>(null);
let exportAnchor: HTMLElement | null = null;
let exportViaFocus = false;
let exportTipToken = 0;

function matchesFocusVisible(el: HTMLElement): boolean {
  try {
    return el.matches(":focus-visible");
  } catch {
    return true;
  }
}

function exportBtnOf(target: EventTarget | null): HTMLElement | null {
  return target instanceof Element
    ? target.closest<HTMLElement>("button[data-export-tip]")
    : null;
}

function findFocusedExportBtn(): HTMLElement | null {
  const groupEl = exportGroup.value?.$el as HTMLElement | undefined;
  const active = document.activeElement;
  if (!groupEl || !(active instanceof HTMLElement) || !groupEl.contains(active))
    return null;
  const btn = exportBtnOf(active);
  return btn && matchesFocusVisible(btn) ? btn : null;
}

function hideExportTip() {
  exportTipToken++;
  exportTip.value = null;
  exportAnchor = null;
  exportViaFocus = false;
}

function placeExportTip(el: HTMLElement, key: string, text: string) {
  if (!exportBubble.value || !el.isConnected) {
    hideExportTip();
    return;
  }
  const r = el.getBoundingClientRect();
  const group = el.closest<HTMLElement>(".ak-btn-group");
  const g = group?.getBoundingClientRect() ?? r;
  const w = exportBubble.value.offsetWidth;
  const h = exportBubble.value.offsetHeight;
  const vw = document.documentElement.clientWidth;
  const left = Math.round(
    Math.max(8, Math.min(r.left + r.width / 2 - w / 2, vw - w - 8)),
  );
  const top = Math.round(g.top - h - 6 >= 8 ? g.top - h - 6 : g.bottom + 6);
  exportTip.value = { key, text, left, top, ready: true };
}

async function showExportTip(el: HTMLElement, focus = false) {
  const text = el.dataset.exportTip ?? "";
  const key = el.dataset.exportKey ?? "";
  if (!text) return;
  const reuseBubble =
    Boolean(exportTip.value?.ready) &&
    exportTip.value?.text === text &&
    Boolean(exportBubble.value);
  exportAnchor = el;
  exportViaFocus = focus;
  const token = ++exportTipToken;
  if (reuseBubble) {
    placeExportTip(el, key, text);
    return;
  }
  exportTip.value = { key, text, left: 0, top: 0, ready: false };
  await nextTick();
  if (token !== exportTipToken || !exportTip.value) return;
  placeExportTip(el, key, text);
}

function repositionExportTip() {
  if (!exportAnchor) return;
  if (!exportAnchor.isConnected) {
    hideExportTip();
    return;
  }
  showExportTip(exportAnchor, exportViaFocus);
}

function onExportOver(e: PointerEvent) {
  if (e.pointerType === "touch") return;
  const el = exportBtnOf(e.target);
  if (!el || el === exportBtnOf(e.relatedTarget)) return;
  if (el === exportAnchor && exportTip.value) return;
  showExportTip(el, false);
}

function onExportOut(e: PointerEvent) {
  if (e.pointerType === "touch" || !exportAnchor) return;
  const from = exportBtnOf(e.target);
  const to = exportBtnOf(e.relatedTarget);
  if (!from || from === to) return;
  if (to) {
    showExportTip(to, false);
    return;
  }
  const focusedBtn = findFocusedExportBtn();
  if (focusedBtn) showExportTip(focusedBtn, true);
  else hideExportTip();
}

function onExportFocusIn(e: FocusEvent) {
  const el = exportBtnOf(e.target);
  if (el && matchesFocusVisible(el)) showExportTip(el, true);
}

function onExportFocusOut() {
  if (exportViaFocus) hideExportTip();
}

function onExportScroll() {
  if (exportAnchor && exportViaFocus) repositionExportTip();
  else hideExportTip();
}

useResizeObserver(exportGroup, repositionExportTip);
useEventListener(window, "resize", repositionExportTip, { passive: true });
useEventListener(window, "scroll", onExportScroll, { passive: true });
useEventListener(document, "keydown", (e: KeyboardEvent) => {
  if (e.key === "Escape") hideExportTip();
});

function padSplit(value: string, width: number) {
  return { pad: "0".repeat(Math.max(0, width - value.length)), value };
}

const frameWidth = computed(() => String(props.anim?.frames ?? 0).length);
const durationText = computed(() => (props.anim?.duration ?? 0).toFixed(2));
const frame = computed(() => Math.round(props.t * FPS));
const frameText = computed(() =>
  padSplit(String(frame.value), frameWidth.value),
);
const timeText = computed(() =>
  padSplit(props.t.toFixed(2), durationText.value.length),
);
const progress = computed(() =>
  props.anim?.duration
    ? `${((props.t / props.anim.duration) * 100).toFixed(2)}%`
    : "0%",
);
const marks = computed(() => {
  const a = props.anim;
  if (!a?.duration) return [];
  return a.events.map((e) => ({
    hit: e.name === "OnAttack",
    left: `${((e.time / a.duration) * 100).toFixed(2)}%`,
    title: `${e.name}${EVENT_LABEL[e.name] ? `（${EVENT_LABEL[e.name]}）` : ""} · 第 ${Math.round(e.time * FPS)} 帧`,
  }));
});

/* 指针由时间轴自己接（原生滑杆的滑块有半个身位的内缩，点不准帧）；隐藏的 <input type=range> 只管键盘与读屏 */
const timeline = useTemplateRef<HTMLElement>("timeline");
const seekInput = useTemplateRef<HTMLInputElement>("seekInput");
function scrub(e: PointerEvent) {
  const el = timeline.value;
  const a = props.anim;
  if (!el || !a) return;
  const r = el.getBoundingClientRect();
  const p = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
  emit("seek", Math.round(p * a.duration * FPS) / FPS);
}
function onPointerDown(e: PointerEvent) {
  if (!props.anim?.duration) return;
  timeline.value?.setPointerCapture(e.pointerId);
  scrub(e);
  seekInput.value?.focus({ preventScroll: true });
}
function onPointerMove(e: PointerEvent) {
  if (timeline.value?.hasPointerCapture(e.pointerId)) scrub(e);
}
/* 键盘聚焦到隐藏的滑杆时给整条时间轴描边（只认 :focus-visible，拖动时程序聚焦不描） */
const focused = ref(false);
function onSeekFocus(e: FocusEvent) {
  try {
    focused.value = (e.target as HTMLElement).matches(":focus-visible");
  } catch {
    focused.value = true;
  }
}
function onSeekInput(e: Event) {
  emit("seek", Number((e.target as HTMLInputElement).value) / FPS);
}
</script>

<template>
  <div class="sv__transport" :style="{ '--sv-p': progress }">
    <div class="sv__timerow">
      <div
        ref="timeline"
        :class="[
          'sv__timeline',
          { 'is-disabled': !anim?.duration, 'is-focused': focused },
        ]"
        @pointerdown="onPointerDown"
        @pointermove="onPointerMove"
      >
        <div class="sv__track"><div class="sv__fill" /></div>
        <div class="sv__marks">
          <span
            v-for="(m, i) in marks"
            :key="i"
            class="sv__mark"
            :class="{ 'sv__mark--hit': m.hit }"
            :style="{ left: m.left }"
            :data-ak-tip="m.title"
          />
        </div>
        <div class="sv__playhead" />
        <input
          ref="seekInput"
          class="sv__seek"
          type="range"
          min="0"
          :max="anim?.frames || 1"
          step="1"
          :value="frame"
          aria-label="帧"
          @input="onSeekInput"
          @focus="onSeekFocus"
          @blur="focused = false"
        />
      </div>
      <div class="sv__frame">
        <template v-if="anim">
          <b>
            <span v-if="frameText.pad" class="sv__pad" aria-hidden="true">{{
              frameText.pad
            }}</span>{{ frameText.value }}
          </b>
          / {{ anim.frames }} F ·
          <span v-if="timeText.pad" class="sv__pad" aria-hidden="true">{{
            timeText.pad
          }}</span>{{ timeText.value }} /
          <span>{{ durationText }} s</span>
        </template>
      </div>
    </div>
    <div class="sv__ctrl">
      <AkButtonGroup>
        <AkButton
          variant="contrast"
          class="ak-btn--icon"
          :label="playing ? '暂停' : '播放'"
          @click="emit('toggle')"
        >
          <SvIcon :name="playing ? 'pause' : 'play'" />
        </AkButton>
        <AkButton
          class="ak-btn--icon"
          label="上一帧"
          data-ak-tip="上一帧 (←)"
          @click="emit('step', -1)"
        >
          <SvIcon name="prev" />
        </AkButton>
        <AkButton
          class="ak-btn--icon"
          label="下一帧"
          data-ak-tip="下一帧 (→)"
          @click="emit('step', 1)"
        >
          <SvIcon name="next" />
        </AkButton>
      </AkButtonGroup>
      <AkSwitch v-model="loop" size="sm">循环</AkSwitch>
      <AkSwitch v-model="chain" size="sm" data-ak-tip="Begin → Loop → End">
        连播
      </AkSwitch>
      <label class="sv__speed">
        速度
        <AkSelect
          :model-value="speed"
          size="sm"
          :options="SPEEDS"
          @update:model-value="speed = Number($event)"
        />
      </label>
      <div class="sv__export">
        <span class="ak-overline">导出</span>
        <AkButtonGroup
          ref="exportGroup"
          size="sm"
          @pointerover="onExportOver"
          @pointerout="onExportOut"
          @focusin="onExportFocusIn"
          @focusout="onExportFocusOut"
        >
          <AkButton
            v-for="item in exportButtons"
            :key="item.kind"
            :data-export-key="item.kind"
            :data-export-tip="item.tip"
            :aria-describedby="
              exportTip?.key === item.kind ? exportTipId : undefined
            "
            @click="emit('export', item.kind)"
          >
            <SvIcon name="download" />{{ item.label }}
          </AkButton>
        </AkButtonGroup>
        <div
          v-if="exportTip"
          :id="exportTipId"
          ref="exportBubble"
          class="ak-tooltip sv__export-tip"
          role="tooltip"
          :style="{
            transform: `translate3d(${exportTip.left}px, ${exportTip.top}px, 0)`,
            visibility: exportTip.ready ? 'visible' : 'hidden',
          }"
        >
          {{ exportTip.text }}
        </div>
      </div>
    </div>
    <p v-if="transparent" class="sv__note">
      <AkIcon name="warn" />
      透明底 GIF
      可能存在以下问题：边缘锯齿，半透明的光效会变实或消失，推荐使用其他格式导出
    </p>
  </div>
</template>

<style scoped lang="scss">
.sv__transport {
  border-top: 1px solid var(--ak-border);
  background: var(--ak-bg-surface-2);

  .ak-btn > svg {
    width: 16px;
    height: 16px;
    fill: none;
    stroke: currentColor;
    stroke-width: 2;
  }
}

.sv__timerow {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: var(--ak-space-2) 14px 0;
}

.sv__timeline {
  position: relative;
  flex: 1;
  min-width: 0;
  height: 28px;
  cursor: pointer;
  touch-action: none;

  &.is-disabled {
    opacity: 0.4;
    pointer-events: none;
  }

  &.is-focused {
    outline: 2px solid var(--ak-focus);
    outline-offset: 2px;
  }
}

.sv__track {
  position: absolute;
  left: 0;
  right: 0;
  top: 50%;
  height: 6px;
  margin-top: -3px;
  background: var(--ak-bg-surface-3);
}

.sv__fill {
  position: absolute;
  left: 0;
  top: 0;
  bottom: 0;
  width: var(--sv-p, 0%);
  background: var(--ak-accent);
}

.sv__playhead {
  position: absolute;
  left: var(--sv-p, 0%);
  top: 3px;
  bottom: 3px;
  width: 2px;
  margin-left: -1px;
  background: var(--ak-fg);
  pointer-events: none;
}

// 事件帧：OnAttack 是黄菱形（与动作列表里判定次数前的记号同一个），其余细竖线
// 用外层扩大悬停命中区并挂提示，只旋转里面的菱形
.sv__mark {
  position: absolute;
  top: 50%;
  width: 12px;
  height: 16px;
  margin: -8px 0 0 -6px;
  display: grid;
  place-items: center;

  &::before {
    content: "";
    width: 2px;
    height: 12px;
    background: var(--ak-fg-muted);
  }

  &.sv__mark--hit::before {
    width: 9px;
    height: 9px;
    background: var(--ak-accent-2);
    transform: rotate(45deg);
    box-shadow: 0 0 0 1.5px var(--ak-bg-surface-2);
  }
}

// 只管键盘与读屏；指针由时间轴自己接
.sv__seek {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  margin: 0;
  opacity: 0;
  pointer-events: none;
}

.sv__frame {
  flex: none;
  text-align: right;
  font: 500 var(--ak-fs-xs) / 1 var(--ak-font-label);
  color: var(--ak-fg-muted);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;

  .sv__pad {
    color: var(--ak-fg-subtle);
    opacity: 0.45;
  }

  b {
    font-size: var(--ak-fs-body);
    color: var(--ak-fg);

    .sv__pad {
      opacity: 0.42;
    }
  }
}

.sv__ctrl {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--ak-space-2) var(--ak-space-4);
  padding: var(--ak-space-2) 14px 10px;

  > .ak-btn-group {
    flex: none;
  }

  .ak-select {
    width: auto;
  }
}

.sv__speed {
  display: inline-flex;
  align-items: center;
  gap: var(--ak-space-2);
  font-size: var(--ak-fs-xs);
  color: var(--ak-fg-muted);
  white-space: nowrap;
}

.sv__export {
  margin-left: auto;
  display: flex;
  align-items: center;
  gap: var(--ak-space-2);
  min-width: 0;
  max-width: 100%;

  > .ak-btn-group {
    box-sizing: border-box;
    flex-wrap: wrap;
    max-width: 100%;
    // 允许窄屏折行时合并相邻横纵边框，避免第二行首个按钮因 :not(:first-child) 的 -1px 左移
    padding: 1px 0 0 1px;

    > .ak-btn {
      margin: -1px 0 0 -1px;

      &:hover {
        z-index: 1;
      }

      &:focus-visible {
        z-index: 2;
      }
    }
  }
}

.sv__export-tip.ak-tooltip {
  position: fixed;
  left: 0;
  top: 0;
  box-sizing: border-box;
  width: max-content;
  max-width: calc(100% - 16px);
  padding: 5px var(--ak-space-2);
  line-height: 1.4;
  white-space: normal;
  box-shadow: none;
  pointer-events: none;
}

// 背景选了透明时的 GIF 提示：贴在导出按钮下面，警示色；标签限定 p.sv__note 压过 Minerva 段落字号 (0,2,1)
p.sv__note {
  display: flex;
  justify-content: flex-end;
  align-items: center;
  gap: 6px;
  margin: -2px 0 0;
  padding: 0 14px 10px;
  font-size: var(--ak-fs-xs);
  color: var(--ak-warning);

  .ak-icon {
    flex: none;
    width: 14px;
    height: 14px;
  }
}

@media (max-width: 767px) {
  .sv__export > .ak-overline {
    display: none;
  }

  .sv__export .ak-btn {
    padding-inline: var(--ak-space-2);
  }

  .sv__timerow {
    flex-wrap: wrap;
    gap: 2px 14px;
  }

  .sv__timeline {
    flex-basis: 100%;
  }

  .sv__frame {
    margin-left: auto;
  }

  .sv__note {
    justify-content: flex-start;
  }
}
</style>
