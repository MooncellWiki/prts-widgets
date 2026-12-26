export type ProfessionKey =
  | "PIONEER"
  | "WARRIOR"
  | "TANK"
  | "SNIPER"
  | "CASTER"
  | "MEDIC"
  | "SUPPORT"
  | "SPECIAL";

export type SortKey = "level" | "gainTime" | "potentialRank" | "favorPercent";

export interface ShowInfo {
  profession: boolean;
  rarity: boolean;
  elite: boolean;
  level: boolean;
  potential: boolean;
  equip: boolean;
  skill: boolean;
}

export interface DoctorAvatar {
  type: string;
  id: string;
}

export interface DoctorInfo {
  nickName: string;
  level: number;
  avatar: DoctorAvatar;
  server: string;
}

export interface BindingListItem {
  uid: string;
  isOfficial: boolean;
  isDelete: boolean;
  nickName: string;
  channelName: string;
  channelMasterId: string;
}

export interface CharInfo {
  id: string;
  name: string;
  nationId?: string;
  groupId?: string;
  displayNumber?: string;
  /** 0–5（显示星数为 rarity + 1） */
  rarity: number;
  profession: ProfessionKey | (string & {});
  subProfessionId?: string;
}

export interface CharSkill {
  /** In-game Skill (技能) ID. */
  id: string;
  /** Operator's current skill specialize level (专精等级, 0–3). */
  specializeLevel: number;
}

export interface Char {
  /** In-game Operator (干员) ID. */
  charId: string;
  /** In-game Skin (干员服装) ID. */
  skinId: string;
  /** Operator's level (干员等级). */
  level: number;
  /** Operator's current evolution phase (精英化等级, 0–2). */
  evolvePhase: 0 | 1 | 2;
  /** Operator's potential rank (潜能等级, 0–5; 显示为 potentialRank + 1). */
  potentialRank: 0 | 1 | 2 | 3 | 4 | 5;
  /** Operator's current skill level (技能等级, 1–7). */
  mainSkillLvl: number;
  /** All available skills of the operator. */
  skills: CharSkill[];
  /** All available equipments of the operator. */
  equip?: {
    id: string;
    level: number;
  }[];
  /** Operator's favor (信赖值) percentage (0–200). */
  favorPercent: number;
  /** Operator's default skill ID. */
  defaultSkillId: string;
  /** Timestamp (in seconds) when the user acquired the operator. */
  gainTime: number;
  /** Operator's default equipment ID. */
  defaultEquipId: string;
}

export interface EquipInfo {
  id: string;
  name?: string;
  desc?: string;
  typeIcon: string;
  typeName1?: string;
  shiningColor?: "grey" | "red" | "yellow" | "blue" | "green";
  typeName2?: "X" | "Y";
}

export interface PlayerInfo {
  status: {
    uid: string;
    name: string;
    level: number;
    avatar: DoctorAvatar;
    registerTs?: number;
    mainStageProgress?: string;
    secretary?: {
      charId: string;
      skinId: string;
    };
    resume?: string;
    subscriptionEnd?: number;
    ap?: {
      current: number;
      max: number;
      lastApAddTime: number;
      completeRecoveryTime: number;
    };
    storeTs?: number;
    lastOnlineTs?: number;
    charCnt?: number;
    furnitureCnt?: number;
    skinCnt?: number;
  };
  equipmentInfoMap: Record<string, EquipInfo>;
  chars: Char[];
  charInfoMap: Record<string, CharInfo>;
}

export interface PlayerInfoResp {
  code: number;
  message?: string;
  data?: PlayerInfo;
}

export interface PlayerBindingResp {
  code: number;
  message?: string;
  data?: {
    list: Array<{
      appCode: string;
      appName: string;
      bindingList: BindingListItem[];
    }>;
  };
}
