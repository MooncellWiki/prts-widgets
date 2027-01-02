<script setup lang="ts">
import {
  computed,
  onScopeDispose,
  reactive,
  ref,
  useTemplateRef,
  watch,
} from "vue";

import {
  AkButton,
  AkEmpty,
  AkScope,
  AkSpinner,
} from "@mooncellwiki/prts-design-vue";
import { useQuery } from "@pinia/colada";
import { useDebounceFn } from "@vueuse/core";

import { useHostTheme } from "@/hosts/wiki/useHostTheme";
import { useWidgetLayout } from "@/shared/composables/useWidgetLayout";

import { memoryQuery } from "./data";
import { filterRarity, rarityMap } from "./model/consts";
import Memory from "./ui/Memory.vue";
import PagerBar from "./ui/PagerBar.vue";
import ResultBar from "./ui/ResultBar.vue";
import Toolbar from "./ui/Toolbar.vue";
import FilterPanel from "./ui/filter/FilterPanel.vue";

import type { CharMemory } from "./model/types";

const scopeTheme = useHostTheme();
const states = ref<string[]>([]);
const sorting = ref("lmmr");
const order = ref(-1);
const searchTerm = ref("");
const { data, status, isLoading, refetch } = useQuery(memoryQuery);
const charMemoryData = computed(() => data.value ?? []);
const isLoaded = computed(() => !!data.value);
/** 取数失败且不在重取中：结果区给失败提示和「重新读取」 */
const failed = computed(() => status.value === "error" && !isLoading.value);

/* 排布看内容区自己的宽度，不看视口：窄了分页条另起一行、卡片文字收小；
 * 挂在 0 高探针上测宽，避免跨档改变内容高度时触发同帧 ResizeObserver 循环提示。 */
const widthProbe = useTemplateRef<HTMLElement>("widthProbe");
const { narrow } = useWidgetLayout(widthProbe);

const compareDate = (mmrx: CharMemory, mmry: CharMemory) => {
  const [datex, datey] = [mmrx, mmry].map((mmr) => {
    return sorting.value === "opt"
      ? new Date(1)
      : mmr.memories.slice().sort((ma, mb) => {
          return sorting.value === "lmmr"
            ? mb.time.getTime() - ma.time.getTime()
            : ma.time.getTime() - mb.time.getTime();
        })[0].time;
  });
  const result =
    datex.getTime() === datey.getTime()
      ? Number(mmrx.charID) - Number(mmry.charID)
      : datex.getTime() - datey.getTime();
  return order.value ? result * order.value : -result;
};
const filteredMemory = ref<CharMemory[]>([]);

function _calcMemory() {
  if (states.value.length === 0 && searchTerm.value === "") {
    filteredMemory.value = charMemoryData.value.toSorted(compareDate);
  }

  const rarity = states.value;
  const keyword = searchTerm.value;
  filteredMemory.value = charMemoryData.value
    .filter((charm) => {
      if (rarity.length > 0 && !rarity.includes(rarityMap[charm.rarity]))
        return false;

      return (
        charm.char.includes(keyword) ||
        charm.memories.some(
          (memory) =>
            memory.name.includes(keyword) ||
            memory.info.some((info) => info.intro.includes(keyword)),
        )
      );
    })
    .sort(compareDate);
  pagination.page = 1;
}
const calcMemory = useDebounceFn(_calcMemory, 300);
onScopeDispose(() => calcMemory.cancel());

const pagination = reactive({
  page: 1,
  pageSize: 10,
  pageSizes: [10, 25, 50, 100],
});
function onUpdatePageSize(pageSize: number) {
  pagination.pageSize = pageSize;
  pagination.page = 1;
  calcMemory();
}
const shownMemory = computed(() => {
  return filteredMemory.value.slice(
    pagination.pageSize * (pagination.page - 1),
    pagination.pageSize * pagination.page,
  );
});
const pageCount = computed(() =>
  Math.max(1, Math.ceil(filteredMemory.value.length / pagination.pageSize)),
);

/** 条数按密录算：一位干员可能有多条密录 */
const totalMemoryCount = computed(() =>
  charMemoryData.value.reduce((sum, charm) => sum + charm.memories.length, 0),
);
const shownMemoryCount = computed(() =>
  filteredMemory.value.reduce((sum, charm) => sum + charm.memories.length, 0),
);

/** 搜索词由 AkSearch 给，可能带 undefined（清空输入时） */
function onSearchInput(value: string) {
  searchTerm.value = value;
  calcMemory();
}

function onSort(value: string) {
  sorting.value = value;
  calcMemory();
}

function onOrder(value: number) {
  order.value = value;
  calcMemory();
}

// 取到数据后先按默认排序列一遍；缓存里已经有数据（或外壳预渲染）时也要先算一次
watch(data, () => _calcMemory(), { immediate: true });
</script>

<template>
  <AkScope class="memory-list ak-not-prose" :theme="scopeTheme" data-no-toggle>
    <div :class="['ml-root', { 'ml--narrow': narrow }]">
      <div ref="widthProbe" class="ml-width-probe" aria-hidden="true" />
      <FilterPanel
        v-model="states"
        :title="filterRarity.title"
        :options="filterRarity.options"
        @update:model-value="calcMemory"
      />

      <Toolbar
        :q="searchTerm"
        :sorting="sorting"
        :order="order"
        :disabled="!isLoaded"
        @update:q="onSearchInput"
        @update:sorting="onSort"
        @update:order="onOrder"
      />

      <ResultBar
        v-if="isLoaded"
        :shown="shownMemoryCount"
        :total="totalMemoryCount"
      />

      <PagerBar
        v-if="isLoaded"
        :page="pagination.page"
        :page-count="pageCount"
        :page-size="pagination.pageSize"
        :page-sizes="pagination.pageSizes"
        label="分页（顶部）"
        :narrow="narrow"
        :select-page="false"
        @update:page="pagination.page = $event"
        @update:page-size="onUpdatePageSize"
      />

      <AkEmpty v-if="failed" title="密录数据读取失败">
        <AkButton variant="link" @click="refetch()">重新读取</AkButton>
      </AkEmpty>
      <div v-else-if="!data" class="ml-status">
        <AkSpinner description="正在读取密录数据…" />
      </div>
      <AkEmpty
        v-else-if="shownMemory.length === 0"
        title="无结果"
        icon="search"
      />
      <div v-else class="ml-result">
        <Memory
          v-for="charm in shownMemory"
          :key="charm.char"
          :char-memory="charm"
          :narrow="narrow"
        >
        </Memory>
      </div>

      <PagerBar
        v-if="isLoaded"
        :page="pagination.page"
        :page-count="pageCount"
        :page-size="pagination.pageSize"
        :page-sizes="pagination.pageSizes"
        label="分页（底部）"
        :narrow="narrow"
        @update:page="pagination.page = $event"
        @update:page-size="onUpdatePageSize"
      />
    </div>
  </AkScope>
</template>

<style scoped lang="scss">
// 别的皮肤上根节点带 data-theme（见 useHostTheme），设计系统会连画布底色一起铺；这里嵌在宿主正文里，不要那块底
.memory-list.ak-scope[data-theme] {
  background-color: transparent;
}

.ml-status {
  display: flex;
  align-items: center;
  justify-content: center;
  padding: var(--ak-space-12) var(--ak-space-4);
}

.ml-root {
  min-width: 0;
}

.ml-width-probe {
  height: 0;
  overflow: hidden;
}

// 每张卡至少 380px，放得下就两列，最多两列（列宽不小于一半）；auto-fill 保留单卡半宽排布
.ml-result {
  display: grid;
  grid-template-columns: repeat(
    auto-fill,
    minmax(min(100%, max(380px, 50% - var(--ak-space-2))), 1fr)
  );
  gap: var(--ak-space-2);
  min-width: 0;
  margin: 0 0 var(--ak-space-3);
}
</style>
