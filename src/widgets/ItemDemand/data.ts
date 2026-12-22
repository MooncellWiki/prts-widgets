import { defineQueryOptions } from "@pinia/colada";

import { TORAPPU_ENDPOINT } from "@/utils/consts";
import { type professionMap, sum } from "@/utils/utils";

import type { Rarity } from "@mooncellwiki/prts-design-vue";

export type DemandKind = "elite" | "skill" | "mastery" | "module";

export interface OperatorCost {
  name?: string | null;
  profession: keyof typeof professionMap;
  rarity: Rarity;
  elite: number;
  skill: number;
  /** 按技能顺序，每项是该技能专精 1–3 的用量之和 */
  mastery: number[];
  uniequip: number;
}

// 技能 1→7 只计入术师阿米娅，升变形态保留共享用量明细。
const sharedSkillIds = new Set(["char_1001_amiya2", "char_1037_amiya3"]);

export function summarizeDemand(costs: Record<string, OperatorCost>) {
  let elite = 0;
  let skill = 0;
  let mastery = 0;
  let uniequip = 0;
  const operators = Object.entries(costs).map(([charId, cost]) => {
    const name = cost.name?.trim();
    const masteryTotal = sum(cost.mastery);
    const sharedSkill = sharedSkillIds.has(charId);
    const skillCost = sharedSkill ? 0 : cost.skill;
    elite += cost.elite;
    skill += skillCost;
    mastery += masteryTotal;
    uniequip += cost.uniequip;
    return {
      ...cost,
      charId,
      name: name || charId,
      href: name ? `/w/${encodeURIComponent(name)}` : undefined,
      sharedSkill,
      total: cost.elite + skillCost + masteryTotal + cost.uniequip,
    };
  });
  operators.sort((a, b) => b.rarity - a.rarity);
  return {
    operators,
    total: elite + skill + mastery + uniequip,
    breakdown: [
      { kind: "elite" as const, count: elite },
      { kind: "skill" as const, count: skill },
      { kind: "mastery" as const, count: mastery },
      { kind: "module" as const, count: uniequip },
    ],
  };
}

export type Demand = ReturnType<typeof summarizeDemand>;
export type Operator = Demand["operators"][number];

export const demandQuery = defineQueryOptions((item: string) => ({
  key: ["item-demand", item],
  query: async () => {
    try {
      const resp = await fetch(
        `${TORAPPU_ENDPOINT}/api/v1/item/${encodeURIComponent(item)}/demand`,
      );
      if (!resp.ok) throw new Error(`item/${item}/demand ${resp.status}`);
      return summarizeDemand(await resp.json());
    } catch (error) {
      console.warn(error);
      throw error;
    }
  },
}));
