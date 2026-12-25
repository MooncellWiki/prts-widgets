import { professionMap, sum } from "@/utils/utils";

import type { Rarity } from "@mooncellwiki/prts-design-vue";

/** torappu `/api/v1/item/<道具名>/demand` 的一条，键是干员的游戏内 ID */
export interface DemandCost {
  name: string;
  profession: keyof typeof professionMap;
  /** 星级 1–6 */
  rarity: Rarity;
  elite: number;
  /** 技能 1→7 */
  skill: number;
  /** 各技能专精一到三合计，按技能顺序；三星只有一个技能 */
  mastery: number[];
  uniequip: number;
}
export type Demand = Record<string, DemandCost>;

export type UseKey = "total" | "elite" | "skill" | "mastery" | "module";
/** 用途页签，按这个次序出；这件道具用不到的不出 */
export const USES: readonly { key: UseKey; label: string }[] = [
  { key: "total", label: "总计" },
  { key: "elite", label: "精英化" },
  { key: "skill", label: "技能 1→7" },
  { key: "mastery", label: "技能专精" },
  { key: "module", label: "模组" },
];

export const STAR_NAMES = ["", "一", "二", "三", "四", "五", "六"];
const SKILL_NAMES = ["一", "二", "三", "四"];

const AMIYA = "char_002_amiya";
/** 技能 1→7 三种形态共用，只记在术师阿米娅头上；另两种形态没有别的用量就不列 */
const AMIYA_FORMS = new Set(["char_1001_amiya2", "char_1037_amiya3"]);

export interface Operator {
  id: string;
  name: string;
  /** 职业中文名；接口给了没见过的职业时是空串 */
  profession: string;
  rarity: Rarity;
  mastery: number[];
  use: Record<UseKey, number>;
  /** 技能 1→7 的用量是三种形态共用的 */
  shared: boolean;
}

export function toOperators(demand: Demand): Operator[] {
  return Object.entries(demand)
    .map(([id, cost]) => {
      const elite = cost.elite;
      const skill = AMIYA_FORMS.has(id) ? 0 : cost.skill;
      const mastery = sum(cost.mastery);
      const module = cost.uniequip;
      return {
        id,
        name: cost.name || id,
        profession: professionMap[cost.profession] ?? "",
        rarity: cost.rarity,
        mastery: cost.mastery,
        use: {
          total: elite + skill + mastery + module,
          elite,
          skill,
          mastery,
          module,
        },
        shared: id === AMIYA && cost.skill > 0,
      };
    })
    .filter((op) => op.use.total > 0);
}

/** 当前星级（0 = 全部）和搜索下的干员；不看用途，页签上的合计要按它算 */
export function matchOperators(
  ops: Operator[],
  { rarity, q }: { rarity: number; q: string },
): Operator[] {
  const query = q.trim().toLowerCase();
  return ops.filter(
    (op) =>
      (!rarity || op.rarity === rarity) &&
      op.name.toLowerCase().includes(query),
  );
}

export interface Tier {
  /** 每人用量 */
  amount: number;
  ops: Operator[];
}
/** 按每人用量分档：用得多的在前，同一档里六星在前，同星级照接口的次序 */
export function toTiers(ops: Operator[], use: UseKey): Tier[] {
  const byAmount = new Map<number, Operator[]>();
  for (const op of ops) {
    const amount = op.use[use];
    if (!amount) continue;
    const tier = byAmount.get(amount);
    if (tier) tier.push(op);
    else byAmount.set(amount, [op]);
  }
  return [...byAmount]
    .sort(([a], [b]) => b - a)
    .map(([amount, list]) => ({
      amount,
      ops: list.sort((a, b) => b.rarity - a.rarity),
    }));
}

export interface UsePart {
  label: string;
  /** 写在后面的数；只有一种用途时就是这一档的用量，不重复写 */
  value?: string;
  shared?: boolean;
}
/**
 * 用在哪，只列用得到的。
 * 只用在一个技能的专精上时说清是哪个技能；要写几个数时一律按技能顺序写成 7 / 9 / 0（窄空格，三个两位数也放得下）
 */
export function useParts(op: Operator, use: UseKey): UsePart[] {
  const all = use === "total";
  const parts: (UsePart & { amount: number })[] = [];
  if (all && op.use.elite)
    parts.push({ label: "精英化", amount: op.use.elite });
  if (all && op.use.skill)
    parts.push({
      label: "技能 1→7",
      amount: op.use.skill,
      shared: op.shared,
    });
  if ((all || use === "mastery") && op.use.mastery) {
    const used = op.mastery.flatMap((n, i) => (n ? [i] : []));
    const only = used.length === 1 && op.use[use] === op.use.mastery;
    parts.push(
      only
        ? { label: `${SKILL_NAMES[used[0]]}技能专精`, amount: op.use.mastery }
        : {
            label: "专精",
            value: op.mastery.join("\u2009/\u2009"),
            amount: op.use.mastery,
          },
    );
  }
  if (all && op.use.module)
    parts.push({ label: "模组", amount: op.use.module });
  return parts.map(({ label, value, shared, amount }) => ({
    label,
    value: value ?? (parts.length > 1 ? `×${amount}` : undefined),
    shared,
  }));
}
