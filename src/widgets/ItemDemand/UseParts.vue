<script setup lang="ts">
import type { UsePart } from "./demand";

/** 一串用途：「精英化 ×10」「专精 0 / 3 / 7」 */
defineProps<{ parts: UsePart[] }>();
</script>

<template>
  <template v-for="part in parts" :key="part.label">
    <span class="dm-part"
      >{{ part.label
      }}<template v-if="part.value">
        <b>{{ part.value }}</b></template
      ></span
    ><span v-if="part.shared">三种形态共用</span>
  </template>
</template>

<style scoped lang="scss">
.dm-part {
  white-space: nowrap;

  // 手机三列：放不下的用量落到下一行
  .dm--tight .dm-op & {
    white-space: normal;
  }

  > b {
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    color: var(--ak-fg-secondary);
  }
}
</style>
