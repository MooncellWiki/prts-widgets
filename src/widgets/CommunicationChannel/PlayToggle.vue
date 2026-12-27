<script setup lang="ts">
import { useId } from "vue";

defineProps<{ playing?: boolean }>();
const clip = useId();
const triangle =
  "M28.5 27.5Q28.5 21 34.2 24.2L63.5 40.3Q69 44 63.5 47.7L34.2 63.8Q28.5 67 28.5 60.5Z";
</script>

<template>
  <svg class="toggle" viewBox="0 0 89 88" aria-hidden="true">
    <clipPath :id="clip">
      <rect x="28.5" y="28" width="32" height="32" rx="6" />
    </clipPath>
    <path :d="triangle" :clip-path="`url(#${clip})`" />
    <path class="shape" :class="{ on: !playing }" :d="triangle" />
    <rect
      class="shape"
      :class="{ on: playing }"
      x="28.5"
      y="28"
      width="32"
      height="32"
      rx="6"
    />
  </svg>
</template>

<style scoped>
.toggle {
  display: block;
  width: 100%;
  height: 100%;
  background: #c5c5c5;
  border-radius: 50%;
}
.shape {
  opacity: 0;
  transition: opacity 0.3s;
}
.on {
  opacity: 1;
}
@media (prefers-reduced-motion: reduce) {
  .shape {
    transition: none;
  }
}
</style>
