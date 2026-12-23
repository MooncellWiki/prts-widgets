<script setup lang="ts">
import {
  computed,
  ref,
  useTemplateRef,
  type ComponentPublicInstance,
} from "vue";

import {
  AkButton,
  AkEmpty,
  AkScope,
  AkSearch,
  AkSelect,
  AkSkeleton,
  AkTab,
  AkTabs,
} from "@mooncellwiki/prts-design-vue";
import { useQuery } from "@pinia/colada";
import { isClient, useElementSize, useEventListener } from "@vueuse/core";

import { onImageError } from "@/utils/charImage";
import { useHostTheme } from "@/utils/useHostTheme";
import { sum } from "@/utils/utils";

import DemandTier from "./DemandTier.vue";
import { demandQuery, groupTiers, USES, type DemandUse } from "./data";

const props = defineProps<{ item: string }>();
const theme = useHostTheme();
const { data, status, isLoading, refetch } = useQuery(() =>
  demandQuery(props.item),
);

const use = ref<DemandUse>("total");
const rarity = ref(0);
const search = ref("");
const keyword = computed(() => search.value.trim().toLowerCase());

const STARS = ["", "一", "二", "三", "四", "五", "六"];
const rarityOptions = computed(() => [
  { label: "全部星级", value: 0 },
  ...[...new Set((data.value ?? []).map((op) => op.rarity))].map((stars) => ({
    label: `${STARS[stars]}星`,
    value: stars,
  })),
]);

// 页签上的合计跟着星级和搜索走，不受当前用途影响。
const matches = computed(() =>
  (data.value ?? []).filter(
    (op) =>
      (!rarity.value || op.rarity === rarity.value) &&
      op.name.toLowerCase().includes(keyword.value),
  ),
);
// 这件道具用不到的用途不出页签。
const tabs = computed(() =>
  USES.filter(({ key }) => data.value?.some((op) => op.need[key])).map(
    ({ key, label }) => ({
      key,
      label,
      count: sum(matches.value.map((op) => op.need[key])),
    }),
  ),
);
const tiers = computed(() => groupTiers(matches.value, use.value));
const shown = computed(() => sum(tiers.value.map((t) => t.operators.length)));

const filtered = computed(() => use.value !== "total" || rarity.value > 0);
const searchBox = useTemplateRef<ComponentPublicInstance>("searchBox");
function reset() {
  if (filtered.value) {
    use.value = "total";
    rarity.value = 0;
  } else search.value = "";
  // 按钮随空状态一起消失，焦点交回搜索框。
  searchBox.value?.$el.querySelector("input")?.focus();
}

// 构建目标里有不认 container query 的浏览器，按组件自己的宽度算列数。
const root = useTemplateRef<ComponentPublicInstance>("root");
const { width } = useElementSize(
  root,
  { width: 980, height: 0 },
  { box: "border-box" },
);
// 没有 ResizeObserver 时，useElementSize 只在挂载时测量。
if (isClient && !("ResizeObserver" in window)) {
  useEventListener("resize", () => {
    if (root.value) width.value = root.value.$el.offsetWidth;
  });
}
const narrow = computed(() => width.value < 560);
const columns = computed(() => {
  // 150：48 的头像 + 六个字的名字不折行；66 是左侧用量那一列。
  const fit = narrow.value ? width.value / 110 : (width.value - 66) / 150;
  return Math.max(2, Math.floor(fit));
});
</script>

<template>
  <AkScope
    ref="root"
    class="item-demand ak-not-prose"
    :class="{
      'demand--narrow': narrow,
      'demand--three-up': narrow && columns > 2,
    }"
    :style="{ '--demand-columns': columns }"
    :theme="theme"
    :aria-busy="!data && status !== 'error'"
    data-no-toggle
    @error.capture="onImageError"
  >
    <AkEmpty
      v-if="status === 'error' && !isLoading"
      icon="warn"
      title="干员需求加载失败"
      role="alert"
    >
      <AkButton variant="link" @click="refetch()">重新加载</AkButton>
    </AkEmpty>
    <template v-else-if="!data">
      <span class="ak-sr-only" role="status">正在读取干员需求</span>
      <div v-for="i in 6" :key="i" class="demand-skeleton">
        <AkSkeleton :width="32" :height="18" />
        <AkSkeleton :height="48" />
      </div>
    </template>
    <p v-else-if="!data.length" class="demand-none">没有干员需要这件道具。</p>
    <template v-else>
      <div class="demand-head">
        <AkTabs v-model="use" class="demand-tabs" label="按用途查看">
          <AkTab v-for="tab in tabs" :key="tab.key" :name="tab.key">
            <span>{{ tab.label }}</span>
            <span class="demand-tabs__count">
              {{ tab.count.toLocaleString("zh-CN") }}
            </span>
          </AkTab>
        </AkTabs>
        <div class="demand-tools">
          <AkSelect
            v-model="rarity"
            class="demand-rarity"
            size="sm"
            label="干员星级"
            :options="rarityOptions"
          />
          <AkSearch
            ref="searchBox"
            v-model="search"
            class="demand-search"
            size="sm"
            label="搜索干员"
            placeholder="搜索干员"
          />
        </div>
        <span class="ak-sr-only" role="status">{{ shown }} 名干员</span>
      </div>
      <DemandTier
        v-for="tier in tiers"
        :key="tier.count"
        :tier="tier"
        :use="use"
        :columns="columns"
        :keyword="keyword"
      />
      <AkEmpty v-if="!tiers.length" icon="search" title="没有匹配的干员">
        {{
          filtered
            ? "当前只在所选用途和星级里查找。"
            : `这里只列需要${item}的干员。`
        }}
        <AkButton variant="link" @click="reset">
          {{ filtered ? "在全部干员里查找" : "清空搜索" }}
        </AkButton>
      </AkEmpty>
    </template>
  </AkScope>
</template>

<style scoped lang="scss">
.item-demand.ak-scope {
  border: 1px solid var(--ak-border);
  background-color: var(--ak-bg-surface);

  :deep(.ak-empty) {
    border: 0;
  }
}

// 一行抬头：用途页签（带合计）、星级、搜索；放不下时星级和搜索换到第二行。
.demand-head {
  display: flex;
  flex-wrap: wrap;
  border-bottom: 1px solid var(--ak-border);
  background: var(--ak-bg-surface-2);
}

.demand-tabs {
  flex: 1 0 auto;
  max-width: 100%;

  :deep(.ak-tabs) {
    gap: 0;
    border-bottom: 0;
  }

  :deep(.ak-tab) {
    display: flex;
    align-items: center;
    gap: 6px;
    min-height: 40px;
    margin: 0;
    padding: 3px var(--ak-space-3) 0;
    font-size: var(--ak-fs-xs);
    line-height: 1.3;
  }

  :deep(.ak-tab.is-active) {
    background: var(--ak-bg-surface);
  }

  :deep(.ak-tab:focus-visible) {
    outline: 2px solid var(--ak-focus);
    outline-offset: -2px;
  }
}

.demand-tabs__count {
  color: var(--ak-fg);
  font: 700 var(--ak-fs-sm) / 1.2 var(--ak-font-body);
  font-variant-numeric: tabular-nums;

  .is-active > & {
    color: inherit;
  }
}

.demand-tools {
  box-sizing: border-box;
  display: flex;
  flex: 0 1 256px;
  align-items: center;
  gap: var(--ak-space-2);
  min-width: 0;
  margin-left: auto;
  padding: 5px var(--ak-space-2);
}

.demand-rarity.ak-select {
  flex: none;
  width: auto;
}

.demand-search.ak-search {
  flex: 1 1 0;
  min-width: 0;
}

// 窄：页签等分一行，数字落到名称下面；星级和搜索占第二行。
.demand--narrow {
  .demand-tabs {
    flex: 1 1 100%;

    :deep(.ak-tabs) {
      display: grid;
      grid-auto-flow: column;
      grid-auto-columns: minmax(0, 1fr);
    }

    :deep(.ak-tab) {
      flex-direction: column;
      justify-content: center;
      gap: 0;
      min-height: 44px;
      padding: 5px 2px 2px;
    }
  }

  .demand-tools {
    flex: 1 1 100%;
    border-top: 1px solid var(--ak-border);
    background: var(--ak-bg-surface);
  }
}

// 加载中占住同样的格局，避免正文跳动。
.demand-skeleton {
  display: grid;
  grid-template-columns: 52px minmax(0, 1fr);
  align-items: center;
  padding: 5px var(--ak-space-3);

  + .demand-skeleton {
    border-top: 1px solid var(--ak-border-subtle);
  }
}

.demand-none {
  margin: 0;
  padding: var(--ak-space-3);
  color: var(--ak-fg-muted);
  font-size: var(--ak-fs-sm);
}
</style>
