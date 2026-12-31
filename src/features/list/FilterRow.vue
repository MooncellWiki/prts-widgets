<script setup lang="ts">
import { useId } from "vue";

/**
 * 一行筛选 = 标签列 + 选项。选中后标签左缘出青条、露出「清除」；
 * 不设「全选」（全选与不选筛出的是同一批）。
 *
 * 几行放在同一个两列网格里，标签列用 subgrid 对齐。窄排布（标签在上、选项在下）跟着祖先上的 .list--narrow。
 */
withDefaults(
  defineProps<{
    title: string;
    /** 这一行有选中的选项 */
    active?: boolean;
    /** 出「清除」链接；没有选中时只藏不撤，标签列的宽度不随选中跳动 */
    clearable?: boolean;
  }>(),
  { active: false, clearable: true },
);

defineEmits<{ clear: [] }>();

defineSlots<{
  /** 选项 / 控件 */
  default?: () => unknown;
  /** 标签下面另起一行的控件（如「同时满足」），窄排布时和标签排在一行 */
  label?: () => unknown;
}>();

const id = useId();
</script>

<template>
  <div
    :class="['list-row', { 'has-active': active }]"
    role="group"
    :aria-labelledby="id"
  >
    <div class="list-row__label">
      <span :id="id">{{ title }}</span>
      <div v-if="$slots.label" class="list-row__extra">
        <slot name="label" />
      </div>
      <button
        v-if="clearable"
        type="button"
        class="list-row__clear"
        :aria-label="`清除「${title}」的选择`"
        @click="$emit('clear')"
      >
        清除
      </button>
    </div>
    <div class="list-row__opts"><slot /></div>
  </div>
</template>

<style scoped lang="scss">
.list-row {
  display: grid;
  // 不认 subgrid 的浏览器各行自己定宽
  grid-template-columns: max-content minmax(0, 1fr);
  grid-column: 1 / -1;

  @supports (grid-template-columns: subgrid) {
    grid-template-columns: subgrid;
  }

  & + & {
    border-top: 1px solid var(--ak-border);
  }

  &__label {
    display: grid;
    grid-template-columns: auto auto;
    justify-content: start;
    align-items: baseline;
    align-content: start;
    gap: var(--ak-space-1) 10px;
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

  &__extra {
    order: 1;
    grid-column: 1 / -1;
    font-weight: 500;
    color: var(--ak-fg-secondary);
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

  &:not(.has-active) &__clear {
    visibility: hidden;
  }

  &__opts {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
    padding: var(--ak-space-2) var(--ak-space-3) var(--ak-space-2) 0;
    min-width: 0;
  }

  .list--narrow & {
    grid-template-columns: minmax(0, 1fr);

    &__label {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--ak-space-1) var(--ak-space-3);
      padding: var(--ak-space-2) var(--ak-space-3) 0 var(--ak-space-2);
      white-space: normal;
    }

    &__extra {
      order: 0;
    }

    &__opts {
      padding: var(--ak-space-2) var(--ak-space-3) 10px
        calc(var(--ak-space-2) + var(--ak-bar-w));
    }

    // 青条接着往下画满一行
    &.has-active > .list-row__opts {
      box-shadow: inset var(--ak-bar-w) 0 0 var(--ak-accent);
    }
  }
}
</style>
