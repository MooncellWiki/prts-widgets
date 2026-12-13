export interface Medal {
  name: string;
  id: string;
  rarity: number;
  desc: string;
  method: string;
  decrypt?: string;
  isHidden: boolean;
  isTrim: boolean;
  trimId?: string;
  trimMethod?: string;
  reward?: Array<Array<string>>;
  preMedalList: Array<{ id: string; isTrim: boolean }>;
  deprecate: boolean;
}

export interface MiniMedal {
  name: string;
  picId?: string;
  method?: string;
  isTrim: boolean;
}

export interface MedalGroup {
  name: string;
  id: string;
  desc: string;
  color: string;
  bindEvent: Array<string>;
  deprecateType?: string;
  hasChangedInRetro?: boolean;
  medal: Array<string>;
  isTrim: boolean;
  background?: string;
  textStyle?: string;
  customText?: string;
}

export interface MedalSubCategory {
  name: string;
  desc: string;
  medalGroup: Array<string>;
  medal: Array<string>;
}

export interface MedalCategory {
  name: string;
  desc: string;
  extraDesc?: Array<string>;
  subCategory: Record<string, MedalSubCategory>;
}

export interface MedalMetaDataCore {
  medal: {
    [key: string]: Medal;
  };
  medalGroup: {
    [key: string]: MedalGroup;
  };
  category: Record<string, MedalCategory>;
}

export interface MedalMetaData extends MedalMetaDataCore {
  groupDeprecateType: {
    [key: string]: string;
  };
}

/** 兼容生产环境旧版 `光荣之路/data` 与新版 `devdata` 的原始分类结构 */
export interface RawMedalCategory {
  name: string;
  desc: string;
  extraDesc?: Array<string> | null;
  subCategory?: Record<string, MedalSubCategory> | Array<unknown> | null;
  medal?: Array<string>;
  medalGroup?: Array<string>;
}

export interface RawMedalMetaData {
  medal: {
    [key: string]: Medal;
  };
  medalGroup: {
    [key: string]: MedalGroup;
  };
  category: Record<string, RawMedalCategory>;
  groupDeprecateType: {
    [key: string]: string;
  };
}

export interface PreMedalItem {
  [id: string]: {
    [preId: string]: MiniMedal;
  };
}
