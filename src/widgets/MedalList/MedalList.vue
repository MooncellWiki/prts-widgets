<script setup lang="ts">
import { computed, nextTick, onMounted, ref, useTemplateRef, watch } from "vue";

import {
  AkButton,
  AkCard,
  AkEmpty,
  AkPanel,
  AkPopover,
  AkScope,
  AkTooltip,
} from "@mooncellwiki/prts-design-vue";
import { useQuery } from "@pinia/colada";
import { useEventListener } from "@vueuse/core";

import { useHostTheme } from "@/utils/useHostTheme";
import { getImagePath } from "@/utils/utils";

import MedalComponent from "./Medal.vue";
import MedalGroupComponent from "./MedalGroup.vue";
import MedalStats from "./MedalStats.vue";
import {
  CATEGORY_ATTRIBUTE,
  formatMedalAnchor,
  parseMedalAnchor,
  resolveMedalAnchor,
  type MedalAnchorTarget,
} from "./anchors";
import FilterPanel from "./filter/FilterPanel.vue";
import {
  createMedalFilterSelection,
  matchesMedalFilters,
  MEDAL_FILTERS,
  type MedalFilterId,
  type MedalFilterSelection,
} from "./filters";
import {
  EMPTY_MEDAL_META,
  HIDDEN_CATEGORY_NAME,
  medalMetaQuery,
  useMedalMobile,
} from "./utils";

import type { Medal, MedalMetaData, MiniMedal } from "./types";

const { data } = useQuery(medalMetaQuery);
const medalMetaData = computed(() => data.value ?? EMPTY_MEDAL_META);
/** 筛选的选择状态；定义在 filters.ts，行内关系见各行 match（稀有度「或」、特殊属性「且」），行间「且」 */
const filterSelection = ref<MedalFilterSelection>(createMedalFilterSelection());
const toggleFilter = (id: MedalFilterId, value: string) => {
  const selected = filterSelection.value[id];
  const index = selected.indexOf(value);
  if (index === -1) selected.push(value);
  else selected.splice(index, 1);
};
const clearFilter = (id: MedalFilterId) => {
  filterSelection.value[id] = [];
};
/** 一个分类 / 子分类里筛后的奖章数与套组数；奖章数含套组内的奖章 */
interface MedalCounts {
  medal: number;
  medalGroup: number;
}

const filteredMedalData = computed(() => {
  const medal = Object.fromEntries(
    Object.entries(medalMetaData.value.medal).filter(([, medal]) =>
      matchesMedalFilters(medal, filterSelection.value),
    ),
  );
  const medalIdSet = new Set(Object.keys(medal));

  // 套组内筛后一枚不剩时整组丢弃：既不展示空套组，也不计入分类 / 子分类数量
  const medalGroup: MedalMetaData["medalGroup"] = {};
  for (const [groupId, group] of Object.entries(
    medalMetaData.value.medalGroup,
  )) {
    const medalList = group.medal.filter((medalId) => medalIdSet.has(medalId));
    if (medalList.length === 0) continue;
    medalGroup[groupId] = { ...group, medal: medalList };
  }
  const medalGroupIdSet = new Set(Object.keys(medalGroup));

  const category: MedalMetaData["category"] = {};
  for (const [categoryId, cate] of Object.entries(
    medalMetaData.value.category,
  )) {
    const subCategory: MedalMetaData["category"][string]["subCategory"] = {};
    for (const [subCategoryId, subc] of Object.entries(cate.subCategory)) {
      subCategory[subCategoryId] = {
        ...subc,
        // 只留下筛后仍有数据的 id，模板不必再逐个判断存在性；套组按最新在前倒序
        medal: subc.medal.filter((medalId) => medalIdSet.has(medalId)),
        medalGroup: subc.medalGroup
          .filter((groupId) => medalGroupIdSet.has(groupId))
          .reverse(),
      };
    }
    category[categoryId] = { ...cate, subCategory };
  }

  return {
    medal,
    medalGroup,
    category,
  };
});
/** 单个子分类的筛后计数：奖章数含套组内的奖章 */
const countSubCategory = (subc: {
  medal: Array<string>;
  medalGroup: Array<string>;
}): MedalCounts => {
  const groupMedalCount = subc.medalGroup.reduce(
    (sum, groupId) =>
      sum + filteredMedalData.value.medalGroup[groupId].medal.length,
    0,
  );
  return {
    medal: subc.medal.length + groupMedalCount,
    medalGroup: subc.medalGroup.length,
  };
};
const cateNums = computed<Record<string, MedalCounts>>(() => {
  const result: Record<string, MedalCounts> = {};
  for (const cate of Object.values(filteredMedalData.value.category)) {
    const counts: MedalCounts = { medal: 0, medalGroup: 0 };
    for (const subc of Object.values(cate.subCategory)) {
      const subCounts = countSubCategory(subc);
      counts.medal += subCounts.medal;
      counts.medalGroup += subCounts.medalGroup;
    }
    result[cate.name] = counts;
  }
  return result;
});
/**
 * 每个 subCategory 的筛后计数。
 * 按 category 名 → subCategory 名分层：不展示的 `_only` 子分类在多个 category 下
 * 同名（「默认子分类（不展示）」），平铺会互相覆盖。
 */
const subCateNums = computed<Record<string, Record<string, MedalCounts>>>(
  () => {
    const result: Record<string, Record<string, MedalCounts>> = {};
    for (const cate of Object.values(filteredMedalData.value.category)) {
      const perSubCategory: Record<string, MedalCounts> = {};
      for (const subc of Object.values(cate.subCategory)) {
        perSubCategory[subc.name] = countSubCategory(subc);
      }
      result[cate.name] = perSubCategory;
    }
    return result;
  },
);
/** 标题里的计数文案，如「12枚·3组」 */
const formatMedalCounts = (counts: MedalCounts) =>
  `${counts.medal}${counts.medalGroup > 0 ? ` · ${counts.medalGroup}组` : ""}`;
/**
 * 「加密奖章」：收起时标题连着名称与计数一起藏起来（「？？？(??)」），
 * 展开才显示真名。跟面板自己的开合走，与是点开的还是锚点打开的无关。
 */
const hiddenCatUnlocked = ref(false);
const showDeprecateBadge = ref(true);
const toggleDeprecateBadge = () => {
  showDeprecateBadge.value = !showDeprecateBadge.value;
};

const EMPTY_MINI_MEDALS: Record<string, MiniMedal> = {};

const preMedalDataMap = computed<Record<string, Record<string, MiniMedal>>>(
  () => {
    const result: Record<string, Record<string, MiniMedal>> = {};
    const medals = medalMetaData.value.medal;
    for (const [medalId, medal] of Object.entries(medals)) {
      if (!medal.preMedalList?.length) continue;
      const entries: Record<string, MiniMedal> = {};
      for (const pre of medal.preMedalList) {
        const target = medals[pre.id];
        if (!target) continue;
        entries[pre.id] = {
          name: target.name,
          isTrim: pre.isTrim,
          picId: target[pre.isTrim ? "trimId" : "id"] || "",
          method: target[pre.isTrim ? "trimMethod" : "method"] || "",
        };
      }
      result[medalId] = entries;
    }
    return result;
  },
);

const groupMedalDataListMap = computed<Record<string, Medal[]>>(() => {
  const result: Record<string, Medal[]> = {};
  const { medal, medalGroup } = filteredMedalData.value;
  for (const [groupId, group] of Object.entries(medalGroup)) {
    result[groupId] = group.medal.map((id) => medal[id]);
  }
  return result;
});

//prts-design
const prtstheme = useHostTheme();
const isMobile = useMedalMobile();

/* ── 地址栏锚点 ─────────────────────────────────────────────────────────────
 * 支持的写法见 anchors.ts：`#1-分类名`、`#2-子分类名`、`#m-奖章名`、`#s-套组名`、
 * `#mid-奖章id`、`#sid-套组id`。分类面板默认全部收起，锚点负责展开再滚过去。
 * 奖章数据是异步取的，所以挂载时、数据到达时、`hashchange` 时都再定位一次。
 * ─────────────────────────────────────────────────────────────────────────── */
/** 各分类面板的展开状态：默认收起（原先写死 `:model-value="false"`） */
const expandedCategories = ref<Record<string, boolean>>({});
/** 有没有正在生效的筛选：它可能把锚点要找的东西藏起来 */
const hasActiveFilter = computed(() =>
  MEDAL_FILTERS.some(({ id }) => filterSelection.value[id].length > 0),
);

const widget = useTemplateRef<InstanceType<typeof AkScope>>("widget");
/**
 * 在本次 widget 的 DOM 里找落点。
 * 按属性值逐个比对而不是拼选择器：名称里可能有引号、反斜杠，拼进去要自己转义。
 */
function findAnchorElement(selector: MedalAnchorTarget["selector"]) {
  const root = widget.value?.$el as HTMLElement | undefined;
  if (!root) return null;
  const [[primaryAttribute]] = selector;
  for (const element of root.querySelectorAll<HTMLElement>(
    `[${primaryAttribute}]`,
  ))
    if (
      selector.every(
        ([attribute, value]) => element.getAttribute(attribute) === value,
      )
    )
      return element;
  return null;
}

/**
 * 滚到落点。奖章图是页面渲染后才开始加载的，加载前后卡片高度不一样，
 * 目标位置会漂，所以没被用户打断（页面滚动位置没变）就再对准一次。
 */
function scrollToAnchor(element: HTMLElement) {
  element.scrollIntoView({ block: "start" });
  // 短暂描一下，免得落在一大片卡片里看不出停在哪
  element.classList.add("medal-anchor-flash");
  window.setTimeout(() => element.classList.remove("medal-anchor-flash"), 1600);

  const scrollY = window.scrollY;
  const top = element.getBoundingClientRect().top;
  window.setTimeout(() => {
    if (!element.isConnected || window.scrollY !== scrollY) return;
    if (Math.abs(element.getBoundingClientRect().top - top) < 4) return;
    element.scrollIntoView({ block: "start" });
  }, 500);
}

/** 正在进行的定位；新的锚点来了就作废前一次（它可能还在等渲染） */
let anchorRun = 0;
/** 锚点落在尚未解锁的加密奖章内时暂存 hash，用户解锁后自动补跳 */
let pendingHiddenHash: string | null = null;

async function applyAnchor() {
  const anchor = parseMedalAnchor(window.location.hash);
  if (!anchor) return;
  if (!data.value) return; // 数据还没到：watch 里会再来一次
  const target = resolveMedalAnchor(medalMetaData.value, anchor);
  if (!target) {
    console.warn(
      `[MedalList] 锚点找不到对应内容：${formatMedalAnchor(anchor)}`,
    );
    return;
  }

  const run = ++anchorRun;
  expandedCategories.value[target.category] = true;
  await nextTick();
  if (run !== anchorRun) return;

  const lockedHidden =
    target.category === HIDDEN_CATEGORY_NAME && !hiddenCatUnlocked.value;
  let element = findAnchorElement(target.selector);
  // 目标在锁定的加密奖章里：不清空用户筛选，先回退滚动到分类面板提示解锁
  if (!element && lockedHidden) {
    pendingHiddenHash = window.location.hash;
    element = findAnchorElement([[CATEGORY_ATTRIBUTE, target.category]]);
    if (element) scrollToAnchor(element);
    return;
  }
  pendingHiddenHash = null;

  // 目标被筛掉了：锚点是用户明确要来的地方，清掉筛选再找
  if (!element && hasActiveFilter.value) {
    filterSelection.value = createMedalFilterSelection();
    await nextTick();
    element = findAnchorElement(target.selector);
  }
  if (run !== anchorRun || !element) return;
  scrollToAnchor(element);
}

onMounted(applyAnchor);
useEventListener("hashchange", applyAnchor);
watch(data, applyAnchor);
watch(hiddenCatUnlocked, (unlocked) => {
  if (
    unlocked &&
    pendingHiddenHash &&
    window.location.hash === pendingHiddenHash
  ) {
    pendingHiddenHash = null;
    applyAnchor();
  }
});
</script>

<template>
  <AkScope ref="widget" class="ak-not-prose medal-list-root" :theme="prtstheme">
    <AkCard class="medal-list border-none">
      <template #header>
        <div
          class="flex flex-row items-center justify-between bg-gradient-to-r px-1 py-1.5"
        >
          <div class="flex flex-row items-center">
            <img
              :src="getImagePath('图标_光荣之路.svg')"
              class="pog-icon mr-2.5 transition-all"
              width="25"
            />
            光荣之路
          </div>
          <div>
            <AkTooltip>
              <template #trigger>
                <AkButton
                  size="sm"
                  variant="ghost"
                  class="px-1"
                  aria-label="绝版标志"
                  :aria-pressed="showDeprecateBadge"
                  @click="toggleDeprecateBadge()"
                >
                  <span
                    v-if="showDeprecateBadge"
                    class="mdi mdi-minus-circle text-2xl"
                  />
                  <span
                    v-else
                    class="mdi mdi-minus-circle-off-outline text-2xl"
                  />
                </AkButton>
              </template>
              点击{{ showDeprecateBadge ? "隐藏" : "显示" }}【绝版】标志
            </AkTooltip>
            <AkPopover
              placement="bottom-end"
              class="medallist-status"
              trigger="hover"
            >
              <template #trigger>
                <AkButton
                  size="sm"
                  variant="ghost"
                  class="px-1"
                  aria-label="蚀刻章统计"
                >
                  <span class="mdi mdi-chart-bar text-2xl" />
                </AkButton>
              </template>
              <MedalStats :medal-meta-data="filteredMedalData" />
            </AkPopover>
          </div>
        </div>
      </template>
      <FilterPanel
        :filters="MEDAL_FILTERS"
        :selection="filterSelection"
        @toggle="toggleFilter"
        @clear="clearFilter"
      />
    </AkCard>
    <!-- 展开状态在 expandedCategories 里（默认收起，锚点会把它打开）；data-medal-category 是锚点落点。
         model-value 要给布尔值：AkPanel 的默认值是「展开」，传 undefined 会被当成展开 -->
    <AkPanel
      v-for="cate in filteredMedalData.category"
      :key="cate.name"
      :model-value="!!expandedCategories[cate.name]"
      :name="cate.name"
      :data-medal-category="cate.name"
      collapsible
      title-tag="h3"
      :class="['mb-0', { 'has-subcategory': !!!cate.subCategory._only }]"
      @update:model-value="
        (open: boolean) => (expandedCategories[cate.name] = open)
      "
    >
      <template #header>
        <span :id="cate.name" />
        <div v-if="cate.name !== HIDDEN_CATEGORY_NAME">
          {{ `${cate.name} (${formatMedalCounts(cateNums[cate.name])})` }}
        </div>
        <!-- 收起时藏起来；展开（点标题栏或锚点）才显示名称与计数 -->
        <div v-else class="color-orange-600">
          {{
            expandedCategories[cate.name]
              ? `${cate.name} (${formatMedalCounts(cateNums[cate.name])})`
              : "？？？(??)"
          }}
        </div>
        <div v-if="isMobile" class="ak-fs-xs font-normal">{{ cate.desc }}</div>
      </template>
      <template #header-extra>
        <div v-if="!isMobile" class="ak-fs-xs">{{ cate.desc }}</div>
      </template>
      <template v-if="expandedCategories[cate.name]">
        <AkCard
          v-if="cate.extraDesc"
          segmented
          :class="[{ 'mb-2': !!cate.subCategory._only }]"
        >
          <template #header>
            <div
              :class="[
                { 'color-orange-600': cate.extraDesc[0] === 'alert-circle' },
              ]"
            >
              <span :class="['mdi', `mdi-${cate.extraDesc[0]}`]" />
              {{ cate.extraDesc[1] }}
            </div>
          </template>
          <div class="ak-fs-sm" v-html="cate.extraDesc[2]" />
        </AkCard>
        <AkEmpty
          v-if="cate.name === HIDDEN_CATEGORY_NAME && !hiddenCatUnlocked"
          title="以下内容需要验证权限后查阅"
        >
          <template #icon>
            <span class="ak-empty__icon mdi mdi-lock font-size-3rem" />
          </template>
          <template #extra>
            <AkButton
              size="sm"
              variant="primary"
              @click="hiddenCatUnlocked = true"
              ><span class="mdi mdi-key-variant" />&nbsp;移除加密</AkButton
            >
          </template>
        </AkEmpty>
        <div v-if="cate.name !== HIDDEN_CATEGORY_NAME || hiddenCatUnlocked">
          <div v-if="cateNums[cate.name].medal > 0">
            <div v-if="!!cate.subCategory._only">
              <div class="mdl-cards">
                <MedalComponent
                  v-for="medalId in cate.subCategory._only.medal"
                  :key="medalId"
                  :data-medal-id="medalId"
                  :medal-data="filteredMedalData.medal[medalId]"
                  :show-deprecate-badge="showDeprecateBadge"
                  :mini-medal-data="
                    preMedalDataMap[medalId] ?? EMPTY_MINI_MEDALS
                  "
                  class="h-auto w-full"
                />
              </div>
              <div class="mdl-cards">
                <MedalGroupComponent
                  v-for="medalGroupId in cate.subCategory._only.medalGroup"
                  :key="medalGroupId"
                  :data-medal-group-id="medalGroupId"
                  :group-data="filteredMedalData.medalGroup[medalGroupId]"
                  :medal-data-list="groupMedalDataListMap[medalGroupId]"
                  :show-deprecate-badge="showDeprecateBadge"
                  :deprecate-text="
                    filteredMedalData.medalGroup[medalGroupId].deprecateType
                      ? medalMetaData.groupDeprecateType[
                          filteredMedalData.medalGroup[medalGroupId]
                            .deprecateType
                        ]
                      : ''
                  "
                  :open-as-dialog="true"
                  class="h-auto w-full"
                />
              </div>
            </div>
            <div v-else>
              <div
                v-for="subcate in cate.subCategory"
                :key="subcate.name"
                :data-medal-category="cate.name"
                :data-medal-subcategory="subcate.name"
              >
                <AkPanel
                  v-if="subCateNums[cate.name][subcate.name].medal > 0"
                  class="subcategory-container"
                >
                  <template #header>
                    <h4 class="subcategory-title">
                      {{
                        `${subcate.name} (${formatMedalCounts(
                          subCateNums[cate.name][subcate.name],
                        )})`
                      }}
                    </h4>
                    <div v-if="isMobile" class="ak-fs-xs font-normal">
                      {{ subcate.desc }}
                    </div>
                  </template>
                  <template #header-extra>
                    <div v-if="!isMobile" class="ak-fs-xs">
                      {{ subcate.desc }}
                    </div>
                  </template>
                  <div class="mdl-cards">
                    <MedalComponent
                      v-for="medalId in subcate.medal"
                      :key="medalId"
                      :data-medal-id="medalId"
                      :medal-data="filteredMedalData.medal[medalId]"
                      :show-deprecate-badge="showDeprecateBadge"
                      :mini-medal-data="
                        preMedalDataMap[medalId] ?? EMPTY_MINI_MEDALS
                      "
                      class="h-auto w-full"
                    />
                  </div>
                  <div class="mdl-cards">
                    <MedalGroupComponent
                      v-for="medalGroupId in subcate.medalGroup"
                      :key="medalGroupId"
                      :data-medal-group-id="medalGroupId"
                      :group-data="filteredMedalData.medalGroup[medalGroupId]"
                      :medal-data-list="groupMedalDataListMap[medalGroupId]"
                      :show-deprecate-badge="showDeprecateBadge"
                      :deprecate-text="
                        filteredMedalData.medalGroup[medalGroupId].deprecateType
                          ? medalMetaData.groupDeprecateType[
                              filteredMedalData.medalGroup[medalGroupId]
                                .deprecateType
                            ]
                          : ''
                      "
                      :open-as-dialog="true"
                      class="h-auto w-full"
                    />
                  </div>
                </AkPanel>
              </div>
            </div>
          </div>
          <AkEmpty v-else title="什么都没有">
            <template #icon>
              <span class="ak-empty__icon mdi mdi-inbox font-size-3rem" />
            </template>
            试着调整一下过滤器？
          </AkEmpty>
        </div>
      </template>
    </AkPanel>
  </AkScope>
</template>

<style lang="scss" scoped>
// 别的皮肤上根节点带 data-theme（见 useHostTheme），设计系统会连画布底色一起铺；这里嵌在宿主正文里，不要那块底
.medal-list-root.ak-scope[data-theme] {
  background-color: transparent;
}

:deep(a) {
  color: var(--ak-link);
}
:deep(a:hover) {
  color: var(--ak-link-hover);
}
:deep(ul) {
  margin: 0;
  padding-left: 25px;
}

.pog-icon {
  filter: brightness(0);
}

// 每张卡至少 400px，放得下就两列，最多两列（列宽不小于一半）；看卡片区自己的宽度，不看视口
.mdl-cards {
  display: grid;
  grid-template-columns: repeat(
    auto-fit,
    minmax(min(100%, max(400px, 50% - var(--ak-space-1))), 1fr)
  );
  gap: var(--ak-space-1);

  // 单章和套组各占一个网格，中间留同样的缝
  &:not(:empty) + &:not(:empty) {
    margin-top: var(--ak-space-1);
  }
}

.medal-list :deep(> .ak-card__body) {
  padding: 0;
}

.medallist-status :deep(> .ak-popover--bottom-end) {
  max-width: unset;
  padding: 0;
}

.has-subcategory :deep(> .ak-panel__body) {
  padding: 0;
}

.subcategory-container {
  margin-bottom: 0;
}

// 别的皮肤给正文 h4 的外边距、内边距和行高在这里清掉
.subcategory-title {
  margin: 0;
  padding: 0;
  line-height: inherit;
}

.subcategory-container :deep(> .ak-panel__head) {
  --ak-accent: #707070;
  min-height: 30px;
}

html.skin-theme-clientpref-night {
  .pog-icon {
    filter: brightness(100);
  }
}

@media (prefers-color-scheme: dark) {
  html.skin-theme-clientpref-os {
    .pog-icon {
      filter: brightness(100);
    }
  }
}
</style>

<style lang="scss">
/*
 * 锚点落点（见 anchors.ts）。这两条不写进 scoped：落点属性 / class 挂在子组件
 * （AkPanel、奖章卡、套组卡）的根节点上，用 widget 自己的根 .medal-list-root 圈范围。
 */
.medal-list-root
  :is(
    [data-medal-category],
    [data-medal-subcategory],
    [data-medal-id],
    [data-medal-group-id]
  ) {
  /* 翻页 / 跳转别停到吸顶页眉底下（同道具一览、干员一览） */
  scroll-margin-top: var(--ak-space-3);

  .skin-arknights & {
    scroll-margin-top: calc(var(--ak-header-h) + var(--ak-space-3));
  }
}

/* 锚点落点短暂描一圈，免得落进一大片卡片里看不出是哪一张 */
.medal-list-root .medal-anchor-flash {
  animation: medal-anchor-flash 1.6s ease-out;
}

@keyframes medal-anchor-flash {
  from {
    box-shadow: 0 0 0 2px var(--ak-accent);
  }

  to {
    box-shadow: 0 0 0 2px transparent;
  }
}
</style>
