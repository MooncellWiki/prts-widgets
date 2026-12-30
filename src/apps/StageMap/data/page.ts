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

function observeUnhandled<T>(promise: Promise<T>): Promise<T> {
  promise.catch(() => {});
  return promise;
}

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
