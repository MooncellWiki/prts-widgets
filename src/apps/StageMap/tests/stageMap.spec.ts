import { createApp, nextTick } from "vue";

import { afterEach, describe, expect, it, vi } from "vitest";

import StageMap from "@/apps/StageMap/App.vue";
import {
  fetchEnemyPrefabs,
  fetchLevel,
  fetchLevelWithPreview,
  fetchTileInfo,
  fetchTrapInfo,
  levelPath,
  scenePairsOf,
} from "@/apps/StageMap/data/gamedata";
import {
  EnemyIndex,
  normalizeEnemyPrefabs,
  prefabOf,
  type EnemyPrefabMap,
} from "@/apps/StageMap/model/enemies";
import {
  Board,
  gridLabel,
  type ActionData,
  type CheckpointData,
  type LevelData,
  type MapData,
  type RouteData,
  type TileData,
} from "@/apps/StageMap/model/level";
import { buildMotionTrack } from "@/apps/StageMap/model/motionPreview";
import { effectiveSpeed } from "@/apps/StageMap/model/movement";
import { generateNextMap, PathGrid } from "@/apps/StageMap/model/pathfinding";
import { RoutePlanner } from "@/apps/StageMap/model/routes";
import {
  markOf,
  normalizeTileInfo,
  stripTileRichText,
  terrainOf,
  tileInfo,
  type TileInfoMap,
} from "@/apps/StageMap/model/tiles";
import {
  availableDifficulties,
  buildTimeline,
} from "@/apps/StageMap/model/timeline";
import { createStageMap } from "@/apps/StageMap/state/store";

import level0107 from "./fixtures/level_main_01-07.json";

// 地图从上往下写（同 mapData.map）：# 禁入 . 平地 , 不可放置 ^ 高台 S 起点 E 终点 O 地穴
const TILES: Record<string, TileData> = {
  "#": {
    tileKey: "tile_forbidden",
    heightType: "HIGHLAND",
    buildableType: "NONE",
    passableMask: "FLY_ONLY",
  },
  ".": {
    tileKey: "tile_road",
    heightType: "LOWLAND",
    buildableType: "MELEE",
    passableMask: "ALL",
  },
  ",": {
    tileKey: "tile_floor",
    heightType: "LOWLAND",
    buildableType: "NONE",
    passableMask: "ALL",
  },
  "^": {
    tileKey: "tile_wall",
    heightType: "HIGHLAND",
    buildableType: "RANGED",
    passableMask: "FLY_ONLY",
  },
  S: {
    tileKey: "tile_start",
    heightType: "LOWLAND",
    buildableType: "NONE",
    passableMask: "ALL",
  },
  E: {
    tileKey: "tile_end",
    heightType: "LOWLAND",
    buildableType: "NONE",
    passableMask: "ALL",
  },
  O: {
    tileKey: "tile_hole",
    heightType: "LOWLAND",
    buildableType: "NONE",
    passableMask: "ALL",
  },
};
const KEYS = Object.keys(TILES);

function mapData(
  rows: string[],
  blockEdges: MapData["blockEdges"] = null,
): MapData {
  return {
    map: rows.map((line) => [...line].map((ch) => KEYS.indexOf(ch))),
    tiles: KEYS.map((k) => TILES[k]),
    blockEdges,
  };
}
const gridOf = (rows: string[], edges?: MapData["blockEdges"]) =>
  new PathGrid(new Board(mapData(rows, edges)));

const route = (over: Partial<RouteData>): RouteData => ({
  motionMode: "WALK",
  startPosition: { row: 0, col: 0 },
  endPosition: { row: 0, col: 0 },
  checkpoints: null,
  allowDiagonalMove: true,
  ...over,
});
const cp = (
  type: CheckpointData["type"],
  row = 0,
  col = 0,
  time = 0,
): CheckpointData => ({
  type,
  time,
  position: { row, col },
  reachOffset: { x: 0, y: 0 },
});

describe("Board", () => {
  it("row 从下往上数，mapData.map 的第一行是最上面", () => {
    const board = new Board(mapData(["S.", "E#"]));
    expect(board.tile(0, 0)?.tileKey).toBe("tile_end");
    expect(board.tile(1, 0)?.tileKey).toBe("tile_start");
    expect(board.tile(0, 1)?.tileKey).toBe("tile_forbidden");
    expect(board.contains({ row: 2, col: 0 })).toBe(false);
  });

  it("坐标从左下角 (0, 0) 起，先列后行", () => {
    expect(gridLabel({ row: 0, col: 0 })).toBe("(0, 0)");
    expect(gridLabel({ row: 3, col: 10 })).toBe("(10, 3)");
    expect(gridLabel({ row: 26, col: 1 })).toBe("(1, 26)");
  });
});

describe("tiles", () => {
  it("底色按高度 / 可放置 / 可通行分，不看 tileKey", () => {
    expect(terrainOf(TILES["^"])).toBe("high");
    expect(terrainOf(TILES["."])).toBe("ground");
    expect(terrainOf(TILES[","])).toBe("floor");
    expect(terrainOf(TILES["#"])).toBe("void");
    expect(
      terrainOf({
        tileKey: "tile_grass",
        heightType: "HIGHLAND",
        buildableType: "RANGED",
        passableMask: "FLY_ONLY",
      }),
    ).toBe("high");
    expect(
      terrainOf({
        tileKey: "tile_fence",
        heightType: "LOWLAND",
        buildableType: "MELEE",
        passableMask: "FLY_ONLY",
      }),
    ).toBe("fence");
  });

  it("基础地块没有标记，起点终点有专门的画法，其余功能地块画角标", () => {
    expect(markOf(TILES["."])).toBeNull();
    expect(markOf(TILES.S)).toBe("start");
    expect(markOf(TILES.O)).toBe("hole");
    expect(markOf({ ...TILES["."], tileKey: "tile_healing" })).toBe("special");
  });

  it("名称取 torappu 的地块说明，未加载或没有的按底色起名；仅剥离游戏富文本标签", () => {
    const map: TileInfoMap = normalizeTileInfo({
      tile_floor: {
        name: "不可放置位",
        description: "不可放置单位，可以通行",
        isFunctional: false,
      },
      tile_grass: {
        name: "草丛",
        description: "置于其中的干员不会成为敌军远程攻击的目标",
        isFunctional: true,
      },
      tile_alchemy_road: {
        name: "塑能砖",
        description: "部署我方干员时，发出一道<@ba.kw>能量束</>",
        isFunctional: true,
      },
      tile_water: {
        name: "清澈水域",
        description: "可使用<蟹蟹抽水泵>采集<清水>",
        isFunctional: true,
      },
    });
    expect(stripTileRichText("发出一道<@ba.kw>能量束</>与<地穴>")).toBe(
      "发出一道能量束与<地穴>",
    );
    expect(tileInfo(TILES[","], map).name).toBe("不可放置位");
    expect(tileInfo({ ...TILES["."], tileKey: "tile_grass" }, map)).toEqual({
      name: "草丛",
      description: "置于其中的干员不会成为敌军远程攻击的目标",
    });
    expect(
      tileInfo({ ...TILES["."], tileKey: "tile_alchemy_road" }, map),
    ).toEqual({
      name: "塑能砖",
      description: "部署我方干员时，发出一道能量束",
    });
    expect(tileInfo({ ...TILES["."], tileKey: "tile_water" }, map)).toEqual({
      name: "清澈水域",
      description: "可使用<蟹蟹抽水泵>采集<清水>",
    });
    expect(
      tileInfo({ ...TILES["^"], tileKey: "tile_unknown_x" }, map).name,
    ).toBe("高台");
    expect(tileInfo({ ...TILES["."], tileKey: "tile_grass" })).toEqual({
      name: "平地",
      description: "",
    });
  });
});

describe("寻路（SPFA + 拉直）", () => {
  const OPEN = ["...", "...", "..."];

  it("允许斜走：空地上拉直成一条斜线", () => {
    const map = generateNextMap(gridOf(OPEN), { row: 0, col: 0 }, "WALK", true);
    expect(map[2][2].next).toEqual({ row: 0, col: 0 });
    expect(map[2][2].distance).toBe(4);
  });

  it("不许斜走：只并同一行 / 同一列，行优先就地改写", () => {
    const map = generateNextMap(
      gridOf(OPEN),
      { row: 0, col: 0 },
      "WALK",
      false,
    );
    // SPFA 按 上 右 下 左 扩展，(2,2) 原本沿 (2,1)(2,0)(1,0) 走；(2,0) 先被拉直到 (0,0)
    expect(map[2][0].next).toEqual({ row: 0, col: 0 });
    expect(map[2][2].next).toEqual({ row: 2, col: 0 });
  });

  it("视线被挡就停在拐点前", () => {
    // 右上角到左下角的直线穿过中间的高台
    const map = generateNextMap(
      gridOf(["....", ".^..", "E..."]),
      { row: 0, col: 0 },
      "WALK",
      true,
    );
    expect(map[2][3].next).not.toEqual({ row: 0, col: 0 });
  });

  it("副轴只差一格时外接矩形要全空：拐角有障碍就不能斜着切", () => {
    const map = generateNextMap(
      gridOf(["..", "^."]),
      { row: 0, col: 1 },
      "WALK",
      true,
    );
    // (1,0) 到 (0,1) 的外接矩形里有高台 (0,0)
    expect(map[1][0].next).toEqual({ row: 1, col: 1 });
  });

  it("被挡的边：两边都走不过去，只挡指定的移动方式", () => {
    const edges = [
      {
        pos: { row: 0, col: 1 },
        direction: "LEFT" as const,
        blockMask: "WALK_ONLY" as const,
      },
    ];
    const walk = generateNextMap(
      gridOf(OPEN, edges),
      { row: 0, col: 0 },
      "WALK",
      true,
    );
    expect(walk[0][1].distance).toBe(3);
    const fly = generateNextMap(
      gridOf(["###", "###", "###"], edges),
      { row: 0, col: 0 },
      "FLY",
      true,
    );
    expect(fly[0][1].distance).toBe(1);
  });

  it("地穴代价极高：有别的路就绕开", () => {
    const map = generateNextMap(
      gridOf(["...", "EO."]),
      { row: 0, col: 0 },
      "WALK",
      true,
    );
    expect(map[0][2].distance).toBe(4);
  });

  it("目标格不能通行时整张表都无效", () => {
    const map = generateNextMap(
      gridOf(["^."]),
      { row: 0, col: 0 },
      "WALK",
      true,
    );
    expect(map[0][1].distance).toBe(-1);
  });
});

describe("路线", () => {
  const planner = (rows: string[]) => new RoutePlanner(gridOf(rows));

  it("空地上从起点直线走到终点", () => {
    const path = planner(["S..", "...", "..E"]).plan(
      route({
        startPosition: { row: 2, col: 0 },
        endPosition: { row: 0, col: 2 },
      }),
    )!;
    expect(path.legs).toHaveLength(1);
    expect(path.legs[0].points).toEqual([
      { x: 0, y: 2 },
      { x: 2, y: 0 },
    ]);
  });

  it("每进一个新格子就按所在格重新查表：拐角处斜着切过去", () => {
    // L 形走廊：从左上往下再往右
    const path = planner(["S##", ".##", "..E"]).plan(
      route({
        startPosition: { row: 2, col: 0 },
        endPosition: { row: 0, col: 2 },
      }),
    )!;
    const pts = path.legs[0].points;
    expect(pts[0]).toEqual({ x: 0, y: 2 });
    expect(pts.at(-1)).toEqual({ x: 2, y: 0 });
    // 沿途每一点都在能走的格子里
    for (const p of pts)
      expect([",", ".", "S", "E"]).toContain(
        ["S##", ".##", "..E"][2 - Math.round(p.y)][Math.round(p.x)],
      );
  });

  it("停留、隐身、出现：等待点记下来，隐身走的和直接放过去的分段", () => {
    const path = planner(["S....", ".....", "....E"]).plan(
      route({
        startPosition: { row: 2, col: 0 },
        endPosition: { row: 0, col: 4 },
        checkpoints: [
          cp("WAIT_FOR_SECONDS", 0, 0, 5),
          cp("DISAPPEAR"),
          cp("MOVE", 2, 2),
          cp("APPEAR_AT_POS", 0, 2),
        ],
      }),
    )!;
    expect(path.stops).toEqual([
      { at: { x: 0, y: 2 }, type: "WAIT_FOR_SECONDS", time: 5 },
    ]);
    expect(path.legs.map((l) => l.kind)).toEqual([
      "hidden",
      "teleport",
      "walk",
    ]);
    expect(path.legs[1].points).toEqual([
      { x: 2, y: 2 },
      { x: 2, y: 0 },
    ]);
  });

  it("巡逻：到最后一个巡逻点后回到第一个，不去终点", () => {
    const path = planner(["S...", "....", "...E"]).plan(
      route({
        startPosition: { row: 2, col: 0 },
        endPosition: { row: 0, col: 3 },
        checkpoints: [cp("PATROL_MOVE", 2, 3), cp("PATROL_MOVE", 0, 0)],
      }),
    )!;
    expect(path.patrol).toBe(true);
    expect(path.end).toEqual({ x: 3, y: 2 });
  });

  it("走不到的检查点画一段直线并标出来", () => {
    const path = planner(["S#.", "###", "..E"]).plan(
      route({
        startPosition: { row: 2, col: 0 },
        endPosition: { row: 0, col: 2 },
      }),
    )!;
    expect(path.legs.some((l) => l.unreachable)).toBe(true);
  });

  it("没有路线（E_NUM）不画", () => {
    expect(planner(["S"]).plan(route({ motionMode: "E_NUM" }))).toBeNull();
    expect(planner(["S"]).plan(null)).toBeNull();
  });
});

const action = (over: Partial<ActionData>): ActionData => ({
  actionType: "SPAWN",
  managedByScheduler: true,
  key: "enemy_a",
  count: 1,
  preDelay: 0,
  interval: 0,
  routeIndex: 0,
  blockFragment: false,
  isUnharmfulAndAlwaysCountAsKilled: false,
  hiddenGroup: null,
  randomSpawnGroupKey: null,
  randomSpawnGroupPackKey: null,
  weight: 0,
  dontBlockWave: false,
  ...over,
});
const levelWith = (over: Partial<LevelData>): LevelData => ({
  options: {
    characterLimit: 8,
    maxLifePoint: 3,
    initialCost: 10,
    maxCost: 99,
    costIncreaseTime: 1,
    moveMultiplier: 0.5,
  },
  mapData: mapData(["S"]),
  routes: [],
  enemyDbRefs: [],
  waves: [],
  branches: null,
  predefines: null,
  runes: null,
  ...over,
});
const times = (
  lv: LevelData,
  diff: Parameters<typeof buildTimeline>[1] = "NORMAL",
) => buildTimeline(lv, diff).groups.map((g) => g.time);

describe("出兵时间（出现即被击倒）", () => {
  it("1-7：与第三方出兵表、关卡页最短用时 1分58秒 一致", () => {
    const t = buildTimeline(level0107 as unknown as LevelData, "NORMAL");
    expect(t.groups.map((g) => g.time)).toEqual([
      6, 12, 18, 19, 32, 35, 50, 50, 53, 56, 65, 65, 71, 71, 75, 76, 86, 87, 94,
      94, 99, 107, 108, 116,
    ]);
    expect(t.enemyCount).toEqual({ min: 41, max: 41 });
    expect(t.duration).toBe(118);
  });

  it("阶段的 preDelay 只加在偏移上；阶段时长 = 最大偏移（含非出兵动作）", () => {
    const lv = levelWith({
      waves: [
        {
          preDelay: 1,
          postDelay: 2,
          maxTimeWaitingForNextWave: -1,
          fragments: [
            {
              preDelay: 3,
              actions: [
                action({ preDelay: 1 }),
                action({ actionType: "DIALOG", preDelay: 10 }),
              ],
            },
            { preDelay: 0, actions: [action({ count: 2, interval: 4 })] },
          ],
        },
        {
          preDelay: 5,
          postDelay: 0,
          maxTimeWaitingForNextWave: -1,
          fragments: [{ preDelay: 0, actions: [action({})] }],
        },
      ],
    });
    // 1 + (3+1) = 5；第一阶段到对话 1+3+10 = 14 结束；第二阶段 14、18；第二波 18 + 2 + 5 = 25
    expect(times(lv)).toEqual([5, 14, 25]);
    expect(buildTimeline(lv, "NORMAL").duration).toBe(25);
  });

  it("路线预览固定两下、间隔 0.3 秒；出兵前 3 秒的自动预览会把整个阶段往后推", () => {
    const lv = levelWith({
      waves: [
        {
          preDelay: 0,
          postDelay: 0,
          maxTimeWaitingForNextWave: -1,
          fragments: [
            {
              preDelay: 0,
              actions: [
                action({
                  actionType: "PREVIEW_CURSOR",
                  count: 4,
                  interval: 20,
                }),
              ],
            },
            {
              preDelay: 0,
              actions: [action({ preDelay: 1, autoPreviewRoute: true })],
            },
          ],
        },
      ],
    });
    // 第一阶段 0.3 秒；第二阶段最早一项在 1 - 3 = -2，往后推 2 秒
    expect(times(lv)).toEqual([0.3 + 3]);
  });

  it("隐藏组按难度启用，disable 优先；替换敌人只在对应难度", () => {
    const lv = levelWith({
      waves: [
        {
          preDelay: 0,
          postDelay: 0,
          maxTimeWaitingForNextWave: -1,
          fragments: [
            {
              preDelay: 0,
              actions: [
                action({ key: "enemy_a" }),
                action({ key: "enemy_b", hiddenGroup: "raid", preDelay: 1 }),
                action({ key: "enemy_c", hiddenGroup: "gone", preDelay: 2 }),
              ],
            },
          ],
        },
      ],
      runes: [
        {
          difficultyMask: "FOUR_STAR",
          key: "level_hidden_group_enable",
          blackboard: [{ key: "key", value: 0, valueStr: "raid" }],
        },
        {
          difficultyMask: "ALL",
          key: "level_hidden_group_enable",
          blackboard: [{ key: "key", value: 0, valueStr: "gone" }],
        },
        {
          difficultyMask: "ALL",
          key: "level_hidden_group_disable",
          blackboard: [{ key: "key", value: 0, valueStr: "gone" }],
        },
        {
          difficultyMask: "FOUR_STAR",
          key: "level_enemy_replace",
          blackboard: [
            { key: "key", value: 0, valueStr: "enemy_a" },
            { key: "value", value: 0, valueStr: "enemy_a_2" },
          ],
        },
      ],
    });
    expect(buildTimeline(lv, "NORMAL").groups.map((g) => g.key)).toEqual([
      "enemy_a",
    ]);
    expect(buildTimeline(lv, "FOUR_STAR").groups.map((g) => g.key)).toEqual([
      "enemy_a_2",
      "enemy_b",
    ]);
  });

  it("随机组按权重给概率，「这次不出」也占权重；总数给最少 / 最多", () => {
    const lv = levelWith({
      waves: [
        {
          preDelay: 0,
          postDelay: 0,
          maxTimeWaitingForNextWave: -1,
          fragments: [
            {
              preDelay: 0,
              actions: [
                action({
                  key: "enemy_a",
                  count: 2,
                  randomSpawnGroupKey: "g",
                  weight: 1,
                }),
                action({
                  key: "enemy_b",
                  count: 1,
                  randomSpawnGroupKey: "g",
                  weight: 2,
                }),
                action({
                  actionType: "EMPTY",
                  key: "",
                  randomSpawnGroupKey: "g",
                  weight: 1,
                }),
                action({ key: "enemy_c" }),
              ],
            },
          ],
        },
      ],
    });
    const t = buildTimeline(lv, "NORMAL");
    expect(t.groups.map((g) => g.chance)).toEqual([0.25, 0.5, null]);
    expect(t.enemyCount).toEqual({ min: 1, max: 3 });
  });

  it("不计数的敌人不进总数", () => {
    const lv = levelWith({
      waves: [
        {
          preDelay: 0,
          postDelay: 0,
          maxTimeWaitingForNextWave: -1,
          fragments: [
            {
              preDelay: 0,
              actions: [
                action({ key: "enemy_a", count: 3 }),
                action({ key: "enemy_x", count: 2 }),
              ],
            },
          ],
        },
      ],
    });
    expect(
      buildTimeline(lv, "NORMAL", { notCounted: (k) => k === "enemy_x" })
        .enemyCount,
    ).toEqual({ min: 3, max: 3 });
  });

  it("预设装置按 level_predefines_enable 改 hidden", () => {
    const inst = (alias: string, hidden: boolean) => ({
      position: { row: 0, col: 0 },
      direction: "UP" as const,
      hidden,
      alias,
      inst: { characterKey: "trap_x", level: 1, phase: "PHASE_0" },
    });
    const lv = levelWith({
      predefines: {
        characterInsts: [],
        tokenInsts: [inst("trap_x#1", true), inst("trap_x#2", true)],
      },
      runes: [
        {
          difficultyMask: "FOUR_STAR",
          key: "level_predefines_enable",
          blackboard: [{ key: "trap_x#2", value: 1, valueStr: null }],
        },
      ],
    });
    expect(buildTimeline(lv, "NORMAL").predefines.map((p) => p.hidden)).toEqual(
      [true, true],
    );
    expect(
      buildTimeline(lv, "FOUR_STAR").predefines.map((p) => p.hidden),
    ).toEqual([true, false]);
  });

  it("难度：easy_ / tough_ 单独一份文件；其余看符文里有没有突袭 / 险地", () => {
    const f = levelWith({
      runes: [
        {
          difficultyMask: "FOUR_STAR",
          key: "enemy_attribute_mul",
          blackboard: [],
        },
      ],
    });
    const s = levelWith({
      runes: [
        { difficultyMask: "SIX_STAR", key: "global_lifepoint", blackboard: [] },
      ],
    });
    expect(availableDifficulties(f, "main_01-07")).toEqual([
      "NORMAL",
      "FOUR_STAR",
    ]);
    expect(availableDifficulties(s, "main_15-04")).toEqual([
      "NORMAL",
      "SIX_STAR",
    ]);
    expect(availableDifficulties(f, "tough_14-15")).toEqual(["FOUR_STAR"]);
    expect(availableDifficulties(f, "easy_14-15")).toEqual(["EASY"]);
    expect(availableDifficulties(levelWith({}))).toEqual(["NORMAL"]);
  });
});

describe("随机出兵与随包", () => {
  const level = (actions: ActionData[]) =>
    levelWith({
      waves: [
        {
          preDelay: 0,
          postDelay: 0,
          maxTimeWaitingForNextWave: -1,
          fragments: [{ preDelay: 0, actions }],
        },
      ],
    });
  const choice = (
    key: string,
    count: number,
    group: string | null,
    pack: string | null,
    weight = 1,
  ) =>
    action({
      key,
      count,
      randomSpawnGroupKey: group,
      randomSpawnGroupPackKey: pack,
      weight,
    });

  it("rogue6_1-4 第三个阶段：互斥包的总数是 8–10，随包概率与选项相同", () => {
    const t = buildTimeline(
      level([
        action({ count: 3 }),
        choice("enemy_a", 3, "t1", null),
        choice("enemy_a", 4, "t1", null),
        choice("enemy_a", 2, "big", "s", 30),
        choice("enemy_a", 1, null, "s"),
        choice("enemy_a", 1, "big", "d", 70),
        choice("enemy_a", 1, null, "d"),
      ]),
      "NORMAL",
    );
    expect(t.enemyCount).toEqual({ min: 8, max: 10 });
    expect(t.groups.map((g) => g.chance)).toEqual([
      null,
      0.5,
      0.5,
      0.3,
      0.3,
      0.7,
      0.7,
    ]);
  });

  it("rogue5_4-5 的 t4：未启用的隐藏选项仍占权重，抽中时本组不出兵", () => {
    const lv = level([
      choice("enemy_a", 1, "t4", null, 20),
      choice("enemy_b", 1, "t4", null, 80),
      {
        ...choice("enemy_c", 1, "t4", null, 80),
        hiddenGroup: "copper_b",
      },
    ]);
    lv.runes = [
      {
        key: "level_hidden_group_enable",
        difficultyMask: "FOUR_STAR",
        blackboard: [{ key: "key", value: 0, valueStr: "copper_b" }],
      },
    ];
    const normal = buildTimeline(lv, "NORMAL");
    expect(normal.groups.map((g) => g.key)).toEqual(["enemy_a", "enemy_b"]);
    expect(normal.groups[0].chance).toBeCloseTo(20 / 180);
    expect(normal.groups[1].chance).toBeCloseTo(80 / 180);
    expect(normal.enemyCount).toEqual({ min: 0, max: 1 });
    const raid = buildTimeline(lv, "FOUR_STAR");
    expect(raid.groups.map((g) => g.chance)).toEqual([
      20 / 180,
      80 / 180,
      80 / 180,
    ]);
    expect(raid.enemyCount).toEqual({ min: 1, max: 1 });
  });

  it("抽中空 key 仍删除它的整包，不会单独留下随包敌人", () => {
    const t = buildTimeline(
      level([
        choice("", 1, "g", "empty"),
        choice("enemy_a", 1, "g", "full"),
        choice("enemy_empty_pack", 5, null, "empty"),
        choice("enemy_full_pack", 2, null, "full"),
      ]),
      "NORMAL",
    );
    expect(t.groups.map((g) => [g.key, g.chance])).toEqual([
      ["enemy_a", 0.5],
      ["enemy_full_pack", 0.5],
    ]);
    expect(t.enemyCount).toEqual({ min: 0, max: 3 });
  });

  it("装置激活动作也参与抽签并控制随包出兵", () => {
    const t = buildTimeline(
      level([
        {
          ...choice("trap_a", 1, "g", "a"),
          actionType: "ACTIVATE_PREDEFINED",
        },
        choice("enemy_b", 1, "g", "b"),
        choice("enemy_pack_a", 2, null, "a"),
        choice("enemy_pack_b", 4, null, "b"),
      ]),
      "NORMAL",
    );
    expect(t.groups.map((g) => g.chance)).toEqual([0.5, 0.5, 0.5]);
    expect(t.enemyCount).toEqual({ min: 2, max: 5 });
  });

  it("没有抽签选项控制的包始终保留", () => {
    const t = buildTimeline(
      level([choice("enemy_a", 3, null, "uncontrolled")]),
      "NORMAL",
    );
    expect(t.groups.map((g) => g.chance)).toEqual([null]);
    expect(t.enemyCount).toEqual({ min: 3, max: 3 });
  });

  it("同组的互斥选项共用一个包名时，无论抽中谁都会删除整个包", () => {
    const t = buildTimeline(
      level([
        choice("enemy_a", 1, "g", "shared"),
        choice("enemy_b", 2, "g", "shared"),
        choice("enemy_pack", 3, null, "shared"),
      ]),
      "NORMAL",
    );
    expect(t.groups).toEqual([]);
    expect(t.enemyCount).toEqual({ min: 0, max: 0 });
  });

  it("不同随机组控制同一个包时，必须同时抽中才保留", () => {
    const t = buildTimeline(
      level([
        choice("enemy_a", 1, "g1", "shared"),
        choice("enemy_b", 1, "g1", null),
        choice("enemy_c", 1, "g2", "shared"),
        choice("enemy_d", 1, "g2", null),
        choice("enemy_pack", 5, null, "shared"),
      ]),
      "NORMAL",
    );
    expect(t.groups.map((g) => g.chance)).toEqual([0.25, 0.5, 0.25, 0.5, 0.25]);
    expect(t.enemyCount).toEqual({ min: 1, max: 7 });
  });

  it("零权重选项不出场，也不拉长阶段", () => {
    const t = buildTimeline(
      level([
        { ...choice("enemy_never", 9, "g", null, 0), preDelay: 100 },
        choice("enemy_a", 1, "g", null),
      ]),
      "NORMAL",
    );
    expect(t.groups.map((g) => g.key)).toEqual(["enemy_a"]);
    expect(t.enemyCount).toEqual({ min: 1, max: 1 });
    expect(t.duration).toBe(0);
  });

  it("总权重为零时，同原生取第一项", () => {
    const t = buildTimeline(
      level([
        choice("enemy_first", 2, "g", null, 0),
        choice("enemy_second", 3, "g", null, 0),
      ]),
      "NORMAL",
    );
    expect(t.groups.map((g) => [g.key, g.chance])).toEqual([
      ["enemy_first", 1],
    ]);
    expect(t.enemyCount).toEqual({ min: 2, max: 2 });
  });

  it("几十个独立组分别求和，不枚举所有组合", () => {
    const actions = Array.from({ length: 40 }, (_, i) => [
      choice("enemy_a", 1, `g${i}`, `a${i}`),
      choice("enemy_b", 2, `g${i}`, `b${i}`),
      choice("enemy_pack_a", 1, null, `a${i}`),
      choice("enemy_pack_b", 1, null, `b${i}`),
    ]).flat();
    expect(buildTimeline(level(actions), "NORMAL").enemyCount).toEqual({
      min: 80,
      max: 120,
    });
  });
});

describe("出生动画与分支", () => {
  const wave = (actions: ActionData[], preDelay = 0) => ({
    preDelay: 0,
    postDelay: 0,
    maxTimeWaitingForNextWave: -1,
    fragments: [{ preDelay, actions }],
  });

  it("出兵提前 delayToBorn 秒，阶段跟着变短", () => {
    const lv = levelWith({
      waves: [
        wave([action({ key: "enemy_born", preDelay: 5 })]),
        wave([action({ key: "enemy_a", preDelay: 2 })]),
      ],
    });
    const bornDelay = (key: string) => (key === "enemy_born" ? 1.5 : 0);
    // 第一阶段 5 − 1.5 = 3.5；第二阶段接着 3.5 + 2
    expect(
      buildTimeline(lv, "NORMAL", { bornDelay }).groups.map((g) => g.time),
    ).toEqual([3.5, 5.5]);
    // 提前不早于阶段开始
    expect(
      buildTimeline(lv, "NORMAL", { bornDelay: () => 9 }).groups[0].time,
    ).toBe(0);
  });

  it("分支里的出兵单独列出：每段从被触发时算、走 extraRoutes、隐藏组照样管、不替换敌人", () => {
    const lv = levelWith({
      waves: [wave([action({ key: "enemy_a" })])],
      branches: {
        summon: {
          phases: [
            {
              preDelay: 1,
              actions: [action({ key: "enemy_a", preDelay: 2, routeIndex: 3 })],
            },
            {
              preDelay: 0,
              actions: [
                action({ key: "enemy_b" }),
                action({ key: "enemy_c", hiddenGroup: "off" }),
              ],
            },
          ],
        },
      },
      runes: [
        {
          difficultyMask: "ALL",
          key: "level_enemy_replace",
          blackboard: [
            { key: "key", value: 0, valueStr: "enemy_a" },
            { key: "value", value: 0, valueStr: "enemy_a_2" },
          ],
        },
      ],
    });
    const t = buildTimeline(lv, "NORMAL");
    expect(t.groups.map((g) => g.key)).toEqual(["enemy_a_2"]);
    expect(t.enemyCount).toEqual({ min: 1, max: 1 });
    expect(
      t.branchGroups.map((g) => [
        g.branch?.phase,
        g.time,
        g.key,
        g.routeIndex,
        g.extraRoute,
      ]),
    ).toEqual([
      [0, 3, "enemy_a", 3, true],
      [1, 0, "enemy_b", 0, true],
    ]);
  });
});

describe("转向", () => {
  const L = ["S##", ".##", "..E"];
  const plan = (steering?: {
    speed: number;
    factor: number;
    maxForce: number;
  }) =>
    new RoutePlanner(gridOf(L)).plan(
      route({
        startPosition: { row: 2, col: 0 },
        endPosition: { row: 0, col: 2 },
      }),
      steering,
    )!;

  it("逐帧积分：拐角是一段弧，最后停在终点附近", () => {
    const pts = plan({ speed: 0.5, factor: 8, maxForce: 10 }).legs[0].points;
    expect(pts.length).toBeGreaterThan(3);
    const end = pts.at(-1)!;
    expect(Math.hypot(end.x - 2, end.y)).toBeLessThanOrEqual(0.05);
    // 弧都在能走的格子里
    for (const p of pts)
      expect(L[2 - Math.round(p.y)][Math.round(p.x)]).not.toBe("#");
  });

  it("转得越慢冲得越远：进了下一格才拐，惯性带着更贴近拐角", () => {
    // 拐角附近离格子中心 (0,0) 的最近距离
    const corner = (factor: number) =>
      Math.min(
        ...plan({ speed: 1, factor, maxForce: 100 }).legs[0].points.map((p) =>
          Math.hypot(p.x, p.y),
        ),
      );
    expect(corner(2)).toBeLessThan(corner(20));
  });

  it("不知道敌人时按瞬间转向画折线", () => {
    expect(plan().legs[0].points).toHaveLength(3);
  });

  it.each([0, -1, Number.NaN, Number.POSITIVE_INFINITY])(
    "移速 %s 时原地停下，不进入逐帧模拟或退回几何路线",
    (speed) => {
      // 17-4 默认首组的泄漏源就是零移速，但路线起点与终点不同。
      const path = plan({ speed, factor: 8, maxForce: 10 });
      expect(path.legs).toEqual([]);
      expect(path.end).toEqual(path.start);
      expect(path.patrol).toBe(false);
    },
  );

  it("静止单位停在第一个未到达的移动检查点，保留之前的等待点", () => {
    const path = new RoutePlanner(gridOf(["S.E"])).plan(
      route({
        endPosition: { row: 0, col: 2 },
        checkpoints: [
          cp("WAIT_FOR_SECONDS", 0, 0, 50),
          cp("PATROL_MOVE", 0, 1),
          cp("APPEAR_AT_POS", 0, 2),
          cp("WAIT_FOR_SECONDS", 0, 2, 10),
        ],
      }),
      { speed: 0, factor: 8, maxForce: 10 },
    )!;
    expect(path.legs).toEqual([]);
    expect(path.stops).toEqual([
      { at: { x: 0, y: 0 }, type: "WAIT_FOR_SECONDS", time: 50 },
    ]);
    expect(path.end).toEqual({ x: 0, y: 0 });
    expect(path.patrol).toBe(false);
  });
});

describe("敌人数据", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  const samplePrefabs: EnemyPrefabMap = normalizeEnemyPrefabs({
    enemy_10002_trtrsl: {
      delayToBorn: 1,
      onlyDelayToBornOnTileStart: false,
      steeringFactor: 8,
      maxSteeringForce: 10,
    },
    enemy_10103_mjcppp: {
      delayToBorn: 1,
      onlyDelayToBornOnTileStart: true,
      steeringFactor: 8,
      maxSteeringForce: 10,
    },
  });

  it("预制体：未加载或表里没有的按缺省值", () => {
    expect(prefabOf("enemy_10002_trtrsl", samplePrefabs).delayToBorn).toBe(1);
    expect(
      prefabOf("enemy_10103_mjcppp", samplePrefabs).noDelayOnStartTile,
    ).toBe(true);
    expect(prefabOf("enemy_10002_trtrsl")).toEqual({
      delayToBorn: 0,
      noDelayOnStartTile: false,
      steeringFactor: 8,
      maxSteeringForce: 10,
    });
    expect(prefabOf("enemy_unknown", samplePrefabs)).toEqual({
      delayToBorn: 0,
      noDelayOnStartTile: false,
      steeringFactor: 8,
      maxSteeringForce: 10,
    });
  });

  it("按 level 取，没定义的退回 0 级；关卡的 overwrittenData 再盖一层", () => {
    const field = <T>(m_value: T, m_defined = true) => ({ m_defined, m_value });
    const index = new EnemyIndex(
      {
        enemies: [
          {
            Key: "enemy_x",
            Value: [
              {
                level: 0,
                enemyData: {
                  name: field("甲"),
                  prefabKey: field("enemy_x"),
                  levelType: field("ELITE" as const),
                  motion: field("WALK" as const),
                  notCountInTotal: field(false),
                  attributes: { moveSpeed: field(1.1) },
                },
              },
              {
                level: 1,
                enemyData: {
                  name: field("", false),
                  prefabKey: field("", false),
                  levelType: field("NORMAL" as const, false),
                  motion: field("WALK" as const, false),
                  notCountInTotal: field(false, false),
                  attributes: { moveSpeed: field(0.5) },
                },
              },
            ],
          },
        ],
      },
      samplePrefabs,
    );
    const info = index.resolve("enemy_x", {
      useDb: true,
      id: "enemy_x",
      level: 1,
      overwrittenData: { prefabKey: field("enemy_10002_trtrsl") },
    });
    expect(info).toMatchObject({ name: "甲", rank: "elite", moveSpeed: 0.5 });
    expect(info.prefab.delayToBorn).toBe(1);
  });

  it("关卡文件路径小写；levelScenePairs 保留关卡路径与映射预览图 ID", () => {
    expect(levelPath("Obt/Main/level_main_01-07")).toBe(
      "levels/obt/main/level_main_01-07.json",
    );
    expect(
      scenePairsOf({
        levelScenePairs: {
          "Obt/Main/level_easy_09-01": {
            levelId: "Obt/Main/level_main_09-01",
            hookedMapPreviewId: "main_09-01",
          },
          "Activities/ACT1BOSSRUSH/level_bossrush1_ex01": {
            levelId: "Activities/ACT1BOSSRUSH/level_bossrush1_ex01",
            hookedMapPreviewId: null,
          },
        },
      }),
    ).toEqual({
      "obt/main/level_easy_09-01": {
        levelId: "Obt/Main/level_main_09-01",
        hookedMapPreviewId: "main_09-01",
      },
      "activities/act1bossrush/level_bossrush1_ex01": {
        levelId: "Activities/ACT1BOSSRUSH/level_bossrush1_ex01",
      },
    });
  });

  it("fetchLevel 优先读 gamedata/all/levels，404 时退回 gamedata/latest/levels，并处理 levelScenePairs 重定向", async () => {
    const requested: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: URL | string) => {
        const url = String(input);
        requested.push(url);
        if (url.endsWith("/gamedata/latest/battle/battle_misc_table.json")) {
          return new Response(
            JSON.stringify({
              levelScenePairs: {
                "Obt/Main/level_easy_09-01": {
                  levelId: "Obt/Main/level_main_09-01",
                  hookedMapPreviewId: "main_09-01",
                },
                "Activities/ACT21side/Mission/level_act21side_01_m": {
                  levelId: "Activities/ACT21side/level_act21side_01",
                  hookedMapPreviewId: "act21side_01",
                },
              },
            }),
          );
        }
        if (url.endsWith("/gamedata/all/levels/obt/main/level_main_01-07.json"))
          return new Response(JSON.stringify({ id: "01-07-all" }));
        if (
          url.endsWith(
            "/gamedata/latest/levels/activities/act55side/level_act55side_01.json",
          )
        )
          return new Response(JSON.stringify({ id: "act55-latest" }));
        if (url.endsWith("/gamedata/all/levels/obt/main/level_main_09-01.json"))
          return new Response(JSON.stringify({ id: "09-01-all" }));
        return new Response("not found", { status: 404 });
      }),
    );

    // 命中累积归档，不回退 latest
    expect(await fetchLevel("Obt/Main/level_main_01-07")).toEqual({
      id: "01-07-all",
    });
    expect(
      requested.some((u) =>
        u.endsWith("/gamedata/latest/levels/obt/main/level_main_01-07.json"),
      ),
    ).toBe(false);

    // 归档 404 时退回 latest
    expect(await fetchLevel("Activities/Act55Side/level_act55side_01")).toEqual(
      { id: "act55-latest" },
    );

    // easy_ 按 levelScenePairs 重定向到 main_，同样优先读归档并带上 hookedMapPreviewId
    expect(await fetchLevelWithPreview("Obt/Main/level_easy_09-01")).toEqual({
      level: { id: "09-01-all" },
      mapPreviewId: "main_09-01",
    });

    // 关卡文件缺失时仍保留 hookedMapPreviewId 供截图回退
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(
      await fetchLevelWithPreview(
        "Activities/ACT21side/Mission/level_act21side_01_m",
      ),
    ).toEqual({
      level: null,
      mapPreviewId: "act21side_01",
    });

    // 两边都 404 且不在映射表时返回 null
    expect(await fetchLevel("Activities/Missing/level_none")).toBeNull();
    expect(errSpy).toHaveBeenCalledWith(
      "[StageMap] 关卡数据读取失败",
      "Activities/Missing/level_none",
      expect.any(Error),
    );
  });

  it("直连 404 且共享请求提前失败、映射表与挂载晚到时，不触发 unhandledrejection", async () => {
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => {
      unhandled.push(reason);
    };
    process.on("unhandledRejection", onUnhandled);
    vi.spyOn(console, "error").mockImplementation(() => {});

    try {
      vi.resetModules();
      let resolveMisc!: (resp: Response) => void;
      const miscPromise = new Promise<Response>((resolve) => {
        resolveMisc = resolve;
      });
      vi.stubGlobal(
        "fetch",
        vi.fn((input: URL | string) => {
          const url = String(input);
          if (url.endsWith("/gamedata/latest/battle/battle_misc_table.json"))
            return miscPromise;
          if (
            url.endsWith("/gamedata/all/levels/obt/main/level_main_09-01.json")
          )
            return Promise.resolve(
              new Response(JSON.stringify({ ...level0107, predefines: null })),
            );
          if (
            url.endsWith(
              "/gamedata/latest/levels/enemydata/enemy_database.json",
            )
          )
            return Promise.resolve(
              new Response(JSON.stringify({ enemies: [] })),
            );
          // 模拟 easy_09-01 直连、prefabs.json、tiles.json 先返回 404
          return Promise.resolve(new Response("not found", { status: 404 }));
        }),
      );

      const root = document.createElement("div");
      root.className = "stage-map-root";
      root.dataset.levelId = "Obt/Main/level_easy_09-01";
      root.dataset.stageId = "easy_09-01";
      document.body.append(root);

      const rlqQueue: [string[], () => void][] = [];
      (window as unknown as { RLQ: typeof rlqQueue }).RLQ = rlqQueue;

      await import("@/apps/StageMap/wiki");

      // 让快速 404 的 Promise 先落定并跨过一轮事件循环，挂载与 battle_misc_table 仍未完成
      await new Promise((r) => setTimeout(r, 20));
      expect(unhandled).toEqual([]);

      // battle_misc_table 晚到，且把挂载延迟到下一轮事件循环
      resolveMisc(
        new Response(
          JSON.stringify({
            levelScenePairs: {
              "Obt/Main/level_easy_09-01": {
                levelId: "Obt/Main/level_main_09-01",
                hookedMapPreviewId: "main_09-01",
              },
            },
          }),
        ),
      );
      await new Promise((r) => setTimeout(r, 20));
      expect(rlqQueue).toHaveLength(1);
      vi.stubGlobal("mw", {
        loader: { using: (_: string[], ready: () => void) => ready() },
      });
      rlqQueue[0][1]();
      await new Promise((r) => setTimeout(r, 20));
      await nextTick();

      expect(root.querySelector(".sm-board")).not.toBeNull();
      expect(unhandled).toEqual([]);
    } finally {
      process.off("unhandledRejection", onUnhandled);
      document.body.innerHTML = "";
      delete (window as unknown as { RLQ?: unknown }).RLQ;
    }
  });

  it("fetchEnemyPrefabs、fetchTileInfo 和 fetchTrapInfo 从 torappu assets 拉取并规范化", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: URL | string) => {
        const url = String(input);
        if (url.endsWith("/assets/enemy_prefab/prefabs.json")) {
          return new Response(
            JSON.stringify({
              enemy_10002_trtrsl: {
                delayToBorn: 1,
                onlyDelayToBornOnTileStart: true,
                steeringFactor: 8,
                maxSteeringForce: 10,
              },
            }),
          );
        }
        if (url.endsWith("/assets/tile_info/tiles.json")) {
          return new Response(
            JSON.stringify({
              tile_trench: {
                name: "战壕",
                description: "发出一道<@ba.kw>屏障</>",
                isFunctional: true,
              },
            }),
          );
        }
        if (url.endsWith("/assets/trap_info/traps.json")) {
          return new Response(
            JSON.stringify({
              trap_001_crate: { avatar: true, affectsPath: true },
              trap_068_badbox: { box: "bad" },
              empty: {},
            }),
          );
        }
        return new Response("not found", { status: 404 });
      }),
    );

    const prefabs = await fetchEnemyPrefabs();
    expect(prefabs.enemy_10002_trtrsl).toEqual({
      delayToBorn: 1,
      noDelayOnStartTile: true,
      steeringFactor: 8,
      maxSteeringForce: 10,
    });

    const tiles = await fetchTileInfo();
    expect(tiles.tile_trench).toEqual({
      name: "战壕",
      description: "发出一道屏障",
    });

    const traps = await fetchTrapInfo();
    expect(traps).toEqual({
      trap_001_crate: { avatar: true, affectsPath: true },
      trap_068_badbox: { avatar: false, affectsPath: false, box: "bad" },
    });
  });
});

describe("StageMap", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    document.body.innerHTML = "";
  });

  async function mount(props: Record<string, unknown>) {
    // 装置名称要去 torappu 取 character_table：测试里给一份
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(JSON.stringify({ trap_002_emp: { name: "震撼装置" } })),
      ),
    );
    const host = document.createElement("div");
    document.body.append(host);
    const app = createApp(StageMap, props);
    app.mount(host);
    await new Promise((r) => setTimeout(r, 0));
    await nextTick();
    return { host, app };
  }

  it("1-7：画出地形、装置与选中那组的路线，点出兵表换路线", async () => {
    const enemyDb = Promise.resolve({
      enemies: [
        {
          Key: "enemy_1007_slime_2",
          Value: [
            {
              level: 0,
              enemyData: {
                name: { m_defined: true, m_value: "源石虫·α" },
                levelType: { m_defined: true, m_value: "NORMAL" },
                motion: { m_defined: true, m_value: "WALK" },
                notCountInTotal: { m_defined: false, m_value: false },
              },
            },
          ],
        },
      ],
    });
    const { host, app } = await mount({
      level: level0107,
      enemyDb,
      stageId: "main_01-07",
    });

    expect(host.querySelectorAll(".sm-tile")).toHaveLength(77);
    expect(host.querySelector(".sm-token")?.getAttribute("data-tip")).toBe(
      "(3, 3) · 震撼装置",
    );
    expect(host.querySelectorAll(".sm-route--active")).toHaveLength(1);
    const rows = host.querySelectorAll<HTMLElement>(".sm-row");
    expect(rows).toHaveLength(24);
    expect(host.textContent).toContain("源石虫·α");

    rows[3].click();
    await nextTick();
    expect(rows[3].classList.contains("is-selected")).toBe(true);
    expect(host.querySelector(".sm-step__now")?.textContent).toContain(
      "4 / 24",
    );
    app.unmount();
  });

  it("预览表按敌人派发帧显示出生帧，展开同组逐只帧号，关掉后还原静态时间", async () => {
    const level = levelWith({
      mapData: mapData(["S.E"]),
      routes: [route({ endPosition: { row: 0, col: 2 } })],
      waves: [
        {
          preDelay: 0,
          postDelay: 0,
          maxTimeWaitingForNextWave: -1,
          fragments: [
            {
              preDelay: 0,
              actions: [
                action({
                  autoPreviewRoute: true,
                  count: 3,
                  preDelay: 1,
                  interval: 1,
                }),
                action({ managedByScheduler: false, preDelay: 7 }),
              ],
            },
          ],
        },
      ],
    });
    const { host, app } = await mount({ level });
    const toggle = [...host.querySelectorAll("label")]
      .find((el) => el.textContent.includes("敌人 / 光标预览"))!
      .querySelector<HTMLInputElement>('[role="switch"]')!;
    const cells = () =>
      [...host.querySelectorAll(".sm-row td:first-child")].map((el) =>
        el.textContent.trim(),
      );
    const heading = () =>
      host.querySelector(".sm-table thead th")?.textContent.trim();
    expect(heading()).toBe("时间");
    expect(cells()).toEqual(["3s", "9s"]);
    toggle.click();
    await nextTick();
    // F1、F11 是光标。第一个敌人 F33 出现，其余还要计入前一个动作的执行帧。
    expect(heading()).toBe("出生帧");
    expect(cells()).toEqual(["F33", "—"]);
    expect(host.querySelector(".sm-step__now")?.textContent).toContain("F33");
    expect(host.querySelector(".sm-summary")?.textContent).toContain("F95");
    const expand = host.querySelector<HTMLButtonElement>(".sm-frames-btn")!;
    expand.click();
    await nextTick();
    expect(expand.getAttribute("aria-expanded")).toBe("true");
    expect(host.querySelector(".sm-frame-list")?.textContent.trim()).toBe(
      "F33 · F64 · F95",
    );
    const slider = host.querySelector<HTMLInputElement>(".sm-replay__slider")!;
    for (const f of [32, 33]) {
      slider.value = String(f);
      slider.dispatchEvent(new Event("input", { bubbles: true }));
      await nextTick();
      expect(host.querySelector(".sm-replay__clock")?.textContent).toContain(
        `F${f}`,
      );
      expect(host.querySelectorAll(".sm-marker--enemy")).toHaveLength(
        f === 33 ? 1 : 0,
      );
    }
    toggle.click();
    await nextTick();
    expect(cells()).toEqual(["3s", "9s"]);
    expect(heading()).toBe("时间");
    expect(host.querySelector(".sm-frame-list")).toBeNull();
    expect(host.querySelector(".sm-interval")?.textContent).toContain("1s");
    app.unmount();
  });

  it("同一敌人同路同时出兵也逐行匹配，分支 F0 和随机候选不混入主波次", async () => {
    const same = action({});
    const candidate = { randomSpawnGroupKey: "pick", weight: 1 };
    const s = createStageMap(
      levelWith({
        waves: [
          {
            preDelay: 0,
            postDelay: 0,
            maxTimeWaitingForNextWave: -1,
            fragments: [{ preDelay: 0, actions: [same, same, same] }],
          },
        ],
        extraRoutes: [route({})],
        branches: {
          trigger: {
            phases: [
              {
                preDelay: 0,
                actions: [
                  action(candidate),
                  action({ ...candidate, preDelay: 2 }),
                ],
              },
              { preDelay: 0, actions: [action({})] },
            ],
          },
        },
      }),
      {},
    );
    expect(s.spawnFrames.value).toBeNull();
    s.select(0);
    const first = s.current.value;
    s.replay.setEnabled(true);
    // 等偏移动作会被调度队列交换。预览按帧排序，显式选中的同路动作跟随原始条目。
    expect(s.spawnFrames.value?.groups).toEqual([[1], [2], [3], [0], [], [0]]);
    expect(s.state.selected).toBe(2);
    expect(s.current.value).toBe(first);
    s.step(1);
    s.step(1);
    await nextTick();
    expect(s.spawnFrames.value?.groups).toEqual([[1], [2], [3], [], [60], [0]]);
    expect(s.state.selected).toBe(4);
    expect(s.spawnFrames.value?.last).toBe(3);
    // 互斥候选换选后仍能翻到下一段，不会反复选中另一项。
    s.step(1);
    expect(s.current.value?.branch?.phase).toBe(1);
    s.replay.setEnabled(false);
    expect(s.spawnFrames.value).toBeNull();
    expect(s.state.selected).toBe(5);
  });

  it("同包随机分支成员在包槽位内按出生帧排序，展开逐只帧号点击原行不收起且键盘可达", async () => {
    const lv = levelWith({
      waves: [
        {
          preDelay: 0,
          postDelay: 0,
          maxTimeWaitingForNextWave: -1,
          fragments: [
            { preDelay: 0, actions: [action({ notCountInTotal: true })] },
          ],
        },
      ],
      extraRoutes: [route({}), route({}), route({})],
      branches: {
        pack_branch: {
          phases: [
            {
              preDelay: 0,
              actions: [
                action({
                  routeIndex: 0,
                  count: 2,
                  interval: 1,
                  preDelay: 1,
                  randomSpawnGroupKey: "g1",
                  randomSpawnGroupPackKey: "p1",
                  weight: 1,
                }),
                action({
                  routeIndex: 1,
                  preDelay: 1,
                  randomSpawnGroupPackKey: "p1",
                }),
                action({
                  routeIndex: 2,
                  preDelay: 1,
                  randomSpawnGroupPackKey: "p1",
                }),
                action({
                  routeIndex: 0,
                  preDelay: 1,
                  randomSpawnGroupKey: "g1",
                  randomSpawnGroupPackKey: "p2",
                  weight: 1,
                }),
              ],
            },
          ],
        },
      },
    });
    const { host, app } = await mount({ level: lv });
    // action.notCountInTotal 显示不计数标签且可键盘聚焦
    const uncounted = host.querySelector(".sm-enemy .sm-tip-anchor");
    expect(uncounted?.textContent?.trim()).toBe("不计数");
    expect(uncounted?.getAttribute("tabindex")).toBe("0");

    const toggle = [...host.querySelectorAll("label")]
      .find((el) => el.textContent.includes("敌人 / 光标预览"))!
      .querySelector<HTMLInputElement>('[role="switch"]')!;
    toggle.click();
    await nextTick();

    // 出生帧表头与未派发占位可键盘聚焦触发提示
    const th = host.querySelector(".sm-table thead th");
    expect(th?.getAttribute("tabindex")).toBe("0");
    const emptyFrame = host.querySelector(".sm-frame .sm-tip-anchor");
    expect(emptyFrame?.getAttribute("tabindex")).toBe("0");

    // p1 包内 3 项首只帧号单调递增，且多只项展开后重复点击该行不收起
    const rows = host.querySelectorAll<HTMLElement>(".sm-row");
    const p1Frames = [1, 2, 3].map((i) =>
      Number(rows[i].querySelector(".sm-frame")?.textContent?.slice(1)),
    );
    expect(p1Frames).toEqual([...p1Frames].sort((a, b) => a - b));
    const expandBtn = host.querySelector<HTMLButtonElement>(".sm-frames-btn")!;
    expandBtn.click();
    await nextTick();
    const listId = expandBtn.getAttribute("aria-controls")!;
    expect(host.querySelector(`#${CSS.escape(listId)}`)).not.toBeNull();
    expandBtn.closest("tr")!.click();
    await nextTick();
    expect(host.querySelector(`#${CSS.escape(listId)}`)).not.toBeNull();
    app.unmount();
  });

  it("关卡文件取不到时优先用 hookedMapPreviewId 截图，图片加载失败时退回空状态", async () => {
    const { host, app } = await mount({
      level: null,
      stageId: "easy_09-01",
      mapPreviewId: "main_09-01",
      enemyDb: Promise.reject(new Error("404")),
      enemyPrefabs: Promise.reject(new Error("404")),
      tileInfo: Promise.reject(new Error("404")),
    });
    const img = host.querySelector<HTMLImageElement>(".sm-preview");
    expect(img?.src).toBe(
      "https://torappu.prts.wiki/assets/map_preview/main_09-01.png",
    );

    // 截图也 404 时显示空状态
    img!.dispatchEvent(new Event("error"));
    await nextTick();
    expect(host.querySelector(".sm-preview")).toBeNull();
    expect(host.textContent).toContain("没有这一关的地图数据");
    app.unmount();

    // 没有映射图 ID 时退回 stageId（去掉难度后缀）
    const fallback = await mount({
      level: null,
      stageId: "act53side_01#f#",
    });
    expect(
      fallback.host.querySelector<HTMLImageElement>(".sm-preview")?.src,
    ).toBe("https://torappu.prts.wiki/assets/map_preview/act53side_01.png");
    fallback.app.unmount();
  });

  it("预制体与地块说明异步到达后，出兵时间、地块提示响应式更新且保持用户选中项", async () => {
    let resolvePrefabs!: (value: EnemyPrefabMap) => void;
    let resolveTiles!: (value: TileInfoMap) => void;
    const enemyPrefabs = new Promise<EnemyPrefabMap>(
      (resolve) => (resolvePrefabs = resolve),
    );
    const tileInfoPromise = new Promise<TileInfoMap>(
      (resolve) => (resolveTiles = resolve),
    );
    // 构造两组时间相邻的出兵：组 A（75 秒，无延迟，路线 #0）和组 B（76 秒，延迟 2 秒 → 74 秒，路线 #1）
    const level = levelWith({
      mapData: mapData(["S.E", "S.E"]),
      routes: [
        route({
          startPosition: { row: 1, col: 0 },
          endPosition: { row: 1, col: 2 },
        }),
        route({
          startPosition: { row: 0, col: 0 },
          endPosition: { row: 0, col: 2 },
        }),
      ],
      waves: [
        {
          preDelay: 0,
          postDelay: 0,
          maxTimeWaitingForNextWave: -1,
          fragments: [
            {
              preDelay: 0,
              actions: [
                action({
                  key: "enemy_early",
                  preDelay: 10,
                  count: 1,
                  routeIndex: 0,
                }),
                action({
                  key: "enemy_mask",
                  preDelay: 75,
                  count: 3,
                  routeIndex: 0,
                }),
                action({
                  key: "enemy_letter",
                  preDelay: 76,
                  count: 1,
                  routeIndex: 1,
                }),
              ],
            },
          ],
        },
      ],
    });
    const field = <T>(m_value: T) => ({ m_defined: true, m_value });
    const mkEnemy = (key: string, name: string) => ({
      Key: key,
      Value: [
        {
          level: 0,
          enemyData: {
            name: field(name),
            prefabKey: field(key),
            levelType: field("NORMAL" as const),
            motion: field("WALK" as const),
            notCountInTotal: field(false),
            attributes: { moveSpeed: field(1) },
          },
        },
      ],
    });
    const enemyDb = Promise.resolve({
      enemies: [
        mkEnemy("enemy_early", "先遣虫"),
        mkEnemy("enemy_mask", "戴面具的孩童"),
        mkEnemy("enemy_letter", "浮空信件"),
      ],
    });
    const { host, app } = await mount({
      level,
      enemyDb,
      enemyPrefabs,
      tileInfo: tileInfoPromise,
      stageId: "act_to_01",
    });

    // 开启回放并点击第 2 组「75 秒 · 戴面具的孩童 ×3（路线 #0）」
    const toggle = [...host.querySelectorAll("label")]
      .find((el) => el.textContent.includes("敌人 / 光标预览"))!
      .querySelector<HTMLInputElement>('[role="switch"]')!;
    toggle.click();
    await nextTick();
    host.querySelectorAll<HTMLElement>(".sm-row")[1].click();
    await nextTick();
    expect(host.querySelector(".sm-step__now")?.textContent).toContain("2 / 3");
    expect(host.querySelector(".sm-step__now")?.textContent).toContain(
      "戴面具的孩童",
    );

    const activeRoute = () =>
      host
        .querySelector(".sm-route--active .sm-route__line")
        ?.getAttribute("points") ?? null;
    const routeBefore = activeRoute();
    expect(routeBefore).not.toBeNull();

    // 异步注入预制体（浮空信件 delayToBorn=2 → 76s 提前到 74s，排到戴面具的孩童前面）与地块说明
    resolvePrefabs(
      normalizeEnemyPrefabs({
        enemy_letter: {
          delayToBorn: 2,
          onlyDelayToBornOnTileStart: false,
          steeringFactor: 8,
          maxSteeringForce: 10,
        },
      }),
    );
    resolveTiles(
      normalizeTileInfo({
        tile_start: {
          name: "测试侵入点",
          description: "从<@ba.kw>这里</>出兵",
          isFunctional: true,
        },
      }),
    );
    await new Promise((r) => setTimeout(r, 0));
    await nextTick();

    // 重排后行号自动挪到第 3 组，选中项仍是「戴面具的孩童」，不会被顶成「浮空信件」
    const rows = host.querySelectorAll<HTMLElement>(".sm-row");
    // 逻辑帧包括波次启动和更早的派发。三只孩童各占一帧。
    expect(rows[1].querySelector(".sm-frame")?.textContent).toBe("F2222");
    expect(rows[1].textContent).toContain("浮空信件");
    expect(rows[1].classList.contains("is-selected")).toBe(false);
    expect(rows[2].querySelector(".sm-frame")?.textContent).toBe("F2253");
    expect(host.querySelector(".sm-step__now")?.textContent).toContain("F2253");
    expect(host.querySelector(".sm-summary")?.textContent).toContain("F2255");
    expect(rows[2].textContent).toContain("戴面具的孩童");
    expect(rows[2].classList.contains("is-selected")).toBe(true);
    expect(host.querySelector(".sm-step__now")?.textContent).toContain("3 / 3");
    expect(host.querySelector(".sm-step__now")?.textContent).toContain(
      "戴面具的孩童",
    );
    // 预览高亮和切回静态后的高亮路线仍停留在路线 #0
    expect(activeRoute()).toBe(routeBefore);
    toggle.click();
    await nextTick();
    expect(rows[1].textContent).toContain("74s");
    expect(rows[2].textContent).toContain("75s");
    const staticRoute = activeRoute();
    expect(staticRoute).not.toBeNull();
    rows[1].click();
    await nextTick();
    expect(activeRoute()).not.toBe(staticRoute);
    rows[2].click();
    await nextTick();
    expect(activeRoute()).toBe(staticRoute);

    // 地块提示更新为 torappu 下发的名称与去标签说明
    const tips = [...host.querySelectorAll(".sm-tile")].map((el) =>
      el.getAttribute("data-tip"),
    );
    expect(
      tips.some((t) => t?.includes("测试侵入点") && t.includes("从这里出兵")),
    ).toBe(true);
    app.unmount();
  });

  it("模拟轨迹使用预制体转向参数，且关闭平滑转向时与静态路线统一按 100 / 100", async () => {
    const makeLevel = (steeringEnabled?: boolean) =>
      levelWith({
        options: {
          characterLimit: 8,
          maxLifePoint: 3,
          initialCost: 10,
          maxCost: 99,
          costIncreaseTime: 1,
          moveMultiplier: 0.5,
          ...(steeringEnabled === undefined ? {} : { steeringEnabled }),
        },
        mapData: mapData(["S##", ".##", "..E"]),
        routes: [
          route({
            motionMode: "WALK",
            startPosition: { row: 2, col: 0 },
            endPosition: { row: 0, col: 2 },
            allowDiagonalMove: false,
          }),
        ],
        waves: [
          {
            preDelay: 0,
            postDelay: 0,
            maxTimeWaitingForNextWave: -1,
            fragments: [
              {
                preDelay: 0,
                actions: [action({ key: "enemy_debris", routeIndex: 0 })],
              },
            ],
          },
        ],
      });
    const enemyDb = Promise.resolve({
      enemies: [
        {
          Key: "enemy_debris",
          Value: [
            {
              level: 0,
              enemyData: {
                name: { m_defined: true, m_value: "行星碎屑" },
                prefabKey: { m_defined: true, m_value: "enemy_debris" },
                levelType: { m_defined: true, m_value: "NORMAL" as const },
                motion: { m_defined: true, m_value: "WALK" as const },
                notCountInTotal: { m_defined: true, m_value: false },
                attributes: { moveSpeed: { m_defined: true, m_value: 2 } },
              },
            },
          ],
        },
      ],
    });
    const prefabs = normalizeEnemyPrefabs({
      enemy_debris: {
        delayToBorn: 0,
        onlyDelayToBornOnTileStart: false,
        steeringFactor: 20,
        maxSteeringForce: 100,
      },
    });

    const lv = makeLevel();
    const withPrefabs = createStageMap(lv, {
      enemyDb,
      enemyPrefabs: Promise.resolve(prefabs),
    });
    const withoutPrefabs = createStageMap(lv, { enemyDb });
    await new Promise((r) => setTimeout(r, 0));

    withPrefabs.replay.setEnabled(true);
    withoutPrefabs.replay.setEnabled(true);
    const planner = new RoutePlanner(new PathGrid(withPrefabs.board));
    const expectedFast = buildMotionTrack(planner, lv.routes![0]!, {
      kind: "enemy",
      steering: {
        speed: effectiveSpeed(2, 0.5),
        factor: 20,
        maxForce: 100,
      },
      bornDelay: 0,
      startFrame: 1,
      waveStartFrame: 1,
      fragmentStartFrame: 1,
    });
    const expectedDefault = buildMotionTrack(planner, lv.routes![0]!, {
      kind: "enemy",
      steering: {
        speed: effectiveSpeed(2, 0.5),
        factor: 8,
        maxForce: 10,
      },
      bornDelay: 0,
      startFrame: 1,
      waveStartFrame: 1,
      fragmentStartFrame: 1,
    });
    // 预制体 20/100 拐弯更快，回放时长与带预制体参数的一致，且区别于默认 8/10
    expect(expectedFast.duration).not.toBe(expectedDefault.duration);
    expect(withPrefabs.replay.maxFrame.value).toBe(1 + expectedFast.duration);
    expect(withoutPrefabs.replay.maxFrame.value).toBe(
      1 + expectedDefault.duration,
    );

    // 关闭平滑转向时，静态路线和回放均使用 factor=100 / maxForce=100
    const noSmoothLv = makeLevel(false);
    const noSmooth = createStageMap(noSmoothLv, {
      enemyDb,
      enemyPrefabs: Promise.resolve(prefabs),
    });
    await new Promise((r) => setTimeout(r, 0));
    noSmooth.replay.setEnabled(true);
    const expectedInstant = buildMotionTrack(planner, noSmoothLv.routes![0]!, {
      kind: "enemy",
      steering: {
        speed: effectiveSpeed(2, 0.5),
        factor: 100,
        maxForce: 100,
      },
      bornDelay: 0,
      startFrame: 1,
      waveStartFrame: 1,
      fragmentStartFrame: 1,
    });
    expect(noSmooth.replay.maxFrame.value).toBe(1 + expectedInstant.duration);
    const staticPath = noSmooth.pathOf(noSmooth.groups.value[0]);
    const expectedStatic = planner.plan(noSmoothLv.routes![0], {
      speed: 2 * 0.5,
      factor: 100,
      maxForce: 100,
    });
    expect(staticPath).toEqual(expectedStatic);
  });

  it("敌人数据库失败时，出兵表仍复用已取得的预制体出生延迟", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const lv = levelWith({
      mapData: mapData(["S.E"]),
      routes: [
        route({
          startPosition: { row: 0, col: 1 }, // tile_road（空降点，不跳过延迟）
          endPosition: { row: 0, col: 2 },
        }),
        route({
          startPosition: { row: 0, col: 0 }, // tile_start（标记 noDelayOnStartTile 时跳过延迟）
          endPosition: { row: 0, col: 2 },
        }),
      ],
      waves: [
        {
          preDelay: 0,
          postDelay: 0,
          maxTimeWaitingForNextWave: -1,
          fragments: [
            {
              preDelay: 0,
              actions: [
                action({ key: "enemy_drop", preDelay: 10, routeIndex: 0 }),
                action({ key: "enemy_drop", preDelay: 20, routeIndex: 1 }),
              ],
            },
          ],
        },
      ],
    });
    const store = createStageMap(lv, {
      enemyDb: Promise.reject(new Error("500")),
      enemyPrefabs: Promise.resolve(
        normalizeEnemyPrefabs({
          enemy_drop: {
            delayToBorn: 1.5,
            onlyDelayToBornOnTileStart: true,
            steeringFactor: 8,
            maxSteeringForce: 10,
          },
        }),
      ),
    });
    await new Promise((r) => setTimeout(r, 0));

    expect(store.enemiesFailed.value).toBe(true);
    expect(store.groups.value.map((g) => g.time)).toEqual([8.5, 20]);
    expect(store.timeline.value.duration).toBe(20);
  });
});
