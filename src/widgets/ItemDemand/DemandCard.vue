<script setup lang="ts">
import { computed } from "vue";

import { AkOpCard } from "@mooncellwiki/prts-design-vue";

import { avatar, media } from "@/utils/charImage";
import { professionMap } from "@/utils/utils";

import type { Operator } from "./data";

const props = defineProps<{ operator: Operator }>();
const profession = computed(() => professionMap[props.operator.profession]);
const uses = computed(() => {
  const { elite, skill, mastery, uniequip, sharedSkill } = props.operator;
  return [
    { label: "精英化", count: elite },
    { label: "技能1→7", count: skill, shared: sharedSkill && skill > 0 },
    { label: "技能专精", count: mastery.some(Boolean) ? mastery.join("/") : 0 },
    { label: "模组", count: uniequip },
  ];
});
</script>

<template>
  <a class="demand-card" :href="`/w/${encodeURIComponent(operator.name)}`">
    <AkOpCard
      class="demand-portrait"
      size="sm"
      avatar-only
      aria-hidden="true"
      :name="operator.name"
      :avatar="avatar({ zh: operator.name, charId: operator.charId })"
      :rarity="operator.rarity"
      :profession="profession"
      :profession-icon="media(`图标_职业_${profession}.png`)"
    />
    <div class="demand-heading">
      <strong :title="operator.name">{{ operator.name }}</strong>
      <span class="ak-sr-only">
        {{ operator.rarity }}星{{ profession }}，需求
      </span>
      <span class="ak-num">×{{ operator.total }}</span>
    </div>
    <dl class="demand-uses">
      <div
        v-for="use in uses"
        :key="use.label"
        :class="{ 'is-zero': use.count === 0 }"
      >
        <dt>{{ use.label }}：</dt>
        <dd>{{ use.count }}<small v-if="use.shared">共享</small></dd>
      </div>
    </dl>
  </a>
</template>

<style scoped lang="scss">
.demand-card {
  display: flex;
  flex-direction: column;
  align-items: center;
  padding-block: var(--ak-space-1);
  color: var(--ak-fg);
  font-size: var(--ak-fs-sm);
  text-decoration: none;
  white-space: nowrap;

  &:is(:hover, :focus-visible) .demand-portrait {
    outline: 2px solid var(--ak-accent);
    outline-offset: -2px;
  }
}

.demand-portrait.ak-op-card {
  pointer-events: none;
  border: 0;
}

.demand-heading {
  display: flex;
  align-items: baseline;
  gap: var(--ak-space-1);
  max-width: 100%;
  margin: var(--ak-space-1) 0;
  line-height: 1.5;

  strong {
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .ak-num {
    color: var(--ak-fg-muted);
  }
}

.demand-uses {
  display: grid;
  grid-template-columns: max-content minmax(2.5em, max-content);
  margin: 0;
  line-height: 1.6;

  > div {
    display: contents;
  }

  dt {
    margin: 0;
    text-align: right;
    font-weight: 400;
  }

  dd {
    margin: 0;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
    color: var(--ak-link);
  }

  .is-zero,
  .is-zero dd {
    color: var(--ak-fg-subtle);
  }

  small {
    margin-left: var(--ak-space-1);
    color: var(--ak-fg-muted);
    font-size: var(--ak-fs-xs);
    font-weight: 400;
  }
}

@container (max-width: 42rem) {
  .demand-card {
    font-size: var(--ak-fs-xs);
  }

  .demand-portrait.ak-op-card {
    --_w: 80px;
  }
}

@container (max-width: 24rem) {
  // 收窄全角标点，给 35/35/35 这样的专精用量留出空间。
  .demand-heading strong,
  .demand-uses dt {
    font-feature-settings: "halt";
  }

  .demand-uses {
    column-gap: 2px;
  }
}
</style>
