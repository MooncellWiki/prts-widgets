import { defineQueryOptions } from "@pinia/colada";
import { createSharedComposable, useMediaQuery } from "@vueuse/core";

import type {
  MedalCategory,
  MedalMetaData,
  MedalSubCategory,
  RawMedalCategory,
  RawMedalMetaData,
} from "./types";

export const HIDDEN_CATEGORY_NAME = "加密奖章";

/** 与 PRTS CSS 断点对齐；多个奖章卡片共用同一个 matchMedia 监听 */
export const useMedalMobile = createSharedComposable(() =>
  useMediaQuery("(max-width: 640px)"),
);

function normalizeExtraDesc(cate: RawMedalCategory): Array<string> | undefined {
  if (!Array.isArray(cate.extraDesc) || cate.extraDesc.length < 2)
    return undefined;
  if (cate.extraDesc.length >= 3) return cate.extraDesc;
  // 旧版 extraDesc 为 [标题, 正文HTML]，按分类名补图标（同旧版 NAlert 的 warning / info）
  const icon =
    cate.name === HIDDEN_CATEGORY_NAME ? "alert-circle" : "information";
  return [icon, cate.extraDesc[0], cate.extraDesc[1]];
}

function normalizeSubCategory(
  cate: RawMedalCategory,
): Record<string, MedalSubCategory> {
  const rawSub = cate.subCategory;
  if (rawSub && !Array.isArray(rawSub)) {
    const subCategory: Record<string, MedalSubCategory> = {};
    for (const [subId, subc] of Object.entries(rawSub)) {
      subCategory[subId] = {
        ...subc,
        medal: subc.medal ?? [],
        medalGroup: subc.medalGroup ?? [],
      };
    }
    return subCategory;
  }

  // 旧版分类直接把 medal / medalGroup 挂在分类下、subCategory 为 [] 或缺省：归一到 _only
  return {
    _only: {
      name: "",
      desc: "",
      medal: cate.medal ?? [],
      medalGroup: cate.medalGroup ?? [],
    },
  };
}

/**
 * 把原始 JSON 规整为新版结构：兼容生产环境旧版 `光荣之路/data`
 * （`subCategory: []`、分类级 `medal`/`medalGroup`、2 元素 `extraDesc`）
 * 与新版 `devdata`，组件与数据任意顺序部署或回滚都不会空白。
 */
export function normalizeMedalMetaData(raw: RawMedalMetaData): MedalMetaData {
  const category: Record<string, MedalCategory> = {};
  for (const [categoryId, cate] of Object.entries(raw.category ?? {})) {
    category[categoryId] = {
      name: cate.name,
      desc: cate.desc,
      extraDesc: normalizeExtraDesc(cate),
      subCategory: normalizeSubCategory(cate),
    };
  }
  return {
    medal: raw.medal ?? {},
    medalGroup: raw.medalGroup ?? {},
    category,
    groupDeprecateType: raw.groupDeprecateType ?? {},
  };
}

async function getMedalMetaData(): Promise<MedalMetaData> {
  const resp = await fetch(
    `/index.php?${new URLSearchParams({
      title: import.meta.env.PROD ? "光荣之路/data" : "光荣之路/devdata",
      action: "raw",
    })}`,
  );
  if (!resp.ok) throw new Error(`光荣之路/data ${resp.status}`);
  return normalizeMedalMetaData((await resp.json()) as RawMedalMetaData);
}

/** 没取到时当没有奖章 */
export const EMPTY_MEDAL_META: MedalMetaData = {
  medal: {},
  medalGroup: {},
  category: {},
  groupDeprecateType: {},
};

/** 光荣之路/data。一页上的几个奖章展示共用整页的 pinia（见 entries/widgets/MedalShowcase.ts），只取一次 */
export const medalMetaQuery = defineQueryOptions({
  key: ["medal-meta"],
  query: () =>
    getMedalMetaData().catch((error: unknown) => {
      console.error("[MedalList]", error);
      throw error;
    }),
});
