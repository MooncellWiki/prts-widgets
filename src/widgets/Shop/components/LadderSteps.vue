<script setup lang="ts">
import { wikiItemName } from "../utils";

import ContractIcon from "./ContractIcon.vue";
import ItemIcon from "./ItemIcon.vue";
import ShopCard from "./ShopCard.vue";

import type { CharInfo, ProgressStep } from "../types";

// 阶梯商品逐档展示，档位角标 [n] 同原页面的「兑换阶梯表」
withDefaults(
  defineProps<{
    steps: ProgressStep[];
    chars: Map<string, CharInfo>;
    size?: number;
  }>(),
  { size: 40 },
);
</script>

<template>
  <div class="ladder-steps">
    <ShopCard v-for="step in steps" :key="step.order" :price="step.price">
      <span class="ladder-steps-icon">
        <sup class="ladder-steps-order">[{{ step.order }}]</sup>
        <ContractIcon
          v-if="step.item.type === 'CHAR'"
          :name="chars.get(step.item.id)?.name ?? step.displayName"
          :rarity="chars.get(step.item.id)?.rarity ?? 4"
          :size="size"
        />
        <ItemIcon
          v-else
          :name="wikiItemName(step.item, step.displayName)"
          :count="step.item.count > 1 ? step.item.count : undefined"
          :size="size"
        />
      </span>
    </ShopCard>
  </div>
</template>

<style scoped>
/* 行内的「兑换阶梯表」和弹出层里宽度差很多：按自己的宽度排，一般四列，窄到放不下时三列 */
.ladder-steps {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(max(80px, 22%), 1fr));
  align-items: stretch;
  gap: var(--ak-space-1);
}

.ladder-steps-icon {
  display: inline-flex;
  align-items: flex-start;
  padding: 0 var(--ak-space-1);
  line-height: 1;
}

.ladder-steps-order {
  margin-right: 2px;
  font-size: var(--ak-fs-xs);
  line-height: 1;
}
</style>
