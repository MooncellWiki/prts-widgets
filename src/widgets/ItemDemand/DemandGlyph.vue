<script setup lang="ts">
import { computed } from "vue";

import { AkIcon } from "@mooncellwiki/prts-design-vue";

import { TORAPPU_ENDPOINT } from "@/utils/consts";

import type { DemandKind } from "./data";

const props = defineProps<{ kind: DemandKind }>();
const meta = computed(
  () =>
    ({
      elite: {
        label: "精英化",
        src: `${TORAPPU_ENDPOINT}/assets/elite_icon/elite_2.png`,
      },
      skill: { label: "技能 1→7" },
      mastery: {
        label: "技能专精",
        src: `${TORAPPU_ENDPOINT}/assets/specialized_icon/specialized_tiny_1.png`,
      },
      module: { label: "模组" },
    })[props.kind],
);
</script>

<template>
  <span
    class="demand-glyph"
    :data-kind="kind"
    :title="meta.label"
    :aria-label="meta.label"
    role="img"
  >
    <img v-if="meta.src" class="ak-glyph" :src="meta.src" alt="" />
    <AkIcon v-else-if="kind === 'module'" name="grid" />
    <span v-else class="demand-glyph__level" aria-hidden="true">1→7</span>
  </span>
</template>

<style scoped lang="scss">
.demand-glyph {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 20px;
  color: var(--ak-fg-muted);

  img {
    width: 20px;
    height: 20px;
    object-fit: contain;
  }

  &[data-kind="elite"] img {
    width: 22px;
    height: 18px;
  }

  &[data-kind="module"] .ak-icon {
    width: 18px;
    height: 18px;
  }

  &[data-kind="skill"] {
    width: 30px;
  }
}

.demand-glyph__level {
  font: 700 var(--ak-fs-xs) / 1 var(--ak-font-label);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
</style>
