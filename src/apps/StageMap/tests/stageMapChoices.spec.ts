import { effectScope, nextTick } from "vue";

import { describe, expect, it, vi, afterEach } from "vitest";

import {
  deviceIcon,
  deviceKind,
  hasPlacementTargets,
  normalizeTrapInfo,
  placeTokens,
} from "@/apps/StageMap/model/devices";
import {
  Board,
  type ActionData,
  type LevelData,
  type PredefinedInst,
} from "@/apps/StageMap/model/level";
import { drawSpawns, weightedIndex } from "@/apps/StageMap/model/randomSpawns";
import { buildTimeline } from "@/apps/StageMap/model/timeline";
import { createStageMap } from "@/apps/StageMap/state/store";

import level0107 from "./fixtures/level_main_01-07.json";

vi.mock("@/apps/StageMap/data/gamedata", () => ({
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
  it("宝箱权重的边界、零权重、全零组、浮点权重与越界兜底", () => {
    const box = [850, 105, 30, 15];
    expect(
      [0, 849, 850, 954, 955, 984, 985, 999].map((t) =>
        weightedIndex(box, () => t / 1000),
      ),
    ).toEqual([0, 0, 1, 1, 2, 2, 3, 3]);
    expect(weightedIndex([0, 0, 5], () => 0)).toBe(2);
    expect(weightedIndex([0, 0], () => 0.95)).toBe(0);
    expect(weightedIndex([0.2, 0.8], () => 0.9)).toBe(1);
    expect(weightedIndex([0, 5, 0], () => 1)).toBe(1);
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
    data.predefines = {
      characterInsts: null,
      tokenInsts: [token("trap_065_normbox", "chest")],
    };
    const picks = drawSpawns(data, () => 0);
    const both = buildTimeline(data, "NORMAL", { selections: picks });
    expect(both.activations.has(0)).toBe(true);
    expect(both.randomGroups[0].followers.map((a) => a.key)).toEqual([
      "c",
      "companion",
      "chest",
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

const SAMPLE_TRAP_INFO = normalizeTrapInfo({
  trap_001_crate: { avatar: true, affectsPath: true },
  trap_065_normbox: { box: "norm" },
  trap_097_hstone: { affectsPath: true },
  trap_108_smbox: { avatar: true, box: "norm" },
  trap_109_smrbox: { avatar: true, box: "rare" },
  trap_110_smbbox: { avatar: true, box: "bad" },
  trap_320_shtlbx: { box: "tool" },
  trap_405_xbroadblock: { avatar: true, affectsPath: true },
  trap_623_xb2fke: { avatar: true },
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
    const s = scope.run(() =>
      createStageMap(data, {
        random: () => 0,
        trapInfo: Promise.resolve(SAMPLE_TRAP_INFO),
      }),
    )!;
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
  it("仅装置的关卡也能预览，在激活、撤离及回拖时恢复正确状态", async () => {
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
    const s = scope.run(() =>
      createStageMap(data, { trapInfo: Promise.resolve(SAMPLE_TRAP_INFO) }),
    )!;
    await nextTick();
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
    // 无 trapInfo 时不依赖硬编码，回退为空；传入 trapInfo 后按数据驱动分类与头像
    expect(deviceKind("trap_001_crate")).toBeUndefined();
    expect(deviceIcon("trap_108_smbox")).toBeUndefined();
    expect(deviceKind("trap_001_crate", SAMPLE_TRAP_INFO)).toBe("obstacle");
    expect(deviceKind("trap_110_smbbox", SAMPLE_TRAP_INFO)).toBe("mimic");
    expect(deviceKind("trap_320_shtlbx", SAMPLE_TRAP_INFO)).toBe("chest");
    expect(deviceIcon("trap_108_smbox", SAMPLE_TRAP_INFO)).toBe(
      "https://torappu.prts.wiki/assets/char_avatar/trap_108_smbox.png",
    );
    expect(deviceIcon("trap_405_xbroadblock", SAMPLE_TRAP_INFO)).toBe(
      "https://torappu.prts.wiki/assets/char_avatar/trap_405_xbroadblock.png",
    );
    expect(deviceIcon("trap_623_xb2fke", SAMPLE_TRAP_INFO)).toBe(
      "https://torappu.prts.wiki/assets/char_avatar/trap_623_xb2fke.png",
    );
    expect(deviceIcon("trap_065_normbox", SAMPLE_TRAP_INFO)).toBeUndefined();
    expect(
      normalizeTrapInfo({
        TRAP_UPPER: { avatar: true, box: "gold" },
        empty_only: { avatar: false, affectsPath: false },
        bad_box: { box: "unknown" },
        invalid: "nope",
      }),
    ).toEqual({
      trap_upper: { avatar: true, affectsPath: false, box: "gold" },
    });
  });

  it("落位按 SortByWeight (weight * random 降序)、同优先级符文逆序及 Blackboard 语义执行", () => {
    const tile = fixture.mapData.tiles[0];
    const board = new Board({
      map: [[0, 1, 2, 3]],
      tiles: [
        {
          ...tile,
          tileKey: "t1",
          blackboard: [
            { key: "VALUE", value: 99, valueStr: "ignored" },
            { key: "Value", value: 1.9, valueStr: null },
          ],
        },
        {
          ...tile,
          tileKey: "t2",
          blackboard: [{ key: "value", value: 2.9, valueStr: null }],
        },
        {
          ...tile,
          tileKey: "t3",
          blackboard: [{ key: "value", value: -0.1, valueStr: null }],
        },
        {
          ...tile,
          tileKey: "t4",
          blackboard: [{ key: "value", value: 0, valueStr: null }],
        },
      ],
    });
    // SortByWeight：t1 = floor(1.9) * 0.9 = 0.9 > t2 = floor(2.9) * 0.4 = 0.8，t1 排前；
    // 同时验证空 valueStr 重复键被跳过、大小写不敏感。
    const seq = [0.9, 0.4];
    let i = 0;
    const single = placeTokens(
      board,
      [token("trap_A", "a", 2)],
      [
        {
          key: "level_predefine_tokens_random_spawn_on_tile",
          difficultyMask: "ALL",
          blackboard: [
            { key: "TOKEN_KEY", valueStr: "", value: 0 },
            { key: "TOKEN_KEY", valueStr: "|trap_A|", value: 0 },
            { key: "token_key", valueStr: "trap_IGNORED", value: 0 },
            { key: "TILE", valueStr: "", value: 0 },
            { key: "tile", valueStr: "t1|t2", value: 0 },
          ],
        },
      ],
      () => seq[i++] ?? 0,
    );
    expect(single[0].position).toEqual({ row: 0, col: 0 });

    // 负小数按 Math.floor(-0.1) = -1（而非 trunc = 0）：t3 得分 -0.5 < t4 得分 0，故选中 t4 (col 3)。
    const negWeight = placeTokens(
      board,
      [token("trap_A", "a", 0)],
      [
        {
          key: "level_predefine_tokens_random_spawn_on_tile",
          difficultyMask: "ALL",
          blackboard: [
            { key: "token_key", valueStr: "trap_A", value: 0 },
            { key: "tile", valueStr: "t3|t4", value: 0 },
          ],
        },
      ],
      () => 0.5,
    );
    expect(negWeight[0].position).toEqual({ row: 0, col: 3 });

    // 同优先级 500 符文逆序执行（真实争抢）：两项符文都偏好 t2 (权重 2 > t1 权重 1)，
    // 后写的符文（trap_B）先执行并占领 t2 (col 1)，先写的符文（trap_A）顺延到 t1 (col 0)。
    const multi = placeTokens(
      board,
      [token("trap_A", "a", 2), token("trap_B", "b", 3)],
      [
        {
          key: "level_predefine_tokens_random_spawn_on_tile",
          difficultyMask: "ALL",
          blackboard: [
            { key: "token_key", valueStr: "trap_A", value: 0 },
            { key: "tile", valueStr: "t1|t2", value: 0 },
          ],
        },
        {
          key: "level_predefine_tokens_random_spawn_on_tile",
          difficultyMask: "ALL",
          blackboard: [
            { key: "token_key", valueStr: "trap_B", value: 0 },
            { key: "tile", valueStr: "t1|t2", value: 0 },
          ],
        },
      ],
      () => 0.5,
    );
    expect(multi.map((t) => t.position)).toEqual([
      { row: 0, col: 0 },
      { row: 0, col: 1 },
    ]);

    expect(
      hasPlacementTargets(
        board,
        [token("trap_OTHER", "x")],
        [
          {
            key: "level_predefine_tokens_random_spawn_on_tile",
            difficultyMask: "ALL",
            blackboard: [
              { key: "token_key", valueStr: "trap_A", value: 0 },
              { key: "tile", valueStr: "t1|t2", value: 0 },
            ],
          },
        ],
      ),
    ).toBe(false);
    // 仅有 1 个候选地块时重排无意义，hasPlacementTargets 返回 false
    expect(
      hasPlacementTargets(
        board,
        [token("trap_A", "a")],
        [
          {
            key: "level_predefine_tokens_random_spawn_on_tile",
            difficultyMask: "ALL",
            blackboard: [
              { key: "token_key", valueStr: "trap_A", value: 0 },
              { key: "tile", valueStr: "t1", value: 0 },
            ],
          },
        ],
      ),
    ).toBe(false);
  });

  it("含落位符文时 createStageMap 正常初始化，重抽保持原选中行不漂移", () => {
    const data = level(
      [spawn("", "g1"), spawn("prefix", "g1")],
      [spawn("anchor", null)],
    );
    data.predefines = {
      characterInsts: null,
      tokenInsts: [token("trap_223_dynbox", "box#1")],
    };
    data.runes = [
      {
        key: "level_predefine_tokens_random_spawn_on_tile",
        difficultyMask: "ALL",
        blackboard: [
          { key: "token_key", valueStr: "trap_223_dynbox", value: 0 },
          { key: "tile", valueStr: "tile_road", value: 0 },
        ],
      },
    ];
    const random = vi.fn(() => 0);
    const s = scope.run(() => createStageMap(data, { random }))!;
    expect(s.canShufflePositions.value).toBe(true);
    expect(s.groups.value.map((g) => g.key)).toEqual(["anchor"]);
    s.select(0);
    random.mockReturnValue(0.99);
    s.reroll();
    expect(s.groups.value.map((g) => g.key)).toEqual(["prefix", "anchor"]);
    expect(s.current.value?.key).toBe("anchor");
    expect(s.state.selected).toBe(1);
  });

  it("分支多随机组独立记忆且不互相重置，首项为空时优先非空，改主波次选项不丢弃当前分支范围", () => {
    const data = level([
      spawn("main_a", "mg", { routeIndex: 1 }),
      spawn("main_b", "mg", { routeIndex: 1 }),
    ]);
    data.extraRoutes = fixture.routes;
    data.branches = {
      event_branch: {
        phases: [
          {
            preDelay: 0,
            actions: [
              spawn("r1_a", "r1", {
                routeIndex: 1,
                randomSpawnGroupPackKey: "wa1",
              }),
              spawn("r1_b", "r1", {
                routeIndex: 1,
                randomSpawnGroupPackKey: "wa2",
              }),
              spawn("r1_b_follow", null, {
                routeIndex: 1,
                randomSpawnGroupPackKey: "wa2",
              }),
              spawn("r2_a", "r2", { routeIndex: 1 }),
              spawn("r2_b", "r2", { routeIndex: 1 }),
            ],
          },
        ],
      },
      empty_first: {
        phases: [
          {
            preDelay: 0,
            actions: [
              spawn("", "g1", { routeIndex: 1 }),
              spawn("real_spawn", "g1", { routeIndex: 1 }),
            ],
          },
        ],
      },
    };
    const s = scope.run(() => createStageMap(data, { random: () => 0 }))!;
    // 静态表保留分支全部候选
    expect(s.timeline.value.branchGroups.map((g) => g.key)).toEqual([
      "r1_a",
      "r1_b",
      "r1_b_follow",
      "r2_a",
      "r2_b",
      "real_spawn",
    ]);
    // 从主波次进入回放，直接切到分支范围：默认每组选首个非空正权重（r1_a + r2_a），不再 0 敌人
    s.replay.setEnabled(true);
    const branchScope = s.replay.scopes.value.find((x) =>
      x.label.includes("event_branch"),
    )!;
    s.replay.selectScope(branchScope.key);
    s.replay.seek(50);
    expect(s.replay.markers.value.map((m) => m.label).sort()).toEqual([
      "r1_a",
      "r2_a",
    ]);
    // 点选随包跟班 r1_b_follow：替换为 r1_b + r1_b_follow，同时保留 r2_a
    const followIdx = s.groups.value.findIndex((g) => g.key === "r1_b_follow");
    s.select(followIdx);
    s.replay.seek(50);
    expect(s.replay.markers.value.map((m) => m.label).sort()).toEqual([
      "r1_b",
      "r1_b_follow",
      "r2_a",
    ]);
    // 再点选同分支另一组 r2_b：应同时保留 r1_b + r1_b_follow，不再把 r1 重置回 r1_a
    const r2bIdx = s.groups.value.findIndex((g) => g.key === "r2_b");
    s.select(r2bIdx);
    s.replay.seek(50);
    expect(s.replay.markers.value.map((m) => m.label).sort()).toEqual([
      "r1_b",
      "r1_b_follow",
      "r2_b",
    ]);

    // 首项为空 key 的分支也能直接出现在范围列表并回放，修改主波次随机组时不丢失当前分支范围
    const emptyFirstScope = s.replay.scopes.value.find((x) =>
      x.label.includes("empty_first"),
    )!;
    expect(emptyFirstScope.label).toBe("empty_first · 第 1 段");
    s.replay.selectScope(emptyFirstScope.key);
    const beforeMax = s.replay.maxFrame.value;
    expect(beforeMax).toBeGreaterThan(0);
    s.replay.seek(50);
    s.choose(s.timeline.value.randomGroups[0].id, 1);
    expect(s.replay.scope.value).toBe(emptyFirstScope.key);
    expect(s.replay.maxFrame.value).toBe(beforeMax);
    expect(s.replay.frame.value).toBe(50);
    expect(s.replay.markers.value.map((m) => m.label)).toEqual(["real_spawn"]);
  });

  it("纯装置分支在静态图显示虚线，主波次回放保持隐藏，分支回放可切换并按帧激活", () => {
    const data = level([spawn("e1", null, { routeIndex: 1 })]);
    data.predefines = {
      characterInsts: null,
      tokenInsts: [token("trap_041_fcanon", "canon#1", 2, true)],
    };
    data.branches = {
      summon_fcanon: {
        phases: [
          {
            preDelay: 0,
            actions: [
              spawn("canon#1", null, {
                actionType: "ACTIVATE_PREDEFINED",
                preDelay: 1,
              }),
            ],
          },
        ],
      },
    };
    const s = scope.run(() => createStageMap(data, {}))!;
    expect(s.tokens.value).toHaveLength(1);
    expect(s.tokens.value[0]).toMatchObject({ hidden: true });
    s.replay.setEnabled(true);
    // 主波次回放中未触发分支，装置保持隐藏
    expect(s.tokens.value).toEqual([]);
    const branchScope = s.replay.scopes.value.find((x) =>
      x.label.includes("summon_fcanon"),
    );
    expect(branchScope?.label).toBe("summon_fcanon · 第 1 段");
    s.replay.selectScope(branchScope!.key);
    expect(s.replay.maxFrame.value).toBe(30);
    s.replay.seek(29);
    expect(s.tokens.value).toEqual([]);
    s.replay.seek(30);
    expect(s.tokens.value).toHaveLength(1);
    expect(s.tokens.value[0]).toMatchObject({ hidden: false });
  });

  it("同名预设仅首匹配实例响应激活与撤离，空 alias 正确回退，卡牌激活与重复撤离不延长回放", () => {
    const data = level([
      spawn("dup#1", null, { actionType: "ACTIVATE_PREDEFINED", preDelay: 1 }),
      spawn("dup#1", null, { actionType: "WITHDRAW_PREDEFINED", preDelay: 2 }),
      spawn("dup#1", null, { actionType: "WITHDRAW_PREDEFINED", preDelay: 20 }),
      spawn("hidden_card_only", null, {
        actionType: "ACTIVATE_PREDEFINED",
        preDelay: 10,
      }),
    ]);
    data.predefines = {
      characterInsts: null,
      tokenInsts: [
        token("trap_065_normbox", "dup#1", 1, true),
        token("trap_065_normbox", "dup#1", 2, false),
        { ...token("trap_097_hstone", "", 3, true), alias: "" },
      ],
    };
    data.runes = [
      {
        key: "level_predefines_enable",
        difficultyMask: "ALL",
        blackboard: [{ key: "trap_097_hstone", value: 1, valueStr: null }],
      },
    ];
    const s = scope.run(() => createStageMap(data, {}))!;
    // 静态图：dup#1[0] 由激活显示（col 1），dup#1[1] 默认可见（col 2），空 alias 通过 characterKey 启用（col 3）
    expect(s.tokens.value.map((t) => t.pos.col)).toEqual([1, 2, 3]);
    s.replay.setEnabled(true);
    // 仅统计实际引起显隐变化的事件：F31 激活、F62 首次撤离；F300+ 卡牌激活与 F600+ 重复撤离都不延长 maxFrame
    expect(s.replay.maxFrame.value).toBe(62);
    s.replay.seek(30);
    expect(s.tokens.value.map((t) => t.pos.col)).toEqual([2, 3]);
    s.replay.seek(31);
    expect(s.tokens.value.map((t) => t.pos.col)).toEqual([1, 2, 3]);
    // 撤离同样仅影响首匹配实例（col 1），同名第二个实例（col 2）保持可见
    s.replay.seek(62);
    expect(s.tokens.value.map((t) => t.pos.col)).toEqual([2, 3]);
  });

  it("trapInfo 晚到时响应式更新装置分类、头像并过滤怪箱分支，加载失败时优雅降级", async () => {
    const mimicToken = token("trap_110_smbbox", "m#1", 1, false);
    mimicToken.overrideSkillBlackboard = [
      { key: "branch_id", valueStr: "mimic_branch", value: 0 },
    ];
    const data = level([spawn("main_enemy", null, { routeIndex: 1 })]);
    data.predefines = { characterInsts: null, tokenInsts: [mimicToken] };
    data.branches = {
      mimic_branch: {
        phases: [{ preDelay: 0, actions: [spawn("summon", null)] }],
      },
      normal_branch: {
        phases: [{ preDelay: 0, actions: [spawn("phase", null)] }],
      },
    };
    let resolveTrapInfo!: (v: typeof SAMPLE_TRAP_INFO) => void;
    const trapInfo = new Promise<typeof SAMPLE_TRAP_INFO>((r) => {
      resolveTrapInfo = r;
    });
    const s = scope.run(() => createStageMap(data, { trapInfo }))!;
    // 尚未到达：不发头像、无分类、怪箱分支尚未过滤
    expect(s.tokens.value[0]).toMatchObject({
      kind: undefined,
      icon: undefined,
    });
    expect(s.timeline.value.branchGroups.map((g) => g.key)).toEqual([
      "summon",
      "phase",
    ]);
    s.select(s.groups.value.findIndex((g) => g.key === "phase"));
    // 到达后：分类、头像、怪箱分支过滤自动生效，且选中行保持在 phase
    resolveTrapInfo(SAMPLE_TRAP_INFO);
    await nextTick();
    expect(s.tokens.value[0]).toMatchObject({
      kind: "mimic",
      icon: "https://torappu.prts.wiki/assets/char_avatar/trap_110_smbbox.png",
    });
    expect(s.timeline.value.branchGroups.map((g) => g.key)).toEqual(["phase"]);
    expect(s.current.value?.key).toBe("phase");

    // 加载失败时不抛出未处理异常，退回无分类无头像状态
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const sFail = scope.run(() =>
        createStageMap(data, { trapInfo: Promise.reject(new Error("503")) }),
      )!;
      await nextTick();
      expect(sFail.tokens.value[0]).toMatchObject({
        kind: undefined,
        icon: undefined,
      });
      expect(errSpy).toHaveBeenCalledWith(
        "[StageMap] 装置信息读取失败",
        expect.any(Error),
      );
    } finally {
      errSpy.mockRestore();
    }
  });
});
