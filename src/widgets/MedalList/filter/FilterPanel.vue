<script setup lang="ts">
import { useId } from "vue";

import { AkChip } from "@mooncellwiki/prts-design-vue";

import type {
  MedalFilterDef,
  MedalFilterId,
  MedalFilterSelection,
} from "../filters";

/**
 * 奖章筛选面板：稀有度 / 特殊属性两行，一行 = 标签列 + 选项芯片（排布同模组一览、密录一览的筛选行）。
 * 选中后标签左缘出青条、露出「清除」；不设「全选」（全选与不选筛出的是同一批）。
 * 选择状态由宿主持有，这里只把点选 / 清除报上去。
 */
const props = defineProps<{
  filters: MedalFilterDef[];
  selection: MedalFilterSelection;
}>();

const emit = defineEmits<{
  toggle: [id: MedalFilterId, value: string];
  clear: [id: MedalFilterId];
}>();

const id = useId();

const selected = (filter: MedalFilterDef, value: string) =>
  props.selection[filter.id].includes(value);
</script>

<template>
  <section class="mdl-filter" aria-label="筛选">
    <div class="mdl-rows">
      <div
        v-for="filter in filters"
        :key="filter.id"
        :class="['mdl-row', { 'has-active': selection[filter.id].length > 0 }]"
        role="group"
        :aria-labelledby="`${id}-${filter.id}`"
      >
        <div class="mdl-row__label">
          <span :id="`${id}-${filter.id}`">{{ filter.title }}</span>
          <button
            type="button"
            class="mdl-row__clear"
            :aria-label="`清除「${filter.title}」的选择`"
            @click="emit('clear', filter.id)"
          >
            清除
          </button>
        </div>
        <div class="mdl-row__opts">
          <AkChip
            v-for="option in filter.options"
            :key="option.value"
            :model-value="selected(filter, option.value)"
            @update:model-value="emit('toggle', filter.id, option.value)"
          >
            {{ option.label }}
          </AkChip>
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped lang="scss">
.mdl-filter {
  margin: 0 0 var(--ak-space-3);
  background: var(--ak-bg-surface);
  border: 1px solid var(--ak-border);
}

// 标签列随最长的标签定宽，各行对齐
.mdl-rows {
  display: grid;
  grid-template-columns: max-content minmax(0, 1fr);

  @media (max-width: 639px) {
    grid-template-columns: minmax(0, 1fr);
  }
}

.mdl-row {
  display: grid;
  grid-template-columns: max-content minmax(0, 1fr);
  grid-column: 1 / -1;

  @supports (grid-template-columns: subgrid) {
    grid-template-columns: subgrid;
  }

  & + & {
    border-top: 1px solid var(--ak-border);
  }

  &__label {
    display: flex;
    align-items: baseline;
    gap: 10px;
    padding: var(--ak-space-3) var(--ak-space-4) var(--ak-space-2)
      var(--ak-space-3);
    border-left: var(--ak-bar-w) solid transparent;
    font-weight: 600;
    font-size: var(--ak-fs-sm);
    line-height: 1.4;
    color: var(--ak-fg-secondary);
    white-space: nowrap;
  }

  &.has-active > &__label {
    border-left-color: var(--ak-accent);
    color: var(--ak-fg);
  }

  &__clear {
    all: unset;
    font-size: var(--ak-fs-xs);
    font-weight: 500;
    color: var(--ak-link);
    cursor: pointer;

    &:hover {
      text-decoration: underline;
    }

    &:focus-visible {
      outline: 2px solid var(--ak-focus);
      outline-offset: 2px;
    }
  }

  // 「清除」横在标签右边；没选中时只藏不撤，标签列的宽度不随选中跳动
  &:not(.has-active) &__clear {
    visibility: hidden;
  }

  &__opts {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
    min-width: 0;
    padding: var(--ak-space-2) var(--ak-space-3) var(--ak-space-2) 0;

    .ak-chip:focus-visible {
      outline: 2px solid var(--ak-focus);
      outline-offset: 2px;
    }
  }

  // 窄排布：标签在上、选项在下
  @media (max-width: 639px) {
    grid-template-columns: minmax(0, 1fr);

    &__label {
      align-items: center;
      gap: var(--ak-space-1) var(--ak-space-3);
      padding: var(--ak-space-2) var(--ak-space-3) 0 var(--ak-space-2);
      white-space: normal;
    }

    &__opts {
      padding: var(--ak-space-2) var(--ak-space-3) 10px
        calc(var(--ak-space-2) + var(--ak-bar-w));
    }

    // 青条接着往下画满一行
    &.has-active > .mdl-row__opts {
      box-shadow: inset var(--ak-bar-w) 0 0 var(--ak-accent);
    }
  }
}
</style>
