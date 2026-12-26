<script setup lang="ts">
import { computed, ref, useTemplateRef } from "vue";

import { onClickOutside, onKeyStroke } from "@vueuse/core";

import { ui, type Snapshot } from "./source";

const props = defineProps<{ categories: Snapshot["categories"] }>();
const value = defineModel<number>({ required: true });
const open = ref(false);
const picker = useTemplateRef("picker");
const trigger = useTemplateRef("trigger");
const options = computed(() =>
  [...props.categories].reverse().concat({ id: 0, name: "全部", sortOrder: 0 }),
);
const current = computed(
  () => options.value.find((c) => c.id === value.value)?.name ?? "全部",
);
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
</script>

<template>
  <div ref="picker" class="picker">
    <button
      ref="trigger"
      class="trigger"
      type="button"
      :aria-expanded="open"
      :aria-label="`动态分类，当前${current}`"
      @click="open = !open"
    >
      <img :src="ui(value ? 'category-btn' : 'category-all')" alt="" />
      <span>{{ current }}</span>
    </button>
    <div v-if="open" class="options" role="group" aria-label="动态分类">
      <div class="list">
        <button
          v-for="item in options"
          :key="item.id"
          type="button"
          :aria-pressed="item.id === value"
          @click="
            value = item.id;
            close();
          "
        >
          <img
            :src="ui(item.id ? 'category-btn' : 'category-all')"
            alt=""
          /><span>{{ item.name }}</span>
        </button>
      </div>
    </div>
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
  filter: drop-shadow(0 0.3125em 0.4375em #0004);
  transition: transform 0.2s;
}
.trigger[aria-expanded="true"] img {
  transform: rotate(-8deg);
}
.trigger span {
  position: absolute;
  top: 0;
  left: calc(5.75 * var(--u));
  padding: 0 calc(1.125 * var(--u));
  height: 2em;
  display: flex;
  align-items: center;
  background: white;
  white-space: nowrap;
  box-shadow: 0 2px 10px #14383323;
  border-radius: 2em;
  font: 1.3125em var(--bold);
}
.options {
  pointer-events: auto;
  position: absolute;
  bottom: 16.875em;
  left: 1.875em;
  width: 17.5em;
  max-height: calc(100% - 26.25em);
  padding: 2.5em 0.75em;
  border-radius: 2.5em;
  background: #ffffff4d;
  backdrop-filter: blur(0.25em);
  box-shadow: 0 0.375em 1.25em #4b4b4b33;
  overflow-y: auto;
  scrollbar-width: thin;
}
.list {
  display: grid;
  gap: 0.5em;
  width: max-content;
  max-width: 100%;
  margin: auto;
}
.list button {
  display: flex;
  align-items: center;
  height: 5.5em;
  padding: 0.75em 1.25em 0.75em 1.75em;
  gap: 0.75em;
  position: relative;
  border-radius: 3em;
}
.list button:hover {
  background: #ffffff55;
}
.list button[aria-pressed="true"]::before {
  position: absolute;
  content: "";
  height: 4em;
  width: 0.375em;
  left: 0.75em;
  border-radius: 0.2em;
  background: #1dc0bb;
}
.list img {
  width: 4.5em;
}
.list span {
  font: 1.25em var(--bold);
  text-overflow: ellipsis;
  overflow: hidden;
  white-space: nowrap;
}
:global(.ricc-compact) .trigger {
  left: 1em;
  bottom: 1em;
  width: 12em;
  height: 5em;
}
:global(.ricc-compact) .trigger img {
  width: 5em;
}
:global(.ricc-compact) .trigger span {
  left: 3em;
}
:global(.ricc-compact) .options {
  bottom: 7em;
  left: 1em;
  max-height: calc(100% - 14em);
  background: #fffffff2;
}
</style>
