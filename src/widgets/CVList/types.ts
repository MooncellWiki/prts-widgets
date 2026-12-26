export interface VoiceLangInfoData {
  wordkey?: string;
  voiceLangType: string;
  cvName: string[];
  voicePath?: string;
}

export interface VoiceLangData {
  wordkeys?: string[];
  charId: string;
  dict: Record<string, VoiceLangInfoData>;
}

export interface VoiceLangTypeInfo {
  name: string;
  groupType?: string;
}

export interface VoiceLangGroupInfo {
  name: string;
  members: string[];
}

export interface CharWordTable {
  voiceLangDict: Record<string, VoiceLangData>;
  voiceLangTypeDict: Record<string, VoiceLangTypeInfo>;
  voiceLangGroupTypeDict: Record<string, VoiceLangGroupInfo>;
  displayGroupTypeList: string[];
}

export interface CharSkinEntry {
  skinId: string;
  charId: string;
  tmplId?: string | null;
  avatarId: string;
  voiceId?: string | null;
  displaySkin?: {
    skinName?: string | null;
  } | null;
}

export interface SkinTable {
  charSkins: Record<string, CharSkinEntry>;
  buildinPatchMap?: Record<string, Record<string, string>>;
}

export interface CharaCargoRow {
  charId?: string;
  pageName?: string;
  rarity?: string | number;
}

export interface CvOperator {
  voiceId: string;
  id: string;
  name: string;
  href: string;
  /** 1–6 星；未知时为 0 */
  rarity: number;
  avatar: string;
  avatarUrl: string;
  /** 单独有语音的时装名或「精英二」 */
  skin?: string;
}

export interface CvLang {
  key: string;
  name: string;
}

export interface CvEntry {
  lang: CvLang;
  /** 空串表示未注明配音 */
  name: string;
  /** 逐字拼音（带声调数字），拉丁字母开头的名字为 null */
  reading: string[] | null;
  /** 分组用的大写首字母；未注明时为空串 */
  letter: string;
  /** 该配音在此语言下配过的语音条目（按星级、编号、本体优先排序） */
  list: CvOperator[];
  /** 去重后的干员人数（同一名干员的多套语音算一名） */
  count: number;
  /** 归一化后的搜索关键词（配音名 + 去重干员名） */
  keys: string[];
  /** 规范锚点（#语言：配音名，空格转下划线）；未注明时为空串 */
  hash: string;
}

export interface CvTab {
  key: string;
  name: string;
  langs: CvLang[];
  multi: boolean;
  cvs: CvEntry[];
}

export interface CvListData {
  tabs: CvTab[];
  /** 每位配音参与过的所有语言，用于名字后的「另见」链接 */
  speaks: Map<string, CvLang[]>;
}

export type CvSortMode = "name" | "count";

export interface CvGroup {
  id: string;
  /** 空串表示不分组，整块直接排 */
  key: string;
  unit?: string;
  text?: boolean;
  unknown?: boolean;
  /** 组内具名配音人数（不含未注明） */
  count: number;
  cvs: CvEntry[];
}
