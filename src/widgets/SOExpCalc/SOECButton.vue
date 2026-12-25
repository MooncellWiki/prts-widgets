<script setup lang="ts">
import { AkButton } from "@mooncellwiki/prts-design-vue";

/** 「特勤经验计算」那一条按钮：点开计算器；读取中 / 失败时 index.vue 也用它占位 */
</script>

<template>
  <AkButton class="soec-button" variant="contrast" block>
    <slot>特勤经验计算</slot>
  </AkButton>
</template>

<style scoped lang="scss">
// 与干员页的属性、经验表格同宽
.soec-button {
  box-sizing: border-box;
  max-width: 800px;

  // 特勤的黄色菱形
  &::before {
    content: "";
    width: 7px;
    height: 7px;
    border: 2px solid var(--ak-yellow-500);
    transform: rotate(45deg);
  }
}
</style>
