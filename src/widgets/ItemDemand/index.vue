<script setup lang="ts">
import { computed, ref, useTemplateRef, watch } from "vue";

import {
  AkButton,
  AkEmpty,
  AkOpGrid,
  AkScope,
  AkSearch,
  AkTab,
  AkTabs,
} from "@mooncellwiki/prts-design-vue";
import { useQuery } from "@pinia/colada";
import { isClient, useElementSize, useEventListener } from "@vueuse/core";

import ListPager from "@/components/list/ListPager.vue";
import { onImageError } from "@/utils/charImage";
import { useHostTheme } from "@/utils/useHostTheme";

import DemandCard from "./DemandCard.vue";
import DemandSkeleton from "./DemandSkeleton.vue";
import DemandSummary from "./DemandSummary.vue";
import { demandQuery } from "./data";

const props = defineProps<{ item: string }>();
const theme = useHostTheme();
const { data, status, isLoading, refetch } = useQuery(() =>
  demandQuery(props.item),
);

const keyword = ref("");
const rarity = ref(0);
const matches = computed(() => {
  const text = keyword.value.trim().toLowerCase();
  return (data.value?.operators ?? []).filter((op) =>
    op.name.toLowerCase().includes(text),
  );
});
const counts = computed(() => {
  const byRarity = new Map<number, number>();
  for (const op of matches.value)
    byRarity.set(op.rarity, (byRarity.get(op.rarity) ?? 0) + 1);
  return byRarity;
});
const list = computed(() =>
  rarity.value
    ? matches.value.filter((op) => op.rarity === rarity.value)
    : matches.value,
);

// 搜索从所有星级里找，仍可点页签进一步缩小范围。
watch([keyword, data], () => (rarity.value = 0));

const PAGE_SIZE = 12;
const page = ref(1);
const pageCount = computed(() => Math.ceil(list.value.length / PAGE_SIZE));
const pageList = computed(() =>
  list.value.slice((page.value - 1) * PAGE_SIZE, page.value * PAGE_SIZE),
);
watch(list, () => (page.value = 1));

const results = useTemplateRef<HTMLElement>("results");
// 侧栏展开时可用宽度会变，汇总、工具栏和卡片都跟随结果区。
const { width } = useElementSize(
  results,
  { width: Number.POSITIVE_INFINITY, height: 0 },
  { box: "border-box" },
);
// 没有 ResizeObserver 时，useElementSize 只在挂载时测量。
if (isClient && !("ResizeObserver" in window)) {
  useEventListener("resize", () => {
    if (results.value) width.value = results.value.offsetWidth;
  });
}
const columns = computed(() => {
  if (width.value < 300) return 2;
  if (width.value < 560) return 3;
  if (width.value < 864) return 4;
  return 6;
});

function toPage(n: number) {
  page.value = n;
  const el = results.value;
  if (!el) return;
  const margin = Number.parseFloat(getComputedStyle(el).scrollMarginTop) || 0;
  if (el.getBoundingClientRect().top < margin)
    el.scrollIntoView({ block: "start" });
}
</script>

<template>
  <AkScope
    class="item-demand-widget ak-not-prose"
    :class="{
      'demand--narrow': width <= 600,
      'demand--compact': width <= 384,
      'demand--two-columns': columns === 2,
    }"
    :theme="theme"
    data-no-toggle
    @error.capture="onImageError"
  >
    <AkEmpty
      v-if="status === 'error' && !isLoading"
      icon="warn"
      title="材料需求加载失败"
    >
      <AkButton variant="link" @click="refetch()">重新加载</AkButton>
    </AkEmpty>
    <DemandSkeleton v-else-if="!data" :page-size="PAGE_SIZE" />
    <AkEmpty v-else-if="!data.operators.length" title="暂无干员需求" />
    <template v-else>
      <DemandSummary :demand="data" />
      <div ref="results" class="demand-results">
        <div class="demand-toolbar">
          <AkTabs v-model="rarity" class="demand-tabs" label="干员星级">
            <AkTab :name="0">
              全部<small>{{ matches.length }}</small>
            </AkTab>
            <AkTab v-for="[stars, count] in counts" :key="stars" :name="stars">
              <span :data-rarity="stars">
                {{ stars }}<span class="ak-r-text" aria-hidden="true">★</span>
                <span class="ak-sr-only">星</span>
              </span>
              <small>{{ count }}</small>
            </AkTab>
          </AkTabs>
          <AkSearch
            v-model="keyword"
            class="demand-search"
            label="搜索干员"
            placeholder="搜索干员"
          />
        </div>
        <AkOpGrid
          v-if="pageList.length"
          class="demand-grid"
          :style="{ '--demand-columns': columns }"
        >
          <DemandCard v-for="op in pageList" :key="op.charId" :operator="op" />
        </AkOpGrid>
        <AkEmpty v-else icon="search" title="没有匹配的干员">
          <AkButton variant="link" @click="keyword = ''">清空搜索</AkButton>
        </AkEmpty>
        <ListPager
          :page="page"
          :page-count="pageCount"
          label="干员需求分页"
          narrow
          @update:page="toPage"
        />
      </div>
    </template>
  </AkScope>
</template>

<style scoped lang="scss">
.item-demand-widget.ak-scope {
  background-color: transparent;
}

.demand-results {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: var(--ak-space-3);
  margin-top: var(--ak-space-3);
  scroll-margin-top: var(--ak-space-3);

  .skin-arknights & {
    scroll-margin-top: calc(var(--ak-header-h) + var(--ak-space-3));
  }
}

.demand-toolbar {
  display: flex;
  align-items: center;
  gap: var(--ak-space-3);
}

.demand-tabs {
  flex: 1;
  min-width: 0;

  :deep(.ak-tab) {
    padding: var(--ak-space-2) var(--ak-space-3);
  }

  :deep(.ak-tab small) {
    color: var(--ak-fg-muted);
    font-size: var(--ak-fs-xs);
  }

  :deep(.ak-tab:focus-visible) {
    outline-offset: -2px;
  }
}

.demand-search {
  width: 180px;
}

.demand-grid.ak-op-grid {
  grid-template-columns: repeat(var(--demand-columns), minmax(0, 1fr));
  gap: var(--ak-space-2) 0;
}

.demand--narrow {
  .demand-toolbar {
    flex-direction: column;
    align-items: stretch;
    gap: var(--ak-space-2);
  }

  .demand-tabs :deep(.ak-tab) {
    flex: auto;
    padding-inline: var(--ak-space-1);
  }

  .demand-search {
    width: 100%;
  }
}
</style>
