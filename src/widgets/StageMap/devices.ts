import { TORAPPU_ENDPOINT } from "@/utils/consts";

import {
  samePos,
  type BlackboardPair,
  type Board,
  type GridPos,
  type PredefinedInst,
  type RuneData,
} from "./level";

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
  mimic: [
    "068_badbox",
    "110_smbbox",
    "758_skzmbx",
    "225_dysbox",
    "323_shsbox",
    "623_xb2fke",
  ],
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
  "trap_405_xbroadblock",
  "trap_425_xbwall",
  "trap_457_xbfort",
  "trap_594_xb2ostn",
  "trap_629_xb2frt",
  "trap_623_xb2fke",
]);
export const deviceIcon = (id: string) =>
  portraits.has(id)
    ? `${TORAPPU_ENDPOINT}/assets/char_avatar/${id}.png`
    : undefined;

/** 2.8.01 PredefinedInst.GetAliasId 0x2473420：alias 为 null 或空串时回退 characterKey。 */
export const deviceKey = (p: PredefinedInst) => p.alias || p.inst.characterKey;

/**
 * 2.8.01 BattleController.SpawnPredefinedInstanceByAlias 0x668EF0 /
 * WithdrawPredefinedInstByAlias 0x66BE20：按 characterInsts → tokenInsts 顺序只匹配首个同别名实例。
 */
export function predefineIndexMap(predefines: readonly PredefinedInst[]) {
  const map = new Map<string, number>();
  for (const [i, p] of predefines.entries()) {
    const key = deviceKey(p);
    if (!map.has(key)) map.set(key, i);
  }
  return map;
}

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

/** 2.8.01 Blackboard.TryGetString 0x237ACE0：忽略 key 大小写，取第一条非空 valueStr。 */
function bbString(
  pairs: readonly BlackboardPair[] | null | undefined,
  key: string,
) {
  const target = key.toLowerCase();
  for (const p of pairs ?? [])
    if (p.key.toLowerCase() === target && p.valueStr) return p.valueStr;
  return null;
}

/** 2.8.01 BlackboardExtension.TryGetInt 0x2377A30：忽略 key 大小写，仅 valueStr 为空时取 Math.floor(value)。 */
function bbInt(
  pairs: readonly BlackboardPair[] | null | undefined,
  key: string,
  fallback: number,
) {
  const target = key.toLowerCase();
  for (const p of pairs ?? [])
    if (p.key.toLowerCase() === target && !p.valueStr)
      return Math.floor(p.value);
  return fallback;
}

function parsePlacementRune(rune: RuneData) {
  if (rune.key !== "level_predefine_tokens_random_spawn_on_tile") return null;
  const rawTokens = bbString(rune.blackboard, "token_key");
  const rawTiles = bbString(rune.blackboard, "tile");
  if (!rawTokens || !rawTiles) return null;
  const ids = new Set(rawTokens.split("|").filter(Boolean));
  const tiles = new Set(rawTiles.split("|").filter(Boolean));
  if (!ids.size || !tiles.size) return null;
  return { ids, tiles };
}

/** 至少有一条落位符文命中预设装置且地图上存在至少两个候选地块时，重排才有实际效果。 */
export function hasPlacementTargets(
  board: Board,
  tokens: readonly PredefinedInst[],
  runes: readonly RuneData[],
) {
  for (const rune of runes) {
    const parsed = parsePlacementRune(rune);
    if (!parsed) continue;
    if (!tokens.some((p) => parsed.ids.has(p.inst.characterKey))) continue;
    let slots = 0;
    for (let row = 0; row < board.height; row++)
      for (let col = 0; col < board.width; col++) {
        const tile = board.tile(row, col);
        if (tile && parsed.tiles.has(tile.tileKey) && ++slots >= 2) return true;
      }
  }
  return false;
}

/**
 * 2.8.01 LPredefinesTokensRandomSpawnOnTile.PreprocessLevelData 0xDA9B00：
 * - BattleController._InitRunes 0x66FF10 正序入队 PriorityQueue<Rune>.Add 0x54E3110，
 *   同优先级 (500) 在 CompareTo <= 0 时插到队首，故同优先级落位符文按逆序执行；
 * - 候选地块按 RandomExtensions.SortByWeight 0x483FC90（weight * random() 降序）排序；
 * - _CheckPosValid 0xDAA210 仅校验 tokenInsts 占位（包含隐藏预设），找到首个空位后原地更新。
 */
export function placeTokens(
  board: Board,
  tokens: readonly PredefinedInst[],
  runes: readonly RuneData[],
  random = Math.random,
) {
  const placed = tokens.slice();
  for (let r = runes.length - 1; r >= 0; r--) {
    const parsed = parsePlacementRune(runes[r]);
    if (!parsed) continue;
    const { ids, tiles } = parsed;
    const slots: { pos: GridPos; weight: number }[] = [];
    for (let row = 0; row < board.height; row++)
      for (let col = 0; col < board.width; col++) {
        const tile = board.tile(row, col);
        if (tile && tiles.has(tile.tileKey))
          slots.push({
            pos: { row, col },
            weight: bbInt(tile.blackboard, "value", 1),
          });
      }
    const order = slots
      .map((slot) => ({ pos: slot.pos, score: slot.weight * random() }))
      .sort((a, b) => b.score - a.score)
      .map((slot) => slot.pos);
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

/** 随时可向前或向后跳帧。按预设实例下标记录状态，只在穿过装置事件时更新地图。 */
export function deviceState(events: readonly DeviceEvent[], frame: number) {
  const active = new Map<number, boolean>();
  for (const event of events) {
    if (event.frame > frame) break;
    active.set(event.index, event.active);
  }
  return active;
}
