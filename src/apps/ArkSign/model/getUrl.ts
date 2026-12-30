import { media } from "@/shared/domain/charImage";
import { STATIC_ENDPOINT, TORAPPU_ENDPOINT } from "@/shared/domain/consts";

import { isProfessionKey, PROFESSION_LABELS } from "./option";

import type { Char, DoctorAvatar } from "./types";

function skinFile(skinId: string) {
  return skinId.includes("@")
    ? encodeURIComponent(skinId.replaceAll("@", "_"))
    : skinId.replaceAll("#", "_");
}

/** 干员头像：默认服装（非 @ 时装且以 #1 结尾）文件名不带 _1 后缀，半身像有 */
export function charAvatar(skinId: string) {
  const normalized = skinId.replace(/^([^@]+)#1$/, "$1");
  return `${TORAPPU_ENDPOINT}/assets/char_avatar/${skinFile(normalized)}.png`;
}

/**
 * 干员默认服装头像的 MediaWiki 回退地址：
 * 仅用于非时装（不含 @）且已知中文名的情况，避免时装缺图时静默替换成默认立绘。
 */
export function charAvatarFallback(skinId: string, name?: string) {
  if (!name || skinId.includes("@")) return undefined;
  const stage = skinId.endsWith("#2") ? "_2" : "";
  return media(`头像_${name}${stage}.png`);
}

export function docAvatar(id: string) {
  return `${TORAPPU_ENDPOINT}/assets/player_avatar/${id}.png`;
}

export function resolveDoctorAvatar(avatar?: DoctorAvatar) {
  if (avatar?.id) {
    return avatar.type === "ICON"
      ? docAvatar(avatar.id)
      : charAvatar(avatar.id);
  }
  return docAvatar("avatar_def_01");
}

export function portrait(skinId: string) {
  return `${TORAPPU_ENDPOINT}/assets/char_portrait/${skinFile(skinId)}.png`;
}

export function potential(rank: number) {
  return `${TORAPPU_ENDPOINT}/assets/potential_icon/potential_${rank}.png`;
}

export function elite(rank: number) {
  return `${TORAPPU_ENDPOINT}/assets/elite_icon/elite_${rank}_large.png`;
}

/** 横幅卡片左上角的职业图标 */
export function profession(pro: string) {
  return `${TORAPPU_ENDPOINT}/assets/profession_large_icon/icon_profession_${pro.toLowerCase()}_large.png`;
}

/** 筛选条的职业白线稿（CSS mask 着色，同干员一览） */
export function professionLine(pro: string) {
  return `${TORAPPU_ENDPOINT}/assets/profession_icon/icon_profession_${pro.toLowerCase()}.png`;
}

/** 紧凑干员格左上角的职业小角标（带深底，同干员一览 / 干员需求） */
export function professionBadge(pro: string) {
  if (!isProfessionKey(pro)) return undefined;
  return media(`图标_职业_${PROFESSION_LABELS[pro]}.png`);
}

export function starYellow(rarity: number) {
  return `${TORAPPU_ENDPOINT}/assets/rarity_icon/rarity_yellow_${rarity}.png`;
}

export function starWhite(rarity: number) {
  return `${TORAPPU_ENDPOINT}/assets/rarity_icon/rarity_${rarity}.png`;
}

/** 几位干员的一技能在森空岛返回干员专属 ID，实际资源走公共技能图标 */
const SHARED_SKILL_ICONS: Record<string, string> = {
  stward: "powerstrike[1]",
  vigna: "atk_up[2]",
  midn: "enchant[1]",
  catap: "blowrange_up[1]",
  savage: "powerstrike[2]",
  doberm: "powerstrike[2]",
  bryota: "powerstrike[2]",
  jesica: "powerstrike[2]",
  caper: "powerstrike[2]",
  luton: "powerstrike[2]",
  snhunt: "powerstrike[2]",
  lessng: "powerstrike[3]",
  huang: "powerstrike[3]",
  svrash: "powerstrike[3]",
};

export function skill(skillId: string) {
  if (!skillId) {
    return sklandAsset("skill_icon_none.png");
  }
  const match = /^skchr_(\w+)_1$/.exec(skillId);
  const resolved =
    match && SHARED_SKILL_ICONS[match[1]]
      ? `skcom_${SHARED_SKILL_ICONS[match[1]]}`
      : skillId;
  return `${TORAPPU_ENDPOINT}/assets/skill_icon/skill_icon_${resolved}.png`;
}

export function specialized(skills: Char["skills"], skillId: string) {
  const sp = skills.find((e) => e.id === skillId)?.specializeLevel ?? 0;
  return `${TORAPPU_ENDPOINT}/assets/specialized_icon/specialized_tiny_${sp}.png`;
}

// 森空岛给的 typeIcon 和游戏表一致，有 `WAH-Y`、`dec-X` 这样带大写的；
// torappu 的文件名取自资源路径，全是小写
export function equip(eq: string) {
  return `${TORAPPU_ENDPOINT}/assets/uniequip_direction/${eq.toLowerCase()}.png`;
}

export function sklandAsset(filename: string) {
  return `${STATIC_ENDPOINT}/charinfo/img/skland/${filename}`;
}

export const ServerAvatar: Record<string, string> = {
  1: "yj",
  2: "bili",
};

export function server(id: string) {
  return sklandAsset(`${ServerAvatar[id] || "yj"}.png`);
}
