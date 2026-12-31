import type { Char, CharInfo, DoctorInfo, EquipInfo } from "./types";

/**
 * 未导入前展示在工作台顶部的示例横幅数据（虚构账号，与 prts-design 设计稿一致）。
 */
export const SAMPLE_DOCTOR: DoctorInfo = {
  nickName: "博士#0001",
  level: 120,
  avatar: {
    type: "ICON",
    id: "avatar_def_01",
  },
  server: "1",
};

export const SAMPLE_CHARS: Char[] = [
  {
    charId: "char_1028_texas2",
    skinId: "char_1028_texas2#2",
    level: 90,
    evolvePhase: 2,
    potentialRank: 5,
    mainSkillLvl: 7,
    skills: [
      { id: "skchr_texas2_1", specializeLevel: 0 },
      { id: "skchr_texas2_2", specializeLevel: 0 },
      { id: "skchr_texas2_3", specializeLevel: 3 },
    ],
    favorPercent: 200,
    defaultSkillId: "skchr_texas2_3",
    gainTime: 1691971200,
    defaultEquipId: "uniequip_002_texas2",
  },
  {
    charId: "char_4133_logos",
    skinId: "char_4133_logos#2",
    level: 90,
    evolvePhase: 2,
    potentialRank: 0,
    mainSkillLvl: 7,
    skills: [
      { id: "skchr_logos_1", specializeLevel: 0 },
      { id: "skchr_logos_2", specializeLevel: 0 },
      { id: "skchr_logos_3", specializeLevel: 3 },
    ],
    favorPercent: 200,
    defaultSkillId: "skchr_logos_3",
    gainTime: 1635984000,
    defaultEquipId: "uniequip_002_logos",
  },
  {
    charId: "char_1035_wisdel",
    skinId: "char_1035_wisdel#2",
    level: 90,
    evolvePhase: 2,
    potentialRank: 1,
    mainSkillLvl: 7,
    skills: [
      { id: "skchr_wisdel_1", specializeLevel: 0 },
      { id: "skchr_wisdel_2", specializeLevel: 0 },
      { id: "skchr_wisdel_3", specializeLevel: 3 },
    ],
    favorPercent: 200,
    defaultSkillId: "skchr_wisdel_3",
    gainTime: 1747180800,
    defaultEquipId: "uniequip_002_wisdel",
  },
  {
    charId: "char_4064_mlynar",
    skinId: "char_4064_mlynar@epoque#28",
    level: 80,
    evolvePhase: 2,
    potentialRank: 2,
    mainSkillLvl: 7,
    skills: [
      { id: "skchr_mlynar_1", specializeLevel: 0 },
      { id: "skchr_mlynar_2", specializeLevel: 0 },
      { id: "skchr_mlynar_3", specializeLevel: 3 },
    ],
    favorPercent: 200,
    defaultSkillId: "skchr_mlynar_3",
    gainTime: 1630195200,
    defaultEquipId: "uniequip_002_mlynar",
  },
  {
    charId: "char_003_kalts",
    skinId: "char_003_kalts@boc#6",
    level: 70,
    evolvePhase: 2,
    potentialRank: 0,
    mainSkillLvl: 7,
    skills: [
      { id: "skchr_kalts_1", specializeLevel: 0 },
      { id: "skchr_kalts_2", specializeLevel: 0 },
      { id: "skchr_kalts_3", specializeLevel: 1 },
    ],
    favorPercent: 200,
    defaultSkillId: "skchr_kalts_3",
    gainTime: 1688601600,
    defaultEquipId: "",
  },
  {
    charId: "char_151_myrtle",
    skinId: "char_151_myrtle#2",
    level: 60,
    evolvePhase: 2,
    potentialRank: 5,
    mainSkillLvl: 7,
    skills: [
      { id: "skcom_assist_cost[2]", specializeLevel: 0 },
      { id: "skchr_myrtle_2", specializeLevel: 0 },
    ],
    favorPercent: 200,
    defaultSkillId: "skcom_assist_cost[2]",
    gainTime: 1612483200,
    defaultEquipId: "",
  },
];

export const SAMPLE_SELECTED = SAMPLE_CHARS.map((c) => c.charId);

export const SAMPLE_CHAR_DATA: Record<string, Char> = Object.fromEntries(
  SAMPLE_CHARS.map((c) => [c.charId, c]),
);

export const SAMPLE_CHAR_INFO_MAP: Record<string, CharInfo> = {
  char_1028_texas2: {
    id: "char_1028_texas2",
    name: "缄默德克萨斯",
    rarity: 5,
    profession: "SPECIAL",
  },
  char_4133_logos: {
    id: "char_4133_logos",
    name: "逻各斯",
    rarity: 5,
    profession: "CASTER",
  },
  char_1035_wisdel: {
    id: "char_1035_wisdel",
    name: "维什戴尔",
    rarity: 5,
    profession: "SNIPER",
  },
  char_4064_mlynar: {
    id: "char_4064_mlynar",
    name: "玛恩纳",
    rarity: 5,
    profession: "WARRIOR",
  },
  char_003_kalts: {
    id: "char_003_kalts",
    name: "凯尔希",
    rarity: 5,
    profession: "MEDIC",
  },
  char_151_myrtle: {
    id: "char_151_myrtle",
    name: "桃金娘",
    rarity: 3,
    profession: "PIONEER",
  },
};

export const SAMPLE_EQUIP_INFO_MAP: Record<string, EquipInfo> = {
  uniequip_002_texas2: { id: "uniequip_002_texas2", typeIcon: "exe-y" },
  uniequip_002_logos: { id: "uniequip_002_logos", typeIcon: "ccr-d" },
  uniequip_002_wisdel: { id: "uniequip_002_wisdel", typeIcon: "bom-x" },
  uniequip_002_mlynar: { id: "uniequip_002_mlynar", typeIcon: "lib-x" },
};
