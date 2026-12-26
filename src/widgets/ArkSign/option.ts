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

export function isProfessionKey(value: string): value is ProfessionKey {
  return Object.prototype.hasOwnProperty.call(PROFESSION_LABELS, value);
}

const UTC8_OFFSET_SECONDS = 8 * 60 * 60;
const MAX_GAIN_DATE_MS = Date.UTC(10000, 0, 1);

/** 校验秒级获取时间戳是否有效，避免 0/负数/毫秒或越界值误显示或触发 toISOString 抛错 */
export function isValidGainTime(seconds: unknown): seconds is number {
  if (
    typeof seconds !== "number" ||
    !Number.isSafeInteger(seconds) ||
    seconds <= 0
  ) {
    return false;
  }
  return (seconds + UTC8_OFFSET_SECONDS) * 1000 < MAX_GAIN_DATE_MS;
}

/** 按国服固定 UTC+8 格式化干员获取日期（YYYY-MM-DD），不依赖运行环境本地时区 */
export function formatGainDate(seconds: number): string {
  if (!isValidGainTime(seconds)) return "—";
  return new Date((seconds + UTC8_OFFSET_SECONDS) * 1000)
    .toISOString()
    .slice(0, 10);
}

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
