<script setup lang="ts">
import { ref, watch } from "vue";

import { AkSpinner } from "@mooncellwiki/prts-design-vue";

const props = defineProps<{
  src: string;
  alt?: string;
}>();

const isLoading = ref(true);

const handleLoad = () => {
  isLoading.value = false;
};

watch(
  () => props.src,
  () => {
    isLoading.value = true;
  },
  { immediate: true },
);
</script>

<template>
  <div>
    <AkSpinner :show="isLoading" variant="bars">
      <img
        class="portrait"
        :src="props.src"
        :alt="props.alt"
        @load="handleLoad"
      />
    </AkSpinner>
  </div>
</template>

<style scoped>
/* 半身像原图 180 × 360：先占好位置，图片到了不跳 */
.portrait {
  display: block;
  width: 100%;
  aspect-ratio: 1 / 2;
  object-fit: cover;
}
</style>
