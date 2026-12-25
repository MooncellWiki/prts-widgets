import type { ProfessionKey, ShowInfo, SortKey } from "./types";
import type { SelectOption } from "@mooncellwiki/prts-design-vue";

export const DEFAULT_SIGN = "签名内容，建议不超过两行";

export const SKLAND_COMMAND =
  "localStorage.getItem('SK_OAUTH_CRED_KEY')+','+localStorage.getItem('SK_TOKEN_CACHE_KEY')";

export const PROFESSIONS: ReadonlyArray<{ id: ProfessionKey; label: string }> =
  [
    { id: "PIONEER", label: "先锋" },
    { id: "WARRIOR", label: "近卫" },
    { id: "TANK", label: "重装" },
    { id: "SNIPER", label: "狙击" },
    { id: "CASTER", label: "术师" },
    { id: "MEDIC", label: "医疗" },
    { id: "SUPPORT", label: "辅助" },
    { id: "SPECIAL", label: "特种" },
  ];

export const PROFESSION_LABELS: Record<ProfessionKey, string> = {
  PIONEER: "先锋",
  WARRIOR: "近卫",
  TANK: "重装",
  SNIPER: "狙击",
  CASTER: "术师",
  MEDIC: "医疗",
  SUPPORT: "辅助",
  SPECIAL: "特种",
};

export const RARITY_OPTIONS: SelectOption[] = [
  { label: "全部星级", value: "" },
  { label: "六星", value: "5" },
  { label: "五星", value: "4" },
  { label: "四星", value: "3" },
  { label: "一至三星", value: "0" },
];

export const SORT_OPTIONS: SelectOption[] = [
  { label: "按等级", value: "level" },
  { label: "按获取时间", value: "gainTime" },
  { label: "按潜能", value: "potentialRank" },
  { label: "按信赖", value: "favorPercent" },
];

export const SHOW_ITEMS: ReadonlyArray<{ key: keyof ShowInfo; label: string }> =
  [
    { key: "profession", label: "职业" },
    { key: "rarity", label: "星级" },
    { key: "elite", label: "精英化" },
    { key: "level", label: "等级" },
    { key: "potential", label: "潜能" },
    { key: "equip", label: "模组" },
    { key: "skill", label: "技能" },
  ];

export const STAR_LABELS = ["一", "二", "三", "四", "五", "六"] as const;
export const ELITE_LABELS = ["精零", "精一", "精二"] as const;

export const DEFAULT_SHOW_INFO = (): ShowInfo => ({
  profession: true,
  rarity: true,
  elite: true,
  level: true,
  potential: true,
  equip: true,
  skill: true,
});

export const DEFAULT_SORT_KEY: SortKey = "level";
