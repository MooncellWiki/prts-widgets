<script setup lang="ts">
import { computed, useTemplateRef } from "vue";

import { useElementSize } from "@vueuse/core";

import Block from "./Block.vue";
import { getMapColumnCount, type LevelData } from "./model";

import type { XbConstData } from "./data";

export interface Props {
  map: LevelData;
  embed?: boolean;
  xbMapConst: XbConstData;
}

const props = withDefaults(defineProps<Props>(), {
  embed: false,
});

const tokens = computed(() => {
  const result: Record<string, any> = {};
  const tokenInsts = props.map?.predefines.tokenInsts || [];
  for (const token of tokenInsts) {
    const pos = token.position;
    const coord = `${pos.row}-${pos.col}`;
    result[coord] = result[coord] ?? [];
    result[coord].push(token.inst.characterKey.replaceAll(/trap_\d+_/g, ""));
  }
  return result;
});

const black = computed(() => {
  const result: Record<string, string> = {};
  const configBlackBoard = props.map?.options.configBlackBoard || [];
  for (const block of configBlackBoard) {
    const val = block.valueStr;
    if (val === null) continue;

    const pos = val.replaceAll(/\(|\)/g, "").split(",");
    if (pos.length === 4) {
      // let list = []
      for (let y = Number.parseInt(pos[0]); y <= Number.parseInt(pos[2]); y++) {
        for (
          let x = Number.parseInt(pos[1]);
          x <= Number.parseInt(pos[3]);
          x++
        ) {
          result[`${y}-${x}`] = "rect";
        }
      }
    }
  }

  return result;
});

function getTile(index: number) {
  let a = props.map?.mapData.tiles[index].tileKey.replace("tile_", "");
  if (a === "floor" || a === "road") {
    const buildableType = props.map?.mapData.tiles[index].buildableType;
    const isRoad = [1, "MELEE", "ALL"].includes(buildableType);
    a = isRoad ? "road" : "floor";
  }
  return a;
}

function getToken(row: number, col: number) {
  return tokens.value[`${row}-${col}`];
}

// 模板里的 id、.xbmap 和各地块的类名别改：地块配色在 wiki 的 微件:XbMapViewer/style 里，按它们选
const rootRef = useTemplateRef<HTMLElement>("rootRef");
const { width: mapWidth } = useElementSize(rootRef);
const columnCount = computed(() => getMapColumnCount(props.map?.mapData));

// 图标字号和格子边框跟着地图实际宽度走；窗口缩放、侧栏切换或数据变更时自动重算
const cellSize = computed(() =>
  columnCount.value > 0 ? mapWidth.value / columnCount.value : 0,
);
const fontsize = computed(() => `${(cellSize.value / 9) * 5}px`);
const compactBorder = computed(
  () => columnCount.value > 25 || (cellSize.value > 0 && cellSize.value < 32),
);
</script>

<template>
  <div
    :id="embed ? 'mapmodal' : 'map'"
    ref="rootRef"
    :class="['xbmap', { 'xbmap--compact-border': compactBorder }]"
    :style="{ '--xb-cols': columnCount, '--xb-fontsize': fontsize }"
  >
    <template v-if="columnCount > 0">
      <div v-for="(row, i) in map.mapData.map" :key="i" class="row">
        <Block
          v-for="(board, n) in row"
          :key="i * row.length + n"
          :tile="getTile(board)"
          :tile-height-type="map.mapData.tiles[board].heightType.toString()"
          :tokens="getToken(map.mapData.map.length - 1 - i, n)"
          :black="black && black[`${map.mapData.map.length - 1 - i}-${n}`]"
          :blockmap="xbMapConst.blockmap"
        />
      </div>
    </template>
  </div>
</template>

<style scoped>
.xbmap {
  width: 100%;
}

/* 放大查看：格子至少 28px，窄屏下在弹窗内容区横向滚动 */
#mapmodal {
  min-width: calc(var(--xb-cols) * 28px);
}

#map .row,
#mapmodal .row {
  display: grid;
  grid-template-columns: repeat(var(--xb-cols), minmax(0, 1fr));
}

#map :deep(.block span),
#mapmodal :deep(.block span) {
  font-size: var(--xb-fontsize);
}

/* 特指度高于线上 Widget:XbMapViewer/style 的 .xbmap#map .road (1,2,0)，不加 !important 以保留 .icetur_* 特殊边框 */
.xbmap#map.xbmap--compact-border :deep(.block),
.xbmap#mapmodal.xbmap--compact-border :deep(.block) {
  border-width: 1px;
}
</style>
