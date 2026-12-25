import { createApp } from "vue";

import {
  fetchEnemyPrefabs,
  fetchJson,
  fetchLevelWithPreview,
  fetchTileInfo,
  fetchTrapInfo,
  gamedata,
} from "@/widgets/StageMap/data";
import type { TrapInfoMap } from "@/widgets/StageMap/devices";
import type { EnemyDatabase, EnemyPrefabMap } from "@/widgets/StageMap/enemies";
import StageMap from "@/widgets/StageMap/index.vue";
import type { LevelData } from "@/widgets/StageMap/level";
import type { TileInfoMap } from "@/widgets/StageMap/tiles";

/**
 * 样式来自皮肤：Arknights 皮肤已加载全套，这两个模块是空操作；Vector / Minerva 上
 * 动态加载令牌 + 作用域 + 组件（skins.arknights.components）与官网字体
 * （skins.arknights.fonts：坐标 / 停留秒数用的 Bender），挂载前等它们就位。
 * 走 RLQ 而不是直接调 mw.loader.using 的原因见 VoiceTable.ts。
 */
const STYLE_MODULES = ["skins.arknights.components", "skins.arknights.fonts"];

// 挂载前（等 RLQ 与关卡加载期间）若共享请求提前失败，避免触发未处理的 rejection；
// 原 Promise 本身仍保持 rejected，组件挂载后的错误处理照常执行。
function observeUnhandled<T>(promise: Promise<T>): Promise<T> {
  promise.catch(() => {});
  return promise;
}

// 关卡页的普通 / 突袭两段可能各嵌一份；module 脚本只执行一次，所以一次挂上页面里所有的
const roots = document.querySelectorAll<HTMLElement>(".stage-map-root");
if (roots.length > 0) {
  // 敌人数据、预制体数值、地块说明与装置元信息不挡地图渲染：几份共用一次请求，交给组件自己等
  let enemyDb: Promise<EnemyDatabase> | undefined;
  let enemyPrefabs: Promise<EnemyPrefabMap> | undefined;
  let tileInfo: Promise<TileInfoMap> | undefined;
  let trapInfo: Promise<TrapInfoMap> | undefined;
  for (const [index, ele] of roots.entries()) {
    const { levelId = "", stageId = "" } = ele.dataset;
    const levelResult = fetchLevelWithPreview<LevelData>(levelId);
    enemyDb ??= observeUnhandled(
      fetchJson<EnemyDatabase>(
        gamedata("levels/enemydata/enemy_database.json"),
      ),
    );
    enemyPrefabs ??= observeUnhandled(fetchEnemyPrefabs());
    tileInfo ??= observeUnhandled(fetchTileInfo());
    trapInfo ??= observeUnhandled(fetchTrapInfo());
    const db = enemyDb;
    const prefabs = enemyPrefabs;
    const tiles = tileInfo;
    const traps = trapInfo;
    (window.RLQ = window.RLQ || []).push([
      STYLE_MODULES,
      async () => {
        const { level, mapPreviewId } = await levelResult;
        const app = createApp(StageMap, {
          level,
          levelId,
          mapPreviewId,
          enemyDb: db,
          enemyPrefabs: prefabs,
          tileInfo: tiles,
          trapInfo: traps,
          stageId,
        });
        // 同页多张地图各自独立 createApp，隔离 useId() 避免 SVG clipPath / marker ID 冲突
        app.config.idPrefix = `sm-${index}`;
        app.mount(ele);
      },
    ]);
  }
} else console.error(".stage-map-root not found");
