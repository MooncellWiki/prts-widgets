<script setup lang="ts">
import { computed } from "vue";

import { AkOpCard } from "@mooncellwiki/prts-design-vue";

import { avatar, media } from "@/utils/charImage";
import { professionMap } from "@/utils/utils";

import DemandGlyph from "./DemandGlyph.vue";
import DemandValue from "./DemandValue.vue";

import type { Operator } from "./data";

const props = defineProps<{ operator: Operator }>();
const profession = computed(() => professionMap[props.operator.profession]);
const hasMastery = computed(() => props.operator.mastery.some(Boolean));
</script>

<template>
  <a class="demand-card" :href="operator.href">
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
      <div class="demand-use demand-use--elite">
        <dt><DemandGlyph kind="elite" /></dt>
        <dd><DemandValue :value="operator.elite" /></dd>
      </div>
      <div class="demand-use demand-use--skill">
        <dt class="ak-sr-only">技能培养</dt>
        <dd>
          <span class="demand-skill-basic">
            <DemandGlyph kind="skill" />
            <DemandValue
              :value="operator.skill"
              :shared="operator.sharedSkill && operator.skill > 0"
            />
          </span>
          <span class="demand-masteries">
            <DemandGlyph kind="mastery" />
            <template v-if="hasMastery">
              <span
                v-for="(count, index) in operator.mastery"
                :key="index"
                class="demand-mastery"
                :title="`技能 ${index + 1} 专精用量`"
              >
                <span class="demand-skill-number" aria-hidden="true">
                  {{ index + 1 }}
                </span>
                <DemandValue :value="count" />
                <span class="ak-sr-only">技能 {{ index + 1 }} 专精</span>
              </span>
            </template>
            <DemandValue v-else :value="0" />
          </span>
        </dd>
      </div>
      <div class="demand-use demand-use--module">
        <dt><DemandGlyph kind="module" /></dt>
        <dd><DemandValue :value="operator.uniequip" /></dd>
      </div>
    </dl>
  </a>
</template>

<style scoped lang="scss">
.demand-card {
  display: flex;
  flex-direction: column;
  align-items: center;
  min-width: 0;
  padding: var(--ak-space-1) 2px;
  color: var(--ak-fg);
  font-size: var(--ak-fs-xs);
  text-decoration: none;

  &[href]:is(:hover, :focus-visible) {
    background: var(--ak-bg-hover);
    color: var(--ak-fg);
  }

  &[href]:focus-visible {
    outline: 2px solid var(--ak-focus);
    outline-offset: -2px;
  }
}

.demand-portrait.ak-op-card {
  --_w: 72px;

  pointer-events: none;
  border: 0;
}

.demand-heading {
  display: flex;
  align-items: baseline;
  justify-content: center;
  gap: var(--ak-space-1);
  width: 100%;
  min-width: 0;
  margin: var(--ak-space-1) 0;
  line-height: 1.4;

  strong {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .ak-num {
    flex: none;
    color: var(--ak-link);
    font-size: var(--ak-fs-sm);
  }
}

.demand-uses {
  width: 100%;
  margin: 0;
}

.demand-use {
  display: flex;
  align-items: center;
  gap: var(--ak-space-1);
  min-height: 24px;
  padding-block: 2px;
  border-top: 1px solid var(--ak-border-subtle);

  dt:not(.ak-sr-only) {
    flex: none;
  }

  dd {
    display: flex;
    flex: 0 0 auto;
    align-items: center;
    justify-content: center;
    min-width: 0;
    margin: 0;
  }

  &:not(.demand-use--skill) {
    justify-content: center;
  }
}

.demand-use--skill dd {
  flex: 1;
  flex-direction: column;
  gap: var(--ak-space-1);
}

.demand-skill-basic,
.demand-masteries,
.demand-mastery {
  display: inline-flex;
  align-items: center;
}

.demand-skill-basic,
.demand-masteries {
  gap: var(--ak-space-1);
}

.demand-skill-basic {
  gap: 6px;
}

.demand-masteries {
  justify-content: center;

  > .demand-glyph {
    width: 16px;

    :deep(img) {
      width: 16px;
      height: 16px;
    }
  }
}

.demand-mastery {
  gap: 3px;

  + .demand-mastery {
    margin-left: 2px;
  }
}

.demand-skill-number {
  display: inline-grid;
  place-items: center;
  width: 12px;
  height: 12px;
  background: var(--ak-bg-surface-3);
  color: var(--ak-fg-muted);
  font: 600 max(10px, var(--ak-fs-cjk-min)) / 1 var(--ak-font-label);
}

.demand--narrow {
  .demand-portrait.ak-op-card {
    --_w: 64px;
  }
}

.demand--compact {
  .demand-heading {
    gap: 2px;
  }

  .demand-heading strong {
    font-feature-settings: "halt";
  }
}
</style>
