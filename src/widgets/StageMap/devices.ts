import { TORAPPU_ENDPOINT } from "@/utils/consts";

import {
  samePos,
  type Board,
  type GridPos,
  type PredefinedInst,
  type RuneData,
} from "./level";
import { weightedIndex } from "./randomSpawns";

import type { DeviceEvent } from "./timeline";

// 各主题的宝箱使用不同的角色和皮肤。按角色 ID 分类，不能靠别名、权重或中文名称猜测。
const kinds = {
  chest: [
    "051_vultres",
    "065_normbox",
    "108_smbox",
    "757_skzbox",
    "223_dynbox",
    "321_shnbox",
    "416_gtreasure",
    "481_gtreasureb",
    "530_xb2gtr",
  ],
  thorn: [
    "066_rarebox",
    "109_smrbox",
    "224_dyrbox",
    "322_shrbox",
    "422_streasure",
    "531_xb2str",
  ],
  mimic: ["068_badbox", "110_smbbox", "758_skzmbx", "225_dysbox", "323_shsbox"],
  obstacle: [
    "001_crate",
    "020_roadblock",
    "027_stone",
    "032_mound",
    "097_hstone",
    "118_rockfl",
    "163_foolcrate",
    "207_mufrwl",
    "208_mufrst",
    "405_xbroadblock",
    "425_xbwall",
    "457_xbfort",
    "461_xbhydr",
    "480_roadblockxb",
    "594_xb2ostn",
    "629_xb2frt",
    "1105_accrate",
    "1640_akbtst",
  ],
};
export type DeviceKind = keyof typeof kinds;
const byId = new Map<string, DeviceKind>();
for (const kind of Object.keys(kinds) as DeviceKind[])
  for (const id of kinds[kind]) byId.set(`trap_${id}`, kind);

export const deviceKind = (id: string) => byId.get(id);
export const deviceLabels: Record<DeviceKind, string> = {
  chest: "宝箱",
  thorn: "刺箱",
  mimic: "怪箱",
  obstacle: "通行相关装置",
};

// 只有部分装置有独立头像。其他装置直接用矢量标识，避免逐项请求缺失的资源。
const portraits = new Set([
  "trap_001_crate",
  "trap_027_stone",
  "trap_108_smbox",
  "trap_109_smrbox",
  "trap_110_smbbox",
  "trap_118_rockfl",
]);
export const deviceIcon = (id: string) =>
  portraits.has(id)
    ? `${TORAPPU_ENDPOINT}/assets/char_avatar/${id}.png`
    : undefined;

export const deviceKey = (p: PredefinedInst) => p.alias || p.inst.characterKey;

/** 只排除可确认是怪箱召唤的分支。branch_id 可沿用其他主题的别名。 */
export function summonBranches(tokens: readonly PredefinedInst[]) {
  const keys = new Set<string>();
  for (const token of tokens) {
    if (deviceKind(token.inst.characterKey) !== "mimic") continue;
    for (const entry of token.overrideSkillBlackboard ?? [])
      if (entry.key === "branch_id" && entry.valueStr) keys.add(entry.valueStr);
  }
  return keys;
}

/** 2.8.01 LPredefinesTokensRandomSpawnOnTile。按符文顺序为预设分配空位，包含隐藏预设。 */
export function placeTokens(
  board: Board,
  tokens: readonly PredefinedInst[],
  runes: RuneData[],
  random = Math.random,
) {
  const placed = tokens.slice();
  for (const rune of runes) {
    if (rune.key !== "level_predefine_tokens_random_spawn_on_tile") continue;
    const values = (key: string) =>
      new Set(
        (rune.blackboard ?? [])
          .filter((p) => p.key === key && p.valueStr)
          .flatMap((p) => p.valueStr!.split("|")),
      );
    const ids = values("token_key");
    const tiles = values("tile");
    const slots: { pos: GridPos; weight: number }[] = [];
    for (let row = 0; row < board.height; row++)
      for (let col = 0; col < board.width; col++) {
        const tile = board.tile(row, col);
        if (tile && tiles.has(tile.tileKey))
          slots.push({
            pos: { row, col },
            weight: Math.trunc(
              tile.blackboard?.find((p) => p.key === "value")?.value ?? 1,
            ),
          });
      }
    const order: GridPos[] = [];
    while (slots.length) {
      const index = weightedIndex(
        slots.map((s) => s.weight),
        random,
      );
      order.push(slots.splice(index, 1)[0].pos);
    }
    for (const [i, p] of placed.entries()) {
      if (!ids.has(p.inst.characterKey)) continue;
      const position = order.find(
        (pos) =>
          !placed.some((other, j) => j !== i && samePos(other.position, pos)),
      );
      if (position) placed[i] = { ...p, position };
    }
  }
  return placed;
}

/** 随时可向前或向后跳帧。只在穿过装置事件时更新地图。 */
export function deviceState(events: readonly DeviceEvent[], frame: number) {
  const active = new Map<string, boolean>();
  for (const event of events) {
    if (event.frame > frame) break;
    active.set(event.key, event.active);
  }
  return active;
}
