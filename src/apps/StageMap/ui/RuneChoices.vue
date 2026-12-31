<script setup lang="ts">
import { computed, ref, useId } from "vue";

import { AkButton, AkSwitch } from "@mooncellwiki/prts-design-vue";

import { affectsCost } from "../model/cost";
import { affectsMoveSpeed } from "../model/enemySpeed";
import { affectsEffectiveLevel } from "../state/runes";
import { useStageMap } from "../state/store";

const {
  matrix,
  groups,
  selected,
  labels,
  labelsLoaded,
  loading,
  failed,
  load,
  locked,
  reset,
  toggle,
} = useStageMap().runes;

if (!matrix && !labelsLoaded.value) load();

const labelPrefix = useId();

// 整组保留，避免筛掉可以切换回去的互斥选项。筛选不影响已选指标和分数。
// exclude_other_rune 可能禁用已有模拟符文，保守保留。
const simOnly = ref(false);
const affectsSimulation = (rune: Parameters<typeof affectsMoveSpeed>[0]) =>
  affectsEffectiveLevel(rune) ||
  affectsMoveSpeed(rune) ||
  affectsCost(rune) ||
  rune.key.toLowerCase() === "exclude_other_rune";
const shown = computed(() =>
  simOnly.value
    ? groups.value.filter((g) =>
        g.choices.some((o) => o.runes.some(affectsSimulation)),
      )
    : groups.value,
);
</script>

<template>
  <section class="sm-runes" aria-label="自主符文">
    <div class="sm-rune-bar">
      <strong>{{ matrix ? "全息矩阵指标" : "沙盘推演" }}</strong>
      <AkSwitch v-if="matrix && groups.length" v-model="simOnly" size="sm"
        >只看模拟相关</AkSwitch
      >
      <AkButton v-if="groups.length" size="sm" @click="reset">重置</AkButton>
    </div>
    <div class="sm-rune-scope">
      仅结算隐藏组、敌人替换、预设装置、基础移速与自然费用；其余战斗属性暂不参与模拟。
    </div>
    <div v-if="failed" class="sm-rune-bar" role="alert">
      {{
        matrix
          ? "指标加载失败，当前仅显示关卡内置出兵。"
          : "假设说明加载失败，仍可按编号选择。"
      }}
      <AkButton size="sm" @click="load(true)">重试</AkButton>
    </div>
    <span v-else-if="loading" role="status">{{
      matrix ? "正在加载矩阵指标…" : "正在加载假设说明…"
    }}</span>
    <div v-if="shown.length" class="sm-rune-list">
      <div
        v-for="(group, groupIndex) in shown"
        :key="group.choices[0].id"
        class="sm-rune-group"
      >
        <span :id="`${labelPrefix}-${groupIndex}`" class="sm-rune-label">
          <template v-if="group.tier">Lv.{{ group.tier }}</template>
          <template v-else-if="group.kind === 'fixed'">锁定</template>
          <template v-else-if="group.kind === 'required'">必选一项</template>
          <template v-else>{{
            group.choices.length > 1 ? "至多一项" : "可选"
          }}</template>
        </span>
        <details v-if="group.kind === 'fixed'">
          <summary>基础指标 · 始终生效</summary>
          {{ group.choices[0].text }}
        </details>
        <div
          v-else
          class="sm-rune-items"
          role="group"
          :aria-labelledby="`${labelPrefix}-${groupIndex}`"
        >
          <button
            v-for="(item, index) in group.choices"
            :key="item.id"
            type="button"
            class="sm-rune"
            :aria-pressed="selected.has(item.id)"
            :disabled="locked(group)"
            @click="toggle(item.id)"
          >
            <span class="sm-rune-mark" aria-hidden="true">{{
              selected.has(item.id) ? "✓" : ""
            }}</span>
            <span>
              <b v-if="item.score">+{{ item.score }} 分</b>
              {{ item.text || labels[item.id] || `假设 ${index + 1}` }}
            </span>
          </button>
        </div>
      </div>
    </div>
    <span v-else-if="simOnly && groups.length" class="sm-rune-empty">
      没有影响模拟的指标
    </span>
  </section>
</template>

<style scoped lang="scss">
.sm-runes {
  display: grid;
  gap: var(--ak-space-2);
  padding: var(--ak-space-3);
  color: var(--ak-fg-muted);
  background: var(--ak-bg-surface);
  border: 1px solid var(--ak-border);
  font-size: var(--ak-fs-xs);
  line-height: 1.55;
  min-width: 0;
}
.sm-rune-bar {
  display: flex;
  align-items: center;
  gap: var(--ak-space-2) var(--ak-space-3);
  flex-wrap: wrap;
  strong {
    font-size: var(--ak-fs-sm);
    color: var(--ak-fg);
    margin-right: auto;
  }
}
.sm-rune-scope {
  color: var(--ak-fg-muted);
}
.sm-rune-list {
  overflow-y: auto;
  max-height: min(38vh, 22rem);
  padding: 3px;
  scrollbar-gutter: stable;
}
.sm-rune-group {
  display: grid;
  grid-template-columns: 5em minmax(0, 1fr);
  align-items: baseline;
  gap: var(--ak-space-2);
  & + & {
    margin-top: var(--ak-space-2);
  }
  summary {
    color: var(--ak-fg-secondary);
    cursor: pointer;
  }
  details {
    white-space: pre-line;
  }
  .sm--narrow & {
    grid-template-columns: minmax(0, 1fr);
    gap: var(--ak-space-1);
  }
}
.sm-rune-label {
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}
.sm-rune-items {
  display: flex;
  flex-wrap: wrap;
  gap: var(--ak-space-2);
  .sm--narrow & {
    flex-direction: column;
  }
}
.sm-rune {
  flex: 1 1 11rem;
  display: flex;
  align-items: baseline;
  gap: var(--ak-space-2);
  min-width: 0;
  margin: 0;
  padding: var(--ak-space-2);
  border: 1px solid var(--ak-border);
  font: inherit;
  font-size: var(--ak-fs-sm);
  color: var(--ak-fg);
  background: var(--ak-bg-surface);
  overflow-wrap: anywhere;
  text-align: left;
  cursor: pointer;
  .sm--narrow & {
    flex: none;
  }
  b {
    font-size: var(--ak-fs-xs);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
    margin-right: var(--ak-space-1);
  }
  &:disabled {
    opacity: 0.55;
    cursor: not-allowed;
  }
  &:hover:not(:disabled),
  &[aria-pressed="true"] {
    border-color: var(--ak-accent);
  }
  &[aria-pressed="true"] {
    background: color-mix(in srgb, var(--ak-accent) 10%, var(--ak-bg-surface));
    .sm-rune-mark {
      color: var(--ak-accent);
      border-color: currentColor;
    }
  }
  &:focus-visible {
    outline: 2px solid var(--ak-focus);
    outline-offset: 1px;
  }
}
.sm-rune-mark {
  flex: none;
  display: inline-grid;
  place-items: center;
  width: 1em;
  height: 1em;
  border: 1px solid var(--ak-border-strong);
  font-weight: 700;
  line-height: 1;
  align-self: flex-start;
  margin-top: 0.22em;
}
</style>
