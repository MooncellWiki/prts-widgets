<script setup lang="ts">
import { AkRadioButton, AkRadioGroup } from "@mooncellwiki/prts-design-vue";

import { getImagePath } from "@/utils/utils";

import { eliteStr } from "./consts";

/** 精英化等级：计算器和经验全表各放一份，选的是同一个值 */
const elite = defineModel<number>({ required: true });
</script>

<template>
  <AkRadioGroup v-model="elite" class="soec-elite" label="精英化等级">
    <AkRadioButton
      v-for="(item, index) in eliteStr"
      :key="index"
      :value="index"
    >
      <img :src="getImagePath(item.imageName)" alt="" loading="lazy" />
      {{ item.label }}
    </AkRadioButton>
  </AkRadioGroup>
</template>

<style scoped lang="scss">
.soec-elite {
  max-width: 100%;

  img {
    width: 24px;
    height: 24px;
    object-fit: contain;
    // 白色线稿：亮色下反相；选中项是主色实底，跟着按钮文字的颜色走
    filter: var(--ak-glyph-filter);
  }

  :deep(.is-active) img {
    filter: var(--ak-glyph-filter-inverse);
  }

  @media (max-width: 639px) {
    display: flex;

    :deep(.ak-btn) {
      flex: 1;
      padding: 0 var(--ak-space-2);
    }
  }
}
</style>
