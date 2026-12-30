import type { MedalMetaData } from "@/domains/medal/model";

/**
 * 地址栏锚点的解析与落点解析。
 *
 * 支持的写法（`<文本>` 都按名称精确匹配，不含首尾空白）：
 * - `#1-<文本>`   分类：展开该分类
 * - `#2-<文本>`   子分类：展开它所在的分类，滚到该子分类
 * - `#m-<文本>`   奖章名：展开它所在的分类，滚到该奖章
 * - `#s-<文本>`   套组名（`name`，不是 `customText`）：展开它所在的分类，滚到该套组
 * - `#mid-<文本>` 奖章 id：同 `#m-`
 * - `#sid-<文本>` 套组 id：同 `#s-`
 *
 * 其余 `#...`（比如旧的 `#分类名` 页内锚点）一律不认，留给浏览器自己跳。
 */

/** 锚点指向哪种对象 */
export type MedalAnchorKind =
  | "category"
  | "subCategory"
  | "medalName"
  | "groupName"
  | "medalId"
  | "groupId";

export interface MedalAnchor {
  kind: MedalAnchorKind;
  /** 要去匹配的名称 / id */
  text: string;
}

/*
 * 落点属性：模板里的 `data-medal-category` / `data-medal-subcategory` /
 * `data-medal-id` / `data-medal-group-id` 就是这几个名字，改动要两边一起改。
 */
export const CATEGORY_ATTRIBUTE = "data-medal-category";
export const SUB_CATEGORY_ATTRIBUTE = "data-medal-subcategory";
export const MEDAL_ATTRIBUTE = "data-medal-id";
export const GROUP_ATTRIBUTE = "data-medal-group-id";

/** 一个落点：`[属性, 值]`，全部成立的元素才算命中；第一条用来缩小扫描范围 */
export type MedalAnchorSelector = Array<[attribute: string, value: string]>;

/** 定位前要展开的分类名（分类 AkPanel 的 name） */
export interface MedalAnchorTarget {
  category: string;
  /** 滚动落点 */
  selector: MedalAnchorSelector;
}

/** 前缀 → 种类。长的写在前面，免得以后加前缀时被短的吃掉 */
const PREFIXES: ReadonlyArray<readonly [string, MedalAnchorKind]> = [
  ["mid-", "medalId"],
  ["sid-", "groupId"],
  ["1-", "category"],
  ["2-", "subCategory"],
  ["m-", "medalName"],
  ["s-", "groupName"],
];

/**
 * 解析地址栏的 `#...`。不是上面几种写法（含不带前缀的旧页内锚点）返回 null。
 * 地址栏里的非 ASCII 是百分号转义过的（`#1-%E4%B8%BB%E7%BA%BF`），这里解码。
 */
export function parseMedalAnchor(hash: string): MedalAnchor | null {
  const raw = hash.startsWith("#") ? hash.slice(1) : hash;
  let decoded = raw;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    // `%` 转义坏了（有人手改过地址栏）：按原始文本再试，认不出就算了
  }
  const text = decoded.trim();
  for (const [prefix, kind] of PREFIXES) {
    if (!text.startsWith(prefix)) continue;
    const value = text.slice(prefix.length).trim();
    return value ? { kind, text: value } : null;
  }
  return null;
}

/** 拼回 `#m-奖章名` 这样一行，只用于日志 / 提示 */
export function formatMedalAnchor(anchor: MedalAnchor): string {
  const prefix = PREFIXES.find(([, kind]) => kind === anchor.kind)?.[0] ?? "";
  return `#${prefix}${anchor.text}`;
}

/** 解析锚点要定位到哪：先展开哪个分类、滚到哪个元素；找不到返回 null */
export function resolveMedalAnchor(
  data: MedalMetaData,
  anchor: MedalAnchor,
): MedalAnchorTarget | null {
  switch (anchor.kind) {
    case "category":
      return resolveCategory(data, anchor.text);
    case "subCategory":
      return resolveSubCategory(data, anchor.text);
    case "medalName": {
      const medalId = idByName(data.medal, anchor.text);
      return medalId ? resolveMedal(data, medalId) : null;
    }
    case "groupName": {
      const groupId = idByName(data.medalGroup, anchor.text);
      return groupId ? resolveGroup(data, groupId) : null;
    }
    case "medalId":
      return resolveMedal(data, anchor.text);
    case "groupId":
      return resolveGroup(data, anchor.text);
  }
}

const categories = (data: MedalMetaData) => Object.values(data.category);

/**
 * MediaWiki 生成 `[[页面#片段]]` 时会把空格转成下划线，按名称匹配时先精确匹配，
 * 找不到再把下划线与空格视作等价重试；id（`#mid-`/`#sid-`）不走这里。
 */
const normalizeAnchorName = (name: string) => name.replaceAll("_", " ");

function findByName<T extends { name: string }>(
  items: Iterable<T>,
  name: string,
): T | undefined {
  let fallback: T | undefined;
  const normalized = normalizeAnchorName(name);
  for (const item of items) {
    if (item.name === name) return item;
    if (!fallback && normalizeAnchorName(item.name) === normalized)
      fallback = item;
  }
  return fallback;
}

/** 分类的键是 id，名称在值里 */
function resolveCategory(
  data: MedalMetaData,
  name: string,
): MedalAnchorTarget | null {
  const found = findByName(categories(data), name);
  return found ? categoryTarget(found.name) : null;
}

/**
 * 子分类：同名取第一个。分类是 `_only` 时子内容是平铺在分类里的、没有子分类面板，
 * 落点退回分类本身。
 */
function resolveSubCategory(
  data: MedalMetaData,
  name: string,
): MedalAnchorTarget | null {
  let fallback: MedalAnchorTarget | null = null;
  const normalized = normalizeAnchorName(name);
  for (const cate of categories(data)) {
    const subs = Object.values(cate.subCategory);
    const exact = subs.find((subc) => subc.name === name);
    if (exact) return subCategoryTarget(cate, exact.name);
    if (!fallback) {
      const approx = subs.find(
        (subc) => normalizeAnchorName(subc.name) === normalized,
      );
      if (approx) fallback = subCategoryTarget(cate, approx.name);
    }
  }
  return fallback;
}

function subCategoryTarget(
  cate: MedalMetaData["category"][string],
  subCategoryName: string,
): MedalAnchorTarget {
  if (cate.subCategory._only) return categoryTarget(cate.name);
  return {
    category: cate.name,
    selector: [
      [SUB_CATEGORY_ATTRIBUTE, subCategoryName],
      [CATEGORY_ATTRIBUTE, cate.name],
    ],
  };
}

/** 奖章：直接挂在子分类下的有卡片；套组里的只在套组弹窗里，落点退回套组卡片 */
function resolveMedal(
  data: MedalMetaData,
  medalId: string,
): MedalAnchorTarget | null {
  for (const cate of categories(data))
    for (const subc of Object.values(cate.subCategory))
      if (subc.medal.includes(medalId))
        return { category: cate.name, selector: [[MEDAL_ATTRIBUTE, medalId]] };

  const groupId = Object.entries(data.medalGroup).find(([, group]) =>
    group.medal.includes(medalId),
  )?.[0];
  return groupId ? resolveGroup(data, groupId) : null;
}

/** 套组：同名 / 同 id 挂在多个子分类下时取第一个 */
function resolveGroup(
  data: MedalMetaData,
  groupId: string,
): MedalAnchorTarget | null {
  for (const cate of categories(data))
    for (const subc of Object.values(cate.subCategory))
      if (subc.medalGroup.includes(groupId))
        return { category: cate.name, selector: [[GROUP_ATTRIBUTE, groupId]] };
  return null;
}

function categoryTarget(name: string): MedalAnchorTarget {
  return { category: name, selector: [[CATEGORY_ATTRIBUTE, name]] };
}

/** 按名称找 id（精确匹配优先，其次按 MediaWiki 空格/下划线等价；重名取第一个） */
function idByName(
  items: Record<string, { name: string }>,
  name: string,
): string | null {
  let fallback: string | null = null;
  const normalized = normalizeAnchorName(name);
  for (const [id, item] of Object.entries(items)) {
    if (item.name === name) return id;
    if (fallback === null && normalizeAnchorName(item.name) === normalized)
      fallback = id;
  }
  return fallback;
}
