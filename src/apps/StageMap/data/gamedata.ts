import { TORAPPU_ENDPOINT } from "@/shared/domain/consts";

import { normalizeTrapInfo, type TrapInfoMap } from "../model/devices";
import { normalizeEnemyPrefabs, type EnemyPrefabMap } from "../model/enemies";
import { normalizeTileInfo, type TileInfoMap } from "../model/tiles";

import type { RuneData } from "../model/level";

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

export interface MatrixRune {
  runeId: string;
  sortId: number;
  score: number;
  essential: boolean;
  exclusiveGroupId: string | null;
  packedRune: {
    description: string;
    runes: Pick<RuneData, "key" | "blackboard" | "selector">[];
  };
}

type MatrixStage = { runes?: Record<string, MatrixRune> | null };
type Season = { stages?: Record<string, MatrixStage> | null };
interface CrisisTable {
  recalRuneData?: { seasons?: Record<string, Season> | null } | null;
}

// 全息的必选项可能改变默认出兵，挂载时就要加载。只共享原始配置，各地图独立选择。
let seasons: Promise<Season[]> | undefined;
export async function fetchMatrixRunes(
  stageId: string,
  { refresh = false } = {},
) {
  if (refresh) seasons = undefined;
  seasons ??= fetchJson<CrisisTable>(gamedata("excel/crisis_v2_table.json"))
    .then((table) => {
      const map = table?.recalRuneData?.seasons;
      if (!map || typeof map !== "object")
        throw new Error("crisis_v2_table 缺少 recalRuneData.seasons");
      return Object.values(map);
    })
    .catch((error) => {
      seasons = undefined;
      throw error;
    });
  for (const season of await seasons) {
    const runes = season?.stages?.[stageId]?.runes;
    if (runes && Object.keys(runes).length) {
      const items = Object.values(runes);
      if (
        items.every(
          (item) =>
            item &&
            typeof item.runeId === "string" &&
            item.packedRune &&
            Array.isArray(item.packedRune.runes),
        )
      )
        return items;
      seasons = undefined;
      throw new Error(`全息关卡 ${stageId} 指标数据格式异常`);
    }
  }
  throw new Error(`未找到全息关卡 ${stageId}`);
}

interface StageTable {
  stages?: Record<
    string,
    {
      advancedRuneIdList1?: string[] | null;
      advancedRuneIdList2?: string[] | null;
    }
  > | null;
  sixStarRuneData?: Record<
    string,
    { runeKey: string; runeDesc: string }
  > | null;
}

// 假设效果已在关卡文件中。仅在首次展开沙盘时取文案，不长期保留完整的关卡表。
let sandboxLabels: Promise<Map<string, Record<string, string>>> | undefined;
export async function fetchSandboxLabels(
  stageId: string,
  { refresh = false } = {},
) {
  if (refresh) sandboxLabels = undefined;
  sandboxLabels ??= fetchJson<StageTable>(gamedata("excel/stage_table.json"))
    .then((table) => {
      const stages = table?.stages;
      const sixStarRuneData = table?.sixStarRuneData;
      if (
        !stages ||
        typeof stages !== "object" ||
        !sixStarRuneData ||
        typeof sixStarRuneData !== "object"
      )
        throw new Error("stage_table 缺少沙盘符文数据");
      const labels = new Map<string, Record<string, string>>();
      for (const [id, stage] of Object.entries(stages)) {
        if (
          !stage?.advancedRuneIdList1?.length &&
          !stage?.advancedRuneIdList2?.length
        )
          continue;
        const ids = [
          ...(stage.advancedRuneIdList1 ?? []),
          ...(stage.advancedRuneIdList2 ?? []),
        ];
        const entries = ids.map((key) => sixStarRuneData[key]).filter(Boolean);
        if (entries.length)
          labels.set(
            id,
            Object.fromEntries(entries.map((r) => [r.runeKey, r.runeDesc])),
          );
      }
      return labels;
    })
    .catch((error) => {
      sandboxLabels = undefined;
      throw error;
    });
  return (await sandboxLabels).get(`${stageId}#s`);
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

/** 装置元信息（torappu TrapInfo 任务从头像清单、Token 预制体与肉鸽配置表产出） */
export function fetchTrapInfo(): Promise<TrapInfoMap> {
  return fetchJson<unknown>(asset("trap_info/traps.json")).then(
    normalizeTrapInfo,
  );
}

/** levelId（stage_table 的写法，如 Obt/Main/level_main_01-07）→ torappu 上的路径：全小写 */
const normalize = (id: string) =>
  id
    .trim()
    .replace(/\.json$/i, "")
    .toLowerCase();
export const levelPath = (id: string) => `levels/${normalize(id)}.json`;

export interface ScenePair {
  levelId: string;
  hookedMapPreviewId?: string;
}

export interface LevelFetchResult<T> {
  level: T | null;
  mapPreviewId?: string;
}

/** battle_misc_table.levelScenePairs：levelId → 实际关卡路径与映射预览图 ID（键已转小写） */
export function scenePairsOf(table: {
  levelScenePairs: Record<
    string,
    { levelId: string; hookedMapPreviewId?: string | null }
  >;
}): Record<string, ScenePair> {
  return Object.fromEntries(
    Object.entries(table.levelScenePairs).map(([k, v]) => {
      const previewId = v.hookedMapPreviewId?.trim();
      return [
        normalize(k),
        previewId
          ? { levelId: v.levelId, hookedMapPreviewId: previewId }
          : { levelId: v.levelId },
      ];
    }),
  );
}

let scenePairs: Promise<Record<string, ScenePair>> | undefined;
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
 * 取关卡文件与映射预览图 ID：
 * - ResourceRouter.GetLevelDataPath 0x989A20：levelScenePairs 里有这一关的，读它指向的那份
 *   （easy_ 关卡读同号 main_ 的文件，难度由符文区分）。
 * - StageDataUtil.LoadStagePreviewMap 0x29B98D0：回退截图优先使用 hookedMapPreviewId。
 * 表和关卡文件同时取，表里指向别处时再取一次；归档和最新版本都取不到时 level 为 null。
 */
export async function fetchLevelWithPreview<T>(
  levelId: string,
): Promise<LevelFetchResult<T>> {
  if (!levelId) return { level: null };
  const direct = fetchLevelFile<T>(levelId);
  // direct 可能在 battle_misc_table 返回前就 404，立刻绑定 catch 避免 unhandledrejection
  direct.catch(() => {});
  // 表取不到不影响直接读
  const pairs = await fetchScenePairs().catch(
    (error): Record<string, ScenePair> => {
      console.error("[StageMap] battle_misc_table 读取失败", error);
      return {};
    },
  );
  const pair = pairs[normalize(levelId)];
  const target = pair?.levelId;
  const levelPromise =
    target && normalize(target) !== normalize(levelId)
      ? fetchLevelFile<T>(target)
      : direct;
  const level = await levelPromise.catch((error) => {
    console.error("[StageMap] 关卡数据读取失败", levelId, error);
    return null;
  });
  return { level, mapPreviewId: pair?.hookedMapPreviewId };
}

export async function fetchLevel<T>(levelId: string): Promise<T | null> {
  return (await fetchLevelWithPreview<T>(levelId)).level;
}
