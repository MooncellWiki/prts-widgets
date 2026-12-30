import { TORAPPU_ENDPOINT } from "@/shared/domain/consts";

import {
  samePos,
  type BlackboardPair,
  type Board,
  type GridPos,
  type PredefinedInst,
  type RuneData,
} from "./level";

import type { DeviceEvent } from "./timeline";

/**
 * 装置分类与头像可用性均由 torappu TrapInfo 任务从游戏原始数据产出到
 * assets/trap_info/traps.json，不在此硬编码具体 trap_* ID：
 * - avatar：arts/charavatars/ 清单中是否存在 char_avatar/<id>.png（CharacterUtil.LoadCharAvatar）
 * - affectsPath：Token 预制体是否通过 _rewriteTileOptions 改写地块通行/移动代价/高度
 *   （Tile.RefreshTileOptionsViaToken 0x91B940）
 * - box：roguelike_topic_table.details[*].gameConst 中的宝箱角色
 *   （RoguelikeBattleUtil.CheckIsGoldTrap 0xDC39C0 / CheckIsRogue2GoldTrap 0xDC3BC0）
 */
export type DeviceKind = "chest" | "thorn" | "mimic" | "obstacle";
export type RoguelikeBoxKind = "gold" | "norm" | "rare" | "bad" | "tool";

/** torappu assets/trap_info/traps.json 单条结构（默认 false / 缺省字段已省略） */
export interface RawTrapInfo {
  avatar?: boolean;
  affectsPath?: boolean;
  box?: RoguelikeBoxKind;
}

export interface TrapInfo {
  avatar: boolean;
  affectsPath: boolean;
  box?: RoguelikeBoxKind;
}

export type TrapInfoMap = Readonly<Record<string, TrapInfo>>;

const BOX_KINDS = new Set<RoguelikeBoxKind>([
  "gold",
  "norm",
  "rare",
  "bad",
  "tool",
]);

/** 校验并规范化 torappu 的 trap_info/traps.json */
export function normalizeTrapInfo(raw: unknown): TrapInfoMap {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: Record<string, TrapInfo> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (!value || typeof value !== "object" || Array.isArray(value)) continue;
    const entry = value as Partial<RawTrapInfo>;
    const avatar = entry.avatar === true;
    const affectsPath = entry.affectsPath === true;
    const box =
      typeof entry.box === "string" &&
      BOX_KINDS.has(entry.box as RoguelikeBoxKind)
        ? (entry.box as RoguelikeBoxKind)
        : undefined;
    if (!avatar && !affectsPath && !box) continue;
    out[key.toLowerCase()] = { avatar, affectsPath, ...(box ? { box } : {}) };
  }
  return out;
}

export function deviceKind(
  id: string,
  trapInfo?: TrapInfoMap | null,
): DeviceKind | undefined {
  const info = trapInfo?.[id.toLowerCase()];
  if (!info) return undefined;
  if (info.box === "gold" || info.box === "norm" || info.box === "tool")
    return "chest";
  if (info.box === "rare") return "thorn";
  if (info.box === "bad") return "mimic";
  if (info.affectsPath) return "obstacle";
  return undefined;
}

export const deviceLabels: Record<DeviceKind, string> = {
  chest: "宝箱",
  thorn: "刺箱",
  mimic: "怪箱",
  obstacle: "通行相关装置",
};

export const deviceIcon = (id: string, trapInfo?: TrapInfoMap | null) =>
  trapInfo?.[id.toLowerCase()]?.avatar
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
export function summonBranches(
  tokens: readonly PredefinedInst[],
  trapInfo?: TrapInfoMap | null,
) {
  const keys = new Set<string>();
  for (const token of tokens) {
    if (deviceKind(token.inst.characterKey, trapInfo) !== "mimic") continue;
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
  if (rune.key.toLowerCase() !== "level_predefine_tokens_random_spawn_on_tile")
    return null;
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
