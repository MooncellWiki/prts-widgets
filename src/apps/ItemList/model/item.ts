import type { FilterId } from "./filters";

/** 道具一览的一条。由 data.ts 从模板输出的 DOM 读出来 */
export interface Item {
  /** 在模板输出里的次序：列表的 key（道具名、itemId 都有重复的） */
  index: number;
  name: string;
  itemId: string;
  /** 0–5 = 游戏的 ItemRarity TIER_1…TIER_6 */
  rarity: number;
  sortId: number;
  /** category1–3 里填了的 */
  categories: string[];
  usage: string;
  usageHtml: string;
  description: string;
  descriptionHtml: string;
  /** 获取途径按「、，,」拆开的各段 */
  obtain: string[];
  obtainHtml: string;
  icon: string;
  /** 图标是白色线稿，要垫深色底 */
  dark: boolean;
  href: string;
  /** 搜索用：名称 + 用途 + 描述，已转小写 */
  haystack: string;
  /** 落在各行筛选的哪些选项里 */
  options: Record<FilterId, ReadonlySet<string>>;
}
