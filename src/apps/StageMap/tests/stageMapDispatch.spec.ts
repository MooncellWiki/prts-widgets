import { describe, expect, it, vi } from "vitest";

import type {
  ActionData,
  FragmentData,
  LevelData,
  WaveData,
} from "@/apps/StageMap/model/level";
import {
  buildTimeline,
  type PreviewDispatch,
} from "@/apps/StageMap/model/timeline";

import level0107 from "./fixtures/level_main_01-07.json";

const fixture = level0107 as unknown as LevelData;
const spawn = (over: Partial<ActionData> = {}): ActionData => ({
  actionType: "SPAWN",
  managedByScheduler: true,
  key: "enemy",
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
const fragment = (...actions: ActionData[]): FragmentData => ({
  preDelay: 0,
  actions,
});
const wave = (...fragments: FragmentData[]): WaveData => ({
  preDelay: 0,
  postDelay: 0,
  maxTimeWaitingForNextWave: -1,
  fragments,
});
const level = (...waves: WaveData[]): LevelData => ({
  ...fixture,
  waves,
  branches: null,
  runes: null,
});
const run = (...actions: ActionData[]) =>
  buildTimeline(level(wave(fragment(...actions))), "NORMAL");
const at = ({ kind, frame }: PreviewDispatch) => [kind, frame];

describe("预览派发：逐项队列，不是静态秒表", () => {
  it("1-7：F1 剧情占调度帧、不估算观看时长；F3 启动下一片段，首对光标 F93/F103", () => {
    const timeline = buildTimeline(fixture, "NORMAL");
    const events = timeline.dispatches;
    expect(events.slice(0, 3).map(at)).toEqual([
      ["cursor", 93],
      ["cursor", 103],
      ["enemy", 185],
    ]);
    expect(events[0]).toMatchObject({
      waveStartFrame: 1,
      fragmentStartFrame: 3,
      routeIndex: 1,
      branch: null,
      extraRoute: false,
      chance: null,
    });
    expect(events.filter((e) => e.kind === "enemy")).toHaveLength(41);
    expect(timeline.duration).toBe(118);
  });

  it("显式空 key 游标固定单对，与 count / interval 无关；后续每只敌人单独派发", () => {
    const t = run(
      spawn({ actionType: "PREVIEW_CURSOR", key: "", count: 7, interval: 9 }),
      spawn({ count: 3, interval: 1, preDelay: 1 }),
    );
    expect(t.dispatches.map(at)).toEqual([
      ["cursor", 1],
      ["cursor", 11],
      ["enemy", 33],
      ["enemy", 64],
      ["enemy", 95],
    ]);
    expect(t.dispatches.slice(0, 2).map((e) => e.key)).toEqual(["", ""]);
  });

  it("自动游标只预告首只，从片段 + 动作 − 出生动画提前 3 秒", () => {
    const f = {
      preDelay: 5,
      actions: [
        spawn({ preDelay: 1, count: 2, interval: 1, autoPreviewRoute: true }),
      ],
    };
    const t = buildTimeline(level(wave(f)), "NORMAL", { bornDelay: () => 2 });
    expect(t.dispatches.map(at)).toEqual([
      ["cursor", 31],
      ["cursor", 41],
      ["enemy", 123],
      ["enemy", 154],
    ]);
    expect(t.groups[0].time).toBe(4);
  });

  it("自动首枚钳到片段起点，第二枚从钳制点加 0.3 秒；只有静态表平移整段", () => {
    const t = run(spawn({ preDelay: 1, autoPreviewRoute: true }));
    expect(t.dispatches.map(at)).toEqual([
      ["cursor", 1],
      ["cursor", 11],
      ["enemy", 33],
    ]);
    expect(t.duration).toBe(3);
  });

  it("在整个队列上按 offset 快排，同 tick 各耗一帧，不用静态表的稳定排序", () => {
    const t = run(
      spawn({ key: "later", preDelay: 0.5 }),
      ...["A", "B", "C"].map((key) => spawn({ key })),
    );
    expect(t.dispatches.map((e) => [e.key, e.frame])).toEqual([
      ["B", 1],
      ["C", 2],
      ["A", 3],
      ["later", 19],
    ]);
    expect(t.groups.map((g) => g.key)).toEqual(["A", "B", "C", "later"]);
    // 同偏移的自动图鉴参与快排和耗帧，但不成为预览事件。
    expect(
      run(spawn({ autoDisplayEnemyInfo: true })).dispatches.map(at),
    ).toEqual([["enemy", 2]]);
  });

  it("相邻 offset 差各自取整：正延迟至少一帧，恰好半帧取偶数", () => {
    expect(
      run(spawn({ count: 3, interval: 0.01, preDelay: 0.01 })).dispatches.map(
        at,
      ),
    ).toEqual([
      ["enemy", 2],
      ["enemy", 4],
      ["enemy", 6],
    ]);
    expect(run(spawn({ preDelay: 0.15 })).dispatches[0].frame).toBe(5);
  });

  it("非调度、空 key 出兵、零只出兵都不入队；无效项和空激活只有偏移，没有执行帧", () => {
    const f = fragment(
      spawn({
        managedByScheduler: false,
        preDelay: 100,
        autoPreviewRoute: true,
      }),
      spawn({ key: "", preDelay: 100, autoPreviewRoute: true }),
      spawn({
        count: 0,
        preDelay: 100,
        autoPreviewRoute: true,
        autoDisplayEnemyInfo: true,
      }),
      spawn({ isValid: false, preDelay: 2, autoPreviewRoute: true }),
      spawn({ actionType: "PREVIEW_CURSOR", isValid: false, preDelay: 1 }),
      spawn({ actionType: "ACTIVATE_PREDEFINED", key: "", preDelay: 3 }),
    );
    const t = buildTimeline(level(wave(f, fragment(spawn()))), "NORMAL");
    expect(t.dispatches.map(at)).toEqual([["enemy", 92]]);
    expect(t.groups).toHaveLength(3); // 预览过滤不改旧表里的非调度 / 无效出兵。
  });

  it("分支每一段都是触发 F0、走 extraRoutes，不能接在主线或上一段末尾", () => {
    const lv = level(
      wave(fragment(spawn({ preDelay: 2, useExtraRoute: true }))),
    );
    lv.branches = {
      summon: {
        phases: [
          fragment(
            spawn({ actionType: "PREVIEW_CURSOR", key: "", routeIndex: 3 }),
          ),
          fragment(spawn({ routeIndex: 4, useExtraRoute: false })),
        ],
      },
    };
    const t = buildTimeline(lv, "NORMAL");
    expect(
      t.dispatches.map((e) => [e.branch, e.frame, e.routeIndex, e.extraRoute]),
    ).toEqual([
      [null, 61, 0, false],
      [{ key: "summon", phase: 0 }, 0, 3, true],
      [{ key: "summon", phase: 0 }, 10, 3, true],
      [{ key: "summon", phase: 1 }, 0, 4, true],
    ]);
    expect(
      t.dispatches
        .slice(1)
        .every((e) => e.waveStartFrame === 0 && e.fragmentStartFrame === 0),
    ).toBe(true);
  });
});

describe("预览门控", () => {
  it("同组逐只计算退场；不计总数仍可阻塞，dontBlockWave 不延后下一波", () => {
    const first = wave(
      fragment(
        spawn({
          count: 2,
          interval: 1,
          blockFragment: true,
          notCountInTotal: true,
        }),
      ),
      fragment(spawn({ dontBlockWave: true, preDelay: 0.1 })),
    );
    first.preDelay = 1;
    first.postDelay = 0.05;
    const next = wave(fragment(spawn()));
    next.preDelay = 0.15;
    const t = buildTimeline(level(first, next), "NORMAL", {
      enemyLifetime: (e) => (e.frame === 30 ? 70 : 100),
    });
    // F30、F61 两只到 F100、F161 分别退场。F164 最后动作，不阻塞波；F166 + 2 + 4 放行。
    expect(t.dispatches.map((e) => e.frame)).toEqual([30, 61, 164, 172]);
  });

  it("空波、空片段、相邻片段和跨波的零延迟检查分别计帧", () => {
    const lv = level(
      wave(),
      wave(fragment(), fragment(spawn()), fragment(spawn())),
      wave(fragment(spawn())),
    );
    expect(buildTimeline(lv, "NORMAL").dispatches.map(at)).toEqual([
      ["enemy", 5],
      ["enemy", 7],
      ["enemy", 11],
    ]);
  });

  it("片段只等 blockFragment，波等本波未豁免敌人的最晚退场；静态表不调用估算", () => {
    const lv = level(
      wave(
        fragment(
          spawn({ key: "frag", blockFragment: true, dontBlockWave: true }),
          spawn({ key: "wave", preDelay: 0.1 }),
        ),
        fragment(
          spawn({
            isUnharmfulAndAlwaysCountAsKilled: true,
            blockFragment: true,
          }),
        ),
      ),
      wave(fragment(spawn({ dontBlockWave: true }))),
    );
    const lifetime = vi.fn((e: PreviewDispatch) =>
      e.key === "frag" ? 20 : 100,
    );
    const t = buildTimeline(lv, "NORMAL", { enemyLifetime: lifetime });
    expect(t.duration).toBe(0.1);
    expect(lifetime).not.toHaveBeenCalled();
    expect(
      t.dispatches.map((e) => [
        e.frame,
        e.fragmentStartFrame,
        e.waveStartFrame,
      ]),
    ).toEqual([
      [1, 1, 1],
      [5, 1, 1],
      [21, 21, 1],
      [107, 107, 107],
    ]);
    expect(t.dispatches).toBe(t.dispatches);
    expect(lifetime.mock.calls.map(([e]) => e.key)).toEqual(["frag", "wave"]);
    expect(buildTimeline(lv, "NORMAL").dispatches.map(at)).toEqual([
      ["enemy", 1],
      ["enemy", 5],
      ["enemy", 7],
      ["enemy", 11],
    ]);
  });

  it.each([
    [0, 55],
    [0.1, 57],
  ])("波次超时 %s 秒只限末片段放行后的退场等待", (timeout, next) => {
    const first = wave(
      fragment(spawn({ key: "frag", blockFragment: true })),
      fragment(spawn({ preDelay: 1 })),
    );
    first.maxTimeWaitingForNextWave = timeout;
    const t = buildTimeline(level(first, wave(fragment(spawn()))), "NORMAL", {
      enemyLifetime: (e) => (e.key === "frag" ? 20 : Infinity),
    });
    expect(t.dispatches.map((e) => e.frame)).toEqual([1, 51, next]);
  });

  it.each([
    [NaN, 18001],
    [Infinity, 18001],
    [1e20, 18001],
    [-5, 3],
    [4.2, 6],
  ])("异常或非整帧生命周期 %s 有有限且明确的片段边界", (lifetime, next) => {
    const t = buildTimeline(
      level(wave(fragment(spawn({ blockFragment: true })), fragment(spawn()))),
      "NORMAL",
      { enemyLifetime: () => lifetime },
    );
    expect(t.dispatches.map((e) => e.frame)).toEqual([1, next]);
  });
});

it("随机候选合排：自动游标继承源概率，显式随包游标继承包概率，隐藏选项仍占权重", () => {
  const lv = level(
    wave(
      fragment(
        spawn({
          key: "a",
          randomSpawnGroupKey: "g",
          randomSpawnGroupPackKey: "p",
          weight: 1,
          autoPreviewRoute: true,
        }),
        spawn({
          key: "",
          actionType: "PREVIEW_CURSOR",
          randomSpawnGroupPackKey: "p",
        }),
        spawn({
          key: "b",
          randomSpawnGroupKey: "g",
          weight: 3,
          hiddenGroup: "raid",
        }),
        spawn({
          key: "never",
          randomSpawnGroupKey: "g",
          weight: 0,
          autoPreviewRoute: true,
        }),
        spawn({ key: "always" }),
      ),
    ),
  );
  lv.runes = [
    {
      key: "level_hidden_group_enable",
      difficultyMask: "FOUR_STAR",
      blackboard: [{ key: "key", value: 0, valueStr: "raid" }],
    },
    {
      key: "level_enemy_replace",
      difficultyMask: "FOUR_STAR",
      blackboard: [
        { key: "key", value: 0, valueStr: "a" },
        { key: "value", value: 0, valueStr: "a2" },
      ],
    },
  ];
  lv.branches = { summon: { phases: [fragment(spawn({ key: "a" }))] } };
  for (const difficulty of ["NORMAL", "FOUR_STAR"] as const) {
    const t = buildTimeline(lv, difficulty);
    const raid = difficulty === "FOUR_STAR";
    const main = t.dispatches.filter((e) => !e.branch);
    expect(
      main.filter((e) => e.key === (raid ? "a2" : "a")).map((e) => e.chance),
    ).toEqual([0.25, 0.25, 0.25]);
    expect(main.filter((e) => e.key === "").map((e) => e.chance)).toEqual([
      0.25, 0.25,
    ]);
    expect(main.filter((e) => e.key === "b").map((e) => e.chance)).toEqual(
      raid ? [0.75] : [],
    );
    expect(main.find((e) => e.key === "always")?.chance).toBeNull();
    expect(main).toHaveLength(raid ? 7 : 6);
    expect(t.dispatches.at(-1)).toMatchObject({
      key: "a",
      branch: { key: "summon", phase: 0 },
      chance: null,
    });
    expect(t.enemyCount).toEqual({ min: raid ? 2 : 1, max: 2 });
  }
});

it("预览独立选择各组首个正权重动作，换组只替换本组并带上随包动作", () => {
  const a = (key: string, g: string, pack: string | null = null, weight = 1) =>
    spawn({
      key,
      randomSpawnGroupKey: g,
      randomSpawnGroupPackKey: pack,
      weight,
    });
  const lv = level(
    wave(
      fragment(
        a("zero", "x", null, 0),
        a("a", "x"),
        a("b", "x", "pack"),
        spawn({ key: "follow", randomSpawnGroupPackKey: "pack" }),
        a("c", "y"),
        a("d", "y"),
      ),
    ),
  );
  const plan = buildTimeline(lv, "NORMAL", { selections: new Map() });
  const [x, y] = plan.randomGroups;
  const runSelection = (...entries: [string, number][]) =>
    buildTimeline(lv, "NORMAL", { selections: new Map(entries) })
      .dispatches.map((e) => e.key)
      .sort();
  expect(runSelection()).toEqual(["a", "c"]);
  expect(runSelection([x.id, 2])).toEqual(["b", "c", "follow"]);
  expect(runSelection([y.id, 1])).toEqual(["a", "d"]);
  expect(runSelection([x.id, 2], [y.id, 1])).toEqual(["b", "d", "follow"]);
});
