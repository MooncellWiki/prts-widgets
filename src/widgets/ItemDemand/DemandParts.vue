<script setup lang="ts">
import type { DemandPart } from "./data";

defineProps<{ parts: DemandPart[] }>();
</script>

<template>
  <span v-for="part in parts" :key="part.label" class="demand-part">
    {{ part.label
    }}<template v-if="part.amount">
      {{ " " }}<b>{{ part.amount }}</b>
    </template>
  </span>
</template>

<style scoped lang="scss">
.demand-part {
  white-space: nowrap;

  .demand--narrow .demand-op & {
    white-space: normal;
  }

  > b {
    color: var(--ak-fg-secondary);
    font-weight: 600;
    font-variant-numeric: tabular-nums;
  }
}

@media print {
  .demand-part {
    white-space: normal;
  }
}
</style>
