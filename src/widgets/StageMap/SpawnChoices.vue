<script setup lang="ts">
import { computed } from "vue";

import { AkButton } from "@mooncellwiki/prts-design-vue";

import { deviceKind, deviceLabels, predefineIndexMap } from "./devices";
import { gridLabel, type ActionData } from "./level";
import { useStageMap } from "./store";

import type { RandomGroup } from "./randomSpawns";

const store = useStageMap();
const { timeline, pins, draws, canShufflePositions } = store;
const deviceIndexes = computed(() =>
  predefineIndexMap(timeline.value.predefines),
);

function describeDevice(key: string) {
  const index = deviceIndexes.value.get(key);
  const p = index === undefined ? undefined : timeline.value.predefines[index];
  if (!p) return key;
  const id = p.inst.characterKey;
  const name = store.tokenName(id);
  const kind = deviceKind(id, store.trapInfoMap.value);
  const tag =
    kind && name !== deviceLabels[kind] ? `${deviceLabels[kind]} · ` : "";
  return `${tag}${name} ${gridLabel(p.position)}`;
}

function describe(option: RandomGroup["options"][number]) {
  const { action: a } = option;
  if (!a.key || a.actionType === "EMPTY")
    return a.actionType === "ACTIVATE_PREDEFINED" ? "不放置" : "不出怪";
  if (a.actionType === "ACTIVATE_PREDEFINED") return describeDevice(a.key);
  return `${store.enemyOf(a.key).name || a.key} ×${a.count} · 路线 ${a.routeIndex} · +${Number(a.preDelay.toFixed(2))}s`;
}

function describeFollower(a: ActionData) {
  if (a.actionType === "ACTIVATE_PREDEFINED") return describeDevice(a.key);
  return `${store.enemyOf(a.key).name || a.key} ×${a.count} · 路线 ${a.routeIndex}`;
}

const rows = computed(() =>
  timeline.value.randomGroups.map((group) => {
    const { wave, fragment, key, id, options, selected } = group;
    const pick = options[selected];
    const empty = !pick.action.key || pick.action.actionType === "EMPTY";
    const pack = pick.action.randomSpawnGroupPackKey;
    const labels = options.map((o, i) => {
      const pct = Number((o.probability * 100).toFixed(2));
      return `${i + 1}. ${describe(o)} · ${pct}%${o.enabled ? "" : " · 未启用"}`;
    });
    const followers = group.followers.map(describeFollower).join("、");
    const note = !pick.enabled
      ? "当前难度未启用此动作"
      : pack && !empty && !pick.retained
        ? "随包未保留"
        : "";
    const meta = [
      pack ? `关联包 ${pack}` : "",
      followers ? `同时选择 ${followers}` : "",
      note,
    ]
      .filter(Boolean)
      .join(" · ");
    return {
      id,
      wave,
      fragment,
      key,
      options,
      labels,
      automatic: labels[draws.value.get(id)!],
      meta,
    };
  }),
);
</script>

<template>
  <section class="sm-choices" aria-label="随机分支选择">
    <div class="sm-choice-tools">
      <AkButton
        v-if="rows.length"
        size="sm"
        :disabled="pins.size === rows.length"
        @click="store.reroll"
        >重抽自动组</AkButton
      >
      <AkButton
        v-if="rows.length"
        size="sm"
        :disabled="!pins.size"
        @click="pins.clear()"
        >全部自动</AkButton
      >
      <AkButton
        v-if="canShufflePositions"
        size="sm"
        @click="store.shufflePositions"
        >重排装置</AkButton
      >
      <span v-if="rows.length" aria-live="polite"
        >已指定 {{ pins.size }} / {{ rows.length }}</span
      >
    </div>
    <div v-if="rows.length" class="sm-choices__note">
      每组抽一项，手动指定后保留。百分比为基础占比，局内事件可能改变结果。仅选择主波次，不触发召唤。
    </div>
    <div v-if="canShufflePositions" class="sm-choices__note">
      装置位置按关卡指定地块抽取，可单独重排。
    </div>
    <div class="sm-choices-list">
      <template v-for="(row, i) in rows" :key="row.id">
        <h4
          v-if="
            !i ||
            rows[i - 1].wave !== row.wave ||
            rows[i - 1].fragment !== row.fragment
          "
        >
          第 {{ row.wave + 1 }} 波 · 第 {{ row.fragment + 1 }} 段
        </h4>
        <label :class="{ 'is-pinned': pins.has(row.id) }">
          <span class="sm-choice-key" :title="row.key">{{ row.key }}</span>
          <select
            :aria-label="`第 ${row.wave + 1} 波第 ${row.fragment + 1} 段 · ${row.key}`"
            :value="pins.get(row.id) ?? -1"
            @change="
              store.choose(
                row.id,
                ($event.target as HTMLSelectElement).selectedIndex === 0
                  ? null
                  : Number(($event.target as HTMLSelectElement).value),
              )
            "
          >
            <option :value="-1">自动 · {{ row.automatic }}</option>
            <option
              v-for="(label, j) in row.labels"
              :key="j"
              :value="j"
              :disabled="!row.options[j].probability"
            >
              {{ label }}
            </option>
          </select>
          <small v-if="row.meta">{{ row.meta }}</small>
        </label>
      </template>
    </div>
  </section>
</template>

<style scoped lang="scss">
.sm-choices {
  display: flex;
  flex-direction: column;
  min-height: 0;
  gap: var(--ak-space-2);
  font-size: var(--ak-fs-xs);
}
.sm-choices__note {
  color: var(--ak-fg-muted);
  line-height: 1.55;
}
.sm-choice-tools {
  display: flex;
  align-items: center;
  gap: var(--ak-space-2);
  flex-wrap: wrap;
  span {
    margin-left: auto;
    font-variant-numeric: tabular-nums;
  }
}
.sm-choices-list {
  overflow: auto;
  max-height: min(60vh, 38rem);
  overscroll-behavior: contain;
  padding-inline-end: var(--ak-space-1);
  h4 {
    position: sticky;
    z-index: 1;
    top: 0;
    margin: 0;
    background: var(--ak-bg-inset);
    color: var(--ak-fg-secondary);
    padding: var(--ak-space-1) var(--ak-space-2);
    font-size: inherit;
    font-weight: 600;
  }
  label {
    position: relative;
    display: grid;
    grid-template-columns: minmax(2.25rem, max-content) minmax(0, 1fr);
    align-items: center;
    gap: 2px var(--ak-space-2);
    margin-block: var(--ak-space-2);
    padding-inline-start: var(--ak-space-2);
    border-left: 2px solid transparent;
    &::after {
      content: "";
      position: absolute;
      right: 0.7rem;
      top: 0.78rem;
      width: 0.36rem;
      height: 0.36rem;
      transform: rotate(45deg);
      border-right: 1.5px solid var(--ak-fg);
      border-bottom: 1.5px solid var(--ak-fg);
      pointer-events: none;
    }
    &.is-pinned {
      border-left-color: var(--ak-accent);
    }
  }
  .sm-choice-key {
    max-width: 5rem;
    white-space: nowrap;
    text-overflow: ellipsis;
    overflow: hidden;
    font-weight: 600;
  }
  small {
    grid-column: 2;
    overflow-wrap: anywhere;
    color: var(--ak-fg-muted);
    font-size: inherit;
  }
  select {
    width: 100%;
    min-width: 0;
    height: 2rem;
    text-overflow: ellipsis;
    font: inherit;
    color: var(--ak-fg);
    background: var(--ak-bg-surface);
    border: 1px solid var(--ak-border-strong);
    appearance: none;
    padding: 0 1.75rem 0 var(--ak-space-2);
    cursor: pointer;
    &:hover {
      border-color: var(--ak-accent);
    }
    &:focus-visible {
      outline: 2px solid var(--ak-focus);
      outline-offset: 1px;
    }
  }
}
</style>
