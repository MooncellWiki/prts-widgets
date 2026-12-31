import { createApp, effectScope, nextTick } from "vue";

import { afterEach, describe, expect, it, vi } from "vitest";

import StageMap from "@/apps/StageMap/App.vue";
import * as stageData from "@/apps/StageMap/data/gamedata";
import type {
  ActionData,
  LevelData,
  RuneData,
} from "@/apps/StageMap/model/level";
import { createStageMap } from "@/apps/StageMap/state/store";

import level0107 from "./fixtures/level_main_01-07.json";

const fixture = level0107 as unknown as LevelData;
function spawn(
  key: string,
  hiddenGroup: string | null = null,
  count = 1,
): ActionData {
  return {
    ...fixture.waves![0].fragments[0].actions[0],
    actionType: "SPAWN",
    routeIndex: 1,
    key,
    hiddenGroup,
    count,
    preDelay: 0,
  };
}
function level(...actions: ActionData[]): LevelData {
  return {
    ...fixture,
    runes: null,
    predefines: null,
    branches: null,
    waves: [
      {
        preDelay: 0,
        postDelay: 0,
        maxTimeWaitingForNextWave: 0,
        fragments: [{ preDelay: 0, actions }],
      },
    ],
  };
}
const pair = (key: string, valueStr: string) => ({ key, valueStr, value: 0 });
const enable = (key: string): RuneData => ({
  difficultyMask: "SIX_STAR",
  key: "level_hidden_group_enable",
  blackboard: [pair("key", key)],
});
const disable = (key: string): RuneData => ({
  ...enable(key),
  key: "level_hidden_group_disable",
});
const replace: RuneData = {
  difficultyMask: "SIX_STAR",
  key: "level_enemy_replace",
  blackboard: [pair("value", "new"), pair("key", "old")],
};
let scope = effectScope();
afterEach(() => {
  scope.stop();
  scope = effectScope();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("险地沙盘推演", () => {
  it("首次展开才加载沙盘说明，用 runeKey 对应假设，缺 stageId 时从关卡路径识别", async () => {
    const request = vi.fn(async () =>
      Response.json({
        stages: {
          "main_15-07#s": {
            advancedRuneIdList1: ["main_15-07_1b", "main_15-07_1a"],
          },
        },
        sixStarRuneData: {
          "main_15-07_1a": {
            runeKey: "rune_level1_1",
            runeDesc: "部分敌人有所不同",
          },
          "main_15-07_1b": {
            runeKey: "rune_level1_2",
            runeDesc: "攻击范围扩大",
          },
        },
      }),
    );
    vi.stubGlobal("fetch", request);
    const data = level(spawn("old"));
    data.optionalRunes = { rune_level1_1: [replace], rune_level1_2: [] };
    const host = document.createElement("div");
    const app = createApp(StageMap, {
      level: data,
      levelId: "Obt/Main/level_main_15-07",
    });
    app.mount(host);
    try {
      const button = () =>
        host.querySelector<HTMLButtonElement>(".sm-bar [aria-expanded]");
      expect(button()).toBeNull();
      const hard = [
        ...host.querySelectorAll<HTMLButtonElement>('[role="radio"]'),
      ].find((b) => b.textContent.includes("险地"))!;
      hard.click();
      await nextTick();
      expect(request).not.toHaveBeenCalled();
      button()!.click();
      await vi.waitFor(() =>
        expect(host.querySelector(".sm-rune")?.textContent).toContain(
          "部分敌人有所不同",
        ),
      );
      expect(request).toHaveBeenCalledTimes(1);
    } finally {
      app.unmount();
    }
  });

  it("等级连续、同级互斥，切换常规后只保留选择，不应用效果", () => {
    const data = level(
      spawn("old"),
      spawn("a", "first"),
      spawn("b", "second", 3),
    );
    data.runes = [enable("first")];
    data.optionalRunes = {
      rune_level1_1: [replace],
      rune_level1_2: [],
      rune_level2_1: [],
      rune_level2_2: [enable("second"), disable("first")],
    };
    const s = scope.run(() =>
      createStageMap(data, { stageId: "main_15-12#s" }),
    )!;
    const keys = () => s.timeline.value.groups.map((g) => g.key);
    // 同秒出兵在回放中按派发帧重排，按敌人核对出生帧归属。
    const births = () =>
      Object.fromEntries(
        s.groups.value.map((g, i) => [
          g.key,
          s.spawnFrames.value?.groups[i].length,
        ]),
      );
    const { toggle, summary, visible, reset } = s.runes;
    toggle("rune_level2_2");
    expect(summary.value).toBe("Lv.0");
    expect(keys()).toEqual(["old", "a"]);
    toggle("rune_level1_1");
    toggle("rune_level2_2");
    expect(keys()).toEqual(["new", "b"]);
    expect(s.timeline.value.enemyCount.min).toBe(4);
    s.replay.setEnabled(true);
    expect(births()).toEqual({ new: 1, b: 3 });
    toggle("rune_level1_2");
    expect(keys()).toEqual(["old", "b"]);
    s.state.difficulty = "NORMAL";
    expect(visible.value).toBe(false);
    expect(keys()).toEqual(["old"]);
    s.state.difficulty = "SIX_STAR";
    expect(keys()).toEqual(["old", "b"]);
    toggle("rune_level1_2");
    expect(summary.value).toBe("Lv.0");
    expect(keys()).toEqual(["old", "a"]);
    expect(births()).toEqual({ old: 1, a: 1 });
    toggle("rune_level1_1");
    reset();
    expect(keys()).toEqual(["old", "a"]);
    expect(data.runes).toEqual([enable("first")]);
  });

  it("切换假设保留随机组和原始动作，隐藏组也过滤独立分支，敌人替换仅作用于主波次", () => {
    const random = vi.fn(() => 0);
    const pair = ["x", "y"].map((k) => ({
      ...spawn(k),
      randomSpawnGroupKey: "pair",
      weight: 1,
    }));
    const data = level(...pair, spawn("old"));
    data.branches = {
      event: { phases: [{ preDelay: 0, actions: [spawn("old", "event")] }] },
    };
    data.optionalRunes = { rune_level1_1: [enable("event"), replace] };
    const s = scope.run(() =>
      createStageMap(data, { stageId: "main_15-07#s", random }),
    )!;
    expect(s.timeline.value.branchGroups).toHaveLength(0);
    const id = s.timeline.value.randomGroups[0].id;
    s.choose(id, 1);
    s.select(1);
    const calls = random.mock.calls.length;
    s.runes.toggle("rune_level1_1");
    expect(s.pins.get(id)).toBe(1);
    expect(s.current.value?.key).toBe("new");
    expect(s.groups.value.map((g) => g.key)).toEqual(["y", "new", "old"]);
    expect(random).toHaveBeenCalledTimes(calls);
  });
});

const stageId = "level_recalrune_02-02";
function item(
  id: string,
  order: number,
  group: string | null,
  essential: boolean,
  ...rules: RuneData[]
): stageData.MatrixRune {
  return {
    runeId: id,
    sortId: order,
    essential,
    exclusiveGroupId: group,
    score: essential ? 0 : 3,
    packedRune: {
      description: id,
      runes: rules.map(({ key, blackboard }) => ({ key, blackboard })),
    },
  };
}
function table() {
  const runes = {
    base: item("base", 0, null, true, enable("base")),
    b: item("b", 2, "required", true, enable("b")),
    a: item("a", 1, "required", true, enable("a")),
    first: item("first", 3, "reinforce", false, enable("first")),
    later: item("later", 4, "reinforce", false, enable("later")),
    extra: item("extra", 5, null, false, replace),
    remove: item("remove", 6, null, false, disable("base")),
    bonus: item("bonus", 7, null, false),
  };
  runes.extra.packedRune.description =
    "<术师>生命值<@recalrune.nag>+{max_hp:0%}</>";
  runes.extra.packedRune.runes.push({
    key: "enemy_attribute_additive_mul",
    blackboard: [{ key: "max_hp", value: 0.3, valueStr: null }],
  });
  return {
    recalRuneData: {
      seasons: { s1: { stages: {} }, s2: { stages: { [stageId]: { runes } } } },
    },
  };
}
describe("全息矩阵指标", () => {
  it("读取失败可重试，同页共享请求但不共享选择。必选按 sortId 取首项，附加互斥且可取消", async () => {
    const request = vi
      .fn()
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce(Response.json(table()));
    vi.stubGlobal("fetch", request);
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const data = level(
      spawn("old"),
      ...["base", "a", "b", "first", "later"].map((k) => spawn(k, k)),
    );
    const s = scope.run(() => createStageMap(data, { stageId }))!;
    await vi.waitFor(() => expect(s.runes.failed.value).toBe(true));
    expect(s.groups.value.map((g) => g.key)).toEqual(["old"]);
    const retry = s.runes.load();
    const other = scope.run(() =>
      createStageMap(data, { levelId: "Obt/Recalrune/level_recalrune_02-02" }),
    )!;
    await retry;
    expect(request).toHaveBeenCalledTimes(2);
    expect(String(request.mock.calls[1][0])).toMatch(
      /excel\/crisis_v2_table\.json$/,
    );
    const { toggle, summary, reset } = s.runes;
    const keys = () => s.groups.value.map((g) => g.key);
    expect(keys()).toEqual(["old", "base", "a"]);
    toggle("base");
    toggle("a");
    expect(keys()).toEqual(["old", "base", "a"]);
    toggle("b");
    toggle("first");
    toggle("extra");
    toggle("remove");
    expect(keys()).toEqual(["new", "b", "first"]);
    toggle("later");
    expect(summary.value).toBe("9 分");
    expect(keys()).toEqual(["new", "b", "later"]);
    toggle("later");
    expect(keys()).toEqual(["new", "b"]);
    expect(summary.value).toBe("6 分");
    expect(other.groups.value.map((g) => g.key)).toEqual(["old", "base", "a"]);
    reset();
    expect(keys()).toEqual(["old", "base", "a"]);
    expect(summary.value).toBe("0 分");
  });

  it("单独挂载即可展开指标，解析百分比并保留正文中的敌人名", async () => {
    vi.spyOn(stageData, "fetchMatrixRunes").mockResolvedValue(
      Object.values(table().recalRuneData.seasons.s2.stages[stageId].runes),
    );
    const host = document.createElement("div");
    const app = createApp(StageMap, { level: level(spawn("old")), stageId });
    document.body.append(host);
    app.mount(host);
    try {
      expect(host.querySelector(".sm-choices")).toBeNull();
      host.querySelector<HTMLButtonElement>(".sm-bar [aria-expanded]")!.click();
      await vi.waitFor(() =>
        expect(host.textContent).toContain("<术师>生命值+30%"),
      );
      const button = [
        ...host.querySelectorAll<HTMLButtonElement>(".sm-rune"),
      ].find((b) => b.textContent.includes("<术师>"))!;
      button.click();
      await nextTick();
      expect(button.getAttribute("aria-pressed")).toBe("true");
      expect(host.querySelector(".sm-bar")?.textContent).toContain("3 分");
      const bonus = [
        ...host.querySelectorAll<HTMLButtonElement>(".sm-rune"),
      ].find((b) => b.textContent.includes("bonus"))!;
      bonus.click();
      const filter = host.querySelector<HTMLInputElement>(
        '.sm-runes input[role="switch"]',
      )!;
      filter.click();
      await nextTick();
      expect(host.textContent).not.toContain("bonus");
      expect(host.querySelector(".sm-bar")?.textContent).toContain("6 分");
      filter.click();
      await nextTick();
      expect(host.textContent).toContain("bonus");
      expect(
        host.querySelectorAll('.sm-rune[aria-pressed="true"]'),
      ).toHaveLength(3);
    } finally {
      app.unmount();
      host.remove();
    }
  });

  it("异常矩阵数据触发重试时不沿用脏缓存，缺失描述与重复黑板键也能安全解析", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValueOnce(new Error("reset")));
    await stageData
      .fetchMatrixRunes(stageId, { refresh: true })
      .catch(() => {});

    const malformed = {
      recalRuneData: {
        seasons: {
          s2: {
            stages: {
              [stageId]: {
                runes: {
                  bad: { runeId: "bad", sortId: 0, packedRune: null },
                },
              },
            },
          },
        },
      },
    };
    const valid = table();
    valid.recalRuneData.seasons.s2.stages[
      stageId
    ].runes.extra.packedRune.runes.push({
      key: "enemy_attribute_additive_mul",
      blackboard: [{ key: "max_hp", value: 0.8, valueStr: null }],
    });
    (
      valid.recalRuneData.seasons.s2.stages[stageId].runes.bonus.packedRune as {
        description: string | null;
      }
    ).description = null;
    const request = vi
      .fn()
      .mockResolvedValueOnce(Response.json(malformed))
      .mockResolvedValueOnce(Response.json(valid));
    vi.stubGlobal("fetch", request);
    vi.spyOn(console, "warn").mockImplementation(() => {});

    const host = document.createElement("div");
    document.body.append(host);
    const app = createApp(StageMap, { level: level(spawn("old")), stageId });
    app.mount(host);
    try {
      const toggle = host.querySelector<HTMLButtonElement>(
        ".sm-bar [aria-expanded]",
      )!;
      expect(toggle.getAttribute("aria-controls")).toBeNull();
      toggle.click();
      await nextTick();
      expect(toggle.getAttribute("aria-controls")).toBe(
        host.querySelector(".sm-runes")?.id,
      );
      await vi.waitFor(() =>
        expect(host.textContent).toContain("指标加载失败"),
      );
      const retryBtn = [
        ...host.querySelectorAll<HTMLButtonElement>(".sm-runes button"),
      ].find((b) => b.textContent.includes("重试"))!;
      retryBtn.click();
      await vi.waitFor(() =>
        expect(host.textContent).toContain("<术师>生命值+30%"),
      );
      expect(request).toHaveBeenCalledTimes(2);
    } finally {
      app.unmount();
      host.remove();
    }
  });

  it("跳过无关空数组沙盘项，且无文案关卡重开面板不重复触发加载", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValueOnce(new Error("reset")));
    await stageData
      .fetchSandboxLabels("main_00-00", { refresh: true })
      .catch(() => {});

    const request = vi.fn(async () =>
      Response.json({
        stages: {
          "main_01-07": {
            advancedRuneIdList1: [],
            advancedRuneIdList2: [],
          },
          "main_15-99#s": {
            advancedRuneIdList1: [],
            advancedRuneIdList2: [],
          },
        },
        sixStarRuneData: {},
      }),
    );
    vi.stubGlobal("fetch", request);
    const spy = vi.spyOn(stageData, "fetchSandboxLabels");
    const data = level(spawn("old"));
    data.optionalRunes = {
      rune_level1_10: [],
      rune_level1_2: [],
      rune_level1_1: [],
    };
    const host = document.createElement("div");
    document.body.append(host);
    const app = createApp(StageMap, {
      level: data,
      stageId: "main_15-99#s",
    });
    app.mount(host);
    try {
      const toggle = host.querySelector<HTMLButtonElement>(
        ".sm-bar [aria-expanded]",
      )!;
      toggle.click();
      await vi.waitFor(() => expect(request).toHaveBeenCalledTimes(1));
      expect(await stageData.fetchSandboxLabels("main_15-99")).toBeUndefined();
      const buttons = host.querySelectorAll<HTMLButtonElement>(".sm-rune");
      expect(buttons).toHaveLength(3);
      // 再次收起并展开时，已加载过沙盘表则不再重复调用 fetchSandboxLabels
      const callsBefore = spy.mock.calls.length;
      toggle.click();
      await nextTick();
      toggle.click();
      await nextTick();
      expect(spy).toHaveBeenCalledTimes(callsBefore);
    } finally {
      app.unmount();
      host.remove();
    }
  });

  it("按数字顺序排序可选假设，并在筛选后无出兵指标时展示空态提示", async () => {
    const data = level(spawn("old"));
    data.optionalRunes = {
      rune_level1_10: [],
      rune_level1_2: [],
      rune_level1_1: [],
    };
    const s = scope.run(() =>
      createStageMap(data, { stageId: "main_15-07#s" }),
    )!;
    expect(s.runes.groups.value[0].choices.map((c) => c.id)).toEqual([
      "rune_level1_1",
      "rune_level1_2",
      "rune_level1_10",
    ]);

    vi.spyOn(stageData, "fetchMatrixRunes").mockResolvedValue([
      item("bonus", 1, null, false),
    ]);
    const host = document.createElement("div");
    document.body.append(host);
    const app = createApp(StageMap, { level: level(spawn("old")), stageId });
    app.mount(host);
    try {
      host.querySelector<HTMLButtonElement>(".sm-bar [aria-expanded]")!.click();
      await vi.waitFor(() =>
        expect(host.querySelector(".sm-rune")).not.toBeNull(),
      );
      const filter = host.querySelector<HTMLInputElement>(
        '.sm-runes input[role="switch"]',
      )!;
      filter.click();
      await nextTick();
      expect(host.querySelector(".sm-rune-empty")?.textContent).toContain(
        "没有影响模拟的指标",
      );
    } finally {
      app.unmount();
      host.remove();
    }
  });

  it("全息矩阵面板折叠时在加载中与失败态显示出兵不完整提示，并支持直接重试", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValueOnce(new Error("reset")));
    await stageData
      .fetchMatrixRunes(stageId, { refresh: true })
      .catch(() => {});

    let rejectFirst!: (reason?: unknown) => void;
    const first = new Promise<Response>((_, reject) => {
      rejectFirst = reject;
    });
    const request = vi
      .fn()
      .mockReturnValueOnce(first)
      .mockResolvedValueOnce(Response.json(table()));
    vi.stubGlobal("fetch", request);
    vi.spyOn(console, "warn").mockImplementation(() => {});

    const host = document.createElement("div");
    document.body.append(host);
    const app = createApp(StageMap, {
      level: level(spawn("old"), spawn("base", "base"), spawn("a", "a")),
      stageId,
    });
    app.mount(host);
    try {
      const loadingNotice = host.querySelector(
        '.sm-rune-notice[role="status"]',
      );
      expect(loadingNotice?.textContent).toContain(
        "正在加载全息矩阵指标，当前暂显示关卡内置出兵",
      );

      rejectFirst(new Error("offline"));
      await vi.waitFor(() =>
        expect(
          host.querySelector('.sm-rune-notice[role="alert"]')?.textContent,
        ).toContain("全息矩阵指标加载失败"),
      );

      const retry = host.querySelector<HTMLButtonElement>(
        ".sm-rune-notice button",
      )!;
      retry.click();
      await vi.waitFor(() =>
        expect(host.querySelector(".sm-rune-notice")).toBeNull(),
      );
      expect(host.querySelector(".sm-summary")?.textContent).toContain(
        "敌人 3",
      );
      expect(request).toHaveBeenCalledTimes(2);
    } finally {
      app.unmount();
      host.remove();
    }
  });
});
