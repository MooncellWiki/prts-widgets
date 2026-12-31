<script setup lang="ts">
import type { CvIndexItem } from "./model";

defineProps<{
  items: CvIndexItem[];
  label: string;
  /** 按姓名分组：列全 26 个字母，没有人的置灰 */
  az: boolean;
  /** 现在看到第几组 */
  current: number;
}>();

const emit = defineEmits<{
  jump: [group: number];
}>();
</script>

<template>
  <nav class="cv-index" :class="{ 'cv-index--az': az }" :aria-label="label">
    <button
      v-for="item in items"
      :key="item.label"
      type="button"
      :disabled="item.group < 0"
      :aria-current="
        item.group >= 0 && item.group === current ? true : undefined
      "
      @click="emit('jump', item.group)"
    >
      {{ item.label }}
    </button>
  </nav>
</template>

<style scoped lang="scss">
// 跳转条：A–Z（或几名干员、哪种语言），往下翻时吸顶，标出现在看到哪一组。
// 26 个字母都列出来，换语言时位置不变；一行放不下时排成两行 13 个（--cv-az），375 宽的手机上每个约 25×26。
.cv-index {
  position: sticky;
  top: var(--cv-host-top);
  z-index: 2;
  display: flex;
  flex-wrap: wrap;
  gap: 0 2px;
  padding: 3px var(--ak-space-3);
  border-bottom: 1px solid var(--ak-border);
  background: var(--ak-bg-surface);

  > button {
    min-width: 0;
    height: 26px;
    margin: 0;
    padding: 0 var(--ak-space-2);
    border: 0;
    background: none;
    color: var(--ak-fg-secondary);
    font: 700 13px/26px var(--ak-font-body);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
    cursor: pointer;

    &:hover {
      background: var(--ak-bg-hover);
      color: var(--ak-link);
    }

    &:focus-visible {
      outline: 2px solid var(--ak-focus);
      outline-offset: -2px;
    }

    &[aria-current] {
      background: var(--ak-accent);
      color: var(--ak-accent-fg);
    }

    &:disabled {
      background: none;
      color: var(--ak-fg-subtle);
      font-weight: 400;
      cursor: default;
    }
  }
}

.cv-index--az {
  display: grid;
  grid-template-columns: repeat(var(--cv-az, 26), minmax(0, 32px));
  gap: 0;

  > button {
    padding: 0;
    text-align: center;
  }
}

.cv--narrow .cv-index {
  padding-inline: var(--ak-space-2);
}

@media print {
  .cv-index {
    display: none;
  }
}
</style>
