import { effectScope } from "vue";

import { describe, expect, it } from "vitest";

import { createCostClock } from "@/apps/StageMap/model/cost";
import type { LevelData, RuneData } from "@/apps/StageMap/model/level";
import { createStageMap } from "@/apps/StageMap/state/store";

import level0107 from "./fixtures/level_main_01-07.json";

const source = level0107 as unknown as LevelData;
const base = { ...source, runes: null, predefines: null };
function rule(key: string, values: Record<string, number>): RuneData {
  return {
    key,
    difficultyMask: "ALL",
    blackboard: Object.entries(values).map(([key, value]) => ({
      key,
      value,
      valueStr: null,
    })),
  };
}

describe("主波次自然费用", () => {
  it("按逻辑帧结算，允许提前触发保留的负余量累积，回拖不改变结果", () => {
    const at = createCostClock(base, "NORMAL", [])!;
    expect(at(0)).toEqual({ value: 10, maxCost: 99, progress: 0 });
    expect(at(15).progress).toBeCloseTo(0.5, 5);
    expect(at(29).value).toBe(10);
    expect(at(30).value).toBe(11);
    expect(at(300)).toMatchObject({ value: 20, progress: 0 });
    expect(at(330).value).toBe(20);
    expect(at(330).progress).toBeCloseTo(0.9999895, 6);
    expect(at(331).value).toBe(21);
    expect(at(331).progress).toBeCloseTo(0.0333228, 6);
    expect(at(2670).value).toBe(98);
    expect(at(2671)).toMatchObject({ value: 99, progress: 0 });
    expect(at(15).value).toBe(10);
  });

  it("保留小数间隔，兼容同帧多点、无自然回复和极慢回复", () => {
    function clock(costIncreaseTime: number) {
      return createCostClock(
        {
          ...base,
          options: { ...base.options, initialCost: 0, costIncreaseTime },
        },
        "NORMAL",
        [],
      )!;
    }
    expect(clock(1.008)(30).value).toBe(0);
    expect(clock(1.008)(61).value).toBe(2);
    expect(clock(0.01)(1).value).toBe(3);
    expect(clock(0)(18000)).toMatchObject({ value: 0, progress: 0 });
    expect(clock(999999)(18000).value).toBe(0);
  });

  it("开局加费、初始上限和老版本突袭倍率受难度控制", () => {
    const data = {
      ...base,
      runes: [
        rule("global_initial_cost_add", { value: 5 }),
        rule("cbuff_max_cost", { max_cost: 20, max_cost_ceil: 99 }),
        ...[
          rule("cbuff_initial_cost", { cost: 3 }),
          rule("cbuff_cost_recovery", { scale: 2 }),
        ].map((r) => ({ ...r, difficultyMask: "FOUR_STAR" as const })),
      ],
    };
    expect(createCostClock(data, "NORMAL", [])!(30).value).toBe(16);
    const at = createCostClock(data, "FOUR_STAR", [])!;
    expect(at(30).value).toBe(18);
    expect(at(60).value).toBe(19);
    expect(at(120)).toEqual({ value: 20, maxCost: 20, progress: 0 });
  });

  it("处理初始费用超上限、负加算、负间隔与缺少 max_cost_ceil 的上限符文", () => {
    const overCap = createCostClock(
      { ...base, options: { ...base.options, initialCost: 999, maxCost: 99 } },
      "NORMAL",
      [],
    )!;
    expect(overCap(0)).toEqual({ value: 99, maxCost: 99, progress: 0 });
    expect(overCap(-10)).toEqual({ value: 99, maxCost: 99, progress: 0 });

    const negative = createCostClock(
      {
        ...base,
        options: { ...base.options, initialCost: 5, costIncreaseTime: -1 },
        runes: [
          rule("global_initial_cost_add", { value: -10 }),
          rule("cbuff_max_cost", { max_cost: 20 }),
        ],
      },
      "NORMAL",
      [],
    )!;
    expect(negative(0)).toEqual({ value: 0, maxCost: 99, progress: 0 });
    expect(negative(300)).toEqual({ value: 0, maxCost: 99, progress: 0 });
  });

  it("切换费用假设只重算费用，保留出兵表、时间和播放速度", () => {
    const scope = effectScope();
    try {
      const s = scope.run(() =>
        createStageMap(
          {
            ...base,
            optionalRunes: {
              rune_level1_1: [rule("global_cost_recovery_mul", { scale: 4 })],
            },
          },
          { stageId: "main_16-05#s" },
        ),
      )!;
      s.replay.setEnabled(true);
      s.replay.setRate(4);
      s.replay.seek(120);
      const table = s.timeline.value;
      expect(s.cost.value?.value).toBe(14);
      s.runes.toggle("rune_level1_1");
      expect(s.cost.value?.value).toBe(11);
      expect(s.timeline.value).toBe(table);
      expect(s.replay.frame.value).toBe(120);
      expect(s.replay.rate.value).toBe(4);
      s.runes.reset();
      expect(s.cost.value?.value).toBe(14);
    } finally {
      scope.stop();
    }
  });
});
