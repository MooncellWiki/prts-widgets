<script setup lang="ts">
import { computed } from "vue";

import { AkCard, AkOpCard } from "@mooncellwiki/prts-design-vue";

import { avatar, media } from "@/utils/charImage";
import { professionMap } from "@/utils/utils";

import type { Operator } from "./data";

const props = defineProps<{ operator: Operator }>();
const profession = computed(() => professionMap[props.operator.profession]);
const uses = computed(() => {
  const { elite, skill, mastery, uniequip, sharedSkill } = props.operator;
  return [
    { label: "精英化", count: elite },
    { label: sharedSkill ? "技能 1→7（共享）" : "技能 1→7", count: skill },
    ...mastery.map((count, i) => ({
      label: `S${i + 1} 专精`,
      count,
    })),
    { label: "模组", count: uniequip },
  ].filter(({ count }) => count > 0);
});
</script>

<template>
  <AkCard
    class="demand-card"
    horizontal
    hoverable
    :href="`/w/${encodeURIComponent(operator.name)}`"
  >
    <template #cover>
      <AkOpCard
        class="demand-portrait"
        avatar-only
        aria-hidden="true"
        :name="operator.name"
        :avatar="avatar({ zh: operator.name, charId: operator.charId })"
        :rarity="operator.rarity"
        :profession="profession"
        :profession-icon="media(`图标_职业_${profession}.png`)"
      />
    </template>
    <div class="demand-heading">
      <strong>{{ operator.name }}</strong>
      <span class="ak-sr-only">
        {{ operator.rarity }}星{{ profession }}，需求
      </span>
      <span class="demand-count ak-num">
        <span>×</span>{{ operator.total }}
      </span>
    </div>
    <div class="demand-uses">
      <span v-for="use in uses" :key="use.label">
        {{ use.label }}<b v-if="uses.length > 1">×{{ use.count }}</b>
      </span>
    </div>
  </AkCard>
</template>

<style scoped lang="scss">
.demand-card {
  align-items: center;
  padding: var(--ak-space-2);

  :deep(.ak-card__body) {
    min-width: 0;
    padding: 0 var(--ak-space-1) 0 var(--ak-space-3);
  }
}

.demand-portrait.ak-op-card {
  --_w: 64px;

  flex: none;
  border: 0;
  pointer-events: none;

  :deep(.ak-op-card__prof) {
    width: 20px;
    height: 20px;

    img {
      width: 18px;
      height: 18px;
    }
  }
}

.demand-heading {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: var(--ak-space-1);
  line-height: 1.25;
  overflow-wrap: anywhere;
}

.demand-count {
  flex: none;
  font-size: var(--ak-fs-h3);
  color: var(--ak-link);

  span {
    font-size: var(--ak-fs-sm);
    margin-right: 2px;
  }
}

.demand-uses {
  display: flex;
  flex-wrap: wrap;
  gap: 2px var(--ak-space-2);
  margin-top: var(--ak-space-1);
  font-size: var(--ak-fs-xs);
  line-height: 1.4;
  color: var(--ak-fg-muted);

  > span {
    white-space: nowrap;
  }

  b {
    margin-left: var(--ak-space-1);
    color: var(--ak-fg);
    font-variant-numeric: tabular-nums;
  }
}
</style>
