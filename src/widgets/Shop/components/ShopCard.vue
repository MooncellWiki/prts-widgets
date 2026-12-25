<script setup lang="ts">
import LadderPillar from "./LadderPillar.vue";

// Widget:ShopList 商品卡片的 Vue 版本：上半是图标，下半是库存 / 价格信息条
withDefaults(
  defineProps<{
    background?: string;
    /** 省略时不显示库存；-1 显示为 ∞ */
    stock?: number;
    price?: number | string;
    /** 阶梯商品：信息条换成蓝色的「阶梯商品」标记 */
    progress?: boolean;
    priceColor?: string;
  }>(),
  {
    background: "transparent",
    priceColor: "var(--ak-yellow-500)",
  },
);
</script>

<template>
  <div class="shopitem">
    <div class="shopitem-icon" :style="{ background }">
      <slot />
    </div>
    <div class="shopitem-info" :class="{ progress }">
      <div v-if="progress" class="shopitem-info-progress">
        <LadderPillar />&nbsp;阶梯商品
      </div>
      <template v-else-if="stock !== undefined">
        <div :class="['shopitem-info-stock', { 'is-unlimited': stock < 0 }]">
          <span class="mdi mdi-package-variant-closed" />&nbsp;{{
            stock < 0 ? "∞" : stock
          }}
        </div>
        <div v-if="price !== undefined" class="shopitem-info-divider" />
      </template>
      <div v-if="price !== undefined" class="shopitem-info-price">
        <span class="mdi mdi-tag" />&nbsp;<span
          class="shopitem-price-number"
          :style="{ color: priceColor }"
          >{{ price }}</span
        >
      </div>
    </div>
  </div>
</template>

<style lang="scss" scoped>
.shopitem {
  display: flex;
  flex-direction: column;
  align-items: center;
  width: 100%;
  min-width: 0;
  box-sizing: border-box;
  border: 1px solid var(--ak-border);
  overflow: hidden;
}

.shopitem-icon {
  width: 100%;
  padding: var(--ak-space-1) 0;
  text-align: center;
  line-height: 0;
}

.shopitem-info {
  display: flex;
  flex-wrap: wrap;
  align-items: stretch;
  justify-content: space-evenly;
  column-gap: var(--ak-space-1);
  width: 100%;
  background: var(--ak-gray-500);
  color: var(--ak-gray-0);
  font-size: var(--ak-fs-sm);
  font-variant-numeric: tabular-nums;
}

.shopitem-info.progress {
  background: var(--ak-blue-500);
}

.shopitem-info-stock,
.shopitem-info-price,
.shopitem-info-progress {
  margin: 2px 0;
  white-space: nowrap;
}

.shopitem-info-stock.is-unlimited {
  color: var(--ak-gray-200);
}

.shopitem-info-progress {
  display: inline-flex;
  align-items: flex-end;
}

.shopitem-info-divider {
  width: 1px;
  background: rgb(255 255 255 / 33%);
}
</style>
