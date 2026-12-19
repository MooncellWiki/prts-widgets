import { TORAPPU_ENDPOINT } from "@/utils/consts";

import { normalizeEnemyPrefabs, type EnemyPrefabMap } from "./enemies";
import { normalizeTileInfo, type TileInfoMap } from "./tiles";

/** torappu 上的解包数据：gamedata/latest 下的路径全小写 */
export const gamedata = (path: string) =>
  new URL(`/gamedata/latest/${path}`, TORAPPU_ENDPOINT);

/** torappu 跨资源版本累积归档的数据（gamedata/all，如已下架活动的关卡） */
export const gamedataAll = (path: string) =>
  new URL(`/gamedata/all/${path}`, TORAPPU_ENDPOINT);

/** torappu 的解包静态产物（raw 目录映射为 /assets） */
export const asset = (path: string) =>
  new URL(`/assets/${path}`, TORAPPU_ENDPOINT);

export async function fetchJson<T>(url: URL): Promise<T> {
  const resp = await fetch(url);
  if (!resp.ok) throw new Error(`HTTP ${resp.status} ${url}`);
  return resp.json();
}

/**
 * 预设装置的名字只在 character_table 里（压缩后 400 多 KB），只有关卡里有装置时才去取，
 * 几份地图共用一次请求
 */
let characterNames: Promise<Record<string, string>> | undefined;
export function fetchCharacterNames() {
  characterNames ??= fetchJson<Record<string, { name: string }>>(
    gamedata("excel/character_table.json"),
  ).then(
    (table) =>
      Object.fromEntries(Object.entries(table).map(([id, c]) => [id, c.name])),
    (error) => {
      characterNames = undefined;
      throw error;
    },
  );
  return characterNames;
}

/** 敌人预制体数值（torappu EnemyPrefabData 任务产出） */
export function fetchEnemyPrefabs(): Promise<EnemyPrefabMap> {
  return fetchJson<unknown>(asset("enemy_prefab/prefabs.json")).then(
    normalizeEnemyPrefabs,
  );
}

/** 地块名称与说明（torappu TileInfo 任务从 stage_table.tileInfo 拆出） */
export function fetchTileInfo(): Promise<TileInfoMap> {
  return fetchJson<unknown>(asset("tile_info/tiles.json")).then(
    normalizeTileInfo,
  );
}

/** levelId（stage_table 的写法，如 Obt/Main/level_main_01-07）→ torappu 上的路径：全小写 */
const normalize = (id: string) =>
  id
    .trim()
    .replace(/\.json$/i, "")
    .toLowerCase();
export const levelPath = (id: string) => `levels/${normalize(id)}.json`;

/** battle_misc_table.levelScenePairs：levelId → 实际读的那份关卡文件的 levelId（键已转小写） */
export function scenePairsOf(table: {
  levelScenePairs: Record<string, { levelId: string }>;
}): Record<string, string> {
  return Object.fromEntries(
    Object.entries(table.levelScenePairs).map(([k, v]) => [
      normalize(k),
      v.levelId,
    ]),
  );
}

let scenePairs: Promise<Record<string, string>> | undefined;
function fetchScenePairs() {
  scenePairs ??= fetchJson<Parameters<typeof scenePairsOf>[0]>(
    gamedata("battle/battle_misc_table.json"),
  ).then(scenePairsOf, (error) => {
    scenePairs = undefined;
    throw error;
  });
  return scenePairs;
}

/**
 * 优先从跨版本累积归档（gamedata/all/levels）读，取不到时退回 gamedata/latest/levels
 * （兼容归档尚未上线或 GameData 与 LevelArchive 之间的短暂窗口）。
 */
async function fetchLevelFile<T>(levelId: string): Promise<T> {
  const path = levelPath(levelId);
  try {
    return await fetchJson<T>(gamedataAll(path));
  } catch {
    return fetchJson<T>(gamedata(path));
  }
}

/**
 * 取关卡文件。ResourceRouter.GetLevelDataPath 0x8F3420：levelScenePairs 里有这一关的，读它指向的那份
 * （easy_ 关卡读同号 main_ 的文件，难度由符文区分）。表和关卡文件同时取，表里指向别处时再取一次。
 * 归档和最新版本都取不到时返回 null（例如尚未补录的历史活动关卡）。
 */
export async function fetchLevel<T>(levelId: string): Promise<T | null> {
  if (!levelId) return null;
  const direct = fetchLevelFile<T>(levelId);
  // 表取不到不影响直接读
  const pairs = await fetchScenePairs().catch(
    (error): Record<string, string> => {
      console.error("[StageMap] battle_misc_table 读取失败", error);
      return {};
    },
  );
  const target = pairs[normalize(levelId)];
  const level =
    target && normalize(target) !== normalize(levelId)
      ? fetchLevelFile<T>(target)
      : direct;
  // 两份都在飞时，不用的那份出错别冒成未处理的 rejection
  direct.catch(() => {});
  return level.catch((error) => {
    console.error("[StageMap] 关卡数据读取失败", levelId, error);
    return null;
  });
}
