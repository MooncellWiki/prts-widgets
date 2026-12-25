<script setup lang="ts">
import { computed, ref, useTemplateRef } from "vue";

import {
  AkButton,
  AkEmpty,
  AkScope,
  AkSearch,
  AkSelect,
  AkSkeleton,
} from "@mooncellwiki/prts-design-vue";
import { useQuery } from "@pinia/colada";

import { useHostTheme } from "@/utils/useHostTheme";
import { useWidgetLayout } from "@/utils/useWidgetLayout";
import { sum } from "@/utils/utils";

import OpCell from "./OpCell.vue";
import UseParts from "./UseParts.vue";
import {
  matchOperators,
  STAR_NAMES,
  toOperators,
  toTiers,
  useParts,
  USES,
  type Tier,
  type UseKey,
} from "./demand";
import { itemDemandQuery } from "./source";

/**
 * 道具页的「干员需求」（PRTS Design 视觉，对应设计稿 /patterns/item-demand）：
 * 抬头一行是用途页签（带合计）· 星级 · 搜索；下面按每人用量分档，左边写用量，右边是用这么多的全部干员，不折叠、不分页。
 * .ak-* 是设计系统组件（样式来自皮肤 / skins.arknights.components），.dm-* 是这里自己的排布。
 * 根节点标 ak-not-prose，不吃皮肤的正文排版。
 */
const props = defineProps<{
  /** 道具名 */
  item: string;
}>();

const { data, status, isLoading, refetch } = useQuery(() =>
  itemDemandQuery(props.item),
);
/** 重取期间不算失败，回到骨架 */
const failed = computed(() => status.value === "error" && !isLoading.value);

const operators = computed(() => (data.value ? toOperators(data.value) : []));
const uses = computed(() =>
  USES.filter(({ key }) => operators.value.some((op) => op.use[key])),
);
const starOptions = computed(() => [
  { label: "全部星级", value: 0 },
  ...[...new Set(operators.value.map((op) => op.rarity))]
    .sort((a, b) => b - a)
    .map((n) => ({ label: `${STAR_NAMES[n]}星`, value: n })),
]);

const use = ref<UseKey>("total");
const rarity = ref(0);
const q = ref("");

const matched = computed(() =>
  matchOperators(operators.value, { rarity: rarity.value, q: q.value }),
);
const totalOf = (key: UseKey) => sum(matched.value.map((op) => op.use[key]));

const theme = useHostTheme();

/* 列数按自己的宽度算，各档同一套列、上下对齐。150：48 的头像 + 六个字的名字不折行；窄时名单用满整宽，手机上每行三人 */
const root = useTemplateRef<HTMLElement>("root");
const { width } = useWidgetLayout(root);
const NARROW = 560;
const TIER_HEAD = 66;
const narrow = computed(() => width.value < NARROW);
const cols = computed(() => {
  if (!Number.isFinite(width.value)) return 6;
  const room = narrow.value ? width.value : width.value - TIER_HEAD;
  return Math.max(1, Math.floor(room / (narrow.value ? 110 : 150)));
});

interface TierView extends Tier {
  /** 一档里人人用法相同（技巧概要就是这样）：用途只在档首写一遍 */
  each: ReturnType<typeof useParts>;
  cells: { op: Tier["ops"][number]; parts: ReturnType<typeof useParts> }[];
}
const tiers = computed<TierView[]>(() =>
  toTiers(matched.value, use.value).map((tier) => {
    const cells = tier.ops.map((op) => ({
      op,
      parts: useParts(op, use.value),
    }));
    const same =
      cells.length > cols.value &&
      new Set(cells.map(({ parts }) => JSON.stringify(parts))).size === 1;
    if (!same) return { ...tier, each: [], cells };
    return {
      ...tier,
      each: cells[0].parts,
      cells: cells.map(({ op }) => ({ op, parts: [] })),
    };
  }),
);
const shown = computed(() => sum(tiers.value.map(({ ops }) => ops.length)));

/* 没搜到时给一步退路：筛着用途或星级就先放宽它们，否则清空搜索 */
const filtered = computed(() => rarity.value !== 0 || use.value !== "total");
const search = useTemplateRef<HTMLElement>("search");
function widen() {
  if (filtered.value) {
    use.value = "total";
    rarity.value = 0;
  } else q.value = "";
  search.value?.querySelector("input")?.focus();
}
</script>

<template>
  <AkScope class="dm-scope ak-not-prose" :theme="theme" data-no-toggle>
    <div
      ref="root"
      :class="['dm', { 'dm--narrow': narrow, 'dm--tight': narrow && cols > 2 }]"
      :style="{ '--dm-cols': cols }"
      :aria-busy="!data && !failed ? true : undefined"
    >
      <AkEmpty
        v-if="failed"
        class="dm-empty"
        title="干员需求加载失败"
        :icon="false"
        role="alert"
      >
        <template #extra>
          <AkButton size="sm" @click="refetch()">重新加载</AkButton>
        </template>
      </AkEmpty>

      <!-- 读取中占住同样的格局，避免正文跳动 -->
      <template v-else-if="!data">
        <span class="ak-sr-only" role="status">正在读取干员需求</span>
        <div v-for="i in 6" :key="i" class="dm-skel" aria-hidden="true">
          <AkSkeleton :width="32" :height="18" />
          <AkSkeleton :height="48" />
        </div>
      </template>

      <div v-else-if="operators.length === 0" class="dm-none">
        没有干员需要这件道具。
      </div>

      <template v-else>
        <div class="dm-head">
          <div class="dm-tabs ak-tabs" role="group" aria-label="按用途查看">
            <button
              v-for="{ key, label } in uses"
              :key="key"
              type="button"
              :class="['ak-tab', { 'is-active': use === key }]"
              :aria-pressed="use === key"
              @click="use = key"
            >
              <span>{{ label }}</span>
              <span class="dm-tab__n">{{
                totalOf(key).toLocaleString("zh-CN")
              }}</span>
            </button>
          </div>
          <div ref="search" class="dm-tools">
            <AkSelect
              v-model="rarity"
              size="sm"
              :options="starOptions"
              label="干员星级"
            />
            <AkSearch
              v-model="q"
              class="dm-search"
              size="sm"
              placeholder="搜索干员"
              label="搜索干员"
              autocomplete="off"
            />
          </div>
          <span class="ak-sr-only" role="status">{{ shown }} 名干员</span>
        </div>

        <section
          v-for="{ amount, ops, each, cells } in tiers"
          :key="amount"
          class="dm-tier"
          :aria-label="`每人 ${amount} 个，${ops.length} 名干员`"
        >
          <div class="dm-tier__head" aria-hidden="true">
            <span class="dm-tier__n"><small>×</small>{{ amount }}</span>
            <span class="dm-tier__ops">{{ ops.length }} 名</span>
          </div>
          <div class="dm-tier__body">
            <div v-if="each.length > 0" class="dm-tier__each">
              <UseParts :parts="each" />
            </div>
            <ul class="dm-tier__list">
              <li v-for="{ op, parts } in cells" :key="op.id">
                <OpCell
                  :op="op"
                  :parts="parts"
                  :note="op.shared && use === 'skill'"
                  :q="q"
                />
              </li>
            </ul>
          </div>
        </section>

        <AkEmpty
          v-if="tiers.length === 0"
          class="dm-empty"
          title="没有匹配的干员"
          :icon="false"
        >
          {{
            filtered
              ? "当前只在所选用途和星级里查找。"
              : `这里只列需要${item}的干员。`
          }}
          <template #extra>
            <AkButton variant="link" @click="widen">
              {{ filtered ? "在全部干员里查找" : "清空搜索" }}
            </AkButton>
          </template>
        </AkEmpty>
      </template>
    </div>
  </AkScope>
</template>

<style scoped lang="scss">
// 别的皮肤上根节点带 data-theme（见 useHostTheme），设计系统会连画布底色一起铺；这里嵌在宿主正文里，不要那块底
.dm-scope.ak-scope[data-theme] {
  background-color: transparent;
}

.dm {
  box-sizing: border-box;
  border: 1px solid var(--ak-border);
  background: var(--ak-bg-surface);
}

// 一行抬头：放不下时星级和搜索自己换到第二行
.dm-head {
  display: flex;
  flex-wrap: wrap;
  border-bottom: 1px solid var(--ak-border);
  background: var(--ak-bg-surface-2);
}

.dm-tabs {
  flex: 1 0 auto;
  max-width: 100%;
  gap: 0;
  border-bottom: 0;

  > .ak-tab {
    box-sizing: border-box;
    display: flex;
    align-items: center;
    gap: 6px;
    min-height: 40px;
    margin: 0;
    padding: 3px var(--ak-space-3) 0;
    font-size: var(--ak-fs-xs);
    line-height: 1.3;

    &.is-active {
      background: var(--ak-bg-surface);
    }

    &:focus-visible {
      outline: 2px solid var(--ak-focus);
      outline-offset: -2px;
    }
  }

  // 窄：页签等分一行，数字落到名称下面
  .dm--narrow & {
    display: grid;
    flex: 1 1 100%;
    grid-auto-flow: column;
    grid-auto-columns: minmax(0, 1fr);

    > .ak-tab {
      flex-direction: column;
      justify-content: center;
      gap: 0;
      min-height: 44px;
      padding: 5px 2px 2px;
    }
  }
}

// 计数和成列比较的数都用正文字体 + 等宽数字，不用 Bender（设计系统 /foundations/typography）
.dm-tab__n {
  font: 700 var(--ak-fs-sm) / 1.2 var(--ak-font-body);
  font-variant-numeric: tabular-nums;
  color: var(--ak-fg);

  .is-active > & {
    color: inherit;
  }
}

.dm-tools {
  box-sizing: border-box;
  display: flex;
  flex: 0 1 256px;
  align-items: center;
  gap: var(--ak-space-2);
  min-width: 0;
  margin-left: auto;
  padding: 5px var(--ak-space-2);

  > .ak-select {
    flex: none;
    width: auto;
  }

  .dm--narrow & {
    flex: 1 1 100%;
    border-top: 1px solid var(--ak-border);
    background: var(--ak-bg-surface);
  }
}

.dm-search {
  flex: 1 1 0;
  min-width: 0;
}

.dm-tier {
  display: grid;
  grid-template-columns: 64px minmax(0, 1fr);

  & + & {
    border-top: 1px solid var(--ak-border-subtle);
  }

  // 往下翻长档时，用量一直看得见；页眉吸顶只有 Arknights 皮肤有
  &__head {
    position: sticky;
    top: 0;
    align-self: start;
    padding: 9px 0 9px var(--ak-space-3);
    line-height: 1.2;

    .skin-arknights & {
      top: var(--ak-header-h);
    }
  }

  &__n {
    display: block;
    font: 700 var(--ak-fs-body-lg) / 1.1 var(--ak-font-body);
    font-variant-numeric: tabular-nums;

    > small {
      margin-right: 1px;
      font-size: 0.7em;
      font-weight: 400;
      color: var(--ak-fg-muted);
    }
  }

  &__ops {
    font-size: var(--ak-fs-xs);
    color: var(--ak-fg-muted);
  }

  &__body {
    min-width: 0;
    padding: 2px 2px 2px 0;
  }

  &__each {
    display: flex;
    flex-wrap: wrap;
    column-gap: 0.7em;
    padding: var(--ak-space-1) 6px 1px;
    font-size: var(--ak-fs-xs);
    line-height: 1.4;
    color: var(--ak-fg-secondary);
  }

  &__list {
    display: grid;
    grid-template-columns: repeat(var(--dm-cols), minmax(0, 1fr));
    margin: 0;
    padding: 0;
    list-style: none;

    > li {
      margin: 0;
    }
  }

  // 窄：用量改成一条横的档首，名单用满整宽
  .dm--narrow & {
    grid-template-columns: minmax(0, 1fr);
  }

  .dm--narrow &__head {
    z-index: 1;
    display: flex;
    align-items: baseline;
    gap: var(--ak-space-2);
    padding: 3px var(--ak-space-2);
    background: var(--ak-bg-surface-2);
  }

  .dm--narrow &__n {
    font-size: var(--ak-fs-body);
  }

  .dm--narrow &__body {
    padding: 2px 0;
  }
}

.dm-skel {
  display: grid;
  grid-template-columns: 52px minmax(0, 1fr);
  align-items: center;
  padding: 5px var(--ak-space-3);

  & + & {
    border-top: 1px solid var(--ak-border-subtle);
  }
}

.dm-empty.ak-empty {
  border: 0;
  padding-block: var(--ak-space-8);
  font-size: var(--ak-fs-sm);
}

.dm-none {
  margin: 0;
  padding: var(--ak-space-3);
  font-size: var(--ak-fs-sm);
  color: var(--ak-fg-muted);
}
</style>
