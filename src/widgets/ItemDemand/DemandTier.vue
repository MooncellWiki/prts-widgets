<script setup lang="ts">
import { computed } from "vue";

import DemandOperator from "./DemandOperator.vue";
import DemandParts from "./DemandParts.vue";
import { describeDemand, type DemandUse, type Tier } from "./data";

const props = defineProps<{
  tier: Tier;
  use: DemandUse;
  columns: number;
  keyword: string;
}>();

const rows = computed(() =>
  props.tier.operators.map((operator) => ({
    operator,
    parts: describeDemand(operator, props.use),
  })),
);
// 技巧概要这类道具一档几十上百人用法全一样，只在档首写一遍。
const common = computed(() => {
  if (rows.value.length <= props.columns) return;
  const [first, ...rest] = rows.value.map(({ parts }) => parts);
  const key = JSON.stringify(first);
  return first.length && rest.every((parts) => JSON.stringify(parts) === key)
    ? first
    : undefined;
});
</script>

<template>
  <section
    class="demand-tier"
    :aria-label="`每人 ${tier.count} 个，${rows.length} 名干员`"
  >
    <div class="demand-tier__head" aria-hidden="true">
      <span class="demand-tier__count"
        ><small>×</small>{{ tier.count.toLocaleString("zh-CN") }}</span
      >
      <span class="demand-tier__size">{{ rows.length }} 名</span>
    </div>
    <div class="demand-tier__body">
      <p v-if="common" class="demand-tier__common">
        <DemandParts :parts="common" />
      </p>
      <ul class="demand-tier__list">
        <li v-for="{ operator, parts } in rows" :key="operator.charId">
          <DemandOperator
            :operator="operator"
            :parts="common ? [] : parts"
            :keyword="keyword"
          />
        </li>
      </ul>
    </div>
  </section>
</template>

<style scoped lang="scss">
.demand-tier {
  display: grid;
  grid-template-columns: 64px minmax(0, 1fr);

  + .demand-tier {
    border-top: 1px solid var(--ak-border-subtle);
  }
}

// 往下翻长档时，用量一直看得见。
.demand-tier__head {
  position: sticky;
  top: 0;
  align-self: start;
  padding: 9px 0 9px var(--ak-space-3);
  line-height: 1.2;

  .skin-arknights & {
    top: var(--ak-header-h);
  }
}

// 成列比较的数用正文字体 + 等宽数字，不用 Bender。
.demand-tier__count {
  display: block;
  font: 700 var(--ak-fs-body-lg) / 1.1 var(--ak-font-body);
  font-variant-numeric: tabular-nums;

  > small {
    margin-right: 1px;
    color: var(--ak-fg-muted);
    font-size: 0.7em;
    font-weight: 400;
  }
}

.demand-tier__size {
  color: var(--ak-fg-muted);
  font-size: var(--ak-fs-xs);
}

.demand-tier__body {
  min-width: 0;
  padding: 2px 2px 2px 0;
}

.demand-tier__common {
  display: flex;
  flex-wrap: wrap;
  column-gap: 0.7em;
  margin: 0;
  padding: 4px 6px 1px;
  color: var(--ak-fg-secondary);
  font-size: var(--ak-fs-xs);
  line-height: 1.4;
}

.demand-tier__list {
  display: grid;
  grid-template-columns: repeat(var(--demand-columns), minmax(0, 1fr));
  margin: 0;
  padding: 0;
  list-style: none;

  > li {
    margin: 0;
  }
}

// 窄：用量改成一条横的档首，名单用满整宽。
.demand--narrow {
  .demand-tier {
    grid-template-columns: minmax(0, 1fr);
  }

  .demand-tier__head {
    z-index: 1;
    display: flex;
    align-items: baseline;
    gap: var(--ak-space-2);
    padding: 3px var(--ak-space-2);
    background: var(--ak-bg-surface-2);
  }

  .demand-tier__count {
    font-size: var(--ak-fs-body);
  }

  .demand-tier__body {
    padding: 2px 0;
  }
}

.demand--three-up .demand-tier__body {
  padding-right: 2px;
}
</style>
