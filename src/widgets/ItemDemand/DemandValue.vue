<script setup lang="ts">
defineProps<{
  value: number;
  shared?: boolean;
}>();
</script>

<template>
  <span class="demand-value" :class="{ 'is-zero': value === 0 }">
    {{ value }}
    <small
      v-if="shared"
      class="demand-shared"
      title="技能 1→7 与术师阿米娅共享，汇总仅计一次"
      >共享</small
    >
  </span>
</template>

<style scoped lang="scss">
.demand-value {
  display: inline-flex;
  align-items: baseline;
  gap: 2px;
  color: var(--ak-link);
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;

  &.is-zero {
    color: var(--ak-fg-subtle);
    font-weight: 400;
  }
}

.demand-shared {
  margin-left: var(--ak-space-1);
  padding: 1px 3px;
  background: var(--ak-bg-surface-3);
  color: var(--ak-fg-muted);
  font-size: max(10px, var(--ak-fs-cjk-min));
  font-weight: 500;
  line-height: 1.3;
}
</style>
