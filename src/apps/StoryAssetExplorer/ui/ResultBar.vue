<script setup lang="ts">
import { computed } from "vue";

import { AkButton, AkSpinner } from "@mooncellwiki/prts-design-vue";
import { storeToRefs } from "pinia";

import ListResultBar from "@/shared/components/list/ListResultBar.vue";

import { CHARACTER_CATEGORIES, resourceTypeUnit } from "../data/resources";
import { PAGE_STEPS, useExplorerStore } from "../state";

/** 结果栏：后端匹配数量 · 已选条件 · 复制链接 · 每页条数 · 分页。结果还在屏幕上时，请求失败的提示和重试放这里 */
defineProps<{ narrow: boolean }>();

const store = useExplorerStore();
const { state } = store;
const {
  status,
  error,
  loaded,
  matchedTotal,
  pageList,
  total,
  page,
  pageCount,
} = storeToRefs(store);

const tags = computed(() => {
  if (state.type !== "character" || !state.cat) return [];
  const label = CHARACTER_CATEGORIES.find(
    (option) => option.value === state.cat,
  )?.label;
  return [{ key: "cat", text: `分类：${label}` }];
});

const link = () => store.shareLink();
</script>

<template>
  <ListResultBar
    v-model:q="state.q"
    :shown="matchedTotal"
    :total="total"
    :unit="resourceTypeUnit(state.type)"
    :tags="tags"
    :step="state.step"
    :steps="PAGE_STEPS[state.view]"
    :page="page"
    :page-count="pageCount"
    :link="link"
    :narrow="narrow"
    @remove="state.cat = ''"
    @clear="store.reset()"
    @update:step="store.setStep"
    @update:page="store.setPage"
  >
    <template v-if="!loaded" #count>—</template>
    <template #help>
      <span v-if="status === 'loading'" class="sae-loading" role="status">
        <AkSpinner variant="bars" label="正在载入" />
        载入中
      </span>
      <span
        v-else-if="status === 'error' && pageList.length > 0"
        class="sae-error"
        role="alert"
      >
        读取失败（{{ error }}）
        <AkButton variant="link" size="xs" @click="store.reload()">
          重试
        </AkButton>
      </span>
    </template>
  </ListResultBar>
</template>

<style scoped lang="scss">
.sae-loading {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin-left: var(--ak-space-2);
  font-size: var(--ak-fs-xs);
  color: var(--ak-fg-muted);
  white-space: nowrap;
}

.sae-error {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 2px 6px;
  min-width: 0;
  max-width: 100%;
  margin-left: var(--ak-space-1);
  font-size: var(--ak-fs-xs);
  color: var(--ak-fg-muted);
  overflow-wrap: anywhere;
}
</style>
