<script setup lang="ts">
import { computed, nextTick, ref, watch } from "vue";

import {
  AkInputNumber,
  AkPanel,
  AkProgress,
} from "@mooncellwiki/prts-design-vue";

const props = defineProps<{
  /** 「起始」/「目标」 */
  title: string;
  maxLevel: number;
  levelMaxExp: number;
}>();

// 输入框清空时是 null，照样交给父组件：它靠这个判断「还没填完」（isInvalid）
const level = defineModel<number | null>("level", { required: true });
const exp = defineModel<number | null>("exp", { required: true });

const percentage = computed(
  () => ((exp.value ?? 0) / props.levelMaxExp) * 100 || 0,
);

/** 经验填满会升一级并归零（父组件的 expInputChange）。原来就是 0 时传给输入框的值没变、它不会刷新，所以先给填的值，下一拍再换成真正的值 */
const shownExp = ref(exp.value);
watch(exp, (value) => (shownExp.value = value));
const handleExpUpdate = async (value: number | null | undefined) => {
  shownExp.value = value ?? null;
  exp.value = value ?? null;
  await nextTick();
  shownExp.value = exp.value;
};
</script>

<template>
  <AkPanel class="soec-level" :title="title">
    <div class="soec-level__row">
      <span>等级</span>
      <AkInputNumber
        v-model="level"
        :min="1"
        :max="maxLevel"
        :label="`${title}等级`"
      />
      <span class="soec-level__max">/ {{ maxLevel }}</span>
    </div>
    <template v-if="level !== maxLevel">
      <div class="soec-level__row">
        <span>经验</span>
        <AkInputNumber
          :model-value="shownExp"
          :min="0"
          :max="levelMaxExp"
          :label="`${title}经验`"
          @update:model-value="handleExpUpdate"
        />
        <span class="soec-level__max">/ {{ levelMaxExp }}</span>
      </div>
      <AkProgress :percentage="percentage" variant="yellow" label="本级进度">
        {{ percentage.toFixed(2) }}%
      </AkProgress>
    </template>
    <template v-else>
      <div class="soec-level__row">
        <span>经验</span>
        <AkInputNumber
          :model-value="null"
          placeholder="MAX"
          disabled
          :label="`${title}经验`"
        />
      </div>
      <slot>
        <AkProgress :percentage="100" variant="yellow" label="本级进度">
          MAX
        </AkProgress>
      </slot>
    </template>
  </AkPanel>
</template>

<style scoped lang="scss">
.soec-level {
  margin: 0;

  :deep(.ak-panel__body) {
    display: flex;
    flex-direction: column;
    gap: var(--ak-space-3);
  }

  &__row {
    display: flex;
    align-items: center;
    gap: var(--ak-space-3);
    font-size: var(--ak-fs-sm);

    > :first-child {
      flex: none;
      color: var(--ak-fg-secondary);
    }

    :deep(.ak-number) {
      flex: 1;
      height: 36px;

      > input {
        flex: 1;
        min-width: 0;
        font-size: var(--ak-fs-body);
      }
    }
  }

  // 两行的上限对齐，输入框等宽
  &__max {
    flex: none;
    min-width: 5em;
    color: var(--ak-fg-muted);
    font-variant-numeric: tabular-nums;
  }
}
</style>
