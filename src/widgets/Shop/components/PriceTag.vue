<script setup lang="ts">
import { computed } from "vue";

import { wikiImage } from "../utils";

// 对应 模板:价格，颜色与图标宽度取自 模板:价格/样式
const CURRENCY_STYLE: Record<string, { color: string; width: number }> = {
  源石: { color: "#DFB500", width: 23 },
  高级凭证: { color: "#FDE516", width: 18 },
};

const props = defineProps<{
  currency: string;
  value: number | string;
  /** 折扣前的原价，显示为删除线 */
  origin?: number | string;
}>();

const style = computed(
  () => CURRENCY_STYLE[props.currency] ?? { color: "#FFFFFF", width: 20 },
);
</script>

<template>
  <span class="price-tag" :style="{ borderLeftColor: style.color }">
    <span class="price-tag-icon">
      <img
        :src="wikiImage(`图标_${currency}.png`)"
        :width="style.width"
        :alt="currency"
        loading="lazy"
      />
    </span>
    <span class="price-tag-value">
      <del v-if="origin !== undefined" class="price-tag-origin">{{
        origin
      }}</del>{{ value }}
    </span>
  </span>
</template>

<style scoped>
.price-tag {
  position: relative;
  display: inline-block;
  padding-right: var(--ak-space-2);
  border-left: var(--ak-bar-w) solid;
  background: var(--ak-gray-600);
  font-size: var(--ak-fs-sm);
  line-height: 1.7;
}

.price-tag-icon {
  position: absolute;
  top: 0;
  left: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 100%;
  line-height: 1;
}

.price-tag-value {
  display: inline-block;
  padding-left: 28px;
  color: var(--ak-gray-0);
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}

.price-tag-origin {
  margin-right: var(--ak-space-1);
  color: var(--ak-gray-300);
  font-weight: normal;
}
</style>
