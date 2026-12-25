<script setup lang="ts">
import { computed, useTemplateRef } from "vue";

import {
  AkMessage,
  AkScope,
  AkSpinner,
  AkTag,
} from "@mooncellwiki/prts-design-vue";
import { useQuery } from "@pinia/colada";

import { useHostTheme } from "@/utils/useHostTheme";
import { useWidgetLayout } from "@/utils/useWidgetLayout";

import PriceTag from "./components/PriceTag.vue";
import SkinPortrait from "./components/SkinPortrait.vue";
import { skinGalleryQuery, skinShopQuery } from "./data";
import { formatCstTime } from "./utils";

const theme = useHostTheme();
const { narrow } = useWidgetLayout(useTemplateRef<HTMLElement>("root"));

const nowSeconds = Date.now() / 1000;
const { data: shop, error } = useQuery(skinShopQuery);
// 时装回廊只用来配半身像，拿不到时退化成占位图，不影响商店本身；等它有了结果再一起出，半身像不用先占位再换
const { data: gallery, status: galleryStatus } = useQuery(skinGalleryQuery);

const goods = computed(() =>
  galleryStatus.value === "pending" ? undefined : shop.value?.goods,
);
</script>

<template>
  <AkScope class="skin-shop ak-not-prose" :theme="theme">
    <div ref="root" :class="{ 'skin-shop--narrow': narrow }">
      <AkMessage v-if="error" class="skin-shop-error" variant="danger">
        时装商店数据加载失败：{{ error.message }}
      </AkMessage>
      <AkSpinner v-else-if="!goods" description="正在加载时装商店…" />
      <div v-else-if="goods.length === 0" class="skin-shop-status">
        时装商店当前没有在售时装
      </div>
      <div v-else class="skin-shop-list">
        <div v-for="good in goods" :key="good.goodId" class="skin-shop-item">
          <SkinPortrait
            :skin-name="good.skinName.trim()"
            :entry="gallery?.get(good.skinName.trim())"
          />
          <PriceTag
            currency="源石"
            :value="good.price"
            :origin="
              good.originPrice > good.price ? good.originPrice : undefined
            "
          />
          <div class="skin-shop-time">
            <AkTag
              v-if="good.startDateTime > nowSeconds"
              variant="accent"
              size="sm"
            >
              即将上架
            </AkTag>
            <div>
              <span>开始</span>
              <span>{{ formatCstTime(good.startDateTime) }}</span>
            </div>
            <div>
              <span>结束</span>
              <span>{{ formatCstTime(good.endDateTime) || "—" }}</span>
            </div>
          </div>
        </div>
      </div>
      <div v-if="goods && shop?.updatedAt" class="skin-shop-updated">
        商店数据更新于 {{ formatCstTime(shop.updatedAt.getTime() / 1000) }}
      </div>
    </div>
  </AkScope>
</template>

<style scoped lang="scss">
// 别的皮肤上根节点带 data-theme（见 useHostTheme），设计系统会连画布底色一起铺；这里嵌在宿主正文里，不要那块底
.skin-shop.ak-scope[data-theme] {
  background-color: transparent;
}

.skin-shop-error {
  margin: 0;
}

.skin-shop-list {
  display: grid;
  // 124px 刚好放得下一行「开始 2026-01-01 16:00」
  grid-template-columns: repeat(auto-fill, 124px);
  gap: var(--ak-space-5) var(--ak-space-3);

  // 手机排布：按宽度均分，一排放得下三件
  .skin-shop--narrow & {
    grid-template-columns: repeat(auto-fill, minmax(104px, 1fr));
    gap: var(--ak-space-4) var(--ak-space-3);
  }
}

.skin-shop-item {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--ak-space-2);
  min-width: 0;
}

.skin-shop-time {
  color: var(--ak-fg-secondary);
  font-size: var(--ak-fs-xs);
  font-variant-numeric: tabular-nums;
  line-height: 1.5;
  text-align: center;

  // 格子窄时在「开始」后面断开，日期和时间不拆成两行
  span {
    display: inline-block;
    white-space: nowrap;

    + span {
      margin-left: var(--ak-space-1);
    }
  }
}

.skin-shop-status,
.skin-shop-updated {
  color: var(--ak-fg-muted);
  font-size: var(--ak-fs-sm);
}

.skin-shop-updated {
  margin-top: var(--ak-space-3);
}
</style>
