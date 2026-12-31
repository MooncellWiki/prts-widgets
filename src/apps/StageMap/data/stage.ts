import {
  fetchEnemyPrefabs,
  fetchJson,
  fetchLevelWithPreview,
  fetchTileInfo,
  fetchTrapInfo,
  gamedata,
  type LevelFetchResult,
} from "./gamedata";

import type { TrapInfoMap } from "../model/devices";
import type { EnemyDatabase, EnemyPrefabMap } from "../model/enemies";
import type { LevelData } from "../model/level";
import type { TileInfoMap } from "../model/tiles";

export const EXAMPLE_LEVEL_ID = "Obt/Main/level_main_01-07";
export const EXAMPLE_STAGE_ID = "main_01-07";
export const EXAMPLE_STAGE_QUERY = `?levelId=${EXAMPLE_LEVEL_ID}&stageId=${EXAMPLE_STAGE_ID}`;

export interface StageMapParams {
  levelId: string;
  stageId: string;
  theme?: "light" | "dark";
}

export interface StageMapExtras {
  enemyDb: Promise<EnemyDatabase>;
  enemyPrefabs: Promise<EnemyPrefabMap>;
  tileInfo: Promise<TileInfoMap>;
  trapInfo: Promise<TrapInfoMap>;
}

export function parseStageMapParams(params: URLSearchParams): StageMapParams {
  const levelId = params.get("levelId")?.trim() ?? "";
  const stageId = params.get("stageId")?.trim() ?? "";
  const rawTheme = params.get("theme")?.trim();
  const theme =
    rawTheme === "dark" || rawTheme === "light" ? rawTheme : undefined;
  return { levelId, stageId, theme };
}

// 挂载前（等皮肤样式与关卡加载期间）若这些请求提前失败，避免触发未处理的 rejection；
// 原 Promise 本身仍保持 rejected，组件挂载后的错误处理照常执行。
function observeUnhandled<T>(promise: Promise<T>): Promise<T> {
  promise.catch(() => {});
  return promise;
}

/** 不挡地图渲染的数据：敌人、预制体数值、地块说明与装置元信息，由组件自己等 */
export function fetchStageMapExtras(): StageMapExtras {
  return {
    enemyDb: observeUnhandled(
      fetchJson<EnemyDatabase>(
        gamedata("levels/enemydata/enemy_database.json"),
      ),
    ),
    enemyPrefabs: observeUnhandled(fetchEnemyPrefabs()),
    tileInfo: observeUnhandled(fetchTileInfo()),
    trapInfo: observeUnhandled(fetchTrapInfo()),
  };
}

export function loadStageMapLevel(
  levelId: string,
): Promise<LevelFetchResult<LevelData>> {
  return fetchLevelWithPreview<LevelData>(levelId);
}
