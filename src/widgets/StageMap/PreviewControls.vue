<script setup lang="ts">
import { useTemplateRef } from "vue";

import {
  AkButton,
  AkRadioButton,
  AkRadioGroup,
  AkSelect,
} from "@mooncellwiki/prts-design-vue";

import { REPLAY_RATES } from "./replay";
import { useStageMap } from "./store";

const { replay, state } = useStageMap();
const { frame, maxFrame, playing, rate } = replay;
const rates = REPLAY_RATES.map((value) => ({ value, label: `${value} 倍` }));
const FPS = 30;
const seconds = (f: number) => (f / FPS).toFixed(2);
const target = useTemplateRef<HTMLInputElement>("target");

// 输入的是跳转目标，不跟着播放改写；回车和按钮走同一个 submit。
function jump() {
  const t = target.value?.valueAsNumber;
  if (t !== undefined && Number.isFinite(t)) replay.seek(Math.round(t * FPS));
}
</script>

<template>
  <section class="sm-replay" aria-label="敌人和光标预览控制">
    <div class="sm-replay__row">
      <AkButton size="sm" :disabled="!maxFrame" @click="replay.togglePlay()">
        {{ playing ? "暂停" : "播放" }}
      </AkButton>
      <span class="sm-replay__clock">
        {{ replay.scope.value !== "main" ? "触发后" : "时间" }}
        <b>{{ seconds(frame) }}</b> / {{ seconds(maxFrame) }} 秒 · F{{ frame }}
      </span>
      <input
        class="sm-replay__slider"
        type="range"
        min="0"
        :max="maxFrame"
        step="1"
        :value="frame"
        :disabled="!maxFrame"
        aria-label="预览进度"
        :aria-valuetext="`${seconds(frame)} 秒 · F${frame}`"
        @input="replay.seek(($event.target as HTMLInputElement).valueAsNumber)"
      />
    </div>
    <div class="sm-replay__row">
      <label v-if="replay.scopes.value.length > 1">
        预览范围
        <select
          :value="replay.scope.value"
          @change="
            replay.selectScope(($event.target as HTMLSelectElement).value)
          "
        >
          <option v-for="s in replay.scopes.value" :key="s.key" :value="s.key">
            {{ s.label }}
          </option>
        </select>
      </label>
      <AkButton
        v-if="state.focusedRoute"
        size="sm"
        @click="state.focusedRoute = null"
        >恢复自动高亮</AkButton
      >
      <label>
        播放速度
        <AkSelect
          size="sm"
          :model-value="rate"
          :options="rates"
          @update:model-value="replay.setRate(Number($event))"
        />
      </label>
      <form aria-label="按秒跳转" @submit.prevent="jump">
        <label>
          跳至（秒）
          <input
            ref="target"
            class="ak-input ak-input--sm sm-replay__seconds"
            type="number"
            inputmode="decimal"
            min="0"
            :max="seconds(maxFrame)"
            step="any"
            required
            :disabled="!maxFrame"
          />
        </label>
        <AkButton size="sm" type="submit" :disabled="!maxFrame">跳转</AkButton>
      </form>
    </div>
    <div class="sm-replay__row">
      <span>路线形状</span>
      <AkRadioGroup v-model="state.routeGeometry" size="sm" label="路线形状">
        <AkRadioButton value="schematic">示意路线</AkRadioButton>
        <AkRadioButton value="sampled">模拟轨迹</AkRadioButton>
      </AkRadioGroup>
    </div>
    <div class="sm-replay__note">
      实心点表示移动中的敌人，停驻时显示红色空心环和剩余秒数。菱形为路线光标（地面为黄，空中为蓝）。<br />
      无阻挡路线预估；随机候选非同时出场；分支按触发计时，主波次不含事件分支阻塞或演出清场。
    </div>
  </section>
</template>

<style scoped lang="scss">
.sm-replay {
  display: grid;
  gap: var(--ak-space-2);
  padding-top: var(--ak-space-3);
  border-top: 1px solid var(--ak-border);
  font-size: var(--ak-fs-sm);
}

.sm-replay__row,
.sm-replay label,
.sm-replay form {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--ak-space-2);
  min-width: 0;
}

.sm-replay__row {
  column-gap: var(--ak-space-3);
}

.sm-replay__slider {
  flex: 1 1 8rem;
  min-width: 0;
  max-width: 100%;
  accent-color: var(--ak-accent);
}

.sm-replay__clock {
  font-variant-numeric: tabular-nums;
}

.sm-replay__seconds {
  width: 7em;
  max-width: 100%;
}

.sm-replay label :deep(.ak-select) {
  width: auto;
}

.sm-replay :focus-visible {
  outline: 2px solid var(--ak-focus);
  outline-offset: 2px;
}

.sm-replay__note {
  margin: 0;
  color: var(--ak-fg-secondary);
  font-size: var(--ak-fs-xs);
}
</style>
