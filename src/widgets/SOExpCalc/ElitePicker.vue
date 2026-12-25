<script setup lang="ts">
import { AkPhaseTabs } from "@mooncellwiki/prts-design-vue";

import { getImagePath } from "@/utils/utils";

import { eliteImages } from "./consts";

/** 精英化等级：计算器和经验全表各放一份，选的是同一个值 */
const elite = defineModel<number>({ required: true });
const icons = eliteImages.map((name) => getImagePath(name));
</script>

<template>
  <AkPhaseTabs
    v-model="elite"
    class="soec-elite"
    :icons="icons"
    label="精英化等级"
  />
</template>

<style scoped lang="scss">
// 设计系统的阶段选择器是给属性表配的小号，这里是计算器的第一步，加高到和旁边的按钮一样
.soec-elite {
  :deep(button) {
    justify-content: center;
    min-width: 64px;
    min-height: 28px;
    padding-block: 0;
  }

  @media (max-width: 639px) {
    display: flex;

    :deep(button) {
      flex: 1;
      min-height: 36px;
    }
  }
}
</style>
