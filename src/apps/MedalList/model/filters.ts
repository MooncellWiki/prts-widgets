import type { Medal } from "@/domains/medal/model";

/**
 * 奖章筛选的定义（稀有度 / 特殊属性）。
 * 稀有度行内「或」（★与★★可并列），特殊属性行内「且」（有镀层且可获得），行间「且」，
 * 空选择 = 这一行不筛（同干员一览、模组一览）。
 */

export type MedalFilterId = "rarity" | "special";

export interface FilterOption {
  /** 选择状态里存的值；独立于显示文字 */
  value: string;
  label: string;
  /** 这枚奖章落不落在这个选项上 */
  matches: (medal: Medal) => boolean;
}

export interface MedalFilterDef {
  id: MedalFilterId;
  title: string;
  /**
   * 同一行选中多个选项时的关系：
   * - `any`：任一选项满足即可（「或」，如稀有度档位）
   * - `all`：每个选项都要满足（「且」，如特殊属性）
   */
  match: "any" | "all";
  options: FilterOption[];
}

/** 奖章稀有度 1 / 2 / 3 → ★ / ★★ / ★★★（星数就是奖章自己画的星数）。 */
const RARITY_STARS = ["★", "★★", "★★★"];

/** 固定定义：次序就是面板里的行序。 */
export const MEDAL_FILTERS: MedalFilterDef[] = [
  {
    id: "rarity",
    title: "等级",
    match: "any",
    options: RARITY_STARS.map((label, index) => ({
      value: String(index + 1),
      label,
      matches: (medal) => medal.rarity === index + 1,
    })),
  },
  {
    id: "special",
    title: "特殊属性",
    match: "all",
    options: [
      {
        value: "trim",
        label: "有镀层",
        matches: (medal) => medal.isTrim,
      },
      {
        value: "obtainable",
        label: "可获得",
        matches: (medal) => !medal.deprecate,
      },
    ],
  },
];

/** 各行的选择状态；空数组 = 这一行不筛。 */
export type MedalFilterSelection = Record<MedalFilterId, string[]>;

export const createMedalFilterSelection = (): MedalFilterSelection => ({
  rarity: [],
  special: [],
});

/** 行内按 `match`（稀有度「或」、特殊属性「且」），行间「且」；空选择放行。 */
export function matchesMedalFilters(
  medal: Medal,
  selection: MedalFilterSelection,
): boolean {
  return MEDAL_FILTERS.every(({ id, match, options }) => {
    const selected = selection[id];
    if (selected.length === 0) return true;
    const active = options.filter((option) => selected.includes(option.value));
    // 选择里混进了当前定义没有的值：当成没有任何选项命中（与原来「或」的行为一致）
    if (active.length === 0) return false;
    return match === "all"
      ? active.every((option) => option.matches(medal))
      : active.some((option) => option.matches(medal));
  });
}
