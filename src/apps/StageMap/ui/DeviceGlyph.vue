<script setup lang="ts">
import { ref, useId, useTemplateRef, watch } from "vue";

import type { DeviceKind } from "../model/devices";

const props = defineProps<{
  kind?: DeviceKind;
  icon?: string;
  planned?: boolean;
  label?: string;
}>();
const clip = `sm-device-${useId()}`;
const img = useTemplateRef<SVGImageElement>("img");
const loaded = ref("");
watch(
  () => props.icon,
  () => {
    loaded.value = "";
  },
);
function onLoad(event: Event) {
  if (event.currentTarget === img.value && props.icon)
    loaded.value = props.icon;
}
function onError(event: Event) {
  if (event.currentTarget === img.value) loaded.value = "";
}
</script>

<template>
  <svg
    :class="['sm-device', `sm-device--${kind ?? 'other'}`]"
    viewBox="0 0 24 24"
    preserveAspectRatio="none"
    aria-hidden="true"
  >
    <defs v-if="icon">
      <clipPath :id="clip"><circle cx="12" cy="12" r="11" /></clipPath>
    </defs>
    <circle cx="12" cy="12" r="11.5" fill="#171b21" fill-opacity="0.94" />
    <g v-if="!icon || loaded !== icon" fill="currentColor">
      <text
        v-if="!kind"
        x="12"
        y="12"
        text-anchor="middle"
        dominant-baseline="central"
        font-size="12"
        font-weight="700"
      >
        {{ label?.slice(0, 1) }}
      </text>
      <path
        v-else-if="kind === 'obstacle'"
        fill-rule="evenodd"
        d="M4 6h16v10H4zm2 2v4l4-4zm9 0-6 6h4l5-5V8zM6 16h3v3H6zm9 0h3v3h-3z"
      />
      <template v-else-if="kind === 'mimic'">
        <path
          d="M4 10V6l5 2v2zm16 0V6l-5 2v2zM4 11h16v2l-2 4-2-4-2 3-2-3-2 3-2-3-2 4-2-4zM5 17l3 1h8l3-1v3H5z"
        />
      </template>
      <template v-else>
        <path
          fill-rule="evenodd"
          d="M4 12V9l2-2h12l2 2v3h-6v-1h-4v1zm0 1h6v3h4v-3h6v6H4zm7-1h2v3h-2z"
        />
        <path
          v-if="kind === 'thorn'"
          d="m4 8-1-5 5 4zm5-2 3-4 3 4zm7 1 5-4-1 5z"
        />
      </template>
    </g>
    <image
      v-if="icon"
      ref="img"
      :key="icon"
      :href="icon"
      x="1"
      y="1"
      width="22"
      height="22"
      :clip-path="`url(#${clip})`"
      :opacity="loaded === icon ? 1 : 0"
      @load="onLoad"
      @error="onError"
    />
    <circle
      class="sm-device__rim"
      cx="12"
      cy="12"
      r="11.25"
      fill="none"
      stroke="currentColor"
      stroke-width="1.2"
      :stroke-dasharray="planned ? '3 2' : undefined"
    />
  </svg>
</template>

<style scoped>
.sm-device--other {
  color: #f0f2f5;
}
.sm-device--chest {
  color: #ffda65;
}
.sm-device--thorn {
  color: #ff9351;
}
.sm-device--mimic {
  color: #ff677c;
}
.sm-device--obstacle {
  color: #78d6f7;
}
</style>
