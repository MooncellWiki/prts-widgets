import { effectScope, nextTick } from "vue";

import { describe, expect, it, vi, afterEach } from "vitest";

import {
  deviceIcon,
  deviceKind,
  placeTokens,
} from "@/widgets/StageMap/devices";
import {
  Board,
  type ActionData,
  type LevelData,
  type PredefinedInst,
} from "@/widgets/StageMap/level";
import { drawSpawns, weightedIndex } from "@/widgets/StageMap/randomSpawns";
import { createStageMap } from "@/widgets/StageMap/store";
import { buildTimeline } from "@/widgets/StageMap/timeline";

import level0107 from "./fixtures/level_main_01-07.json";

vi.mock("@/widgets/StageMap/data", () => ({
  fetchCharacterNames: async () => ({
    trap_108_smbox: "宝箱",
    trap_109_smrbox: "尖刺宝箱",
    trap_110_smbbox: "巨壳藤蔓",
  }),
}));

const fixture = level0107 as unknown as LevelData;
function spawn(
  key: string,
  group: string | null,
  overrides: Partial<ActionData> = {},
): ActionData {
  return {
    actionType: "SPAWN",
    managedByScheduler: true,
    key,
    count: 1,
    interval: 0,
    routeIndex: 1,
    preDelay: 0,
    blockFragment: false,
    isUnharmfulAndAlwaysCountAsKilled: false,
    hiddenGroup: null,
    randomSpawnGroupKey: group,
    randomSpawnGroupPackKey: null,
    weight: 1,
    dontBlockWave: false,
    ...overrides,
  };
}
function level(...fragments: ActionData[][]): LevelData {
  return {
    ...fixture,
    predefines: null,
    branches: null,
    runes: null,
    waves: [
      {
        preDelay: 0,
        postDelay: 0,
        maxTimeWaitingForNextWave: -1,
        fragments: fragments.map((actions) => ({ preDelay: 0, actions })),
      },
    ],
  };
}
function token(
  id: string,
  alias: string,
  col = 0,
  hidden = true,
): PredefinedInst {
  return {
    position: { row: 0, col },
    alias,
    hidden,
    direction: "UP",
    inst: { characterKey: id, level: 1, phase: "PHASE_0" },
  };
}
let scope = effectScope();
afterEach(() => {
  scope.stop();
  scope = effectScope();
});

describe("主波次抽签", () => {
  it("宝箱权重的边界、零权重、全零组", () => {
    const box = [850, 105, 30, 15];
    expect(
      [0, 849, 850, 954, 955, 984, 985, 999].map((t) =>
        weightedIndex(box, () => t / 1000),
      ),
    ).toEqual([0, 0, 1, 1, 2, 2, 3, 3]);
    expect(weightedIndex([0, 0, 5], () => 0)).toBe(2);
    expect(weightedIndex([0, 0], () => 0.95)).toBe(0);
  });
  it("跨波、跨段同名组独立，重抽、翻表和跳帧不覆盖指定值", async () => {
    const pair = () => [
      spawn("a", "g1"),
      spawn("b", "g1"),
      spawn("never", "g1", { weight: 0 }),
    ];
    const data = level(pair(), pair());
    // 1-7 的 #0 为空路线。用 #1 步行，首波不等清场，让三组在 F50 共存。
    data.waves![0].maxTimeWaitingForNextWave = 0;
    data.waves!.push(...level(pair()).waves!);
    const random = vi.fn(() => 0);
    const s = scope.run(() => createStageMap(data, { random }))!;
    const [a, b, c] = s.timeline.value.randomGroups;
    expect(new Set([a.id, b.id, c.id]).size).toBe(3);
    const keys = () => s.groups.value.map((g) => g.key);
    expect(keys()).toEqual(["a", "a", "a"]);
    s.choose(a.id, 1);
    s.choose(b.id, 0);
    s.choose(c.id, 2);
    expect(keys()).toEqual(["b", "a", "a"]);
    expect(s.pins.size).toBe(2);
    random.mockReturnValue(0.99);
    s.reroll();
    expect(keys()).toEqual(["b", "a", "b"]);
    s.state.view = "flat";
    s.replay.setEnabled(true);
    s.select(2);
    s.replay.seek(50);
    await nextTick();
    expect(keys()).toEqual(["b", "a", "b"]);
    expect(s.replay.markers.value.map((m) => m.label).sort()).toEqual([
      "a",
      "b",
      "b",
    ]);
    s.choose(a.id, null);
    expect(keys()).toEqual(["a", "a", "b"]);
    expect(random).toHaveBeenCalledTimes(4);
  });
  it("抽签先于难度隐藏检查，替换后的敌人也沿用本组选择", () => {
    const data = level([
      spawn("a", "g1"),
      spawn("b", "g1", { hiddenGroup: "raid" }),
    ]);
    data.runes = [
      {
        difficultyMask: "FOUR_STAR",
        key: "level_hidden_group_enable",
        blackboard: [{ key: "key", valueStr: "raid", value: 1 }],
      },
      {
        difficultyMask: "FOUR_STAR",
        key: "level_enemy_replace",
        blackboard: [
          { key: "key", valueStr: "b", value: 1 },
          { key: "value", valueStr: "replacement", value: 1 },
        ],
      },
    ];
    const selections = drawSpawns(data, () => 0.6);
    const normal = buildTimeline(data, "NORMAL", { selections });
    expect(normal.randomGroups[0].options[1]).toMatchObject({
      probability: 0.5,
      enabled: false,
    });
    expect(normal.groups).toEqual([]);
    expect(normal.dispatches).toEqual([]);
    const hard = buildTimeline(data, "FOUR_STAR", { selections });
    expect(hard.groups.map((g) => g.key)).toEqual(["replacement"]);
    expect(hard.dispatches[0].key).toBe("replacement");
  });
  it("共用包需要所有条件同时满足，清除落选包的游标、装置、延迟，保留无控制项的包", () => {
    const pack = { randomSpawnGroupPackKey: "p" };
    const data = level(
      [
        spawn("a", "x", pack),
        spawn("b", "x"),
        spawn("c", "y", pack),
        spawn("d", "y"),
        spawn("companion", null, { ...pack, count: 2, preDelay: 12 }),
        spawn("", null, { ...pack, actionType: "PREVIEW_CURSOR" }),
        spawn("chest", null, { ...pack, actionType: "ACTIVATE_PREDEFINED" }),
        spawn("fixed", null, { randomSpawnGroupPackKey: "orphan" }),
      ],
      [spawn("next", null)],
    );
    const picks = drawSpawns(data, () => 0);
    const both = buildTimeline(data, "NORMAL", { selections: picks });
    expect(both.activations.has("chest")).toBe(true);
    expect(both.randomGroups[0].followers.map((a) => a.key)).toEqual([
      "c",
      "companion",
    ]);
    expect(both.enemyCount).toEqual({ min: 6, max: 6 });
    expect(both.dispatches.filter((e) => e.kind === "cursor")).toHaveLength(2);
    expect(both.duration).toBe(12);
    expect(both.possibleCount).toEqual({ min: 3, max: 6 });
    expect(both.groups.find((g) => g.key === "companion")?.chance).toBe(0.25);
    expect(both.dispatches.every((e) => e.chance === null)).toBe(true);
    picks.set(both.randomGroups[1].id, 1);
    const one = buildTimeline(data, "NORMAL", { selections: picks });
    expect(one.groups.map((g) => g.key)).toEqual(["d", "fixed", "next"]);
    expect(one.dispatches.map((e) => e.key).sort()).toEqual([
      "d",
      "fixed",
      "next",
    ]);
    expect(one.duration).toBe(0);
    expect(one.activations.size).toBe(0);
    expect(one.enemyCount).toEqual({ min: 3, max: 3 });
  });
  it("选空项直接移除自身与包，即使包有游标和敌人", () => {
    const pack = { randomSpawnGroupPackKey: "empty" };
    const data = level([
      spawn("", "x", { ...pack, actionType: "EMPTY" }),
      spawn("other", "x"),
      spawn("follower", null, pack),
      spawn("", null, { ...pack, actionType: "PREVIEW_CURSOR" }),
    ]);
    const plan = buildTimeline(data, "NORMAL", {
      selections: drawSpawns(data, () => 0),
    });
    expect(plan.groups).toEqual([]);
    expect(plan.dispatches).toEqual([]);
    expect(plan.enemyCount).toEqual({ min: 0, max: 0 });
  });
});

describe("装置", () => {
  it("同格三选一或不放置，怪箱只显示装置，召唤不进入随机组、表或回放", async () => {
    const tokens = [
      token("trap_108_smbox", "normal"),
      token("trap_109_smrbox", "thorn"),
      token("trap_110_smbbox", "mimic"),
    ];
    tokens[2].overrideSkillBlackboard = [
      { key: "branch_id", valueStr: "trap_068_badbox#1", value: 0 },
    ];
    const data = level(
      ["", "normal", "thorn", "mimic"].map((k) =>
        spawn(k, "g", { actionType: "ACTIVATE_PREDEFINED" }),
      ),
    );
    data.predefines = { tokenInsts: tokens, characterInsts: null };
    data.branches = {
      "trap_068_badbox#1": {
        phases: [{ preDelay: 0, actions: [spawn("summon", "g")] }],
      },
      unrelated: { phases: [{ preDelay: 0, actions: [spawn("phase", null)] }] },
    };
    const s = scope.run(() => createStageMap(data, { random: () => 0 }))!;
    await nextTick();
    expect(s.timeline.value.randomGroups).toHaveLength(1);
    const id = s.timeline.value.randomGroups[0].id;
    expect(s.tokens.value).toEqual([]);
    for (const [i, kind] of ["chest", "thorn", "mimic"].entries()) {
      s.choose(id, i + 1);
      expect(s.tokens.value).toHaveLength(1);
      expect(s.tokens.value[0]).toMatchObject({ kind, hidden: true });
    }
    expect(s.tokens.value[0].name).toBe("巨壳藤蔓");
    expect(s.groups.value.map((g) => g.key)).toEqual(["phase"]);
    expect(s.timeline.value.dispatches.map((g) => g.key)).toEqual(["phase"]);
    expect(s.timeline.value.enemyCount.min).toBe(0);
    s.choose(id, 0);
    expect(s.tokens.value).toEqual([]);
  });
  it("仅装置的关卡也能预览，在激活、撤离及回拖时恢复正确状态", () => {
    const data = level([
      spawn("box#1", null, { actionType: "ACTIVATE_PREDEFINED", preDelay: 1 }),
      spawn("box#1", null, { actionType: "WITHDRAW_PREDEFINED", preDelay: 2 }),
    ]);
    data.predefines = {
      tokenInsts: [
        token("trap_065_normbox", "box#1"),
        token("trap_097_hstone", "road", 1, false),
      ],
      characterInsts: null,
    };
    const s = scope.run(() => createStageMap(data, {}))!;
    const kinds = () => s.tokens.value.map((t) => t.kind);
    expect(kinds()).toEqual(["chest", "obstacle"]);
    s.replay.setEnabled(true);
    expect(s.replay.maxFrame.value).toBe(62);
    s.replay.seek(30);
    expect(kinds()).toEqual(["obstacle"]);
    s.replay.seek(31);
    expect(s.tokens.value[0]).toMatchObject({ kind: "chest", hidden: false });
    s.replay.seek(62);
    expect(kinds()).toEqual(["obstacle"]);
    s.replay.seek(61);
    expect(kinds()).toEqual(["chest", "obstacle"]);
    s.replay.seek(0);
    expect(kinds()).toEqual(["obstacle"]);
  });
  it("装置落位按地块权重、占用和原点方向选取，无空位时保留原位，不改写关卡", () => {
    const tile = fixture.mapData.tiles[0];
    const board = new Board({
      map: [
        [0, 0, 0],
        [0, 1, 2],
      ],
      tiles: [
        { ...tile, tileKey: "other" },
        { ...tile, tileKey: "a" },
        {
          ...tile,
          tileKey: "b",
          blackboard: [{ key: "value", value: 10, valueStr: null }],
        },
      ],
    });
    const list = [
      token("trap_A", "a"),
      token("trap_B", "b"),
      token("trap_C", "c"),
    ];
    const original = JSON.stringify(list);
    const placed = placeTokens(
      board,
      list,
      [
        {
          key: "level_predefine_tokens_random_spawn_on_tile",
          difficultyMask: "ALL",
          blackboard: [
            { key: "token_key", valueStr: "trap_A|trap_B|trap_C", value: 0 },
            { key: "tile", valueStr: "a|b", value: 0 },
          ],
        },
      ],
      () => 0.2,
    );
    expect(placed.map((t) => t.position)).toEqual([
      { row: 0, col: 2 },
      { row: 0, col: 1 },
      { row: 0, col: 0 },
    ]);
    expect(JSON.stringify(list)).toBe(original);
    expect(deviceKind("trap_001_crate")).toBe("obstacle");
    expect(deviceIcon("trap_108_smbox")).toBe(
      "https://torappu.prts.wiki/assets/char_avatar/trap_108_smbox.png",
    );
    expect(deviceIcon("trap_065_normbox")).toBeUndefined();
  });
});
