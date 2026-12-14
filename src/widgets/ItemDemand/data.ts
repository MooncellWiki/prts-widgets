import { defineQueryOptions } from "@pinia/colada";

import { TORAPPU_ENDPOINT } from "@/utils/consts";
import { type professionMap, sum } from "@/utils/utils";

import type { Rarity } from "@mooncellwiki/prts-design-vue";

export interface OperatorCost {
  name: string;
  profession: keyof typeof professionMap;
  rarity: Rarity;
  elite: number;
  skill: number;
  /** 按技能顺序，每项是该技能专精 1–3 的用量之和 */
  mastery: number[];
  uniequip: number;
}

export function summarizeDemand(costs: Record<string, OperatorCost>) {
  let elite = 0;
  let skill = 0;
  let mastery = 0;
  let uniequip = 0;
  const operators = Object.entries(costs).map(([charId, cost]) => {
    const masteryTotal = sum(cost.mastery);
    elite += cost.elite;
    // 近卫阿米娅的技能 1→7 已计入阿米娅。单人明细仍展示共享的需求。
    const sharedSkill = charId === "char_1001_amiya2";
    if (!sharedSkill) skill += cost.skill;
    mastery += masteryTotal;
    uniequip += cost.uniequip;
    return {
      ...cost,
      charId,
      sharedSkill,
      total: cost.elite + cost.skill + masteryTotal + cost.uniequip,
    };
  });
  operators.sort((a, b) => b.rarity - a.rarity);
  return {
    operators,
    total: elite + skill + mastery + uniequip,
    breakdown: [
      { label: "精英化", count: elite },
      { label: "技能 1→7", count: skill },
      { label: "技能专精", count: mastery },
      { label: "模组", count: uniequip },
    ],
  };
}

export type Demand = ReturnType<typeof summarizeDemand>;
export type Operator = Demand["operators"][number];

export const demandQuery = defineQueryOptions((item: string) => ({
  key: ["item-demand", item],
  query: async () => {
    const resp = await fetch(
      `${TORAPPU_ENDPOINT}/api/v1/item/${encodeURIComponent(item)}/demand`,
    );
    if (!resp.ok) throw new Error(`item/${item}/demand ${resp.status}`);
    return summarizeDemand(await resp.json());
  },
}));
