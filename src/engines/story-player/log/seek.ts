import { TRUE_CONDITION } from "./condition";

import type { DecisionId, OptionIndex, StoryFlowResult } from "./types";

/**
 * 行号跳转规划：给定 analyzeStoryFlow 的产物与目标行号，求一份「到达该行
 * 需要的选择方案」——decisionId → optionIndex。
 *
 * 阅读器可以保留播放失败后的文本。只在 seekAudience 中求可行选择，
 * 再与点击行的阅读条件相交。ConditionStore.satisfyingAssignment 的贪心取法
 * 满足「不影响到达的选择一律选第一个」；不在方案里的 decision 由调用方
 * 在播放时默认选第 0 项。
 *
 * 这是 Web 调试侧的纯静态计算，不属于原生 AVG 行为。
 */

export interface SeekPlan {
  /** 到达目标行必须按方案选择的 decision；表外 decision 默认选第 0 项 */
  choices: Map<DecisionId, OptionIndex>;
  /** 遇到回跳或状态、条件超限时，调用方应提示方案可能不准 */
  degraded: boolean;
}

export type SeekPlanResult =
  { ok: true; plan: SeekPlan } | { ok: false; reason: "not_found" };

export function planChoicesForLine(
  flow: StoryFlowResult,
  targetLineIndex: number,
  rowAudience: number = TRUE_CONDITION,
): SeekPlanResult {
  // 目标行必须是某个文本 emission 的 lineIndex。multiline 合成条目只落在
  // 段末行号上，中间片段行号查不到——调用方应引导用户改填段末行号。
  const audiences: number[] = [];
  for (const emission of flow.emissions)
    if (
      emission.kind === "text" &&
      emission.lineIndex === targetLineIndex &&
      emission.seekAudience !== null
    )
      audiences.push(emission.seekAudience);

  if (audiences.length === 0) return { ok: false, reason: "not_found" };

  const domains = new Map<DecisionId, readonly OptionIndex[]>();
  for (const [decisionId, definition] of flow.decisions)
    domains.set(
      decisionId,
      definition.options.map((option) => option.optionIndex),
    );

  // 不同分支的 multiline 可能在同一行收尾。全文带上所点条目的条件，
  // 只按行号跳转的调试入口则可取任一可达路径。
  for (const audience of audiences) {
    const assignment = flow.conditions.satisfyingAssignment(
      flow.conditions.and(audience, rowAudience),
      domains,
    );
    if (assignment) {
      // optionIndex=0 的表项与「默认选第 0 项」等价，裁掉保持方案最小
      for (const [decisionId, optionIndex] of assignment)
        if (optionIndex === 0) assignment.delete(decisionId);
      return {
        ok: true,
        plan: { choices: assignment, degraded: flow.stats.degraded },
      };
    }
  }

  return { ok: false, reason: "not_found" };
}
