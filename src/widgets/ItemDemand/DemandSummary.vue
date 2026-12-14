<script setup lang="ts">
import { AkStat, AkStatRow } from "@mooncellwiki/prts-design-vue";

import type { Demand } from "./data";

defineProps<{ demand: Demand }>();
</script>

<template>
  <AkStatRow class="demand-summary" role="group" aria-label="全体干员材料需求">
    <AkStat
      v-for="{ label, count } in demand.breakdown"
      :key="label"
      inline
      :class="{ 'is-zero': count === 0 }"
      :label="label"
      :value="count.toLocaleString('zh-CN')"
    />
    <AkStat
      class="demand-total"
      inline
      label="总计"
      :value="demand.total.toLocaleString('zh-CN')"
    />
  </AkStatRow>
</template>

<style scoped lang="scss">
.demand-summary.ak-stat-row {
  grid-template-columns: repeat(5, minmax(max-content, 1fr));
  gap: 0;
  padding-block: var(--ak-space-3);
  background: var(--ak-bg-surface);
  white-space: nowrap;

  .ak-stat {
    justify-content: center;
    padding-inline: 3px;
  }

  .ak-stat + .ak-stat {
    border-left: 1px solid var(--ak-border);
  }

  :deep(.ak-stat__label) {
    font: 500 var(--ak-fs-sm) / 1.3 var(--ak-font-body);
    letter-spacing: normal;
  }

  .is-zero :deep(.ak-stat__label),
  .is-zero :deep(.ak-stat__value) {
    color: var(--ak-fg-subtle);
  }

  .demand-total :deep(.ak-stat__value) {
    color: var(--ak-link);
  }
}

@container (max-width: 42rem) {
  .demand-summary.ak-stat-row {
    padding-block: var(--ak-space-2);

    .ak-stat {
      flex-direction: column;
      align-items: center;
      gap: var(--ak-space-1);
    }

    :deep(.ak-stat__label) {
      font-size: var(--ak-fs-xs);
    }
  }
}

@container (max-width: 21rem) {
  .demand-summary :deep(.ak-stat__value) {
    font-size: var(--ak-fs-body);
  }
}
</style>
