<script setup lang="ts">
import { computed, provide, ref, useId, useTemplateRef, watch } from "vue";

import {
  AkButton,
  AkButtonGroup,
  AkEmpty,
  AkRadioButton,
  AkRadioGroup,
  AkScope,
  AkSwitch,
} from "@mooncellwiki/prts-design-vue";

import { useHostTheme } from "@/shared/composables/useHostTheme";
import { useHoverTip } from "@/shared/composables/useHoverTip";
import { useWidgetLayout } from "@/shared/composables/useWidgetLayout";
import { TORAPPU_ENDPOINT } from "@/shared/domain/consts";

import { createStageMap, stageMapKey, TRAIL_SECONDS } from "./state/store";
import MapBoard from "./ui/MapBoard.vue";
import MapLegend from "./ui/MapLegend.vue";
import PreviewControls from "./ui/PreviewControls.vue";
import RuneChoices from "./ui/RuneChoices.vue";
import SpawnChoices from "./ui/SpawnChoices.vue";
import SpawnTable from "./ui/SpawnTable.vue";

import type { TrapInfoMap } from "./model/devices";
import type { EnemyDatabase, EnemyPrefabMap } from "./model/enemies";
import type { Difficulty, LevelData } from "./model/level";
import type { RouteObstacle, Attraction } from "./model/motionPreview";
import type { TileInfoMap } from "./model/tiles";
import type { PreviewDispatch } from "./model/timeline";

/**
 * 关卡地图（PRTS Design 视觉，参考 map.ark-nights.com）：
 * 难度 · 路线显示 → 地图（地形 + 敌人路线 + 预设装置）→ 图例 → 逐组翻看 → 出兵表。
 * 静态地图与出兵表沿用原规则，预览按本地计算器的单精度寻路与逐帧派发计算。
 * .ak-* 是设计系统组件（样式来自皮肤 / skins.arknights.components），.sm-* 是这页自己的排布。
 * 根节点标 ak-not-prose，不吃皮肤的正文排版。
 */
const props = defineProps<{
  /** 取不到（归档和最新版本都没有这一关的关卡文件）时是 null：退回关卡页原先的地图截图 */
  level: LevelData | null;
  enemyDb?: Promise<EnemyDatabase>;
  enemyPrefabs?: Promise<EnemyPrefabMap>;
  tileInfo?: Promise<TileInfoMap>;
  trapInfo?: Promise<TrapInfoMap>;
  stageId?: string;
  levelId?: string;
  /** battle_misc_table.levelScenePairs 里的 hookedMapPreviewId；回退截图时优先于 stageId */
  mapPreviewId?: string;
  obstacles?: readonly RouteObstacle[];
  attractions?: (event: PreviewDispatch) => readonly Attraction[];
}>();

const validLevel =
  Array.isArray(props.level?.mapData?.map) &&
  props.level.mapData.map.length > 0 &&
  (props.level.mapData.map[0]?.length ?? 0) > 0 &&
  Array.isArray(props.level.mapData.tiles)
    ? props.level
    : null;
const store = validLevel
  ? createStageMap(validLevel, {
      stageId: props.stageId,
      levelId: props.levelId,
      get obstacles() {
        return props.obstacles;
      },
      get attractions() {
        return props.attractions;
      },
      enemyDb: props.enemyDb,
      enemyPrefabs: props.enemyPrefabs,
      tileInfo: props.tileInfo,
      trapInfo: props.trapInfo,
    })
  : null;
if (store) {
  provide(stageMapKey, store);
} else {
  props.enemyDb?.catch(() => {});
  props.enemyPrefabs?.catch(() => {});
  props.tileInfo?.catch(() => {});
  props.trapInfo?.catch(() => {});
}

const theme = useHostTheme();
const panel = ref("table");
const runesOpen = ref(false);
const runePanelId = useId();
const hasRandomSpawns = computed(
  () => !!store && store.timeline.value.randomGroups.length > 0,
);
const canChoose = computed(
  () => hasRandomSpawns.value || !!store?.canShufflePositions.value,
);

/* 排布看根节点自己的宽度，不看视口：≥ WIDE 地图与出兵表左右并排，< 640 是手机排布 */
const WIDE = 900;
const root = useTemplateRef<HTMLElement>("root");
const { width, narrow } = useWidgetLayout(root);

/** 同关卡页的叫法：普通 / 突袭；有险地的关卡（模块:StageDiff 的 six）是常规 / 险地 */
const difficultyName = (d: Difficulty) =>
  ({
    NORMAL: store?.difficulties.includes("SIX_STAR") ? "常规" : "普通",
    FOUR_STAR: "突袭",
    EASY: "简单",
    SIX_STAR: "险地",
  })[d];

const enemyCount = computed(() => {
  const {
    enemyCount,
    possibleCount: { min, max },
  } = store!.timeline.value;
  return min === max ? String(min) : `${enemyCount.min}（范围 ${min}–${max}）`;
});

const previewId = computed(
  () => props.mapPreviewId?.trim() || props.stageId?.replace(/#.*$/, "") || "",
);
const previewFailed = ref(false);
watch(previewId, () => {
  previewFailed.value = false;
});
const preview = computed(() =>
  !previewFailed.value && previewId.value
    ? `${TORAPPU_ENDPOINT}/assets/map_preview/${encodeURIComponent(previewId.value)}.png`
    : "",
);

const seconds = (t: number) => `${Math.round(t * 10) / 10} 秒`;
const selectedTime = computed(() => {
  const g = store?.current.value;
  if (!store || !g) return "";
  const frames = store.spawnFrames.value;
  const first = frames?.groups[store.state.selected]?.[0];
  if (frames && first == null) return "本次无出生帧";
  return (g.branch ? "触发后 " : "") + (frames ? `F${first}` : seconds(g.time));
});

/** 逐组翻看那一条聚焦时，方向键前后翻 */
function onKey(e: KeyboardEvent) {
  if (!store || e.altKey || e.ctrlKey || e.metaKey) return;
  if (e.key === "ArrowLeft" || e.key === "ArrowUp") store.step(-1);
  else if (e.key === "ArrowRight" || e.key === "ArrowDown") store.step(1);
  else return;
  e.preventDefault();
}

const { tip, handlers: tipHandlers } = useHoverTip(
  useTemplateRef<HTMLElement>("bubble"),
  "[data-tip]",
);
</script>

<template>
  <AkScope class="sm ak-not-prose" :theme="theme">
    <div
      ref="root"
      :class="['sm-root', { 'sm--narrow': narrow, 'sm--wide': width >= WIDE }]"
      v-on="tipHandlers"
    >
      <template v-if="store">
        <div class="sm-bar">
          <AkRadioGroup
            v-if="store.difficulties.length > 1"
            v-model="store.state.difficulty"
            size="sm"
            label="难度"
          >
            <AkRadioButton v-for="d in store.difficulties" :key="d" :value="d">
              {{ difficultyName(d) }}
            </AkRadioButton>
          </AkRadioGroup>
          <AkButton
            v-if="store.runes.visible.value"
            size="sm"
            :aria-expanded="runesOpen"
            :aria-controls="runesOpen ? runePanelId : undefined"
            @click="runesOpen = !runesOpen"
          >
            自主符文 · {{ store.runes.summary.value }}
            <span aria-hidden="true">{{ runesOpen ? "▴" : "▾" }}</span>
          </AkButton>
          <AkRadioGroup v-model="store.state.view" size="sm" label="视角">
            <AkRadioButton value="persp">立体</AkRadioButton>
            <AkRadioButton value="flat">俯视</AkRadioButton>
          </AkRadioGroup>
          <div class="sm-switches">
            <AkSwitch
              :model-value="store.replay.enabled.value"
              size="sm"
              data-ak-tip="实心点表示敌人，红色空心环表示停驻倒计时。菱形表示路线光标，地面为黄，空中为蓝。"
              @update:model-value="store.replay.setEnabled"
            >
              敌人 / 光标预览
            </AkSwitch>
            <AkSwitch
              v-if="!store.replay.enabled.value"
              v-model="store.state.showAll"
              size="sm"
              :data-ak-tip="`关闭时只画选中那组，和它出发前 ${TRAIL_SECONDS} 秒内出发的`"
            >
              显示全部路线
            </AkSwitch>
          </div>
          <span class="sm-summary">
            {{ hasRandomSpawns ? "本次敌人" : "敌人" }} <b>{{ enemyCount }}</b>
            <template v-if="store.spawnFrames.value?.last != null">
              ·
              <span
                class="sm-summary__last"
                tabindex="0"
                :data-tip="
                  store.spawnFrames.value.lastCounted !==
                  store.spawnFrames.value.last
                    ? '主波次最后一只敌人的调度派发帧（含不计入总数的敌人）'
                    : '主波次最后一只敌人的调度派发帧'
                "
              >
                最后一只出现于 <b>F{{ store.spawnFrames.value.last }}</b>
              </span>
            </template>
            <template
              v-else-if="
                !store.spawnFrames.value && store.timeline.value.groups.length
              "
            >
              · 最后一只出现于
              <b>{{ seconds(store.timeline.value.duration) }}</b>
            </template>
          </span>
        </div>

        <RuneChoices
          v-if="store.runes.visible.value && runesOpen"
          :id="runePanelId"
        />
        <div
          v-else-if="
            store.runes.matrix &&
            (store.runes.loading.value || store.runes.failed.value)
          "
          class="sm-rune-notice"
          :role="store.runes.failed.value ? 'alert' : 'status'"
        >
          <span>
            {{
              store.runes.failed.value
                ? "全息矩阵指标加载失败，当前仅显示关卡内置出兵，可能与实际出兵不一致。"
                : "正在加载全息矩阵指标，当前暂显示关卡内置出兵…"
            }}
          </span>
          <AkButton
            v-if="store.runes.failed.value"
            size="sm"
            @click="store.runes.load(true)"
          >
            重试
          </AkButton>
        </div>
        <div class="sm-main">
          <div class="sm-map">
            <div v-if="store.phases.value.areas.length" class="sm-phases">
              <b>地图阶段</b>
              <AkRadioGroup
                :model-value="store.phaseIndex.value"
                label="地图阶段"
                size="sm"
                @update:model-value="store.selectPhase(Number($event))"
              >
                <AkRadioButton
                  v-for="(_, i) in store.phases.value.areas"
                  :key="i"
                  :value="i"
                  >第 {{ i + 1 }} 阶段</AkRadioButton
                >
                <AkRadioButton :value="-1">全图</AkRadioButton>
              </AkRadioGroup>
              <span v-if="store.area.value">
                {{
                  store.isManualPhase.value
                    ? "手动查看"
                    : store.replay.enabled.value
                      ? "跟随回放"
                      : "跟随出兵"
                }}
                · X {{ store.area.value.left }}–{{
                  store.area.value.left + store.area.value.width - 1
                }}
                · Y {{ store.area.value.bottom }}–{{
                  store.area.value.bottom + store.area.value.height - 1
                }}
              </span>
              <span v-else>显示全部区域</span>
              <AkButton
                v-if="store.branchStart.value >= 0"
                size="sm"
                @click="store.select(store.branchStart.value)"
              >
                预览本阶段分支
              </AkButton>
            </div>
            <!-- 立体时是作战画面：两套主题里都按暗色画（同游戏「作战为黑」） -->
            <AkScope
              class="sm-board-wrap"
              :theme="store.state.view === 'persp' ? 'dark' : theme"
            >
              <MapBoard
                :board="store.board"
                :area="store.area.value"
                :routes="store.boardRoutes.value"
                :tokens="store.tokens.value"
                :tile-info-map="store.tileInfoMap.value"
                :mode="store.state.view"
                :markers="
                  store.replay.enabled.value
                    ? store.replay.markers.value
                    : undefined
                "
              />
              <MapLegend
                :board="store.board"
                :area="store.area.value"
                :tokens="store.tokens.value"
                :tile-info-map="store.tileInfoMap.value"
              />
              <PreviewControls v-if="store.replay.enabled.value" />
            </AkScope>
          </div>

          <!-- 宽排布时出兵表在右栏，高度跟着地图走（表格自己滚） -->
          <div class="sm-side">
            <div class="sm-side__inner">
              <AkRadioGroup
                v-if="canChoose"
                v-model="panel"
                size="sm"
                label="出兵设置"
              >
                <AkRadioButton value="table">出兵表</AkRadioButton>
                <AkRadioButton value="random">{{
                  store.timeline.value.randomGroups.length
                    ? `随机分支 · ${store.timeline.value.randomGroups.length}`
                    : "装置位置"
                }}</AkRadioButton>
              </AkRadioGroup>
              <SpawnChoices v-if="canChoose" v-show="panel === 'random'" />
              <div
                v-show="!canChoose || panel === 'table'"
                class="sm-step"
                tabindex="0"
                aria-label="出兵顺序：方向键前后翻"
                @keydown="onKey"
              >
                <AkButtonGroup size="sm">
                  <AkButton
                    class="ak-btn--icon"
                    icon="chevron-left"
                    label="上一组"
                    :disabled="store.state.selected <= 0"
                    @click="store.step(-1)"
                  />
                  <AkButton
                    class="ak-btn--icon"
                    icon="chevron-right"
                    label="下一组"
                    :disabled="
                      store.state.selected >= store.groups.value.length - 1
                    "
                    @click="store.step(1)"
                  />
                </AkButtonGroup>
                <span
                  v-if="store.current.value"
                  class="sm-step__now"
                  aria-live="polite"
                >
                  <b class="sm-step__index">
                    {{ store.state.selected + 1 }} /
                    {{ store.groups.value.length }}
                  </b>
                  {{ selectedTime }} ·
                  {{
                    store.enemyOf(store.current.value.key).name ||
                    store.current.value.key
                  }}
                  ×{{ store.current.value.count }}
                </span>
                <span v-else class="sm-step__now">这一关没有出兵</span>
              </div>

              <SpawnTable
                v-if="store.groups.value.length > 0"
                v-show="!canChoose || panel === 'table'"
                :visible="!canChoose || panel === 'table'"
              />
              <p v-if="store.enemiesFailed.value" class="sm-note">
                敌人数据读取失败，表里只有敌人编号。
              </p>
            </div>
          </div>
        </div>
      </template>

      <template v-else>
        <img
          v-if="preview"
          class="sm-preview"
          :src="preview"
          alt="地图"
          loading="lazy"
          @error="previewFailed = true"
        />
        <AkEmpty v-else title="没有这一关的地图数据" />
      </template>
    </div>

    <div
      v-if="tip"
      ref="bubble"
      class="ak-tooltip sm-tip"
      role="tooltip"
      :style="{ left: `${tip.left}px`, top: `${tip.top}px` }"
    >
      {{ tip.text }}
    </div>
  </AkScope>
</template>

<style scoped lang="scss">
// 地图与图例共用的颜色。底色越高越接近前景色（亮色下越深、暗色下越浅），两套主题里「高台比地面显眼」是一回事：
// 按前景色在面板底色上的浓度取三档，不认 color-mix 的浏览器退到最接近的令牌
.sm,
.sm-board-wrap {
  --sm-void: var(--ak-bg-inset);
  --sm-floor: var(--ak-border-strong);
  --sm-ground: var(--ak-fg-subtle);
  --sm-high: var(--ak-fg-muted);
  --sm-high-front: var(--ak-fg-secondary);
  --sm-high-side: var(--ak-fg-secondary);
  // 地穴：两套主题里都是黑的
  --sm-pit: var(--ak-gray-950);
  --sm-start: var(--ak-red-500);
  --sm-end: var(--ak-blue-500);
  --sm-route: var(--ak-accent);
  --sm-route-dim: var(--ak-fg-secondary);

  @supports (color: color-mix(in srgb, red, blue)) {
    --sm-floor: color-mix(in srgb, var(--ak-fg) 16%, var(--ak-bg-surface));
    --sm-ground: color-mix(in srgb, var(--ak-fg) 38%, var(--ak-bg-surface));
    --sm-high: color-mix(in srgb, var(--ak-fg) 66%, var(--ak-bg-surface));
    // 高台朝镜头的正面、侧面：两套主题里都比台面暗（背光）
    --sm-high-front: color-mix(in srgb, var(--sm-high) 55%, #000);
    --sm-high-side: color-mix(in srgb, var(--sm-high) 72%, #000);
  }
}

// 别的皮肤上根节点带 data-theme（见 useHostTheme），设计系统会连画布底色一起铺；这里嵌在宿主正文里，不要那块底
.sm.ak-scope[data-theme] {
  background-color: transparent;
}

.sm-root {
  display: flex;
  flex-direction: column;
  gap: var(--ak-space-3);
  max-width: 1200px;
}

.sm-main,
.sm-map,
.sm-side__inner {
  display: flex;
  flex-direction: column;
  gap: var(--ak-space-3);
  min-width: 0;
}

// 并排：右栏绝对定位撑满，行高只由左边的地图决定，出兵表在里面滚
.sm--wide {
  .sm-main {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(320px, 400px);
    align-items: stretch;
  }

  .sm-side {
    position: relative;
    min-height: 360px;
  }

  .sm-side__inner {
    position: absolute;
    inset: 0;
  }

  .sm-side__inner > :deep(.sm-spawns) {
    flex: 1 1 0;
    max-height: none;
    min-height: 0;
  }
}

.sm-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--ak-space-2) var(--ak-space-4);
}

.sm-rune-notice {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--ak-space-2) var(--ak-space-3);
  padding: var(--ak-space-2) var(--ak-space-3);
  border: 1px solid var(--ak-border);
  background: var(--ak-bg-surface);
  color: var(--ak-fg-muted);
  font-size: var(--ak-fs-xs);
  line-height: 1.55;
}

.sm-switches {
  display: flex;
  flex-wrap: wrap;
  gap: inherit;

  .sm--narrow & {
    flex-basis: 100%;
  }
}

.sm-phases {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--ak-space-2) var(--ak-space-3);
  font-size: var(--ak-fs-sm);
  min-width: 0;
  :deep(.ak-btn-group) {
    max-width: 100%;
    overflow-x: auto;
  }
  > span {
    color: var(--ak-fg-muted);
    font-size: var(--ak-fs-xs);
    font-variant-numeric: tabular-nums;
  }
}

.sm-summary {
  margin-left: auto;
  font-size: var(--ak-fs-xs);
  color: var(--ak-fg-muted);
  font-variant-numeric: tabular-nums;

  b {
    color: var(--ak-fg);
  }

  .sm--narrow & {
    margin-left: 0;
  }
}

.sm-summary__last {
  cursor: help;
  &:focus-visible {
    outline: 2px solid var(--ak-focus);
    outline-offset: 2px;
  }
}

// 面板自己是个作用域（立体时强制暗色），颜色变量在这里按面板的主题重新算一遍
.sm-board-wrap.ak-scope {
  display: flex;
  flex-direction: column;
  gap: var(--ak-space-3);
  padding: var(--ak-space-3);
  background: var(--ak-bg-surface);
  border: 1px solid var(--ak-border);

  .sm--narrow & {
    padding: var(--ak-space-2);
  }
}

.sm-step {
  display: flex;
  align-items: center;
  gap: var(--ak-space-3);
  min-width: 0;

  &:focus-visible {
    outline: 2px solid var(--ak-focus);
    outline-offset: 2px;
  }
}

.sm-step__now {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: var(--ak-fs-sm);
  font-variant-numeric: tabular-nums;
}

.sm-step__index {
  margin-right: var(--ak-space-2);
}

p.sm-note {
  margin: 0;
  font-size: var(--ak-fs-xs);
  color: var(--ak-fg-muted);
}

.sm-preview {
  display: block;
  max-width: 100%;
  height: auto;
}

// 地块 / 停留点提示：按视口定位
.sm-tip.ak-tooltip {
  box-sizing: border-box;
  position: fixed;
  max-width: min(320px, calc(100vw - 16px));
  white-space: pre-line;
  line-height: 1.55;
  overflow-wrap: anywhere;
  pointer-events: none;
}
</style>
