<script setup lang="ts">
import {
  AkItem,
  AkProgress,
  AkStat,
  AkStatRow,
} from "@mooncellwiki/prts-design-vue";

import { media } from "@/utils/charImage";

import type { Demand } from "./data";

defineProps<{ item: string; demand: Demand }>();
</script>

<template>
  <div class="demand-summary">
    <div class="demand-total ak-inverse ak-halftone">
      <AkItem
        :name="item"
        :src="media(`道具_带框_${item}.png`)"
        :tip="false"
        aria-hidden="true"
      />
      <span>{{ item }}<span class="demand-label">总需求</span></span>
      <strong class="ak-num">{{ demand.total.toLocaleString("zh-CN") }}</strong>
    </div>
    <AkStatRow class="demand-stats">
      <div v-for="{ label, count } in demand.breakdown" :key="label">
        <AkStat :label="label" :value="count.toLocaleString('zh-CN')" />
        <AkProgress
          size="sm"
          aria-hidden="true"
          :percentage="demand.total ? (count / demand.total) * 100 : 0"
        />
      </div>
    </AkStatRow>
  </div>
</template>

<style scoped lang="scss">
.demand-summary {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  background: var(--ak-bg-surface);
}

.demand-total {
  --ak-halftone-color: color-mix(in srgb, currentColor 16%, transparent);

  display: grid;
  grid-template-columns: auto 1fr;
  align-items: center;
  gap: var(--ak-space-1) var(--ak-space-3);
  padding: var(--ak-space-3) var(--ak-space-5);
  font-size: var(--ak-fs-sm);
  line-height: 1.3;

  .ak-item {
    grid-row: span 2;
  }

  strong {
    font-size: var(--ak-fs-h1);
    line-height: 1;
  }
}

.demand-label {
  display: inline-block;
  margin-left: var(--ak-space-2);
  font-size: var(--ak-fs-xs);
  opacity: 0.8;
}

.demand-stats.ak-stat-row {
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: var(--ak-space-5);
  align-items: center;
  border: 1px solid var(--ak-border);
  padding: var(--ak-space-3) var(--ak-space-5);

  .ak-stat {
    min-width: 0;
    padding: 0;
    border: 0;
    gap: var(--ak-space-1);
    margin-bottom: var(--ak-space-2);
  }

  :deep(.ak-stat__label) {
    font: 500 var(--ak-fs-xs) / 1.3 var(--ak-font-body);
    letter-spacing: normal;
  }
}

@container (max-width: 42rem) {
  .demand-summary {
    grid-template-columns: minmax(0, 1fr);
  }

  .demand-total {
    grid-template-columns: auto minmax(0, 1fr) auto;
    padding: var(--ak-space-2) var(--ak-space-3);

    .ak-item {
      grid-row: auto;
      --_s: 48px;
    }
  }

  .demand-stats.ak-stat-row {
    gap: var(--ak-space-3);
    padding: var(--ak-space-3);

    :deep(.ak-stat__value) {
      font-size: var(--ak-fs-h3);
    }
  }
}

@container (max-width: 21rem) {
  .demand-label {
    display: block;
    margin-left: 0;
  }

  .demand-stats.ak-stat-row {
    grid-template-columns: repeat(2, minmax(0, 1fr));

    .ak-stat {
      flex-direction: row;
      justify-content: space-between;
      align-items: baseline;
    }
  }
}
</style>
