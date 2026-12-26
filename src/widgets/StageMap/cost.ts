import { dt } from "./movement";
import { runeApplies } from "./timeline";

import type { Difficulty, LevelData, RuneData } from "./level";

// BattleCostManager 的 PrecisePeriodicTimer 以 Q32.32 秒计时。
// 每帧扣除一次逻辑步长，剩余时间严格小于 FP.EN5 时回复，余量带入下一轮。
const ONE = 2 ** 32;
const STEP = dt * ONE;
const EPSILON = Math.round(ONE / 100_000);

/** 从主波次开局帧直接求自然费用。预览中没有部署、撤退、技能或事件收支。 */
export function createCostClock(
  level: LevelData,
  difficulty: Difficulty,
  selectedRunes: readonly RuneData[],
) {
  let { initialCost, maxCost, costIncreaseTime } = level.options;
  if (![initialCost, maxCost, costIncreaseTime].every(Number.isFinite))
    return null;

  let seconds = Math.fround(costIncreaseTime);
  for (const rune of [...(level.runes ?? []), ...selectedRunes]) {
    if (!runeApplies(rune, difficulty)) continue;
    const number = (key: string) =>
      rune.blackboard?.find((p) => p.key === key)?.value;
    switch (rune.key) {
      case "cbuff_initial_cost":
      case "global_initial_cost_add":
        initialCost += Math.floor(number("cost") ?? number("value") ?? 0);
        break;
      case "cbuff_max_cost": {
        const nextMax = number("max_cost");
        if (nextMax != null && number("max_cost_ceil") != null)
          maxCost = Math.floor(nextMax);
        break;
      }
      case "cbuff_cost_recovery":
      case "global_cost_recovery_mul":
        // scale 乘的是回复间隔。例：自然回复速度降低 75% 时，间隔变为 4 倍。
        seconds = Math.fround(seconds * Math.fround(number("scale") ?? 1));
        break;
    }
  }

  maxCost = Math.max(0, maxCost);
  const initial = Math.max(0, initialCost);
  const period = Math.trunc(seconds * ONE);
  return (frame: number) => {
    const elapsed = Math.max(0, frame) * STEP;
    const gained =
      period > EPSILON ? Math.floor((elapsed + EPSILON - 1) / period) : 0;
    const value = Math.min(initial + gained, maxCost);
    const progress =
      value >= maxCost || period <= EPSILON
        ? 0
        : Math.max(0, (elapsed - gained * period) / period);
    return { value, maxCost, progress };
  };
}
