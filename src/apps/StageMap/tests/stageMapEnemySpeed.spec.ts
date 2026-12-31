import { createApp, effectScope, nextTick } from "vue";

import { afterEach, describe, expect, it, vi } from "vitest";

import StageMap from "@/apps/StageMap/App.vue";
import * as stageData from "@/apps/StageMap/data/gamedata";
import type { EnemyDatabase } from "@/apps/StageMap/model/enemies";
import {
  affectsMoveSpeed,
  collectEnemySpeedRules,
  resolveEnemyMoveSpeed,
} from "@/apps/StageMap/model/enemySpeed";
import type {
  ActionData,
  BlackboardPair,
  LevelData,
  MapData,
  RouteData,
  RuneData,
  WaveData,
} from "@/apps/StageMap/model/level";
import { createStageMap } from "@/apps/StageMap/state/store";

import level0107 from "./fixtures/level_main_01-07.json";

const fixture = level0107 as unknown as LevelData;

function bb(entries: Record<string, number | string>): BlackboardPair[] {
  return Object.entries(entries).map(([key, v]) =>
    typeof v === "string"
      ? { key, value: 0, valueStr: v }
      : { key, value: v, valueStr: null },
  );
}

function rune(
  key: string,
  entries: Record<string, number | string>,
  difficultyMask: RuneData["difficultyMask"] = "ALL",
  selector?: RuneData["selector"],
): RuneData {
  return {
    key,
    difficultyMask,
    blackboard: bb(entries),
    ...(selector ? { selector } : {}),
  };
}

function spawn(key: string, over: Partial<ActionData> = {}): ActionData {
  return {
    ...fixture.waves![0].fragments[0].actions[0],
    actionType: "SPAWN",
    routeIndex: 1,
    key,
    hiddenGroup: null,
    count: 1,
    preDelay: 0,
    dontBlockWave: false,
    ...over,
  };
}

function makeEnemyDb(
  entries: Record<
    string,
    {
      moveSpeed: number;
      levelType?: "NORMAL" | "ELITE" | "BOSS";
      tags?: string[];
    }
  >,
): EnemyDatabase {
  const field = <T>(m_value: T) => ({ m_defined: true, m_value });
  return {
    enemies: Object.entries(entries).map(([Key, v]) => ({
      Key,
      Value: [
        {
          level: 0,
          enemyData: {
            name: field(Key),
            prefabKey: field(Key),
            levelType: field(v.levelType ?? "NORMAL"),
            motion: field("WALK"),
            enemyTags: field(v.tags ?? []),
            notCountInTotal: field(false),
            attributes: { moveSpeed: field(v.moveSpeed) },
          },
        },
      ],
    })),
  };
}

function phaseMap(width: number, spans: number[][], height = 3): MapData {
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

function straightRoute(from: number, to: number, row = 1): RouteData {
  return {
    motionMode: "WALK",
    startPosition: { row, col: from },
    endPosition: { row, col: to },
    allowDiagonalMove: true,
    checkpoints: null,
  };
}

function blockingWave(...actions: ActionData[]): WaveData {
  return {
    preDelay: 0,
    postDelay: 0,
    maxTimeWaitingForNextWave: -1,
    fragments: [{ preDelay: 0, actions }],
  };
}

let scope = effectScope();
afterEach(() => {
  scope.stop();
  scope = effectScope();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("敌人移速符文解析与叠加（2.8.01 原生口径）", () => {
  it("按 add(500) → mul(501) → additive_mul(按 group) 顺序叠加，并遵循 0.1 下限", () => {
    const level: Pick<LevelData, "runes"> = {
      runes: [
        rune("ebuff_attribute", { move_speed: 1.5 }),
        rune("enemy_attribute_add", { move_speed: 0.2 }),
      ],
    };
    const selected: RuneData[] = [
      rune("enemy_attribute_additive_mul", { move_speed: 0.5 }),
      rune("enemy_attribute_additive_mul", { move_speed: 0.5 }),
      rune("enemy_attribute_additive_mul", { move_speed: 0.5, group: "extra" }),
    ];
    const rules = collectEnemySpeedRules(level, "NORMAL", selected);
    // 0.8 -> add(+0.2)=1.0 -> mul(×1.5)=1.5 -> extra(×1.5)=2.25 -> default(×2.0)=4.5
    expect(
      resolveEnemyMoveSpeed(0.8, { key: "e1", rank: "normal" }, rules),
    ).toBe(Math.fround(4.5));

    // 负数叠加与极小倍率每步都按 0.1 钳位
    const clampRules = collectEnemySpeedRules(
      { runes: [rune("enemy_attribute_add", { move_speed: -2 })] },
      "NORMAL",
      [rune("enemy_attribute_mul", { move_speed: 2 })],
    );
    // 0.5 + (-2) -> 钳位 0.1 -> ×2 = 0.2
    expect(
      resolveEnemyMoveSpeed(0.5, { key: "e1", rank: "normal" }, clampRules),
    ).toBe(Math.fround(0.2));

    const negAdditive = collectEnemySpeedRules({ runes: null }, "NORMAL", [
      rune("enemy_attribute_additive_mul", { move_speed: -0.6 }),
      rune("enemy_attribute_additive_mul", { move_speed: -0.6 }),
    ]);
    expect(
      resolveEnemyMoveSpeed(1.5, { key: "e1", rank: "normal" }, negAdditive),
    ).toBe(Math.fround(0.1));
  });

  it("同优先级符文遵循 PriorityQueue.Add 的 LIFO 顺序（含跨外部/内置与不同 additive group 钳位）", () => {
    // 1. 同优先级 add：先加载 add(-1)，后加载 add(+1) -> 原生先执行 +1 (1.5)，再执行 -1 (0.5)
    const addRules = collectEnemySpeedRules(
      {
        runes: [
          rune("enemy_attribute_add", { move_speed: -1 }),
          rune("enemy_attribute_add", { move_speed: 1 }),
        ],
      },
      "NORMAL",
      [],
    );
    expect(
      resolveEnemyMoveSpeed(0.5, { key: "e1", rank: "normal" }, addRules),
    ).toBe(Math.fround(0.5));

    // 2. 同优先级 mul：先加载 mul(0.1)，后加载 mul(2) -> 原生先执行 ×2 (1.0)，再执行 ×0.1 (0.1)
    const mulRules = collectEnemySpeedRules(
      {
        runes: [
          rune("enemy_attribute_mul", { move_speed: 0.1 }),
          rune("enemy_attribute_mul", { move_speed: 2 }),
        ],
      },
      "NORMAL",
      [],
    );
    expect(
      resolveEnemyMoveSpeed(0.5, { key: "e1", rank: "normal" }, mulRules),
    ).toBe(Math.fround(0.1));

    // 3. 外部符文先于内置符文加载：同优先级下内置符文后入队从而先执行
    // selected: mul(0.1), level: mul(2) -> level mul(2) 先执行 (0.5*2=1.0)，selected mul(0.1) 后执行 (0.1)
    const mixedA = collectEnemySpeedRules(
      { runes: [rune("enemy_attribute_mul", { move_speed: 2 })] },
      "NORMAL",
      [rune("enemy_attribute_mul", { move_speed: 0.1 })],
    );
    expect(
      resolveEnemyMoveSpeed(0.5, { key: "e1", rank: "normal" }, mixedA),
    ).toBe(Math.fround(0.1));

    // 反过来：selected: mul(2), level: mul(0.1) -> level mul(0.1) 先执行 (0.5*0.1->clamp 0.1)，再 ×2 = 0.2
    const mixedB = collectEnemySpeedRules(
      { runes: [rune("enemy_attribute_mul", { move_speed: 0.1 })] },
      "NORMAL",
      [rune("enemy_attribute_mul", { move_speed: 2 })],
    );
    expect(
      resolveEnemyMoveSpeed(0.5, { key: "e1", rank: "normal" }, mixedB),
    ).toBe(Math.fround(0.2));

    // 4. 不同 additive_mul group 同样按队列 LIFO 顺序注册并逐组钳位：
    // 加载顺序 groupA(-0.95) 后 groupB(+1.0) -> LIFO 先注册 groupB(×2.0=1.0)，再注册 groupA(×0.05->clamp 0.1)
    const groupOrderA = collectEnemySpeedRules({ runes: null }, "NORMAL", [
      rune("enemy_attribute_additive_mul", { move_speed: -0.95, group: "A" }),
      rune("enemy_attribute_additive_mul", { move_speed: 1, group: "B" }),
    ]);
    expect(
      resolveEnemyMoveSpeed(0.5, { key: "e1", rank: "normal" }, groupOrderA),
    ).toBe(Math.fround(0.1));

    // 反过来：加载顺序 groupB(+1.0) 后 groupA(-0.95) -> LIFO 先注册 groupA(×0.05->clamp 0.1)，再 groupB(×2.0=0.2)
    const groupOrderB = collectEnemySpeedRules({ runes: null }, "NORMAL", [
      rune("enemy_attribute_additive_mul", { move_speed: 1, group: "B" }),
      rune("enemy_attribute_additive_mul", { move_speed: -0.95, group: "A" }),
    ]);
    expect(
      resolveEnemyMoveSpeed(0.5, { key: "e1", rank: "normal" }, groupOrderB),
    ).toBe(Math.fround(0.2));

    // 5. 非移速属性（max_hp）同样会通过 RegisterBlackboardInAdditiveByGroup 首次注册 group：
    // 加载顺序 A(move_speed:-0.95) → B(move_speed:1) → A(max_hp:0.5)
    // LIFO 先执行 A(max_hp:0.5) 锁定 A 在 B 之前，再 B(+1)，再 A(-0.95) -> 先乘 A(clamp 0.1) 再乘 B(×2) = 0.2
    const nonSpeedGroupOrder = collectEnemySpeedRules(
      { runes: null },
      "NORMAL",
      [
        rune("enemy_attribute_additive_mul", { move_speed: -0.95, group: "A" }),
        rune("enemy_attribute_additive_mul", { move_speed: 1, group: "B" }),
        rune("enemy_attribute_additive_mul", { max_hp: 0.5, group: "A" }),
      ],
    );
    expect(
      resolveEnemyMoveSpeed(
        0.5,
        { key: "e1", rank: "normal" },
        nonSpeedGroupOrder,
      ),
    ).toBe(Math.fround(0.2));

    // 若 A 的非移速属性不命中其他目标，不应对基础移速 0 的目标触发误钳位
    const targetedNonSpeed = collectEnemySpeedRules({ runes: null }, "NORMAL", [
      rune("enemy_attribute_additive_mul", {
        enemy: "only_a",
        move_speed: -0.95,
        group: "A",
      }),
      rune("enemy_attribute_additive_mul", {
        enemy: "only_a",
        move_speed: 1,
        group: "B",
      }),
      rune("enemy_attribute_additive_mul", { max_hp: 0.5, group: "A" }),
    ]);
    expect(
      resolveEnemyMoveSpeed(
        0,
        { key: "other_zero", rank: "normal" },
        targetedNonSpeed,
      ),
    ).toBe(0);
  });

  it("PreprocessRuneData 逆序执行 Assign(502) → Exclude(500) → Add(499)，遵循原生黑板覆盖、分组改写与 float32 累加", () => {
    // 1. 同 alias 同时存在 Assign(2) 与 Add(+0.25)：原生先 Assign 成 2 再 Add 0.25 = 2.25
    const assignThenAdd = collectEnemySpeedRules(
      {
        runes: [
          rune("enemy_attribute_mul", {
            rune_alias: "spd",
            move_speed: 1.1,
          }),
        ],
      },
      "NORMAL",
      [
        rune("add_other_rune_blackb", { rune_alias: "spd", move_speed: 0.25 }),
        rune("assign_other_rune_blackb", { rune_alias: "spd", move_speed: 2 }),
      ],
    );
    expect(
      resolveEnemyMoveSpeed(1, { key: "e1", rank: "normal" }, assignThenAdd),
    ).toBe(Math.fround(2.25));

    // 2. Assign + Exclude + Add 同时命中同 alias：Exclude 仍禁用目标
    const excluded = collectEnemySpeedRules(
      {
        runes: [
          rune("enemy_attribute_mul", { rune_alias: "drop", move_speed: 1.5 }),
        ],
      },
      "NORMAL",
      [
        rune("assign_other_rune_blackb", { rune_alias: "drop", move_speed: 3 }),
        rune("exclude_other_rune", { key: "drop" }),
        rune("add_other_rune_blackb", { rune_alias: "drop", move_speed: 1 }),
      ],
    );
    expect(excluded).toEqual([]);

    // 3. Assign 无 only_assign_exist 限制（即使黑板写了 only_assign_exist=1 仍会新增缺失的 move_speed 字段）
    // 且不会篡改已在 Rune.Init 冻结的 selector 过滤列表
    const assignInsert = collectEnemySpeedRules(
      {
        runes: [
          rune("enemy_attribute_mul", {
            rune_alias: "target",
            enemy: "e1",
            max_hp: 1.5,
          }),
        ],
      },
      "NORMAL",
      [
        rune("assign_other_rune_blackb", {
          rune_alias: "target",
          move_speed: 1.8,
          only_assign_exist: 1,
          enemy: "other",
        }),
      ],
    );
    expect(
      resolveEnemyMoveSpeed(1, { key: "e1", rank: "normal" }, assignInsert),
    ).toBe(Math.fround(1.8));
    expect(
      resolveEnemyMoveSpeed(1, { key: "other", rank: "normal" }, assignInsert),
    ).toBe(1);

    // 4. Assign 可覆盖 additive_mul 的 group 字符串，从而改变同组相加 vs 跨组相乘结果
    const assignGroup = collectEnemySpeedRules(
      {
        runes: [
          rune("enemy_attribute_additive_mul", {
            rune_alias: "am1",
            move_speed: 0.5,
            group: "g1",
          }),
          rune("enemy_attribute_additive_mul", {
            move_speed: 0.5,
            group: "g1",
          }),
        ],
      },
      "NORMAL",
      [
        rune("assign_other_rune_blackb", {
          rune_alias: "am1",
          group: "g2",
        }),
      ],
    );
    // 改写 group 后为 (1+0.5)*(1+0.5) = 2.25，而非同组 (1+0.5+0.5) = 2.0
    expect(
      resolveEnemyMoveSpeed(1, { key: "e1", rank: "normal" }, assignGroup),
    ).toBe(Math.fround(2.25));

    // 5. AddBlackboardStrictly 逐项 float32 累加：1.2 + 0.1 = f32(f32(1.2) + f32(0.1)) != f32(1.3)
    const f32Add = collectEnemySpeedRules(
      {
        runes: [
          rune("enemy_attribute_mul", { rune_alias: "f", move_speed: 1.2 }),
        ],
      },
      "NORMAL",
      [rune("add_other_rune_blackb", { rune_alias: "f", move_speed: 0.1 })],
    );
    const expectedF32 = Math.fround(Math.fround(1.2) + Math.fround(0.1));
    expect(expectedF32).not.toBe(Math.fround(1.3));
    expect(f32Add[0].value).toBe(expectedF32);
    expect(
      resolveEnemyMoveSpeed(1, { key: "e1", rank: "normal" }, f32Add),
    ).toBe(expectedF32);

    // 6. 预处理符文不互相排除（targetMask & 0x80），且 rune_alias 区分大小写
    const metaSafety = collectEnemySpeedRules(
      {
        runes: [
          rune("enemy_attribute_mul", { rune_alias: "CaseA", move_speed: 1.5 }),
        ],
      },
      "NORMAL",
      [
        rune("exclude_other_rune", { key: "meta_add|casea" }),
        rune("add_other_rune_blackb", {
          rune_alias: "meta_add",
          move_speed: 10,
        }),
        rune("add_other_rune_blackb", {
          rune_alias: "CaseA",
          move_speed: 0.5,
        }),
      ],
    );
    // casea 不命中 CaseA；meta_add 不被 exclude 误伤（虽然无目标）；CaseA 被 +0.5 -> 2.0
    expect(
      resolveEnemyMoveSpeed(1, { key: "e1", rank: "normal" }, metaSafety),
    ).toBe(Math.fround(2));
  });

  it("支持 Rune.Verify 全部过滤字段，以及大小写混合、重复黑板键、空字符串与 '||' 空列表", () => {
    const rules = collectEnemySpeedRules(
      {
        runes: [
          rune("ENEMY_ATTRIBUTE_MUL", {
            Enemy: "Enemy_A|enemy_b",
            ENEMY_EXCLUDE: "ENEMY_B",
            MOVE_SPEED: 2,
          }),
          rune("EBUFF_ATTRIBUTE", {
            enemy_level_type: "ELITE|BOSS",
            move_speed: 1.5,
          }),
          rune("enemy_attribute_add", {
            action_hidden_group: "rush_a|rush_b",
            move_speed: 0.5,
          }),
          rune("enemy_attribute_mul", {
            filter_tag: "drone|sarkaz",
            filter_tag_exclude: "machine",
            move_speed: 3,
          }),
          // enemy: "||" 生成非 null 的空数组，匹配 0 个敌人（而非匹配全部）
          rune("enemy_attribute_mul", {
            enemy: "||",
            move_speed: 9,
          }),
          // 重复黑板键：首项为字符串且占位 value: 0，第二项为数值 1.25 -> _TryGetNumber 跳过字符串项取 1.25
          {
            key: "enemy_attribute_mul",
            difficultyMask: "ALL",
            blackboard: [
              { key: "enemy", value: 0, valueStr: "" },
              { key: "enemy", value: 0, valueStr: "dup_enemy" },
              { key: "move_speed", value: 0, valueStr: "not_a_number" },
              { key: "MOVE_SPEED", value: 1.25, valueStr: null },
            ],
          },
        ],
      },
      "NORMAL",
      [],
    );

    // enemy_a（大小写不敏感）命中 ×2；未带 hiddenGroup 不命中 +0.5；"||" 不命中
    expect(
      resolveEnemyMoveSpeed(1, { key: "enemy_a", rank: "normal" }, rules),
    ).toBe(Math.fround(2));
    // enemy_b 被 enemy_exclude 排除
    expect(
      resolveEnemyMoveSpeed(1, { key: "enemy_b", rank: "normal" }, rules),
    ).toBe(1);
    // elite + hiddenGroup 命中 +0.5 后再 ×1.5 => (1 + 0.5) * 1.5 = 2.25
    expect(
      resolveEnemyMoveSpeed(
        1,
        { key: "enemy_c", rank: "elite", hiddenGroup: "rush_b" },
        rules,
      ),
    ).toBe(Math.fround(2.25));
    // drone 且不含 machine 命中 ×3；同时含 machine 被排除；未传 tags 时 filter_tag 失败而 filter_tag_exclude 不排除
    expect(
      resolveEnemyMoveSpeed(
        1,
        { key: "enemy_d", rank: "normal", tags: ["drone"] },
        rules,
      ),
    ).toBe(Math.fround(3));
    expect(
      resolveEnemyMoveSpeed(
        1,
        { key: "enemy_d", rank: "normal", tags: ["drone", "machine"] },
        rules,
      ),
    ).toBe(1);
    expect(
      resolveEnemyMoveSpeed(1, { key: "enemy_d", rank: "normal" }, rules),
    ).toBe(1);
    // 重复黑板键：跳过空串 enemy 与字符串 move_speed，命中 dup_enemy ×1.25
    expect(
      resolveEnemyMoveSpeed(1, { key: "dup_enemy", rank: "normal" }, rules),
    ).toBe(Math.fround(1.25));
  });

  it("遵循 RuneData._PopulateAdditionalFiltersFromBlackboard 的 selector 合并与 filter_map_tag 校验", () => {
    // 1. selector 与黑板同时存在 -> AddRange 合并两者
    const merged = collectEnemySpeedRules(
      { runes: null, mapData: { tags: ["night"] } },
      "NORMAL",
      [
        rune(
          "enemy_attribute_mul",
          { enemy: "enemy_b", move_speed: 2 },
          "ALL",
          { enemyIdFilter: ["enemy_a"] },
        ),
      ],
    );
    expect(
      resolveEnemyMoveSpeed(1, { key: "enemy_a", rank: "normal" }, merged),
    ).toBe(Math.fround(2));
    expect(
      resolveEnemyMoveSpeed(1, { key: "enemy_b", rank: "normal" }, merged),
    ).toBe(Math.fround(2));
    expect(
      resolveEnemyMoveSpeed(1, { key: "enemy_c", rank: "normal" }, merged),
    ).toBe(1);

    // 2. 仅有 selector 而黑板缺失对应键 -> 原生清空为 null（作用于全部敌人）
    const selectorOnly = collectEnemySpeedRules({ runes: null }, "NORMAL", [
      rune("enemy_attribute_mul", { move_speed: 2 }, "ALL", {
        enemyIdFilter: ["enemy_a"],
      }),
    ]);
    expect(selectorOnly[0].enemyIds).toBeNull();
    expect(
      resolveEnemyMoveSpeed(
        1,
        { key: "enemy_other", rank: "normal" },
        selectorOnly,
      ),
    ).toBe(Math.fround(2));

    // 3. filter_map_tag（VerifySelf）：命中地图标签生效，不匹配或缺失标签时忽略整条符文
    const mapRune = rune("enemy_attribute_mul", {
      filter_map_tag: "fog|storm",
      move_speed: 2,
    });
    expect(
      collectEnemySpeedRules(
        { runes: [mapRune], mapData: { tags: ["storm"] } },
        "NORMAL",
        [],
      ),
    ).toHaveLength(1);
    expect(
      collectEnemySpeedRules(
        { runes: [mapRune], mapData: { tags: ["sunny"] } },
        "NORMAL",
        [],
      ),
    ).toHaveLength(0);
    expect(
      collectEnemySpeedRules(
        { runes: [mapRune], mapData: { tags: null } },
        "NORMAL",
        [],
      ),
    ).toHaveLength(0);
  });

  it("恒等移速符文（mul=1 / add=0）仍触发原生 0.1 钳位，且 affectsMoveSpeed 区分 UI 占位过滤", () => {
    expect(
      affectsMoveSpeed(
        rune("enemy_attribute_mul", { max_hp: 1.5, move_speed: 1 }),
      ),
    ).toBe(false);
    expect(
      affectsMoveSpeed(
        rune("enemy_attribute_add", { atk: 100, move_speed: 0 }),
      ),
    ).toBe(false);
    expect(affectsMoveSpeed(rune("EBUFF_ATTRIBUTE", { MOVE_SPEED: 2 }))).toBe(
      true,
    );
    expect(
      affectsMoveSpeed(
        rune("assign_other_rune_blackb", { rune_alias: "a", group: "g2" }),
      ),
    ).toBe(true);

    // 17-4 泄漏源场景：基础移速 0 + enemy_attribute_mul(move_speed=1) -> 原生钳位到 f32(0.1)
    const rules = collectEnemySpeedRules(
      {
        runes: [
          rune("enemy_attribute_mul", {
            enemy: "enemy_10211_murad",
            move_speed: 1,
          }),
        ],
      },
      "SIX_STAR",
      [],
    );
    expect(
      resolveEnemyMoveSpeed(
        0,
        { key: "enemy_10211_murad", rank: "normal" },
        rules,
      ),
    ).toBe(Math.fround(0.1));
    // 未命中该符文的敌人保持 0
    expect(
      resolveEnemyMoveSpeed(0, { key: "other_zero", rank: "normal" }, rules),
    ).toBe(0);
  });
});

describe("StageMap 移速符文联动回放与路线", () => {
  it("突袭 ebuff_attribute 移速翻倍会缩短阻挡波次的后续出兵帧与总时长，且更新静态转向路线", async () => {
    const data: LevelData = {
      ...fixture,
      predefines: null,
      branches: null,
      runes: [rune("ebuff_attribute", { move_speed: 2 }, "FOUR_STAR")],
      waves: [
        blockingWave(spawn("e_fast")),
        {
          preDelay: 0,
          postDelay: 0,
          maxTimeWaitingForNextWave: 0,
          fragments: [{ preDelay: 0, actions: [spawn("e_fast")] }],
        },
      ],
    };
    const db = makeEnemyDb({ e_fast: { moveSpeed: 1 } });
    const attractions = vi.fn(() => []);
    const s = scope.run(() =>
      createStageMap(data, { enemyDb: Promise.resolve(db), attractions }),
    )!;
    await nextTick();
    await nextTick();
    // 静态模式下切换难度不触发完整回放轨迹模拟
    expect(attractions).not.toHaveBeenCalled();
    const normalStaticPath = s.boardRoutes.value[0].path;
    s.state.difficulty = "FOUR_STAR";
    expect(attractions).not.toHaveBeenCalled();
    expect(s.boardRoutes.value[0].path).not.toBe(normalStaticPath);

    s.state.difficulty = "NORMAL";
    s.replay.setEnabled(true);
    const normalWave2 = s.spawnFrames.value!.waves[1];
    const normalMax = s.replay.maxFrame.value;

    s.state.difficulty = "FOUR_STAR";
    const hardWave2 = s.spawnFrames.value!.waves[1];
    const hardMax = s.replay.maxFrame.value;
    expect(hardWave2).toBeLessThan(normalWave2);
    expect(hardMax).toBeLessThan(normalMax);
  });

  it("全息互斥移速指标切换改变出兵帧与回放时长，敌人替换后命中目标移速，纯属性/费用不触发重算", async () => {
    const stageId = "level_recalrune_01-03";
    const matrixItems: stageData.MatrixRune[] = [
      {
        runeId: "speed_up",
        sortId: 1,
        score: 2,
        essential: false,
        exclusiveGroupId: "speed",
        packedRune: {
          description: "所有敌人移动速度提升60%",
          runes: [
            { key: "enemy_attribute_mul", blackboard: bb({ move_speed: 1.6 }) },
          ],
        },
      },
      {
        runeId: "speed_down",
        sortId: 2,
        score: 2,
        essential: false,
        exclusiveGroupId: "speed",
        packedRune: {
          description: "所有敌人移动速度降低40%",
          runes: [
            { key: "enemy_attribute_mul", blackboard: bb({ move_speed: 0.6 }) },
          ],
        },
      },
      {
        runeId: "replace_fast",
        sortId: 3,
        score: 3,
        essential: false,
        exclusiveGroupId: null,
        packedRune: {
          description: "替换敌人并提速50%",
          runes: [
            {
              key: "level_enemy_replace",
              blackboard: bb({ key: "old", value: "tank" }),
            },
            {
              key: "enemy_attribute_additive_mul",
              blackboard: bb({ enemy: "tank", move_speed: 0.5 }),
            },
          ],
        },
      },
      {
        runeId: "hp_only",
        sortId: 4,
        score: 1,
        essential: false,
        exclusiveGroupId: null,
        packedRune: {
          description: "生命值+50%",
          runes: [
            {
              key: "enemy_attribute_mul",
              blackboard: bb({ max_hp: 1.5, move_speed: 1 }),
            },
          ],
        },
      },
      {
        runeId: "cost_slow",
        sortId: 5,
        score: 2,
        essential: false,
        exclusiveGroupId: null,
        packedRune: {
          description: "费用回复降低50%",
          runes: [
            { key: "global_cost_recovery_mul", blackboard: bb({ scale: 2 }) },
          ],
        },
      },
    ];
    vi.spyOn(stageData, "fetchMatrixRunes").mockResolvedValue(matrixItems);

    const data: LevelData = {
      ...fixture,
      predefines: null,
      branches: null,
      runes: null,
      waves: [
        blockingWave(spawn("old")),
        {
          preDelay: 0,
          postDelay: 0,
          maxTimeWaitingForNextWave: 0,
          fragments: [{ preDelay: 0, actions: [spawn("old")] }],
        },
      ],
    };
    const db = makeEnemyDb({ old: { moveSpeed: 1 }, tank: { moveSpeed: 1 } });
    const s = scope.run(() =>
      createStageMap(data, { stageId, enemyDb: Promise.resolve(db) }),
    )!;
    await vi.waitFor(() => expect(s.runes.groups.value.length).toBe(4));
    s.replay.setEnabled(true);

    const baseTimeline = s.timeline.value;
    const baseFrames = s.spawnFrames.value!;
    const baseMax = s.replay.maxFrame.value;

    // 勾选纯血量（含 move_speed: 1 占位）与纯费用指标，不重算轨迹与出生帧
    s.runes.toggle("hp_only");
    s.runes.toggle("cost_slow");
    expect(s.spawnFrames.value).toBe(baseFrames);
    expect(s.replay.maxFrame.value).toBe(baseMax);

    // 切换到移速 ×1.6：静态出兵表对象不变，回放波次释放与总时长缩短
    s.runes.toggle("speed_up");
    expect(s.timeline.value).toBe(baseTimeline);
    const fastMax = s.replay.maxFrame.value;
    const fastWave2 = s.spawnFrames.value!.waves[1];
    expect(fastMax).toBeLessThan(baseMax);
    expect(fastWave2).toBeLessThan(baseFrames.waves[1]);

    // 切换到互斥的移速 ×0.6：总时长明显长于默认与 ×1.6
    s.runes.toggle("speed_down");
    expect(s.replay.maxFrame.value).toBeGreaterThan(baseMax);
    expect(s.spawnFrames.value!.waves[1]).toBeGreaterThan(baseFrames.waves[1]);

    // 取消移速指标，启用换敌+目标提速 50%：命中替换后的 tank
    s.runes.toggle("speed_down");
    expect(s.replay.maxFrame.value).toBe(baseMax);
    s.runes.toggle("replace_fast");
    expect(s.groups.value[0].key).toBe("tank");
    expect(s.replay.maxFrame.value).toBeLessThan(baseMax);
  });

  it("按 Scheduler._CreateEnemyItem 预处理时机结算：不按 action_hidden_group / filter_tag 区分同键敌人，且保留基础移速 0 的 0.1 钳位", async () => {
    // 1. PreprocessEnemy 时尚未写入 actionData.hiddenGroup 与 enemy.data.enemyTags：
    //    action_hidden_group 与 filter_tag 不命中，filter_tag_exclude 不排除
    const timingLevel: LevelData = {
      ...fixture,
      predefines: null,
      branches: null,
      runes: [
        rune("level_hidden_group_enable", { key: "g_fast" }),
        rune("enemy_attribute_mul", {
          action_hidden_group: "g_fast",
          move_speed: 3,
        }),
        rune("enemy_attribute_mul", {
          filter_tag: "drone",
          move_speed: 3,
        }),
        rune("enemy_attribute_mul", {
          enemy: "e_excl",
          filter_tag_exclude: "drone",
          move_speed: 2,
        }),
      ],
      waves: [
        blockingWave(spawn("e_same", { hiddenGroup: "g_fast" })),
        blockingWave(spawn("e_same", { hiddenGroup: null })),
        blockingWave(spawn("e_excl")),
      ],
    };
    const db = makeEnemyDb({
      e_same: { moveSpeed: 1, tags: ["drone"] },
      e_excl: { moveSpeed: 1, tags: ["drone"] },
    });
    const s = scope.run(() =>
      createStageMap(timingLevel, { enemyDb: Promise.resolve(db) }),
    )!;
    await nextTick();
    await nextTick();
    s.replay.setEnabled(true);
    const wave1Dur =
      s.spawnFrames.value!.waves[1] - s.spawnFrames.value!.waves[0];
    const wave2Dur =
      s.spawnFrames.value!.waves[2] - s.spawnFrames.value!.waves[1];
    const wave3Dur = s.replay.maxFrame.value - s.spawnFrames.value!.waves[2];
    // 同一敌人不因 hiddenGroup 差异获得不同移速
    expect(wave1Dur).toBe(wave2Dur);
    // filter_tag_exclude 在 PreprocessEnemy 阶段不排除带 drone 标签的 e_excl，因此 ×2 生效
    expect(wave3Dur).toBeLessThan(wave2Dur);

    // 2. 17-4 泄漏源：基础移速 0 在勾选 mul=1 沙盘符文后钳位到 0.1，静态路线从原地停驻变为实际路径；
    //    同时勾选仅针对正常移速敌人的 mul=1 血量假设不触发多余轨迹重算
    const zeroLevel: LevelData = {
      ...fixture,
      predefines: null,
      branches: null,
      runes: null,
      optionalRunes: {
        rune_level1_2: [
          rune(
            "enemy_attribute_mul",
            { enemy: "enemy_10211_murad", move_speed: 1 },
            "SIX_STAR",
          ),
        ],
        rune_level2_1: [
          rune(
            "enemy_attribute_mul",
            { enemy: "enemy_10205_mufly", max_hp: 1.5, move_speed: 1 },
            "SIX_STAR",
          ),
        ],
      },
      waves: [
        blockingWave(spawn("enemy_10211_murad")),
        blockingWave(spawn("enemy_10205_mufly")),
      ],
    };
    const zeroDb = makeEnemyDb({
      enemy_10211_murad: { moveSpeed: 0 },
      enemy_10205_mufly: { moveSpeed: 0.55 },
    });
    const zeroAttractions = vi.fn(() => []);
    const zs = scope.run(() =>
      createStageMap(zeroLevel, {
        stageId: "main_17-04#s",
        enemyDb: Promise.resolve(zeroDb),
        attractions: zeroAttractions,
      }),
    )!;
    await nextTick();
    await nextTick();
    expect(zs.boardRoutes.value[0].path.legs).toHaveLength(0);
    zs.runes.toggle("rune_level1_2");
    expect(zs.boardRoutes.value[0].path.legs.length).toBeGreaterThan(0);

    zs.replay.setEnabled(true);
    const framesBeforeL2 = zs.spawnFrames.value;
    const routesBeforeL2 = zs.boardRoutes.value;
    const callsBeforeL2 = zeroAttractions.mock.calls.length;
    zs.runes.toggle("rune_level2_1");
    expect(zs.spawnFrames.value).toBe(framesBeforeL2);
    expect(zs.boardRoutes.value).toBe(routesBeforeL2);
    expect(zeroAttractions.mock.calls.length).toBe(callsBeforeL2);
  });

  it("大写符文键在费用与出兵替换结算中与模拟筛选保持一致", async () => {
    const stageId = "level_recalrune_01-03";
    vi.spyOn(stageData, "fetchMatrixRunes").mockResolvedValue([
      {
        runeId: "upper_cost",
        sortId: 1,
        score: 2,
        essential: false,
        exclusiveGroupId: null,
        packedRune: {
          description: "大写费用回复减半",
          runes: [
            {
              key: "GLOBAL_COST_RECOVERY_MUL",
              blackboard: bb({ SCALE: 2 }),
            },
          ],
        },
      },
      {
        runeId: "upper_replace",
        sortId: 2,
        score: 2,
        essential: false,
        exclusiveGroupId: null,
        packedRune: {
          description: "大写敌人替换",
          runes: [
            {
              key: "LEVEL_ENEMY_REPLACE",
              blackboard: bb({ KEY: "old", VALUE: "replaced" }),
            },
          ],
        },
      },
    ]);
    const data: LevelData = {
      ...fixture,
      options: {
        ...fixture.options,
        initialCost: 0,
        maxCost: 99,
        costIncreaseTime: 1,
      },
      predefines: null,
      branches: null,
      runes: null,
      waves: [blockingWave(spawn("old"))],
    };
    const s = scope.run(() => createStageMap(data, { stageId }))!;
    await vi.waitFor(() => expect(s.runes.groups.value.length).toBe(2));
    s.replay.setEnabled(true);
    s.replay.seek(300);
    expect(s.cost.value?.value).toBe(10);

    s.runes.toggle("upper_cost");
    expect(s.cost.value?.value).toBe(5);

    s.runes.toggle("upper_replace");
    expect(s.groups.value[0].key).toBe("replaced");
  });

  it("多阶段回放中加速中间阶段不跳阶段，播放中缩短总时长不从头重播", async () => {
    const stageId = "level_recalrune_01-03";
    vi.spyOn(stageData, "fetchMatrixRunes").mockResolvedValue([
      {
        runeId: "fast_p2",
        sortId: 1,
        score: 2,
        essential: false,
        exclusiveGroupId: null,
        packedRune: {
          description: "第二阶段敌人提速3倍",
          runes: [
            {
              key: "enemy_attribute_mul",
              blackboard: bb({ enemy: "e_p2", move_speed: 3 }),
            },
          ],
        },
      },
      {
        runeId: "fast_all",
        sortId: 2,
        score: 2,
        essential: false,
        exclusiveGroupId: null,
        packedRune: {
          description: "全图提速3倍",
          runes: [
            {
              key: "enemy_attribute_mul",
              blackboard: bb({ move_speed: 3 }),
            },
          ],
        },
      },
    ]);

    const threePhase: LevelData = {
      ...fixture,
      mapData: phaseMap(36, [
        [1, 10],
        [14, 22],
        [26, 34],
      ]),
      routes: [
        straightRoute(1, 10),
        straightRoute(14, 22),
        straightRoute(26, 34),
      ],
      runes: [
        rune("env_system_new", {
          camera_plugin_name: "act55side_camera_move_plugin",
        }),
      ],
      waves: [
        blockingWave(spawn("e_p1", { routeIndex: 0 })),
        blockingWave(spawn("e_p2", { routeIndex: 1 })),
        blockingWave(spawn("e_p3", { routeIndex: 2 })),
      ],
      predefines: null,
      branches: null,
      extraRoutes: [],
      enemyDbRefs: null,
    };
    const db = makeEnemyDb({
      e_p1: { moveSpeed: 0.5 },
      e_p2: { moveSpeed: 0.5 },
      e_p3: { moveSpeed: 0.5 },
    });
    const s = scope.run(() =>
      createStageMap(threePhase, { stageId, enemyDb: Promise.resolve(db) }),
    )!;
    await vi.waitFor(() => expect(s.runes.groups.value.length).toBe(2));
    s.replay.setEnabled(true);

    // 场景 A：停在第 2 阶段末尾，只加速第 2 阶段 -> 第 2 阶段起点不变、第 3 阶段起点提前
    const p2Start = s.spawnFrames.value!.waves[1];
    const p3StartBefore = s.spawnFrames.value!.waves[2];
    s.select(1);
    s.replay.seek(p3StartBefore - 10);
    await nextTick();
    expect(s.phaseIndex.value).toBe(1);
    expect(s.state.selected).toBe(1);

    s.runes.toggle("fast_p2");
    await nextTick();
    const p3StartAfter = s.spawnFrames.value!.waves[2];
    expect(s.spawnFrames.value!.waves[1]).toBe(p2Start);
    expect(p3StartAfter).toBeLessThan(p3StartBefore - 10);
    // 仍停留在第 2 阶段末尾且选行不跳到第 3 阶段
    expect(s.replay.frame.value).toBe(p3StartAfter - 1);
    expect(s.phaseIndex.value).toBe(1);
    expect(s.state.selected).toBe(1);

    // 场景 B：在第 3 阶段靠近终点处播放时开启全图提速，新总时长小于当前帧 -> 停在新终点而非跳回 F0
    s.runes.toggle("fast_p2");
    await nextTick();
    s.select(2);
    s.replay.seek(s.replay.maxFrame.value - 5);
    s.replay.togglePlay();
    expect(s.replay.playing.value).toBe(true);
    const oldMax = s.replay.maxFrame.value;

    s.runes.toggle("fast_all");
    await nextTick();
    expect(s.replay.maxFrame.value).toBeLessThan(oldMax - 5);
    expect(s.replay.frame.value).toBe(s.replay.maxFrame.value);
    expect(s.replay.playing.value).toBe(false);
    expect(s.phaseIndex.value).toBe(2);
  });

  it("「只看模拟相关」保留直接/间接移速、费用、预设装置与排除符文，过滤纯血量指标", async () => {
    const stageId = "level_recalrune_01-03";
    vi.spyOn(stageData, "fetchMatrixRunes").mockResolvedValue([
      {
        runeId: "spd",
        sortId: 1,
        score: 2,
        essential: false,
        exclusiveGroupId: null,
        packedRune: {
          description: "全体提速",
          runes: [
            { key: "enemy_attribute_mul", blackboard: bb({ move_speed: 1.4 }) },
          ],
        },
      },
      {
        runeId: "cost",
        sortId: 2,
        score: 2,
        essential: false,
        exclusiveGroupId: null,
        packedRune: {
          description: "费用回复减半",
          runes: [
            { key: "global_cost_recovery_mul", blackboard: bb({ scale: 2 }) },
          ],
        },
      },
      {
        runeId: "predef",
        sortId: 3,
        score: 2,
        essential: false,
        exclusiveGroupId: null,
        packedRune: {
          description: "启用额外装置",
          runes: [
            {
              key: "level_predefines_enable",
              blackboard: bb({ trap_a: 1 }),
            },
          ],
        },
      },
      {
        runeId: "excl",
        sortId: 4,
        score: 2,
        essential: false,
        exclusiveGroupId: null,
        packedRune: {
          description: "禁用已有符文",
          runes: [{ key: "exclude_other_rune", blackboard: bb({ key: "r1" }) }],
        },
      },
      {
        runeId: "regrp",
        sortId: 5,
        score: 2,
        essential: false,
        exclusiveGroupId: null,
        packedRune: {
          description: "改写加算乘区",
          runes: [
            {
              key: "assign_other_rune_blackb",
              blackboard: bb({ rune_alias: "a1", group: "g2" }),
            },
          ],
        },
      },
      {
        runeId: "hp",
        sortId: 6,
        score: 1,
        essential: false,
        exclusiveGroupId: null,
        packedRune: {
          description: "仅血量提升",
          runes: [
            {
              key: "enemy_attribute_mul",
              blackboard: bb({ max_hp: 1.5, move_speed: 1 }),
            },
          ],
        },
      },
    ]);
    const host = document.createElement("div");
    document.body.append(host);
    const app = createApp(StageMap, {
      level: { ...fixture, predefines: null },
      stageId,
    });
    app.mount(host);
    try {
      host.querySelector<HTMLButtonElement>(".sm-bar [aria-expanded]")!.click();
      await vi.waitFor(() => expect(host.textContent).toContain("仅血量提升"));
      const filter = host.querySelector<HTMLInputElement>(
        '.sm-runes input[role="switch"]',
      )!;
      filter.click();
      await nextTick();
      expect(host.textContent).toContain("全体提速");
      expect(host.textContent).toContain("费用回复减半");
      expect(host.textContent).toContain("启用额外装置");
      expect(host.textContent).toContain("禁用已有符文");
      expect(host.textContent).toContain("改写加算乘区");
      expect(host.textContent).not.toContain("仅血量提升");
    } finally {
      app.unmount();
      host.remove();
    }
  });
});
