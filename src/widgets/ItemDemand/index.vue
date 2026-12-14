<script setup lang="ts">
import { computed, ref, useTemplateRef, watch } from "vue";

import {
  AkButton,
  AkEmpty,
  AkOpGrid,
  AkScope,
  AkSearch,
  AkSpinner,
  AkTab,
  AkTabs,
} from "@mooncellwiki/prts-design-vue";
import { useQuery } from "@pinia/colada";

import ListPager from "@/components/list/ListPager.vue";
import { onImageError } from "@/utils/charImage";
import { useHostTheme } from "@/utils/useHostTheme";

import DemandCard from "./DemandCard.vue";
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
function toPage(n: number) {
  page.value = n;
  if (results.value && results.value.getBoundingClientRect().top < 0)
    results.value.scrollIntoView({ block: "start" });
}
</script>

<template>
  <AkScope
    class="item-demand-widget ak-not-prose"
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
    <AkSpinner v-else-if="!data" description="正在读取材料需求…" />
    <AkEmpty v-else-if="!data.operators.length" title="暂无干员需求" />
    <template v-else>
      <DemandSummary :item="item" :demand="data" />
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
        <AkOpGrid v-if="pageList.length" class="demand-grid">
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
  container-type: inline-size;
  background-color: transparent;
}

.demand-results {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: var(--ak-space-4);
  margin-top: var(--ak-space-4);
  scroll-margin-top: var(--ak-space-3);

  .skin-arknights & {
    scroll-margin-top: calc(var(--ak-header-h) + var(--ak-space-3));
  }
}

.demand-toolbar {
  display: flex;
  align-items: center;
  gap: var(--ak-space-4);
}

.demand-tabs {
  flex: 1;
  min-width: 0;

  :deep(.ak-tab small) {
    color: var(--ak-fg-muted);
    font-size: var(--ak-fs-xs);
  }

  :deep(.ak-tab:focus-visible) {
    outline-offset: -2px;
  }
}

.demand-search {
  width: 200px;
}

.demand-grid.ak-op-grid {
  grid-template-columns: repeat(6, minmax(0, 1fr));
  gap: var(--ak-space-3) 0;
}

@container (max-width: 54rem) {
  .demand-grid.ak-op-grid {
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }
}

@container (max-width: 42rem) {
  .demand-toolbar {
    flex-direction: column-reverse;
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

@container (max-width: 32rem) {
  .demand-grid.ak-op-grid {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
}

@container (max-width: 21rem) {
  .demand-grid.ak-op-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
</style>
