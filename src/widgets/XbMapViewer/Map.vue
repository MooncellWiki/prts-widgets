<script setup lang="ts">
import { computed, useTemplateRef } from "vue";

import { useElementSize } from "@vueuse/core";

import Block from "./Block.vue";

import type { XbConstData } from "./consts";
import type { LevelData } from "./types";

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
const { width: rootWidth } = useElementSize(rootRef);
const width = computed(() => {
  const mapData = props.map.mapData;
  return mapData.width ?? mapData.map[0].length;
});

// 图标字号和格子边框跟着格子大小走；窗口缩放、侧栏收起时一起变
const cellSize = computed(() => rootWidth.value / width.value);
const fontsize = computed(() => `${(cellSize.value / 9) * 5}px`);
const bordersize = computed(() =>
  width.value <= 25 && cellSize.value >= 32 ? "2px" : "1px",
);
</script>

<template>
  <div :id="embed ? 'mapmodal' : 'map'" ref="rootRef" class="xbmap">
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
  </div>
</template>

<style scoped>
.xbmap {
  width: 100%;
}

/* 放大查看：格子至少 28px，手机上比屏幕宽，由对话框正文横向滚动 */
#mapmodal {
  min-width: calc(v-bind(width) * 28px);
}

#map .row {
  display: grid;
  grid-template-columns: repeat(v-bind(width), 1fr);
}

#map :deep(.block span) {
  font-size: v-bind(fontsize);
}

#map :deep(.block) {
  border-width: v-bind(bordersize);
}

#mapmodal .row {
  display: grid;
  grid-template-columns: repeat(v-bind(width), 1fr);
}

#mapmodal :deep(.block span) {
  font-size: v-bind(fontsize);
}

#mapmodal :deep(.block) {
  border-width: v-bind(bordersize);
}
</style>
