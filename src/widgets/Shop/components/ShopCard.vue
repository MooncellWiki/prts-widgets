<script setup lang="ts">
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
    width?: string;
  }>(),
  {
    background: "transparent",
    priceColor: "#f0f002",
  },
);
</script>

<template>
  <div class="shopitem">
    <div class="shopitem-icon" :style="{ background }">
      <slot />
    </div>
    <div v-if="progress" class="shopitem-info progress">
      <div>
        <div class="ladder-warpper">
          <div class="ladder-pillar" style="opacity: 1; height: 20px"></div>
          <div class="ladder-pillar" style="opacity: 0.7; height: 16px"></div>
          <div class="ladder-pillar" style="opacity: 0.5; height: 12px"></div>
        </div>
        &nbsp;阶梯商品
      </div>
    </div>
    <div v-else class="shopitem-info">
      <div
        v-if="stock !== undefined"
        :class="['shopitem-info-stock', { 'opacity-40': stock < 0 }]"
      >
        <span class="mdi mdi-package-variant-closed"></span>&nbsp;{{
          stock < 0 ? "∞" : stock
        }}
      </div>
      <div v-if="stock !== undefined" class="shopitem-info-divider"></div>
      <div class="shopitem-info-price">
        <span class="mdi mdi-tag"></span>&nbsp;<span
          class="shopitem-price-number"
          :style="`color:${priceColor}`"
          >{{ price }}</span
        >
      </div>
    </div>
  </div>
</template>

<style lang="scss" scoped>
.shopitem {
  border-radius: 3px;
  box-shadow: #0001 0px 3px 4px;
  display: flex;
  flex-direction: column;
  align-items: center;
  border: 1px solid;
  border-color: lightgrey;
}

.shopitem-icon {
  width: 100%;
  text-align: center;
  padding: 0.3em 0;
}
.shopitem-info {
  display: flex;
  background: #616161;
  color: white;
  width: 100%;
  justify-content: space-evenly;

  .shopitem-info-stock {
    margin: 0.1em 0;
  }

  .shopitem-info-divider {
    background: #fff5;
    width: 0.1em;
  }

  .shopitem-info-price {
    margin: 0.1em 0;
  }
}

.shopitem-info.progress {
  margin: 0.1em 0;
  align-items: flex-end;
  background: #0098dc;
}
.ladder-pillar {
  vertical-align: bottom;
  background: var(--pillar-color);
  padding: 0px 1px;
  display: inline-block;
  width: 4px;
}
.ladder-warpper {
  display: inline-block;
  --pillar-color: #fff;
}

html.skin-theme-clientpref-night {
  .shopitem {
    border-color: #54595d;
  }
}

@media (prefers-color-scheme: dark) {
  html.skin-theme-clientpref-os {
    .shopitem {
      border-color: #54595d;
    }
  }
}
</style>
