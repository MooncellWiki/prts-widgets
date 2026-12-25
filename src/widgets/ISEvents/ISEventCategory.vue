<script setup lang="ts">
import { computed, onMounted, ref, useTemplateRef } from "vue";

import {
  AkButton,
  AkChip,
  AkIcon,
  AkScope,
  AkTab,
  AkTabs,
  AkTooltip,
} from "@mooncellwiki/prts-design-vue";

import { useHostTheme } from "@/utils/useHostTheme";
import { useWidgetLayout } from "@/utils/useWidgetLayout";

import { floorSortStore } from "./store";

const props = defineProps<{
  tabList: string[];
  eventNameList: string[][];
  floorList: string[];
}>();
const curCateTab = ref(props.tabList[0]);
const curEvents = computed(
  () => props.eventNameList[props.tabList.indexOf(curCateTab.value)] ?? [],
);
const theme = useHostTheme();
const { narrow } = useWidgetLayout(useTemplateRef<HTMLElement>("root"));

/** 分类多时页签栏放不下、要横着滚；展开后换成折行排开的全部分类，选一个就收回去 */
const showFullCate = ref(false);

const changeTab = (name: string) => {
  curCateTab.value = name;
  showFullCate.value = false;
};

/** 页签栏没有滚动条：鼠标滚轮直接当横向滚动，滚到头再还给页面 */
const onTabsWheel = (event: WheelEvent) => {
  const bar = (event.currentTarget as HTMLElement).querySelector(".ak-tabs");
  if (!bar || !event.deltaY) return;
  const before = bar.scrollLeft;
  bar.scrollLeft += event.deltaY;
  if (bar.scrollLeft !== before) event.preventDefault();
};

function checkFloorAvil(ename: string) {
  return (
    floorSortStore.floorSort.curFloorTab === 0 ||
    floorSortStore.floorSort.eventFloorList[ename].includes(
      floorSortStore.floorSort.floorList[floorSortStore.floorSort.curFloorTab],
    )
  );
}

onMounted(() => {
  floorSortStore.floorSort.floorList = props.floorList;
});
</script>

<template>
  <h2 id="ISEventNavHeader">事件导航</h2>
  <AkScope class="is-nav-scope ak-not-prose" :theme="theme" data-no-toggle>
    <div ref="root" :class="['is-nav', { 'is-nav--narrow': narrow }]">
      <div class="is-nav__label">分类筛选</div>
      <div class="is-nav__cates">
        <div
          v-if="showFullCate"
          class="is-nav__wrap"
          role="group"
          aria-label="事件分类"
        >
          <AkChip
            v-for="tabName in tabList"
            :key="tabName"
            :model-value="tabName === curCateTab"
            @update:model-value="changeTab(tabName)"
          >
            {{ tabName }}
          </AkChip>
        </div>
        <div v-else class="is-nav__tabs" @wheel="onTabsWheel">
          <AkTabs v-model="curCateTab" label="事件分类">
            <AkTab
              v-for="tabName in tabList"
              :key="tabName"
              :name="tabName"
              :tab="tabName"
            />
          </AkTabs>
        </div>
        <AkButton
          :size="narrow ? 'md' : 'sm'"
          variant="ghost"
          :icon="showFullCate ? 'up' : 'list'"
          :label="showFullCate ? '收起全部分类' : '展开全部分类'"
          :aria-expanded="showFullCate"
          @click="showFullCate = !showFullCate"
        />
      </div>

      <div class="is-nav__label">事件</div>
      <div>
        <div class="is-nav__wrap">
          <AkButton
            v-for="eventName in curEvents"
            :key="eventName"
            :size="narrow ? 'md' : 'sm'"
            :href="`#${eventName}`"
            :disabled="!checkFloorAvil(eventName)"
          >
            <span :class="{ 'is-nav__off': !checkFloorAvil(eventName) }">{{
              eventName
            }}</span>
          </AkButton>
        </div>
        <p class="is-nav__hint">
          可以使用鼠标滚轮或手指拖动来滚动分类栏，或点击
          <AkIcon class="is-nav__icon" name="list" /> 展开所有分类查询。
        </p>
      </div>

      <div class="is-nav__label">
        属层筛选
        <AkTooltip placement="bottom">
          <template #trigger>
            <span class="is-nav__warn" aria-label="数据说明">
              <AkIcon class="is-nav__icon" name="warn" />
            </span>
          </template>
          层数分类中的全部或部分内容为玩家统计数据，PRTS无法保证内容的时效性与准确性
        </AkTooltip>
      </div>
      <div class="is-nav__wrap" role="group" aria-label="属层">
        <AkChip
          v-for="(floorName, index) in floorList"
          :key="floorName"
          :model-value="index === floorSortStore.floorSort.curFloorTab"
          @update:model-value="floorSortStore.floorSort.curFloorTab = index"
        >
          {{ floorName }}
        </AkChip>
      </div>
    </div>
  </AkScope>
</template>

<style scoped lang="scss">
// 别的皮肤上根节点带 data-theme（见 useHostTheme），设计系统会连画布底色一起铺；这里嵌在宿主正文里，不要那块底
.is-nav-scope.ak-scope[data-theme] {
  background-color: transparent;
}

// 标签在左、选项在右；手机排布标签叠在选项上方
.is-nav {
  display: grid;
  grid-template-columns: max-content minmax(0, 1fr);
  gap: var(--ak-space-3) var(--ak-space-4);
  padding: var(--ak-space-4);
  border: 1px solid var(--ak-border);
  background: var(--ak-bg-surface);
  font-size: var(--ak-fs-sm);

  &--narrow {
    grid-template-columns: minmax(0, 1fr);
    gap: var(--ak-space-2);
    padding: var(--ak-space-3);
  }

  &__label {
    display: flex;
    align-items: center;
    align-self: start;
    gap: var(--ak-space-1);
    min-height: 30px;
    color: var(--ak-fg-secondary);
    font-weight: 700;
  }

  &--narrow &__label {
    min-height: 0;

    &:not(:first-child) {
      margin-top: var(--ak-space-2);
    }
  }

  &__cates {
    display: flex;
    align-items: flex-start;
    gap: var(--ak-space-1);
  }

  &__tabs {
    flex: 1;
    min-width: 0;
  }

  &__wrap {
    display: flex;
    flex: 1;
    flex-wrap: wrap;
    gap: var(--ak-space-2);
  }

  // 不在所选层数里出现的事件
  &__off {
    text-decoration: line-through;
  }

  &__hint {
    margin: var(--ak-space-2) 0 0;
    padding: 0;
    color: var(--ak-fg-muted);
    font-size: var(--ak-fs-xs);
  }

  &__icon {
    width: var(--ak-icon-xs);
    height: var(--ak-icon-xs);
    vertical-align: -2px;
  }

  &__warn {
    display: inline-flex;
    color: var(--ak-warning);
    cursor: help;
  }
}
</style>
