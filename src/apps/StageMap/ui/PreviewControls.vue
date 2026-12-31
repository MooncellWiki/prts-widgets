<script setup lang="ts">
import { computed, useTemplateRef } from "vue";

import {
  AkButton,
  AkRadioButton,
  AkRadioGroup,
  AkSelect,
} from "@mooncellwiki/prts-design-vue";

import { REPLAY_RATES } from "../state/replay";
import { useStageMap } from "../state/store";

const { replay, state, cost } = useStageMap();
const { frame, maxFrame, playing, rate } = replay;
const costLabel = computed(() => {
  if (replay.scope.value !== "main")
    return "分支的触发时间未知，无法推算部署费用";
  if (!cost.value) return "关卡缺少部署费用数据";
  return `部署费用 ${cost.value.value} / ${cost.value.maxCost}（仅计开局费用和自然回复）`;
});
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
    <div class="sm-replay__transport">
      <AkButton size="sm" :disabled="!maxFrame" @click="replay.togglePlay()">
        {{ playing ? "暂停" : "播放" }}
      </AkButton>
      <span class="sm-replay__clock">
        <span>{{ replay.scope.value !== "main" ? "触发后" : "时间" }}</span>
        <span class="sm-replay__duration">
          <b>{{ seconds(frame) }}</b> / {{ seconds(maxFrame) }} 秒
        </span>
        <span class="sm-replay__frame">F{{ frame }}</span>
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
      <span
        class="sm-replay__cost"
        role="img"
        tabindex="0"
        :aria-label="costLabel"
        :data-tip="costLabel"
      >
        <img class="sm-cost-icon" src="../assets/sprite_cost.png" alt="" />
        <b>{{ cost?.value ?? "—" }}</b>
        <span class="sm-cost-track">
          <img
            v-if="cost && cost.value >= cost.maxCost"
            class="sm-cost-max"
            src="../assets/sprite_cost_max_icon.png"
            alt=""
          />
          <span
            v-else
            class="sm-cost-fill"
            :style="{
              clipPath: `inset(0 ${(1 - (cost?.progress ?? 0)) * 100}% 0 0)`,
            }"
          />
        </span>
      </span>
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
    <details class="sm-replay__help">
      <summary>模拟范围说明</summary>
      <div class="sm-replay__help-body">
        无阻挡路线预估；随机候选非同时出场；分支按触发独立计时，不含事件阻塞或演出清场；部署费用仅计开局与自然回复（不含部署、撤退、技能或动态上限）；已计入敌人基础移速属性符文，暂不模拟技能、天赋及战斗中的动态移速变化。
      </div>
    </details>
  </section>
</template>

<style scoped lang="scss">
.sm-replay {
  container-type: inline-size;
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

.sm-replay__transport {
  display: grid;
  grid-template-columns: 4em 18em minmax(0, 1fr) 6em;
  align-items: center;
  column-gap: var(--ak-space-3);
  min-width: 0;
}

.sm-replay__slider {
  width: 100%;
  min-width: 0;
  margin: 0;
  accent-color: var(--ak-accent);
}

.sm-replay__clock {
  display: flex;
  gap: var(--ak-space-2);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.sm-replay__frame {
  color: var(--ak-fg-secondary);
}

// 时钟与费用占用预留宽度，进度条只随容器缩放；断点用 rem 跟随字号缩放。
@container (max-width: 36rem) {
  .sm-replay__transport {
    grid-template-columns: 4em minmax(0, 1fr) 6em;
    gap: var(--ak-space-2);
  }
  .sm-replay__slider {
    grid-column: 1 / -1;
    grid-row: 2;
  }
  .sm-replay__clock {
    display: grid;
    grid-template-columns: max-content minmax(0, 1fr);
    gap: 0 var(--ak-space-2);
    font-size: var(--ak-fs-xs);
    min-width: 0;
  }
  .sm-replay__duration {
    grid-column: 1 / -1;
    grid-row: 2;
  }
}

@container (max-width: 18rem) {
  .sm-replay__clock {
    grid-column: 1 / -1;
    grid-row: 2;
    display: flex;
    flex-wrap: wrap;
    white-space: normal;
  }
  .sm-replay__cost {
    grid-column: 3;
  }
  .sm-replay__slider {
    grid-row: 3;
  }
}

// 游戏费用贴图为浅色素材，固定使用作战暗色底板以保证俯视浅色模式可读性。
.sm-replay__cost {
  display: grid;
  grid-template-columns: 1.55em 1fr;
  align-items: center;
  gap: 0 var(--ak-space-1);
  padding: 0.2em 0.35em 0.3em;
  background: var(--ak-gray-950);
  border: 1px solid var(--ak-border);
  color: #fff;
  cursor: help;
  b {
    line-height: 1;
    text-align: right;
    font-family: Bender, sans-serif;
    font-size: 1.75em;
    font-variant-numeric: tabular-nums;
  }
}
.sm-cost-icon {
  display: block;
  width: 100%;
  height: auto;
}
.sm-cost-track {
  display: grid;
  grid-template-rows: minmax(0, 1fr);
  grid-column: 1 / -1;
  height: 0.8em;
  align-items: center;
  background: url("../assets/sprite_cost_slider_back.png") center / 100% auto
    no-repeat;
}
.sm-cost-fill {
  height: 100%;
  background: url("../assets/sprite_cost_slider_fill.png") center / 100% auto
    no-repeat;
}
.sm-cost-max {
  display: block;
  width: auto;
  height: 1.35em;
  justify-self: center;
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

.sm-replay__help {
  color: var(--ak-fg-secondary);
  font-size: var(--ak-fs-xs);
  line-height: 1.55;

  summary {
    width: fit-content;
    cursor: pointer;
    user-select: none;
  }
}

.sm-replay__help-body {
  margin-top: var(--ak-space-1);
  color: var(--ak-fg-muted);
}
</style>
