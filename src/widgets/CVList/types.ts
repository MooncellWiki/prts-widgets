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

/** 某位配音名下的一名干员：同一名干员的几套语音合成一项 */
export interface CvRole extends CvOperator {
  /** 名字下面的说明：本体之外还有时装或精英二语音时为「含…」，只配了那一套时直接写那一套 */
  note?: string;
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
  /** 该配音在此语言下配过的干员（按星级、编号排序） */
  list: CvRole[];
  /** 干员人数，即 list 的长度 */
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
  /** 首字母、干员数或语言名；空串表示不分组，整块直接排 */
  key: string;
  /** 跟在 key 后面的小字：「名」或「19 位」 */
  unit?: string;
  /** key 是语言名而不是一两个字符，左栏要宽一些 */
  text?: boolean;
  cvs: CvEntry[];
}

export interface CvIndexItem {
  label: string;
  /** 跳到第几组；-1 表示这个字母下没有人 */
  group: number;
}
