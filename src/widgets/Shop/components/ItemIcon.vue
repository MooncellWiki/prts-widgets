<script setup lang="ts">
import { computed, ref, watch } from "vue";

import { wikiImage, wikiLink } from "../utils";

// 对应 模板:道具图标
const props = withDefaults(
  defineProps<{
    name: string;
    size?: number;
    /** 右下角数量角标 */
    count?: number | string;
    link?: boolean;
  }>(),
  { size: 50, link: true },
);

const failed = ref(false);
watch(
  () => props.name,
  () => (failed.value = false),
);
const src = computed(() =>
  wikiImage(failed.value ? "无图片占位符.png" : `道具_带框_${props.name}.png`),
);
</script>

<template>
  <span
    class="item-icon"
    :style="{ width: `${size}px`, height: `${size}px`, '--_s': `${size}px` }"
  >
    <component
      :is="link ? 'a' : 'span'"
      :href="link ? wikiLink(name) : undefined"
    >
      <img
        :src="src"
        :alt="name"
        :title="name"
        :width="size"
        :height="size"
        loading="lazy"
        @error="failed = true"
      />
    </component>
    <!-- 角标用设计系统道具框的那一枚（.ak-item__count），大小按 --_s 算 -->
    <span v-if="count !== undefined || $slots.default" class="ak-item__count">
      <slot>{{ count }}</slot>
    </span>
  </span>
</template>

<style scoped>
.item-icon {
  position: relative;
  display: inline-block;
  line-height: 0;
  vertical-align: middle;
}
</style>
