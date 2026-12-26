<script setup lang="ts">
import { computed, onScopeDispose, ref, useTemplateRef } from "vue";

import {
  onClickOutside,
  onKeyStroke,
  usePreferredReducedMotion,
  useScroll,
} from "@vueuse/core";

import { ui, type Snapshot } from "./source";

const props = defineProps<{
  categories: Snapshot["categories"];
  locked?: boolean;
}>();
const value = defineModel<number>({ required: true });
const open = ref(false);
const picker = useTemplateRef("picker");
const trigger = useTemplateRef("trigger");
const list = useTemplateRef("list");
// 列表没有滚到底时底部渐隐。
const { arrivedState } = useScroll(list);
const motion = usePreferredReducedMotion();
const options = computed(() =>
  [...props.categories].reverse().concat({ id: 0, name: "全部", sortOrder: 0 }),
);
const name = (id: number) =>
  options.value.find((c) => c.id === id)?.name ?? "全部";
const icon = (id: number) => ui(id ? "category-btn" : "category-all");
const active = computed(() =>
  Math.max(
    0,
    options.value.findIndex((c) => c.id === value.value),
  ),
);

// 切换后先逐字删去旧名称，再逐字写出新名称。图标在删字时交叉淡化。
const shown = ref(value.value);
const phase = ref<"idle" | "out" | "in">("idle");
const typed = ref(0);
let timer = 0;
const label = computed(() =>
  phase.value === "idle"
    ? name(shown.value)
    : [...name(shown.value)].slice(0, typed.value).join(""),
);
function type() {
  clearInterval(timer);
  if (motion.value === "reduce") {
    shown.value = value.value;
    phase.value = "idle";
    return;
  }
  phase.value = "out";
  typed.value = [...name(shown.value)].length;
  timer = window.setInterval(() => {
    if (phase.value === "out") {
      typed.value--;
      if (typed.value > 0) return;
      shown.value = value.value;
      phase.value = "in";
      return;
    }
    typed.value++;
    if (typed.value < [...name(shown.value)].length) return;
    phase.value = "idle";
    clearInterval(timer);
  }, 32);
}
onScopeDispose(() => clearInterval(timer));

function toggle() {
  open.value = !open.value;
  const el = list.value;
  if (open.value && el)
    el.scrollTop =
      (el.scrollHeight / options.value.length) * (active.value + 0.5) -
      el.clientHeight / 2;
}
function select(id: number) {
  close();
  if (id === value.value) return;
  value.value = id;
  type();
}
function close() {
  open.value = false;
  trigger.value?.focus({ preventScroll: true });
}
onClickOutside(picker, () => {
  open.value = false;
});
onKeyStroke("Escape", (e) => {
  if (open.value) {
    e.preventDefault();
    close();
  }
});

// 名称较长时缩小字号，按中文宽度估算。
function fit(text: string) {
  const width = [...text].reduce(
    (sum, c) => sum + (/[ -ÿ]/.test(c) ? 0.55 : 1),
    0,
  );
  return width <= 6 ? 1.25 : width <= 8 ? 1.125 : width <= 10 ? 1 : 0.875;
}
</script>

<template>
  <div ref="picker" class="picker">
    <div
      class="options"
      :class="{ open }"
      role="group"
      aria-label="动态分类"
      :inert="!open"
    >
      <div
        ref="list"
        class="scroll"
        :class="{ more: !arrivedState.bottom || arrivedState.top }"
      >
        <div class="list">
          <i
            class="active"
            :style="{ transform: `translateY(${6 * active + 0.75}em)` }"
          />
          <button
            v-for="item in options"
            :key="item.id"
            type="button"
            :aria-pressed="item.id === value"
            :disabled="locked"
            @click="select(item.id)"
          >
            <img :src="icon(item.id)" alt="" />
            <span :style="{ fontSize: `${fit(item.name)}em` }">{{
              item.name
            }}</span>
          </button>
        </div>
      </div>
    </div>
    <button
      ref="trigger"
      class="trigger"
      :class="[phase, { open }]"
      type="button"
      :aria-expanded="open"
      :aria-label="`动态分类，当前${name(value)}`"
      @click="toggle"
    >
      <img class="now" :src="icon(shown)" alt="" />
      <img class="next" :src="icon(value)" alt="" />
      <span>{{ label }}</span>
    </button>
  </div>
</template>

<style scoped>
.picker {
  position: absolute;
  inset: 0;
  z-index: 3;
  pointer-events: none;
}
button {
  font: inherit;
  padding: 0;
  margin: 0;
  border: none;
  background: none;
  cursor: pointer;
  color: #161616;
  pointer-events: auto;
}
.trigger {
  position: absolute;
  bottom: 7.5em;
  left: 5em;
  width: 16.875em;
  height: 8.4375em;
}
.trigger img {
  position: absolute;
  bottom: 0;
  left: 0;
  width: 8.4375em;
  height: auto;
  max-width: none;
  filter: drop-shadow(0 0.3125em 0.4375em rgb(0 0 0 / 0.24));
  transition:
    transform 0.2s,
    opacity 0.12s;
}
.trigger.open img {
  transform: rotate(-8deg);
}
.trigger:active img {
  transform: scale(0.92);
}
.trigger.open:active img {
  transform: rotate(-8deg) scale(0.92);
}
.trigger.in img {
  transition: transform 0.2s;
}
.next,
.out .now {
  opacity: 0;
}
.out .next {
  opacity: 1;
}
.trigger span {
  position: absolute;
  top: 0;
  left: calc(5.75 * var(--u));
  box-sizing: border-box;
  min-width: calc(2.625 * var(--u));
  height: calc(2.625 * var(--u));
  padding: calc(0.4375 * var(--u)) calc(1.125 * var(--u));
  background: white;
  white-space: nowrap;
  box-shadow: 0 calc(0.25 * var(--u)) calc(0.875 * var(--u))
    rgb(20 56 51 / 0.14);
  border-radius: calc(2 * var(--u));
  font: 1.3125em / calc(1.75 * var(--u)) var(--bold);
}
.options {
  position: absolute;
  bottom: 16.875em;
  left: 1.875em;
  box-sizing: border-box;
  width: 17.5em;
  max-height: calc(100% - 26.25em);
  padding: 2.5em 0.75em;
  display: flex;
  border-radius: 2.5em;
  background: rgb(255 255 255 / 0.3);
  backdrop-filter: blur(0.25em);
  box-shadow: 0 0.375em 1.25em rgb(75 75 75 / 0.2);
  opacity: 0;
  visibility: hidden;
  transform: translateY(0.875em);
  transition:
    opacity 0.22s,
    transform 0.22s,
    visibility 0s linear 0.22s;
}
.options.open {
  pointer-events: auto;
  opacity: 1;
  visibility: visible;
  transform: none;
  transition-delay: 0s;
}
.scroll {
  width: 100%;
  max-height: 36.25em;
  overflow-y: auto;
  overscroll-behavior: contain;
  scrollbar-width: none;
}
.more {
  mask-image: linear-gradient(#fff 90%, transparent 100%);
}
.scroll::-webkit-scrollbar {
  display: none;
}
.list {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 0.5em;
  width: max-content;
  max-width: 100%;
  margin: 0 auto;
}
.active {
  position: absolute;
  top: 0;
  left: 0.75em;
  width: 0.375em;
  height: 4em;
  border-radius: 0.1875em;
  background: #1dc0bb;
  transition: transform 0.36s cubic-bezier(0.22, 1, 0.36, 1);
}
.list button {
  display: flex;
  align-items: center;
  flex: none;
  height: 5.5em;
  padding: 0.75em 1.25em 0.75em 1.75em;
}
.list img {
  flex: none;
  width: 4.5em;
  height: auto;
  margin-right: 0.75em;
}
.list span {
  font-family: var(--bold);
  white-space: nowrap;
}
.ricc-compact .trigger {
  left: 1em;
  bottom: 1em;
  width: 12em;
  height: 5em;
}
.ricc-compact .trigger img {
  width: 5em;
}
.ricc-compact .trigger span {
  left: 3em;
}
.ricc-compact .options {
  bottom: 7em;
  left: 1em;
  max-height: calc(100% - 14em);
}
@media (prefers-reduced-motion: reduce) {
  .options,
  .trigger img,
  .active {
    transition-duration: 0.01ms;
    transition-delay: 0s;
  }
}
</style>
