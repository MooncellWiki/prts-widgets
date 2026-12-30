import { defineQueryOptions } from "@pinia/colada";

import { professionMap } from "@/domains/operator/professionNames";
import { TORAPPU_ENDPOINT } from "@/shared/endpoints";
import { sum } from "@/shared/math";

import type { Rarity } from "@mooncellwiki/prts-design-vue";

/** 用途，数组次序即页签次序 */
export const USES = [
  { key: "total", label: "总计" },
  { key: "elite", label: "精英化" },
  { key: "skill", label: "技能 1→7" },
  { key: "mastery", label: "技能专精" },
  { key: "module", label: "模组" },
] as const;

export type DemandUse = (typeof USES)[number]["key"];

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

// 技能 1→7 三种形态共用，只计入术师阿米娅。
const AMIYA = "char_002_amiya";
const AMIYA_FORMS = new Set(["char_1001_amiya2", "char_1037_amiya3"]);

/** 需要这件道具的干员，星级高的在前 */
export function toOperators(costs: Record<string, OperatorCost>) {
  return Object.entries(costs)
    .map(([charId, cost]) => {
      const name = cost.name?.trim();
      const elite = cost.elite;
      const skill = AMIYA_FORMS.has(charId) ? 0 : cost.skill;
      const mastery = sum(cost.mastery);
      const module = cost.uniequip;
      const total = elite + skill + mastery + module;
      return {
        charId,
        name: name || charId,
        href: name ? `/w/${encodeURIComponent(name)}` : undefined,
        profession: professionMap[cost.profession] as string | undefined,
        rarity: cost.rarity,
        /** 各用途的用量 */
        need: { total, elite, skill, mastery, module },
        masteries: cost.mastery,
        sharedSkill: charId === AMIYA && skill > 0,
      };
    })
    .filter((op) => op.need.total > 0)
    .sort((a, b) => b.rarity - a.rarity);
}

export type Operator = ReturnType<typeof toOperators>[number];

export interface Tier {
  /** 这一档每人的用量 */
  count: number;
  operators: Operator[];
}

/** 按每人用量分档，用得多的在前；档内保持传入的次序 */
export function groupTiers(operators: Operator[], use: DemandUse): Tier[] {
  const tiers = new Map<number, Operator[]>();
  for (const op of operators) {
    const count = op.need[use];
    if (!count) continue;
    const tier = tiers.get(count);
    if (tier) tier.push(op);
    else tiers.set(count, [op]);
  }
  return [...tiers]
    .sort(([a], [b]) => b - a)
    .map(([count, ops]) => ({ count, operators: ops }));
}

export interface DemandPart {
  label: string;
  amount?: string;
}

const SKILL_ORDER = ["一", "二", "三", "四"];

/** 这名干员的用量花在哪：只列用得到的；用量全花在一处时等于档位的数，不重复写 */
export function describeDemand(op: Operator, use: DemandUse): DemandPart[] {
  const { need, masteries } = op;
  const all = use === "total";
  const parts: DemandPart[] = [];
  const add = (label: string, count: number) =>
    parts.push({
      label,
      amount: count === need[use] ? undefined : `×${count}`,
    });

  if (all && need.elite) add("精英化", need.elite);
  if (all && need.skill) add("技能 1→7", need.skill);
  if ((all || use === "skill") && op.sharedSkill)
    parts.push({ label: "三种形态共用" });
  if ((all || use === "mastery") && need.mastery) {
    const single = masteries.indexOf(need.mastery);
    // 只花在一个技能上就说清是哪个；要写数字时一律按技能顺序，窄空格让三个两位数也放得下。
    if (single >= 0 && need.mastery === need[use])
      add(`${SKILL_ORDER[single]}技能专精`, need.mastery);
    else parts.push({ label: "专精", amount: masteries.join("\u2009/\u2009") });
  }
  if (all && need.module) add("模组", need.module);
  return parts;
}

export const demandQuery = defineQueryOptions((item: string) => ({
  key: ["item-demand", item],
  query: async () => {
    try {
      const resp = await fetch(
        `${TORAPPU_ENDPOINT}/api/v1/item/${encodeURIComponent(item)}/demand`,
      );
      if (!resp.ok) throw new Error(`item/${item}/demand ${resp.status}`);
      return toOperators(await resp.json());
    } catch (error) {
      console.warn(error);
      throw error;
    }
  },
}));
