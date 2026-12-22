<script setup lang="ts">
import { AkStat, AkStatRow } from "@mooncellwiki/prts-design-vue";

import DemandGlyph from "./DemandGlyph.vue";

import type { Demand } from "./data";

defineProps<{ demand: Demand }>();
</script>

<template>
  <AkStatRow class="demand-summary" role="group" aria-label="全体干员材料需求">
    <AkStat
      v-for="{ kind, count } in demand.breakdown"
      :key="kind"
      inline
      :class="{ 'is-zero': count === 0 }"
      :value="count.toLocaleString('zh-CN')"
    >
      <template #label><DemandGlyph :kind="kind" /></template>
    </AkStat>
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
  padding-block: var(--ak-space-2);
  background: var(--ak-bg-surface);
  white-space: nowrap;

  .ak-stat {
    justify-content: center;
    padding-inline: var(--ak-space-1);
  }

  .ak-stat + .ak-stat {
    border-left: 1px solid var(--ak-border);
  }

  :deep(.ak-stat__label) {
    font: 500 var(--ak-fs-xs) / 1.3 var(--ak-font-body);
    letter-spacing: normal;
  }

  :deep(.ak-stat__value) {
    font-size: var(--ak-fs-body-lg);
  }

  .is-zero :deep(.ak-stat__label),
  .is-zero :deep(.ak-stat__value) {
    color: var(--ak-fg-subtle);
  }

  .is-zero .demand-glyph {
    opacity: 0.35;
  }

  .demand-total {
    align-self: stretch;
    margin-block: calc(-1 * var(--ak-space-2));
    padding-block: var(--ak-space-2);
    background: var(--ak-bg-inverse);
    color: var(--ak-fg-inverse);

    :deep(.ak-stat__label),
    :deep(.ak-stat__value) {
      color: inherit;
    }
  }
}

.demand--narrow {
  .demand-summary.ak-stat-row {
    .ak-stat {
      flex-direction: column;
      align-items: center;
      gap: 2px;
    }

    :deep(.ak-stat__label) {
      font-size: max(10px, var(--ak-fs-cjk-min));
    }
  }
}

.demand--two-columns {
  .demand-summary :deep(.ak-stat__value) {
    font-size: var(--ak-fs-body);
  }
}
</style>
