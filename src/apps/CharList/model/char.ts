import type { Rarity } from "@mooncellwiki/prts-design-vue";

/** 干员一览的一行。由 data.ts 从模板输出的 DOM 读出来 */
export interface Char {
  zh: string;
  profession: string;
  rarity: number;
  /** 星级 1–6（rarity 从 0 起） */
  stars: Rarity;
  logo: string;
  birthPlace: string;
  race: string[];
  en: string;
  ja: string;
  id: string;
  /** 游戏内 ID（char_002_amiya），取 torappu 资源用；模板没输出时为空 */
  charId: string;
  hp: number;
  atk: number;
  def: number;
  res: number;
  reDeploy: string;
  cost: number;
  block: number;
  interval: string;
  sex: string;
  position: string;
  tag: string[];
  obtainMethod: string[];
  potential: { type: string; value: number }[];
  trust: number[];
  phy: string;
  flex: string;
  tolerance: string;
  plan: string;
  skill: string;
  adapt: string;
  sortId: number;
  subProfession: string;
  /** 模板输出的特性 HTML 原文 */
  feature: string;
  /** 换成设计系统写法的特性 HTML（.ak-rt-kw / .ak-term），见 feature.ts */
  featureHtml: string;
  /** 搜索用的纯文本：不含术语提示的正文 */
  plainFeature: string;
  force: string[];
  ingameFaction: {
    main: string[];
    hidden: string[];
  };
}
