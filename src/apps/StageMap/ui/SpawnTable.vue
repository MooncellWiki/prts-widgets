<script setup lang="ts">
import {
  computed,
  nextTick,
  shallowRef,
  useId,
  useTemplateRef,
  watch,
} from "vue";

import { onImageError } from "@/domains/operator/images";
import { useHost } from "@/hosts/host";

import { enemyIcon } from "../model/enemies";
import {
  sameSpawnOrigin,
  spawnOriginOf,
  type SpawnOrigin,
} from "../model/timeline";
import { useStageMap } from "../state/store";

/**
 * 出兵表：一行一个出兵动作（同一种敌人、同一条路线连着出几只），按出现时间排，波次之间插一行分隔；
 * 由装置 / 关卡事件触发的分支接在后面，按分支、段分隔，时间写成「触发后 +N 秒」。
 * 点一行（或在地图下方逐组前后翻）选中它，地图上画出它的路线；选中行滚进可见区。
 * 静态时间与关卡页「最短用时」同口径。回放显示每组首只敌人的模拟出生帧，多只时可展开逐只查看。
 */
const props = withDefaults(defineProps<{ visible?: boolean }>(), {
  visible: true,
});
const store = useStageMap();
const { wikiUrl } = useHost();
const { state, groups, timeline, spawnFrames } = store;
const tableId = useId();
const expandedOrigin = shallowRef<SpawnOrigin | null>(null);
watch(spawnFrames, (frames) => {
  if (!frames || !expandedOrigin.value) {
    expandedOrigin.value = null;
    return;
  }
  const index = groups.value.findIndex((g) =>
    sameSpawnOrigin(g, expandedOrigin.value!),
  );
  if (index < 0 || frames.groups[index].length <= 1)
    expandedOrigin.value = null;
});
function isExpanded(i: number) {
  return (
    !!spawnFrames.value &&
    spawnFrames.value.groups[i].length > 1 &&
    !!expandedOrigin.value &&
    sameSpawnOrigin(groups.value[i], expandedOrigin.value)
  );
}
function toggleExpanded(i: number) {
  const origin = spawnOriginOf(groups.value[i]) ?? null;
  expandedOrigin.value = isExpanded(i) ? null : origin;
}

const seconds = (t: number) => `${Math.round(t * 10) / 10}s`;

const scroller = useTemplateRef<HTMLElement>("scroller");
async function scrollSelectedIntoView(i = state.selected) {
  if (!props.visible) return;
  await nextTick();
  const row = scroller.value?.querySelector<HTMLElement>(`[data-index="${i}"]`);
  const box = scroller.value;
  if (!row || !box || !box.clientHeight) return;
  // 只在表格自己的滚动区里挪，不带着整页滚
  const top = row.offsetTop - (box.querySelector("thead")?.offsetHeight ?? 0);
  if (top < box.scrollTop) box.scrollTop = top;
  else if (row.offsetTop + row.offsetHeight > box.scrollTop + box.clientHeight)
    box.scrollTop = row.offsetTop + row.offsetHeight - box.clientHeight;
}
watch(
  () => state.selected,
  (i) => {
    scrollSelectedIntoView(i);
  },
);
watch(
  () => props.visible,
  (on) => {
    if (on) scrollSelectedIntoView();
  },
);

/** 上一波的 maxTimeWaitingForNextWave：-1 = 等全部击倒，N = 最多等 N 秒 */
const waitNote = (maxWait: number) =>
  maxWait < 0 ? "（上一波全部击倒后）" : `（上一波击倒或 ${maxWait} 秒后）`;

/** 这一行前面要不要插分隔：换波（不止一波或多阶段带分支时）、进入分支、换一段分支 */
const sections = computed(() => {
  const list = groups.value;
  const plan = store.phases.value;
  const frames = spawnFrames.value;
  const branchPhaseCounts = new Map<string, Set<number>>();
  const branchMapPhases = new Map<string, Set<number>>();
  for (const g of list) {
    if (!g.branch) continue;
    let phases = branchPhaseCounts.get(g.branch.key);
    if (!phases) branchPhaseCounts.set(g.branch.key, (phases = new Set()));
    phases.add(g.branch.phase);
    if (plan.areas.length) {
      const k = `${g.branch.key}\0${g.branch.phase}`;
      let areaSet = branchMapPhases.get(k);
      if (!areaSet) branchMapPhases.set(k, (areaSet = new Set()));
      areaSet.add(plan.groupPhase(g));
    }
  }
  const showWaveHeader =
    timeline.value.waves.length >= 2 ||
    (plan.areas.length > 0 && timeline.value.branchGroups.length > 0);
  return list.map((g, i) => {
    const prev = list[i - 1];
    if (g.branch) {
      if (
        prev?.branch?.key === g.branch.key &&
        prev.branch.phase === g.branch.phase
      )
        return null;
      const many = (branchPhaseCounts.get(g.branch.key)?.size ?? 0) > 1;
      const areaSet = branchMapPhases.get(`${g.branch.key}\0${g.branch.phase}`);
      const phase = !plan.areas.length
        ? ""
        : (areaSet?.size ?? 0) > 1
          ? "跨阶段 · "
          : `第 ${plan.groupPhase(g) + 1} 阶段 · `;
      return {
        title: `${phase}触发出兵 · ${g.branch.key}${many ? ` 第 ${g.branch.phase + 1} 段` : ""}`,
        note: frames
          ? "分支触发时为 F0"
          : "由装置或关卡事件触发，时间从触发时算",
      };
    }
    if (!showWaveHeader || prev?.wave === g.wave) return null;
    const phase = plan.areas.length
      ? `第 ${plan.groupPhase(g) + 1} 阶段 · `
      : "";
    return {
      title: `${phase}第 ${g.wave + 1} 波`,
      note: frames
        ? `F${frames.waves[g.wave]} 开始`
        : `${seconds(timeline.value.waves[g.wave].start)} 开始${
            g.wave > 0 ? waitNote(timeline.value.waves[g.wave - 1].maxWait) : ""
          }`,
    };
  });
});
</script>

<template>
  <div ref="scroller" class="sm-spawns">
    <table class="ak-table ak-table--compact sm-table">
      <colgroup>
        <col :style="{ width: spawnFrames ? '5.25em' : '4.5em' }" />
        <col />
        <col style="width: 5em" />
        <col style="width: 4.5em" />
      </colgroup>
      <thead>
        <tr>
          <th
            v-if="spawnFrames"
            scope="col"
            class="num sm-tip-anchor"
            tabindex="0"
            data-tip="按每秒 30 帧推算的调度派发帧（含出生动画起始时刻）。每组显示首只敌人的帧号，点击数量下方的「逐只帧号」查看全部。"
          >
            出生帧
          </th>
          <th v-else scope="col" class="num">时间</th>
          <th scope="col">敌人</th>
          <th scope="col" class="num">数量</th>
          <th scope="col">路线</th>
        </tr>
      </thead>
      <tbody>
        <template v-for="(g, i) in groups" :key="i">
          <tr v-if="sections[i]" class="sm-wave">
            <th scope="rowgroup" colspan="4">
              {{ sections[i]!.title }}
              <span class="sm-sub">{{ sections[i]!.note }}</span>
            </th>
          </tr>
          <tr
            :data-index="i"
            :class="['sm-row', { 'is-selected': state.selected === i }]"
            :aria-selected="state.selected === i"
            @click="store.select(i)"
            @mouseenter="state.hover = i"
            @mouseleave="state.hover = null"
          >
            <td v-if="spawnFrames" class="num sm-frame">
              <template v-if="spawnFrames.groups[i].length"
                >F{{ spawnFrames.groups[i][0] }}</template
              >
              <span
                v-else
                class="sm-sub sm-tip-anchor"
                tabindex="0"
                aria-label="本次预览未派发该组敌人"
                data-tip="本次预览未派发该组敌人"
                >—</span
              >
            </td>
            <td v-else class="num">
              {{ g.branch ? `+${seconds(g.time)}` : seconds(g.time) }}
            </td>
            <td>
              <span class="sm-enemy" :data-rank="store.enemyOf(g.key).rank">
                <img
                  :key="g.key"
                  class="sm-enemy__icon"
                  :src="enemyIcon(g.key)"
                  alt=""
                  loading="lazy"
                  decoding="async"
                  @error="onImageError"
                />
                <a
                  v-if="store.enemyOf(g.key).name"
                  class="sm-enemy__name"
                  :href="wikiUrl(store.enemyOf(g.key).name)"
                  @click.stop
                >
                  {{ store.enemyOf(g.key).name }}
                </a>
                <span v-else class="sm-enemy__name sm-sub">{{ g.key }}</span>
                <span v-if="g.chance !== null" class="ak-tag ak-tag--sm">
                  随机{{
                    Number.isNaN(g.chance)
                      ? ""
                      : ` ${Math.round(g.chance * 100)}%`
                  }}
                </span>
                <span
                  v-if="store.isNotCounted(g)"
                  class="sm-sub sm-tip-anchor"
                  tabindex="0"
                  data-tip="不计入关卡的敌人总数"
                >
                  不计数
                </span>
              </span>
            </td>
            <td class="num">
              ×{{ g.count }}
              <button
                v-if="spawnFrames && spawnFrames.groups[i].length > 1"
                type="button"
                class="sm-frames-btn"
                :aria-expanded="isExpanded(i)"
                :aria-controls="`${tableId}-frames-${i}`"
                :aria-label="`${isExpanded(i) ? '收起' : '查看'}第 ${i + 1} 组（${store.enemyOf(g.key).name || g.key}）逐只帧号`"
                @click.stop="toggleExpanded(i)"
              >
                {{ isExpanded(i) ? "收起帧号" : "逐只帧号" }}
              </button>
              <span
                v-else-if="!spawnFrames && g.count > 1"
                class="sm-sub sm-interval"
              >
                每 {{ seconds(g.interval) }}
              </span>
            </td>
            <td>
              <button
                type="button"
                class="sm-route-btn"
                :aria-label="`选中第 ${i + 1} 组，看路线`"
                @click.stop="store.select(i)"
              >
                #{{ g.routeIndex }}
                <span
                  v-if="store.routeData(g)?.motionMode === 'FLY'"
                  class="sm-sub"
                >
                  飞行
                </span>
                <span
                  v-else-if="
                    !store.routeData(g) ||
                    store.routeData(g)?.motionMode === 'E_NUM'
                  "
                  class="sm-sub"
                >
                  无
                </span>
              </button>
            </td>
          </tr>
          <tr
            v-if="isExpanded(i)"
            :id="`${tableId}-frames-${i}`"
            class="sm-frame-list"
          >
            <td colspan="4">
              {{ spawnFrames!.groups[i].map((f) => `F${f}`).join(" · ") }}
            </td>
          </tr>
        </template>
      </tbody>
    </table>
  </div>
</template>

<style scoped lang="scss">
// 表格自己滚：长的关卡上百组，不把地图挤出屏幕；表头吸顶
.sm-spawns {
  max-height: 420px;
  overflow: auto;
  border: 1px solid var(--ak-border);
  overscroll-behavior: contain;
}

.sm-table {
  // 外层 .sm-spawns 已负责滚动，保持原生 table 布局确保表头吸顶在 Minerva / Vector 窄屏下也不失效
  display: table;
  margin: 0;
  overflow: visible;
  border: 0;
  font-variant-numeric: tabular-nums;

  thead th {
    position: sticky;
    top: 0;
    z-index: 1;
  }
}

.sm-row {
  cursor: pointer;

  &.is-selected td:first-child {
    box-shadow: inset 3px 0 0 var(--ak-accent);
  }
}

.sm-wave th {
  background: var(--ak-bg-surface-2);
  font-weight: 700;
  font-size: var(--ak-fs-xs);
}

.sm-sub {
  font-weight: 400;
  font-size: var(--ak-fs-xs);
  color: var(--ak-fg-muted);
}

.sm-enemy {
  display: flex;
  align-items: center;
  gap: var(--ak-space-2);
  min-width: 0;

  // 地位：头像左边的色条，同敌人一览
  &[data-rank="elite"] .sm-enemy__icon {
    box-shadow: -3px 0 0 var(--ak-orange-500);
  }

  &[data-rank="boss"] .sm-enemy__icon {
    box-shadow: -3px 0 0 var(--ak-red-700);
  }
}

.sm-enemy__icon {
  flex: none;
  width: 32px;
  height: 32px;
  object-fit: contain;
}

.sm-enemy__name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

a.sm-enemy__name {
  color: var(--ak-link);

  &:hover {
    color: var(--ak-link-hover);
  }
}

.sm-frame {
  white-space: nowrap;
}

.sm-tip-anchor {
  cursor: help;
  text-decoration: underline dotted currentColor;
  text-underline-offset: 2px;

  &:focus-visible {
    outline: 2px solid var(--ak-focus);
    outline-offset: 2px;
  }
}

.sm-frames-btn {
  all: unset;
  display: block;
  margin-left: auto;
  color: var(--ak-link);
  cursor: pointer;
  font-size: var(--ak-fs-xs);
  white-space: nowrap;

  &:focus-visible {
    outline: 2px solid var(--ak-focus);
  }
}

.sm-frame-list td {
  background: var(--ak-bg-surface-2);
  font-size: var(--ak-fs-sm);
  white-space: normal;
}

.sm-interval {
  display: block;
  white-space: nowrap;
}

// 路线编号是数据里的下标，只用来看哪几组走同一条路：压淡
.sm-route-btn {
  all: unset;
  cursor: pointer;
  white-space: nowrap;
  color: var(--ak-fg-muted);

  &:focus-visible {
    outline: 2px solid var(--ak-focus);
    outline-offset: 2px;
  }
}
</style>
