import type { RtNode } from "./richText";

/* ── 游戏数据（torappu 解包的 gamedata，只列用得到的字段）── */

export interface BuildingBuffData {
  buffId: string;
  buffName: string;
  skillIcon: string;
  sortId: number;
  /** 技能名条的底色（游戏 BuildingBuffDescView 的 _bkgTitle），每个设施一种 */
  buffColor: string;
  roomType: string;
  description: string;
  /** 进驻面板按效率排序用的数值（只有 buffSortData.hasEfficiencySort 的设施才有） */
  efficiency: number;
  /** 作用对象：F_GOLD / F_EVOLVE / PIONEER … */
  targets: string[];
}

export interface BuildingCharData {
  charId: string;
  /** 两个技能槽，每槽是按解锁条件依次替换的技能链 */
  buffChar: {
    buffData: {
      buffId: string;
      cond: { phase: string | number; level: number };
    }[];
  }[];
}

export interface BuildingData {
  rooms: Record<string, { id: string; name: string }>;
  chars: Record<string, BuildingCharData>;
  buffs: Record<string, BuildingBuffData>;
  buffSortData?: Record<
    string,
    {
      hasEfficiencySort?: boolean;
      efficiencyTargetDict?: Record<
        string,
        { targets: string[]; sortId: number }
      >;
    }
  >;
}

export interface CharacterData {
  name: string;
  rarity: string | number;
  profession: string;
}

export interface GamedataConst {
  termDescriptionDict: Record<
    string,
    { termName: string; description: string }
  >;
}

/** Template:BaseSkill/info：编辑写的技能备注（同 模块:BaseSkillInfo），按技能名；__1__ 这种占位换成插入的模板 */
export type NoteData =
  | string
  | {
      text: string;
      insert?: Record<
        string,
        {
          type: string;
          param: { title: string; args: Record<string, string> };
        }
      >;
    };

export interface RawSource {
  building: BuildingData;
  characters: Record<string, CharacterData>;
  consts: GamedataConst;
  notes?: Record<string, NoteData>;
}

/* ── 页面用的数据 ── */

export interface TargetOption {
  /** buffSortData 的键（gold / evolve / pioneer …），也是地址栏里的写法 */
  id: string;
  label: string;
  targets: readonly string[];
  room: string;
}

export interface Room {
  index: number;
  id: string;
  name: string;
  /** 设施线稿的地址 */
  glyph: string;
  /** 亮色主题的设施色：技能名条的底色 */
  color: string;
  /** 暗色主题的设施色：进驻面板的光环色 */
  halo: string;
  /** 作用对象（只有制造站 / 加工站 / 训练室有） */
  targets: TargetOption[];
  /** 这个设施的技能条数 */
  count: number;
}

export interface Char {
  /** 稀有度高的在前、同稀有度按 charId（≈ 实装先后）的次序 */
  index: number;
  id: string;
  name: string;
  /** 1–6 */
  stars: number;
  /** PIONEER … */
  profession: string;
  /** 两个技能槽各自的技能链；只有一槽的干员第二槽是空的 */
  slots: Holding[][];
}

/** 一位干员的一个技能槽里的一级：谁、哪一槽第几级、什么时候解锁 */
export interface Holding {
  char: Char;
  buff: Buff;
  slot: number;
  step: number;
  phase: number;
  level: number;
  /** condId：e0 / e0l30 / e2 */
  cond: string;
}

export interface Buff {
  /** 游戏顺序：设施次序 + sortId */
  index: number;
  id: string;
  name: string;
  room: Room;
  icon: string;
  color: string;
  eff: number;
  targets: readonly string[];
  desc: RtNode[];
  holders: Holding[];
  /** 技能链里的上一级（各持有者的槽里看，去重） */
  prev: Buff[];
  /** 技能链里的下一级，带解锁条件（各持有者的槽里看，按技能去重） */
  next: Holding[];
  note?: RtNode[];
  /** 搜索用：技能名 + 描述，已转小写 */
  haystack: string;
}

export interface Source {
  rooms: Room[];
  buffs: Buff[];
  chars: Char[];
  /** 术语 id → 「名字：解释」 */
  terms: Map<string, string>;
  /** 出现过的解锁条件，按阶段 / 等级排 */
  conds: { id: string; phase: number; level: number }[];
}
