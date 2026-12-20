import type { TileData } from "./level";

/**
 * 格子的底色按属性分，不按 tileKey：同一种功能地块既有铺在地面上的，也有铺在高台上的（tile_grass / tile_healing …）。
 *   high   高台（HIGHLAND，能放远程）
 *   ground 地面（LOWLAND，能走，能放近战）
 *   floor  不可放置位（LOWLAND，能走，不能放）
 *   fence  围栏（LOWLAND，不能走，能放近战）
 *   void   禁入区（不能走也不能放：tile_forbidden、深水、空袭侵入点所在的那种高处）
 *   none   tile_empty：地图上没有这一格
 */
export type Terrain = "high" | "ground" | "floor" | "fence" | "void" | "none";

/** 地块上另画的标记：起点 / 终点 / 空袭点 / 通道 / 地穴有专门的画法，其余功能地块画角标 */
export type TileMark =
  "start" | "end" | "flystart" | "telin" | "telout" | "hole" | "special";

const walkable = (t: TileData) =>
  t.passableMask === "ALL" || t.passableMask === "WALK_ONLY";

export function terrainOf(t: TileData): Terrain {
  if (t.tileKey === "tile_empty") return "none";
  const buildable = t.buildableType !== "NONE";
  if (t.heightType === "HIGHLAND") return buildable ? "high" : "void";
  if (walkable(t)) return buildable ? "ground" : "floor";
  return buildable ? "fence" : "void";
}

/** 只是底色、没有额外含义的地块 */
const PLAIN = new Set([
  "tile_road",
  "tile_floor",
  "tile_wall",
  "tile_forbidden",
  "tile_empty",
]);
const MARKS: Record<string, TileMark> = {
  tile_start: "start",
  tile_ftstart: "start",
  tile_end: "end",
  tile_end_cooperate: "end",
  tile_flystart: "flystart",
  tile_telin: "telin",
  tile_telout: "telout",
  tile_hole: "hole",
};

export function markOf(t: TileData): TileMark | null {
  if (PLAIN.has(t.tileKey)) return null;
  return MARKS[t.tileKey] ?? "special";
}

/** 底色的名字：同游戏 stage_table.tileInfo 里四种基础地块的叫法 */
export const TERRAIN_NAMES: Record<Exclude<Terrain, "none">, string> = {
  high: "高台",
  ground: "平地",
  floor: "不可放置位",
  fence: "围栏",
  void: "禁入区",
};

/** torappu assets/tile_info/tiles.json 单条结构（原样来自 stage_table.tileInfo） */
export interface RawTileInfo {
  name: string;
  description: string;
  isFunctional?: boolean;
}

export interface TileInfo {
  name: string;
  description: string;
}

export type TileInfoMap = Readonly<Record<string, TileInfo>>;

/** 去掉游戏富文本标签（<@ba.kw>…</>、<$…>），保留正文里的中文尖括号（<地穴>、<荒季> 等） */
export function stripTileRichText(text: string): string {
  return text.replace(/<[@$][^>]*>|<\/>/g, "");
}

/** 校验并规范化 torappu 的 tile_info/tiles.json */
export function normalizeTileInfo(raw: unknown): TileInfoMap {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: Record<string, TileInfo> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (!value || typeof value !== "object" || Array.isArray(value)) continue;
    const entry = value as Partial<RawTileInfo>;
    if (typeof entry.name !== "string") continue;
    out[key] = {
      name: stripTileRichText(entry.name),
      description:
        typeof entry.description === "string"
          ? stripTileRichText(entry.description)
          : "",
    };
  }
  return out;
}

/** tileInfo 里没有的（或尚未加载完成时）按底色起名，说明留空 */
export function tileInfo(t: TileData, map?: TileInfoMap | null): TileInfo {
  const info = map?.[t.tileKey];
  if (info) return info;
  const terrain = terrainOf(t);
  return {
    name: terrain === "none" ? "" : TERRAIN_NAMES[terrain],
    description: "",
  };
}
