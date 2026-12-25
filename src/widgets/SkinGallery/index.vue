<script setup lang="ts">
import { computed, ref, useTemplateRef } from "vue";

import {
  AkButton,
  AkChip,
  AkEmpty,
  AkHeading,
  AkScope,
  AkSpinner,
} from "@mooncellwiki/prts-design-vue";
import { useQuery } from "@pinia/colada";

import { media, onImageError } from "@/utils/charImage";
import { useHostTheme } from "@/utils/useHostTheme";
import { useWidgetLayout } from "@/utils/useWidgetLayout";

import Card from "./Card.vue";
import Carousel from "./Carousel.vue";
import { galleryQuery } from "./data";
import { findBrand, wikiBrandName } from "./model";

const props = withDefaults(defineProps<{ brand?: string; mode?: string }>(), {
  brand: "",
  mode: "gallery",
});
const scopeTheme = useHostTheme();
const root = useTemplateRef<HTMLElement>("root");
const { narrow } = useWidgetLayout(root);
const { data, error, refetch } = useQuery(galleryQuery);
const selected = ref("");
const brands = computed(() =>
  Object.values(data.value?.table.brandList || {}).sort(
    (a, b) => b.sortId - a.sortId,
  ),
);
const brand = computed(() =>
  data.value
    ? findBrand(data.value.table, props.brand || selected.value)
    : undefined,
);
const groups = computed(() => {
  const groups = new Map<string, NonNullable<typeof data.value>["cards"]>();
  for (const card of data.value?.cards || []) {
    if (brand.value && card.brandId !== brand.value.brandId) continue;
    groups.set(card.period, [...(groups.get(card.period) || []), card]);
  }
  return [...groups].map(([period, cards]) => ({ period, cards }));
});
</script>

<template>
  <AkScope class="sg ak-not-prose" :theme="scopeTheme">
    <div ref="root" :class="['sg-root', { 'sg--narrow': narrow }]">
      <AkEmpty v-if="error" title="时装回廊加载失败" role="alert">
        {{ error.message }}
        <template #extra>
          <AkButton variant="link" @click="refetch()">重试</AkButton>
        </template>
      </AkEmpty>
      <div v-else-if="!data" class="sg-loading">
        <AkSpinner description="正在加载时装回廊…" />
      </div>
      <AkEmpty
        v-else-if="props.brand && !brand"
        :title="`未找到时装品牌：${props.brand}`"
        role="alert"
      />
      <template v-else>
        <nav v-if="!props.brand" class="sg-brands" aria-label="筛选时装品牌">
          <AkChip
            class="sg-brand"
            :model-value="!selected"
            @update:model-value="selected = ''"
          >
            全部品牌
          </AkChip>
          <AkChip
            v-for="item in brands"
            :key="item.brandId"
            class="sg-brand"
            :model-value="selected === item.brandId"
            @update:model-value="selected = item.brandId"
          >
            <img
              class="sg-brand__logo ak-glyph"
              :src="media(`Skin_brand_${wikiBrandName(item.brandName)}.png`)"
              alt=""
              loading="lazy"
              @error="onImageError"
            />
            {{ wikiBrandName(item.brandName) }}
          </AkChip>
        </nav>
        <template v-if="brand">
          <header class="sg-brand-info">
            <AkHeading
              class="sg-brand-info__title"
              :title="wikiBrandName(brand.brandName)"
              :en="brand.brandCapitalName"
            />
            <p class="sg-brand-info__desc">{{ brand.description }}</p>
          </header>
          <Carousel :key="brand.brandId" :brand="brand" :cards="data.cards" />
        </template>
        <template v-if="mode !== 'carousel'">
          <section
            v-for="group in groups"
            :key="group.period"
            class="sg-period"
          >
            <h3
              :id="group.period.replaceAll(' ', '_')"
              class="sg-period__title"
            >
              {{ group.period }}
            </h3>
            <div class="sg-grid">
              <Card v-for="card in group.cards" :key="card.id" :card="card" />
            </div>
          </section>
          <AkEmpty v-if="!groups.length" title="暂无时装" />
        </template>
      </template>
    </div>
  </AkScope>
</template>

<style scoped lang="scss">
// 别的皮肤上根节点带 data-theme（见 useHostTheme），设计系统会连画布底色一起铺；这里嵌在宿主正文里，不要那块底
.sg.ak-scope[data-theme] {
  background-color: transparent;
}

.sg-loading {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 180px;
}

.sg-brands {
  display: flex;
  flex-wrap: wrap;
  gap: var(--ak-space-2);
  margin-bottom: var(--ak-space-6);
}

.sg-brand {
  height: 36px;

  .sg--narrow & {
    height: 32px;
    padding: 0 var(--ak-space-2);
    font-size: var(--ak-fs-xs);
  }

  // 品牌标是白色线稿，没选中时由 .ak-glyph 按主题反相；选中后落在主色底上，跟那里的字色一致（亮色主题白字、暗色主题黑字）
  &.is-active .sg-brand__logo {
    filter: var(--ak-glyph-filter-inverse);
  }
}

.sg-brand__logo {
  width: 40px;
  height: 24px;
  object-fit: contain;

  .sg--narrow & {
    width: 30px;
    height: 18px;
  }
}

.sg-brand-info {
  max-width: 900px;
  margin-bottom: var(--ak-space-4);
}

.sg-brand-info__title {
  margin-top: 0;
}

.sg-brand-info__desc {
  margin: 0;
  color: var(--ak-fg-secondary);
  font-size: var(--ak-fs-sm);
  white-space: pre-line;
}

.sg-period + .sg-period {
  margin-top: var(--ak-space-6);
}

// 期号是编号，用拉丁展示字；数字与大写字母等高
.sg-period__title {
  margin: 0 0 var(--ak-space-3);
  padding-bottom: var(--ak-space-1);
  border-bottom: 1px solid var(--ak-border);
  font: 700 var(--ak-fs-h3) / var(--ak-lh-tight) var(--ak-font-display);
  font-variant-numeric: lining-nums;
  scroll-margin-top: var(--ak-space-4);

  // 页眉吸顶只有 Arknights 皮肤有：跳到某一期时让出页眉
  .skin-arknights & {
    scroll-margin-top: calc(var(--ak-header-h) + var(--ak-space-4));
  }
}

.sg-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(128px, 1fr));
  gap: var(--ak-space-3);

  // 手机上一排三张
  .sg--narrow & {
    grid-template-columns: repeat(auto-fill, minmax(100px, 1fr));
    gap: var(--ak-space-2);
  }
}
</style>
