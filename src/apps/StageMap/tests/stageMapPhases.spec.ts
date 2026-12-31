import { createApp, effectScope, nextTick } from "vue";

import { afterEach, describe, expect, it, vi } from "vitest";

import StageMap from "@/apps/StageMap/App.vue";
import type { EnemyDatabase } from "@/apps/StageMap/model/enemies";
import {
  Board,
  type LevelData,
  type ActionData,
  type RouteData,
  type WaveData,
  type MapData,
} from "@/apps/StageMap/model/level";
import { clipPolyline, mapPhases } from "@/apps/StageMap/model/mapPhases";
import { buildTimeline } from "@/apps/StageMap/model/timeline";
import { createStageMap } from "@/apps/StageMap/state/store";
import MapBoard from "@/apps/StageMap/ui/MapBoard.vue";

import fixture from "./fixtures/level_main_01-07.json";

vi.mock("@/apps/StageMap/data/gamedata", () => ({
  fetchCharacterNames: async () => ({ left: "左侧装置", right: "右侧装置" }),
}));

const pos = (col: number, row = 1) => ({ row, col });
function route(from: number, to: number, row = 1): RouteData {
  return {
    motionMode: "WALK",
    startPosition: pos(from, row),
    endPosition: pos(to, row),
    allowDiagonalMove: true,
    checkpoints: null,
  };
}
function spawn(routeIndex: number, over: Partial<ActionData> = {}): ActionData {
  return {
    actionType: "SPAWN",
    managedByScheduler: true,
    key: "enemy",
    count: 1,
    interval: 0,
    preDelay: 0,
    routeIndex,
    blockFragment: false,
    isUnharmfulAndAlwaysCountAsKilled: false,
    hiddenGroup: null,
    randomSpawnGroupKey: null,
    randomSpawnGroupPackKey: null,
    weight: 1,
    dontBlockWave: false,
    ...over,
  };
}
const move = (key: string) =>
  spawn(0, { actionType: "PLAY_OPERA", key, preDelay: 1 });
const wave = (...actions: ActionData[]): WaveData => ({
  preDelay: 0,
  postDelay: 0,
  maxTimeWaitingForNextWave: -1,
  fragments: [{ preDelay: 0, actions }],
});
function map(width: number, spans: number[][], height = 3): MapData {
  const cells = Array.from({ length: height }, () =>
    Array<number>(width).fill(0),
  );
  for (const [from, to, row = 1] of spans)
    cells[height - 1 - row].fill(1, from, to + 1);
  return {
    map: cells,
    tiles: [
      {
        tileKey: "tile_forbidden",
        heightType: "LOWLAND",
        buildableType: "NONE",
        passableMask: "FLY_ONLY",
      },
      {
        tileKey: "tile_road",
        heightType: "LOWLAND",
        buildableType: "MELEE",
        passableMask: "ALL",
      },
    ],
  };
}
function level(): LevelData {
  return {
    ...(fixture as unknown as LevelData),
    mapData: map(50, [
      [1, 9],
      [36, 48],
    ]),
    runes: [
      {
        difficultyMask: "ALL",
        key: "env_system_new",
        blackboard: [
          {
            key: "camera_plugin_name",
            value: 0,
            valueStr: "act55side_camera_move_plugin",
          },
        ],
      },
    ],
    waves: [wave(spawn(0)), wave(spawn(1)), wave(spawn(2))],
    routes: [route(1, 9), route(3, 9), route(36, 48)],
    predefines: null,
    branches: null,
    extraRoutes: [],
    enemyDbRefs: null,
  };
}
function splitBoss() {
  const d = level();
  d.mapData = map(25, [
    [0, 11],
    [13, 13],
    [17, 23],
  ]);
  d.cameraPlugin = "rogue_4_boss4";
  d.runes = null;
  d.routes = [route(1, 6)];
  d.waves = [wave(spawn(0)), wave(move("move_camera"))];
  d.branches = { stage_2: { phases: [{ preDelay: 0, actions: [spawn(0)] }] } };
  d.extraRoutes = [route(19, 20)];
  return d;
}
let scope = effectScope();
afterEach(() => {
  scope.stop();
  scope = effectScope();
});
const store = (d: LevelData) => scope.run(() => createStageMap(d, {}))!;

describe("地图阶段与时间轴", () => {
  it("TL-10 前两波共用左区，右区保持原图坐标，全图不修改寻路或选择", () => {
    const s = store(level());
    expect(s.phases.value.areas).toEqual([
      { left: 0, bottom: 0, width: 11, height: 3 },
      { left: 35, bottom: 0, width: 15, height: 3 },
    ]);
    expect(s.board.width).toBe(50);
    s.state.hover = 2;
    expect(s.area.value?.left).toBe(35);
    s.state.hover = null;
    s.select(1);
    expect(s.phaseIndex.value).toBe(0);
    s.step(1);
    expect(s.phaseIndex.value).toBe(1);
    const path = s.boardRoutes.value[0].path;
    expect(path.start.x).toBe(36);
    s.selectPhase(-1);
    expect(s.area.value).toBeUndefined();
    expect(s.boardRoutes.value[0].path).toBe(path);
    expect(s.state.selected).toBe(2);
  });
  it("在真实清场后的新波起点切换，回退一帧、全图来回和退出回放都能保持一致", async () => {
    const s = store(level());
    s.replay.setEnabled(true);
    await nextTick();
    s.selectPhase(1);
    const start = s.replay.frame.value;
    expect(start).toBeGreaterThan(30);
    expect(s.spawnFrames.value?.waves[2]).toBe(start);
    expect(s.spawnFrames.value?.groups[2]).toEqual([start]);
    expect(s.spawnFrames.value?.last).toBe(start);
    expect(s.phaseIndex.value).toBe(1);
    s.replay.seek(start - 1);
    await nextTick();
    expect(s.phaseIndex.value).toBe(0);
    expect(s.state.selected).toBe(0);
    s.replay.seek(start);
    expect(s.phaseIndex.value).toBe(1);
    s.replay.seek(start + 20);
    s.replay.setRate(4);
    s.selectPhase(-1);
    s.selectPhase(1);
    expect(s.replay.frame.value).toBe(start + 20);
    expect(s.replay.rate.value).toBe(4);
    await nextTick();
    expect(s.state.selected).toBe(2);
    s.replay.setEnabled(false);
    expect(s.phaseIndex.value).toBe(1);
  });
  it("授法保留左侧飞行终点，主波次仅切镜，手动进入右侧分支从 F0 起算", async () => {
    const s = store(splitBoss());
    expect(s.area.value?.width).toBe(15);
    s.replay.setEnabled(true);
    const cut = s.replay.maxFrame.value;
    s.replay.seek(cut - 1);
    expect(s.phaseIndex.value).toBe(0);
    s.replay.seek(cut);
    expect(s.area.value).toEqual({ left: 16, bottom: 0, width: 9, height: 3 });
    expect(s.replay.scope.value).toBe("main");
    expect(s.branchStart.value).toBe(1);
    expect(s.replay.markers.value).toHaveLength(0);
    s.select(s.branchStart.value);
    await nextTick();
    expect(s.replay.frame.value).toBe(0);
    expect(s.replay.scope.value).toBe(JSON.stringify(["stage_2", 0]));
    expect(s.replay.markers.value[0].pos.x).toBe(19);
    s.selectPhase(0);
    expect(s.replay.scope.value).toBe("main");
    expect(s.phaseIndex.value).toBe(0);
    s.selectPhase(1);
    expect(s.current.value?.extraRoute).toBe(true);
  });
  it("不容拒绝按两次 PLAY_OPERA 的真实派发帧依次切换三个区域", () => {
    const d = level();
    d.mapData = map(36, [
      [1, 10],
      [14, 22],
      [26, 34],
    ]);
    d.routes = [route(1, 10), route(14, 22), route(26, 34)];
    d.waves = [
      wave(spawn(0)),
      wave(move("move_camera_1")),
      wave(spawn(1)),
      wave(move("move_camera_2")),
      wave(spawn(2)),
    ];
    const s = store(d);
    s.replay.setEnabled(true);
    expect(s.phases.value.areas.map((a) => a.left)).toEqual([0, 13, 25]);
    for (const i of [1, 2]) {
      s.selectPhase(i);
      const f = s.replay.frame.value;
      expect(s.phaseIndex.value).toBe(i);
      s.replay.seek(f - 1);
      expect(s.phaseIndex.value).toBe(i - 1);
    }
  });
  it("无效、隐藏和分支内的镜头指令不会改变主波次", () => {
    const d = splitBoss(),
      frames: number[] = [];
    d.waves = [
      wave(
        move("init"),
        { ...move("hidden"), hiddenGroup: "unused" },
        { ...move("invalid"), isValid: false },
      ),
    ];
    d.branches!.stage_2.phases[0].actions.push(move("branch"));
    const t = buildTimeline(d, "NORMAL", {
      onOpera: (key, frame) => {
        if (key !== "init") throw Error(key);
        frames.push(frame);
      },
    });
    expect(frames).toEqual([]);
    expect(t.dispatches).toHaveLength(1);
    expect(frames).toEqual([31]);
  });
  it("上下分区优先读取难度匹配的黑板，忽略越界数据，保留 Y 原点", () => {
    const d = level();
    d.mapData = map(
      11,
      [
        [1, 9, 3],
        [1, 9, 14],
      ],
      17,
    );
    d.routes = [route(1, 9, 3), route(1, 9, 14)];
    d.waves = [wave(spawn(0)), wave(spawn(1))];
    const fields = ["min_col", "max_col", "min_row", "max_row"];
    const blackboard = [0, 10, 0, 7, 0, 10, 9, 16].map((value, i) => ({
      key: `boundary_${fields[i % 4]}_${Math.floor(i / 4)}`,
      value,
      valueStr: null,
    }));
    d.runes = [
      { key: "env_system_new", difficultyMask: "FOUR_STAR", blackboard },
    ];
    const board = new Board(d.mapData);
    expect(mapPhases(d, board, "NORMAL").areas).toEqual([]);
    expect(
      mapPhases(d, board, "FOUR_STAR").areas.map((a) => [a.bottom, a.height]),
    ).toEqual([
      [0, 8],
      [9, 8],
    ]);
    blackboard[7].value = 17;
    expect(mapPhases(d, board, "FOUR_STAR").areas).toEqual([]);
  });
  it("不启用的转场不参与分区，有明确边界但暂时没有出兵也能手动查看", () => {
    const d = level();
    d.runes = [];
    d.waves!.splice(
      2,
      0,
      wave({ ...move("move_camera"), hiddenGroup: "hard" }),
    );
    expect(store(d).phases.value.areas).toEqual([]);
    const fields = ["min_col", "max_col", "min_row", "max_row"];
    d.runes = [
      {
        key: "env_system_new",
        difficultyMask: "ALL",
        blackboard: [0, 10, 0, 2, 35, 49, 0, 2].map((value, i) => ({
          key: `boundary_${fields[i % 4]}_${Math.floor(i / 4)}`,
          value,
          valueStr: null,
        })),
      },
    ];
    d.waves = [wave(spawn(0))];
    const s = store(d);
    s.selectPhase(1);
    expect(s.area.value?.left).toBe(35);
    s.select(0);
    expect(s.area.value?.left).toBe(0);
  });
  it("没有换景依据的宽地图和单战场不拆分", () => {
    const d = level();
    d.runes = [];
    expect(store(d).phases.value.areas).toEqual([]);
    d.cameraPlugin = "other";
    d.mapData = map(50, [[0, 49]]);
    expect(store(d).phases.value.areas).toEqual([]);
  });
  it("共用地块的分阶段关卡可在切到右区后回到中部，同波先出兵后切镜归属前阶段", () => {
    const d = level();
    d.mapData = map(21, [[0, 20]]);
    d.routes = [route(2, 10), route(20, 10), route(4, 10), route(16, 10)];
    d.waves = [
      wave(spawn(0)),
      wave(move("move_camera_1"), spawn(1, { preDelay: 2 })),
      wave(
        move("move_camera_2"),
        spawn(2, { preDelay: 2 }),
        spawn(3, { preDelay: 2 }),
      ),
    ];
    const s = store(d);
    expect(s.phases.value.areas.map((a) => a.left)).toEqual([1, 9, 3]);
    s.select(2);
    expect(s.phaseIndex.value).toBe(2);

    // 同一波中先出兵后切镜时，先出兵属于切镜前阶段
    const midWave = level();
    midWave.mapData = map(21, [[0, 20]]);
    midWave.routes = [route(2, 8), route(14, 19)];
    midWave.waves = [
      wave(
        spawn(0, { preDelay: 0 }),
        move("move_camera_1"),
        spawn(1, { preDelay: 2 }),
      ),
    ];
    const ms = store(midWave);
    expect(ms.phases.value.areas.map((a) => [a.left, a.width])).toEqual([
      [1, 9],
      [13, 8],
    ]);
    expect(ms.phases.value.groupPhase(ms.groups.value[0])).toBe(0);
    expect(ms.phases.value.groupPhase(ms.groups.value[1])).toBe(1);
  });

  it("跨阶段分支在回放和全图下均可依次选中与逐组翻看，表头标示跨阶段", async () => {
    const d = level();
    d.waves = [wave(spawn(0)), wave(move("move_camera")), wave(spawn(2))];
    d.extraRoutes = [
      route(2, 8),
      route(4, 8),
      route(37, 46),
      route(39, 46),
      route(41, 46),
    ];
    d.branches = {
      mcreep_route: {
        phases: [
          {
            preDelay: 0,
            actions: [spawn(0), spawn(1), spawn(2), spawn(3)],
          },
        ],
      },
      after_route: {
        phases: [{ preDelay: 0, actions: [spawn(4)] }],
      },
    };
    const host = document.createElement("div");
    document.body.append(host);
    const app = createApp(StageMap, { level: d });
    try {
      app.mount(host);
      await nextTick();
      expect(host.querySelector(".sm-table")?.textContent).toContain(
        "跨阶段 · 触发出兵 · mcreep_route",
      );
      const s = store(d);
      s.replay.setEnabled(true);
      await nextTick();
      // 逐一选中跨阶段分支的 4 行，均不回弹且切换至各自战场
      const branchIndices = s.groups.value
        .map((g, i) => (g.branch?.key === "mcreep_route" ? i : -1))
        .filter((i) => i >= 0);
      expect(branchIndices).toHaveLength(4);
      const seenPhases = new Set<number>();
      for (const idx of branchIndices) {
        s.select(idx);
        await nextTick();
        expect(s.state.selected).toBe(idx);
        seenPhases.add(s.phaseIndex.value);
      }
      expect([...seenPhases].sort()).toEqual([0, 1]);
      // 从头逐组翻看应能顺畅跨过 mcreep_route 抵达 after_route
      s.select(0);
      await nextTick();
      for (let step = 1; step < s.groups.value.length; step++) {
        s.step(1);
        await nextTick();
        expect(s.state.selected).toBe(step);
      }
      expect(s.current.value?.branch?.key).toBe("after_route");
      // 全图模式下选跨区分支行同样不被覆盖
      s.selectPhase(-1);
      for (const idx of branchIndices) {
        s.select(idx);
        await nextTick();
        expect(s.state.selected).toBe(idx);
        expect(s.phaseIndex.value).toBe(-1);
      }
    } finally {
      app.unmount();
      host.remove();
    }
  });

  it("异步敌人数据晚到推迟阶段起点时，保持当前阶段与用户选行不跳回第 1 阶段", async () => {
    const d = level();
    let resolveDb!: (db: EnemyDatabase) => void;
    const enemyDb = new Promise<EnemyDatabase>((r) => {
      resolveDb = r;
    });
    const s = scope.run(() => createStageMap(d, { enemyDb }))!;
    s.replay.setEnabled(true);
    await nextTick();
    s.selectPhase(1);
    await nextTick();
    const startBefore = s.replay.frame.value;
    expect(s.phaseIndex.value).toBe(1);
    expect(s.state.selected).toBe(2);
    // 移速降低到 0.3：前两波清场变慢，第 2 阶段起点显著后移
    resolveDb({
      enemies: [
        {
          Key: "enemy",
          Value: [
            {
              level: 0,
              enemyData: {
                name: { m_defined: true, m_value: "慢速敌人" },
                prefabKey: { m_defined: true, m_value: "enemy" },
                levelType: { m_defined: true, m_value: "NORMAL" },
                motion: { m_defined: true, m_value: "WALK" },
                notCountInTotal: { m_defined: true, m_value: false },
                attributes: {
                  moveSpeed: { m_defined: true, m_value: 0.3 },
                },
              },
            },
          ],
        },
      ],
    });
    await enemyDb;
    await nextTick();
    await nextTick();
    expect(s.phaseIndex.value).toBe(1);
    expect(s.state.selected).toBe(2);
    expect(s.replay.frame.value).toBeGreaterThan(startBefore);
    expect(s.replay.frame.value).toBe(s.spawnFrames.value?.waves[2]);
  });

  it("同波跨区出兵无切镜指令时第 2 阶段仍可跳转；全图切回阶段同步选行；抖屏插件不拆分", async () => {
    const d = level();
    d.waves = [wave(spawn(0), spawn(2, { preDelay: 10 }))];
    const s = store(d);
    s.replay.setEnabled(true);
    await nextTick();
    s.selectPhase(1);
    await nextTick();
    expect(s.phaseIndex.value).toBe(1);
    expect(s.replay.frame.value).toBe(s.spawnFrames.value?.groups[1][0]);

    // 静态选第 2 阶段 -> 全图 -> 开回放 -> 点第 1 阶段，选中行同步对齐到第 1 阶段
    const s2 = store(level());
    s2.selectPhase(1);
    s2.selectPhase(-1);
    s2.replay.setEnabled(true);
    await nextTick();
    s2.selectPhase(0);
    await nextTick();
    expect(s2.phaseIndex.value).toBe(0);
    expect(s2.phases.value.groupPhase(s2.current.value!)).toBe(0);

    // 仅抖屏插件不触发多战场拆分
    const dither = level();
    dither.runes = [
      {
        difficultyMask: "ALL",
        key: "env_system_new",
        blackboard: [
          {
            key: "camera_plugin_name",
            value: 0,
            valueStr: "common_camera_dither_plugin",
          },
        ],
      },
    ];
    expect(store(dither).phases.value.areas).toEqual([]);
  });

  it("横穿视口且起终点都在视口外的直线路线与光标尾迹按世界坐标裁剪显示", async () => {
    const view = { left: 4, bottom: 0, width: 6, height: 3 };
    expect(
      clipPolyline(view, [
        { x: 0, y: 1 },
        { x: 15, y: 1 },
      ]),
    ).toEqual([
      [
        { x: 3.5, y: 1 },
        { x: 9.5, y: 1 },
      ],
    ]);

    const board = new Board(map(16, [[0, 15]]));
    const host = document.createElement("div");
    document.body.append(host);
    const app = createApp(MapBoard, {
      board,
      area: view,
      mode: "flat" as const,
      tokens: [
        { pos: pos(1), name: "外侧装置", hidden: false },
        { pos: pos(6), name: "内侧装置", hidden: false },
      ],
      routes: [
        {
          state: "active" as const,
          path: {
            motion: "FLY" as const,
            start: { x: 0, y: 1 },
            end: { x: 15, y: 1 },
            stops: [],
            patrol: false,
            legs: [
              {
                kind: "fly" as const,
                points: [
                  { x: 0, y: 1 },
                  { x: 15, y: 1 },
                ],
              },
            ],
          },
        },
      ],
      markers: [
        {
          id: "c1",
          kind: "cursor" as const,
          pos: { x: 11, y: 1 },
          fly: true,
          trail: [
            { x: 8, y: 1 },
            { x: 11, y: 1 },
          ],
          active: true,
          label: "路线预告",
        },
      ],
    });
    try {
      app.mount(host);
      await nextTick();
      // 起终点都在外侧的横穿飞行路线仍画出视口内线段，不画起终点图标/箭头
      expect(host.querySelectorAll(".sm-route__line")).toHaveLength(1);
      expect(host.querySelector(".sm-route__start")).toBeNull();
      expect(
        host.querySelector(".sm-route__line")?.getAttribute("marker-end"),
      ).toBeNull();
      // 光标头已离开视口，但仍在视口内的尾迹保留且不画越界菱形头
      expect(host.querySelectorAll(".sm-marker__tail")).toHaveLength(1);
      expect(host.querySelector(".sm-marker__core")).toBeNull();
      // 独立复用 MapBoard 时也会过滤视口外装置
      expect(host.querySelectorAll(".sm-token")).toHaveLength(1);
    } finally {
      app.unmount();
      host.remove();
    }
  });
});

it("选区联动地图、图例、坐标、装置和停驻环，保留全图开关", async () => {
  const d = level();
  d.mapData.tiles.push({ ...d.mapData.tiles[1], tileKey: "tile_telin" });
  d.mapData.map[1][42] = 2;
  d.routes![2]!.checkpoints = [
    {
      type: "WAIT_FOR_SECONDS",
      time: 3,
      position: pos(0),
      reachOffset: { x: 0, y: 0 },
    },
  ];
  d.predefines = {
    characterInsts: null,
    tokenInsts: [2, 43].map((col, i) => ({
      position: pos(col),
      direction: "UP",
      alias: null,
      hidden: false,
      inst: { characterKey: i ? "right" : "left", phase: "PHASE_0", level: 1 },
    })),
  };
  const host = document.createElement("div");
  document.body.append(host);
  const app = createApp(StageMap, { level: d });
  try {
    app.mount(host);
    await nextTick();
    const phase = (i: number) =>
      host.querySelectorAll<HTMLButtonElement>(".sm-phases [role=radio]")[i];
    const token = () =>
      host.querySelector(".sm-token")?.getAttribute("data-tip");
    const axis = () =>
      [...host.querySelectorAll(".sm-axis text")].map((e) => e.textContent);
    expect(token()).toBe("(2, 1) · 左侧装置");
    expect(host.querySelector(".sm-legend")?.textContent).not.toContain(
      "通道入口",
    );
    phase(1).click();
    await nextTick();
    expect(axis()).toContain("35");
    expect(axis()).toContain("49");
    expect(axis()).not.toContain("10");
    expect(token()).toBe("(43, 1) · 右侧装置");
    expect(host.querySelector(".sm-legend")?.textContent).toContain("通道入口");
    expect(host.querySelector(".sm-stop__seconds")?.textContent).toBe("3s");
    expect(host.querySelectorAll(".sm-tile")).toHaveLength(15 * 3);
    expect(host.querySelectorAll(".sm-route--active")).toHaveLength(1);
    expect(host.querySelector(".sm-step__index")?.textContent).toContain(
      "3 / 3",
    );
    phase(2).click();
    await nextTick();
    expect(host.querySelectorAll(".sm-tile")).toHaveLength(50 * 3);
    expect(host.querySelectorAll(".sm-token")).toHaveLength(2);
  } finally {
    app.unmount();
    host.remove();
  }
});

it("回放中取消第二阶段选中的增援假设后，选中行留在第二阶段且重开不复活旧选择", () => {
  const d = level();
  d.routes!.push(route(40, 48));
  d.waves![2].fragments[0].actions.push(
    spawn(3, { key: "extra", hiddenGroup: "extra_p2" }),
  );
  d.optionalRunes = {
    rune_level1_1: [
      {
        difficultyMask: "SIX_STAR",
        key: "level_hidden_group_enable",
        blackboard: [{ key: "key", value: 0, valueStr: "extra_p2" }],
      },
    ],
  };
  const s = scope.run(() => createStageMap(d, { stageId: "main_16-15#s" }))!;
  s.replay.setEnabled(true);
  s.runes.toggle("rune_level1_1");
  const extraIndex = s.groups.value.findIndex((g) => g.key === "extra");
  expect(extraIndex).toBeGreaterThan(0);
  s.select(extraIndex);
  expect(s.phaseIndex.value).toBe(1);
  expect(s.current.value?.key).toBe("extra");

  // 取消增援后地图仍在第二阶段，选中行应切到第二阶段原有行，而非回退到第一阶段第 0 行
  s.runes.toggle("rune_level1_1");
  expect(s.phaseIndex.value).toBe(1);
  expect(s.phases.value.groupPhase(s.current.value!)).toBe(1);
  expect(s.current.value?.routeIndex).toBe(2);

  // 重新开启增援时，不应复活已失效的旧选择
  s.runes.toggle("rune_level1_1");
  expect(s.current.value?.routeIndex).toBe(2);
});
