import { defineQueryOptions } from "@pinia/colada";

import { TORAPPU_ENDPOINT } from "@/utils/consts";

import type {
  CharaCargoRow,
  CharSkinEntry,
  CharWordTable,
  CvEntry,
  CvGroup,
  CvLang,
  CvListData,
  CvOperator,
  CvSortMode,
  CvTab,
  SkinTable,
} from "./types";

export const UNKNOWN_CV_LABEL = "未注明";

/** 不足 40 位时不分组：一两屏就看完了，拆成十几组反而更长 */
export const GROUP_FROM = 40;

/** 首字母一组至少凑够 10 位，人少的几个相邻字母并成「A–C」 */
export const LETTER_MIN = 10;

const CARGO_LIMIT = 500;
const MAX_CARGO_PAGES = 20;

/** 其余页签沿用游戏给的语言名 */
const TAB_NAMES: Record<string, string> = {
  CN_MANDARIN: "普通话",
  CUSTOM: "其他语言",
};

/** 姓氏读音只用在中文、韩文名上（曾 → zēng）：日文名套中国姓氏会读错（折笠 → shé） */
const JAPANESE_LANGS = new Set(["JP", "LINKAGE"]);

const LATIN_CHAR_RE = /\p{Script=Latin}/u;
const COMBINING_MARKS_RE = /\p{Mn}+/gu;

const zhCollator = new Intl.Collator("zh-CN");

/**
 * 动态分包（pinyin-pro）加载失败。浏览器模块表会缓存同一模块 URL 的失败结果，
 * 仅重跑 query 无法重新请求该分包，界面层据此提示刷新页面恢复。
 */
export class ModuleLoadError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "ModuleLoadError";
  }
}

export type PinyinFn = (
  text: string,
  options: {
    type: "array";
    toneType: "num";
    surname: "off" | "head";
  },
) => string[];

function foldChars(text: string): string[] {
  return Array.from(text.normalize("NFC"), (c) => {
    const lower = c.toLowerCase();
    if (!LATIN_CHAR_RE.test(lower)) return lower;
    const stripped = lower.normalize("NFD").replace(COMBINING_MARKS_RE, "");
    return Array.from(stripped)[0] ?? lower;
  });
}

/** 搜索与归组用：去大小写、仅对拉丁字母去变音符（Bañas → banas），逐字一对一 */
export function foldText(text: string): string {
  return foldChars(text).join("");
}

/** 统一规范搜索词：NFC、折叠连续空白（含不间断空格）、去大小写与拉丁变音符 */
export function normalizeSearchQuery(query: string): string {
  return foldText(query.normalize("NFC").replace(/\s+/g, " ").trim());
}

export function splitHighlight(
  text: string,
  query: string,
): { before: string; hit: string; after: string } {
  const normalizedQuery = normalizeSearchQuery(query);
  if (!normalizedQuery) return { before: text, hit: "", after: "" };

  const normalizedText = text.normalize("NFC");
  const chars = Array.from(normalizedText);
  const foldedArr = foldChars(normalizedText);
  const queryArr = Array.from(normalizedQuery);
  if (queryArr.length === 0 || queryArr.length > foldedArr.length) {
    return { before: text, hit: "", after: "" };
  }

  let at = -1;
  if (
    foldedArr.every((c) => c.length === 1) &&
    queryArr.every((c) => c.length === 1)
  ) {
    at = foldedArr.join("").indexOf(normalizedQuery);
  } else {
    for (let i = 0; i <= foldedArr.length - queryArr.length; i++) {
      let matched = true;
      for (let j = 0; j < queryArr.length; j++) {
        if (foldedArr[i + j] !== queryArr[j]) {
          matched = false;
          break;
        }
      }
      if (matched) {
        at = i;
        break;
      }
    }
  }

  if (at < 0) return { before: text, hit: "", after: "" };
  return {
    before: chars.slice(0, at).join(""),
    hit: chars.slice(at, at + queryArr.length).join(""),
    after: chars.slice(at + queryArr.length).join(""),
  };
}

export function shortLangName(lang: CvLang): string {
  return lang.name.replace(/^中文-/, "");
}

/** 空格写成下划线，同 MediaWiki 的章节链接 */
export function hashOfCv(langName: string, cvName: string): string {
  return cvName ? `#${langName}：${cvName.replace(/ /g, "_")}` : "";
}

function charNo(charId: string): number {
  const num = Number(charId.split("_")[1]);
  return Number.isNaN(num) ? Number.POSITIVE_INFINITY : num;
}

function parseRarity(value: unknown): number {
  if (typeof value === "number") {
    return Number.isInteger(value) && value >= 0 && value <= 5 ? value + 1 : 0;
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!/^[0-5]$/.test(trimmed)) return 0;
    return Number(trimmed) + 1;
  }
  return 0;
}

/** 字典序：一个字一个字比，先比读音，同音再比字，同姓的因此总挨在一起 */
function byReading(a: CvEntry, b: CvEntry): number {
  if (!a.reading || !b.reading) {
    return (
      Number(Boolean(a.reading)) - Number(Boolean(b.reading)) ||
      zhCollator.compare(a.name, b.name)
    );
  }
  const len = Math.min(a.reading.length, b.reading.length);
  for (let i = 0; i < len; i++) {
    if (a.reading[i] !== b.reading[i]) {
      return a.reading[i] < b.reading[i] ? -1 : 1;
    }
    const diff = zhCollator.compare(a.name[i] ?? "", b.name[i] ?? "");
    if (diff) return diff;
  }
  return a.reading.length - b.reading.length;
}

/** 首字母 → 拉丁字母开头的在前 → 拼音；没注明配音的排最后 */
export function byName(a: CvEntry, b: CvEntry): number {
  return (
    Number(!a.name) - Number(!b.name) ||
    a.letter.localeCompare(b.letter, "en") ||
    byReading(a, b)
  );
}

/** 干员数多的在前；未注明排最后 */
export function byCount(a: CvEntry, b: CvEntry): number {
  return Number(!a.name) - Number(!b.name) || b.count - a.count || byName(a, b);
}

function readingOf(
  langKey: string,
  name: string,
  pinyinFn: PinyinFn,
): string[] | null {
  if (!name || /^[a-z]/.test(foldText(name))) return null;
  return pinyinFn(name, {
    type: "array",
    toneType: "num",
    surname: JAPANESE_LANGS.has(langKey) ? "off" : "head",
  });
}

function toCvEntry(
  lang: CvLang,
  name: string,
  voiceIds: string[],
  ops: Map<string, CvOperator>,
  pinyinFn: PinyinFn,
): CvEntry {
  const list = voiceIds
    .map((v) => ops.get(v))
    .filter((op): op is CvOperator => Boolean(op))
    .sort(
      (a, b) =>
        b.rarity - a.rarity ||
        charNo(a.id) - charNo(b.id) ||
        Number(Boolean(a.skin)) - Number(Boolean(b.skin)) ||
        a.voiceId.localeCompare(b.voiceId),
    );
  const reading = name ? readingOf(lang.key, name, pinyinFn) : null;
  const firstToken = reading?.[0] || foldText(name);
  const letter = name ? (Array.from(firstToken)[0] ?? "").toUpperCase() : "";

  return {
    lang,
    name,
    reading,
    letter,
    list,
    count: new Set(list.map((op) => op.id)).size,
    keys: [name, ...new Set(list.map((op) => op.name))].map(foldText),
    hash: hashOfCv(lang.name, name),
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function resolveLangName(words: CharWordTable, langKey: string): string {
  const info = words.voiceLangTypeDict?.[langKey];
  if (isRecord(info) && typeof info.name === "string" && info.name.trim()) {
    return info.name.normalize("NFC").trim();
  }
  return langKey;
}

export function buildCVListData(
  words: CharWordTable,
  skins: SkinTable,
  rows: CharaCargoRow[],
  pinyinFn: PinyinFn,
): CvListData {
  const pages = new Map<
    string,
    { charId: string; pageName: string; rarity: number }
  >();
  for (const row of rows) {
    if (
      !isRecord(row) ||
      typeof row.charId !== "string" ||
      typeof row.pageName !== "string"
    ) {
      continue;
    }
    const charId = row.charId.trim();
    const pageName = row.pageName.normalize("NFC").replace(/\s+/g, " ").trim();
    if (!charId || !pageName) continue;
    pages.set(charId, {
      charId,
      pageName,
      rarity: parseRarity(row.rarity),
    });
  }

  // 一份语音对应多套时装时取第一套（如泥岩精英二取精英二头像，而不是后出的时装「黑曜石」）
  const skinByVoiceId = new Map<string, CharSkinEntry>();
  for (const skin of Object.values(skins.charSkins)) {
    if (
      isRecord(skin) &&
      typeof skin.voiceId === "string" &&
      skin.voiceId &&
      typeof skin.charId === "string" &&
      skin.charId &&
      typeof skin.avatarId === "string" &&
      skin.avatarId &&
      !skinByVoiceId.has(skin.voiceId)
    ) {
      skinByVoiceId.set(skin.voiceId, skin);
    }
  }

  const patchSkinByCharId = new Map<string, string>();
  if (isRecord(skins.buildinPatchMap)) {
    for (const patchMap of Object.values(skins.buildinPatchMap)) {
      if (!isRecord(patchMap)) continue;
      for (const [charId, skinId] of Object.entries(patchMap)) {
        if (typeof skinId === "string" && !patchSkinByCharId.has(charId)) {
          patchSkinByCharId.set(charId, skinId);
        }
      }
    }
  }

  const ops = new Map<string, CvOperator>();
  const cvsByLang = new Map<string, Map<string, Set<string>>>();

  function resolveOperator(voiceId: string): CvOperator | undefined {
    // 干员本来的语音 voiceId 就是 charId；只有时装、精英二另有的语音才去 skin_table 找
    const own = pages.has(voiceId);
    const special = own ? undefined : skinByVoiceId.get(voiceId);
    const tmplId =
      special && typeof special.tmplId === "string" && special.tmplId
        ? special.tmplId
        : undefined;
    const id = special ? tmplId || special.charId : voiceId;
    const page = pages.get(id);
    if (!page) return undefined;

    const patchSkinId = patchSkinByCharId.get(id);
    const patchSkin = patchSkinId ? skins.charSkins[patchSkinId] : undefined;
    const patchAvatar =
      isRecord(patchSkin) &&
      typeof patchSkin.avatarId === "string" &&
      patchSkin.avatarId
        ? patchSkin.avatarId
        : undefined;
    const avatar = special ? special.avatarId : patchAvatar || id;
    const rawSkinName = isRecord(special?.displaySkin)
      ? special.displaySkin.skinName
      : undefined;
    const skinName =
      typeof rawSkinName === "string" ? rawSkinName.trim() : undefined;

    return {
      voiceId,
      id,
      name: page.pageName,
      href: `/w/${encodeURIComponent(page.pageName)}`,
      rarity: page.rarity,
      avatar,
      avatarUrl: `${TORAPPU_ENDPOINT}/assets/char_avatar/${encodeURIComponent(avatar)}.png`,
      ...(special && {
        skin: skinName ? `时装「${skinName}」` : "精英二",
      }),
    };
  }

  for (const [voiceId, voiceLang] of Object.entries(words.voiceLangDict)) {
    if (!isRecord(voiceLang) || !isRecord(voiceLang.dict)) continue;
    const op = resolveOperator(voiceId);
    if (!op) continue;
    ops.set(voiceId, op);

    for (const entry of Object.values(voiceLang.dict)) {
      if (
        !isRecord(entry) ||
        typeof entry.voiceLangType !== "string" ||
        !entry.voiceLangType.trim() ||
        !Array.isArray(entry.cvName)
      ) {
        continue;
      }
      const normalizedNames = entry.cvName
        .filter((n): n is string => typeof n === "string")
        .flatMap((n) =>
          n.normalize("NFC").replace(/\s+/g, " ").trim().split(" & "),
        )
        .map((n) => n.trim())
        .map((n) => (n === "-" ? "" : n));
      if (normalizedNames.length === 0) continue;

      const langKey = entry.voiceLangType.trim();
      let langMap = cvsByLang.get(langKey);
      if (!langMap) {
        langMap = new Map();
        cvsByLang.set(langKey, langMap);
      }
      for (const name of new Set(normalizedNames)) {
        let voices = langMap.get(name);
        if (!voices) {
          voices = new Set();
          langMap.set(name, voices);
        }
        voices.add(voiceId);
      }
    }
  }

  // 分组照游戏：普通话 / 日文 / 英文 / 韩文各一组，方言和其余外语合成「个性化」，联动殿后
  const groupKeys = [
    ...new Set([
      ...(words.displayGroupTypeList ?? []).filter(
        (k): k is string => typeof k === "string",
      ),
      "LINKAGE",
      ...Object.keys(words.voiceLangGroupTypeDict ?? {}),
    ]),
  ];
  const assignedLangs = new Set<string>();
  const rawGroups: { key: string; langs: CvLang[] }[] = [];

  for (const key of groupKeys) {
    const groupInfo = words.voiceLangGroupTypeDict?.[key];
    if (!isRecord(groupInfo) || !Array.isArray(groupInfo.members)) continue;
    const langs: CvLang[] = [];
    for (const langKey of groupInfo.members) {
      if (
        typeof langKey !== "string" ||
        !cvsByLang.has(langKey) ||
        assignedLangs.has(langKey)
      ) {
        continue;
      }
      assignedLangs.add(langKey);
      langs.push({
        key: langKey,
        name: resolveLangName(words, langKey),
      });
    }
    rawGroups.push({ key, langs });
  }

  // 兜底：若游戏数据新增了尚未归入已知分组的语言，按其 groupType 或并入 CUSTOM 保留
  for (const langKey of cvsByLang.keys()) {
    if (assignedLangs.has(langKey)) continue;
    assignedLangs.add(langKey);
    const lang: CvLang = {
      key: langKey,
      name: resolveLangName(words, langKey),
    };
    const langInfo = words.voiceLangTypeDict?.[langKey];
    const groupType =
      isRecord(langInfo) && typeof langInfo.groupType === "string"
        ? langInfo.groupType
        : undefined;
    const targetGroup =
      rawGroups.find((g) => g.key === groupType) ??
      rawGroups.find((g) => g.key === "CUSTOM");
    if (targetGroup) {
      targetGroup.langs.push(lang);
    } else {
      rawGroups.push({ key: groupType || langKey, langs: [lang] });
    }
  }

  const tabs: CvTab[] = rawGroups
    .filter((g) => g.langs.length > 0)
    .map((g) => {
      const groupMeta = words.voiceLangGroupTypeDict?.[g.key];
      const groupName =
        isRecord(groupMeta) &&
        typeof groupMeta.name === "string" &&
        groupMeta.name.trim()
          ? groupMeta.name.normalize("NFC").trim()
          : "";
      const name =
        TAB_NAMES[g.key] ??
        (g.langs.length === 1 ? g.langs[0].name : groupName || g.langs[0].name);
      const cvs = g.langs.flatMap((lang) => {
        const langMap = cvsByLang.get(lang.key);
        if (!langMap) return [];
        return Array.from(langMap.entries(), ([cvName, voiceIds]) =>
          toCvEntry(lang, cvName, Array.from(voiceIds), ops, pinyinFn),
        ).filter((cv) => cv.list.length > 0);
      });
      return {
        key: g.key,
        name,
        langs: g.langs,
        multi: g.key === "CUSTOM" || g.langs.length > 1,
        cvs,
      };
    })
    .filter((tab) => tab.cvs.length > 0);

  const speaks = new Map<string, CvLang[]>();
  for (const tab of tabs) {
    for (const cv of tab.cvs) {
      if (!cv.name) continue;
      const list = speaks.get(cv.name);
      if (list) list.push(cv.lang);
      else speaks.set(cv.name, [cv.lang]);
    }
  }

  return { tabs, speaks };
}

export function filterTabCvs(tab: CvTab, query: string): CvEntry[] {
  const q = normalizeSearchQuery(query);
  return q
    ? tab.cvs.filter((cv) => cv.keys.some((k) => k.includes(q)))
    : tab.cvs;
}

export function countNamedCvs(cvs: CvEntry[]): number {
  let n = 0;
  for (const cv of cvs) {
    if (cv.name) n++;
  }
  return n;
}

export function groupCvs(
  tab: CvTab,
  cvs: CvEntry[],
  sort: CvSortMode,
): CvGroup[] {
  const sorted = [...cvs].sort(sort === "name" ? byName : byCount);

  if (tab.multi) {
    return tab.langs
      .map((lang) => {
        const list = sorted.filter((cv) => cv.lang.key === lang.key);
        return {
          id: `lang:${lang.key}`,
          key: shortLangName(lang),
          text: true,
          count: countNamedCvs(list),
          cvs: list,
        };
      })
      .filter((g) => g.cvs.length > 0);
  }

  if (countNamedCvs(sorted) < GROUP_FROM) {
    return [
      {
        id: "flat",
        key: "",
        count: countNamedCvs(sorted),
        cvs: sorted,
      },
    ];
  }

  if (sort === "name") {
    const byLetter = new Map<string, CvEntry[]>();
    for (const cv of sorted) {
      const bucket = byLetter.get(cv.letter);
      if (bucket) bucket.push(cv);
      else byLetter.set(cv.letter, [cv]);
    }

    const merged: { from: string; to: string; cvs: CvEntry[] }[] = [];
    for (const [k, list] of byLetter) {
      const last = merged.at(-1);
      if (k && last && last.from && last.cvs.length < LETTER_MIN) {
        last.to = k;
        last.cvs.push(...list);
      } else {
        merged.push({ from: k, to: k, cvs: [...list] });
      }
    }

    return merged.map((g) => {
      const unknown = !g.from;
      const key = unknown
        ? UNKNOWN_CV_LABEL
        : g.from === g.to
          ? g.from
          : `${g.from}–${g.to}`;
      return {
        id: unknown ? "unknown" : `letter:${key}`,
        key,
        text: unknown,
        unknown,
        count: unknown ? 0 : countNamedCvs(g.cvs),
        cvs: g.cvs,
      };
    });
  }

  const byOperatorCount = new Map<number, CvEntry[]>();
  for (const cv of sorted) {
    const key = cv.name ? cv.count : 0;
    const bucket = byOperatorCount.get(key);
    if (bucket) bucket.push(cv);
    else byOperatorCount.set(key, [cv]);
  }

  return Array.from(byOperatorCount.entries(), ([n, list]) =>
    n > 0
      ? {
          id: `count:${n}`,
          key: String(n),
          unit: "名干员",
          count: list.length,
          cvs: list,
        }
      : {
          id: "unknown",
          key: UNKNOWN_CV_LABEL,
          text: true,
          unknown: true,
          count: 0,
          cvs: list,
        },
  );
}

/**
 * 解析地址栏锚点：
 * - #日文：黑泽朋世（沿用现网格式，兼容空格与下划线、旧「A & B」合写、兼容字形）
 * - #日文 / #普通话 / #中文-方言 / #NEW_KEY（仅切换语言）
 * - #黑泽朋世（不写语言时取第一个有这位的语言）
 */
export function resolveHash(
  tabs: CvTab[],
  rawHash: string,
): { tab: CvTab; target: string } | null {
  let raw = rawHash.startsWith("#") ? rawHash.slice(1) : rawHash;
  try {
    raw = decodeURIComponent(raw);
  } catch {
    // 不是合法的百分号编码：按原文找
  }
  raw = raw.normalize("NFC").trim();
  if (!raw) return null;

  const langMatches = (lang: CvLang, label: string, labelSpaced: string) =>
    lang.key === label ||
    lang.name === label ||
    lang.name === labelSpaced ||
    shortLangName(lang) === label ||
    shortLangName(lang) === labelSpaced;

  const findTab = (label: string) => {
    const labelSpaced = label.replace(/[_\s]+/g, " ").trim();
    return tabs.find(
      (t) =>
        t.key === label ||
        t.name === label ||
        t.name === labelSpaced ||
        t.langs.some((l) => langMatches(l, label, labelSpaced)),
    );
  };

  let at = raw.indexOf("：");
  if (at < 0) {
    const asciiAt = raw.indexOf(":");
    if (asciiAt >= 0 && findTab(raw.slice(0, asciiAt).trim())) {
      at = asciiAt;
    }
  }

  if (at >= 0) {
    const langLabel = raw.slice(0, at).trim();
    const langSpaced = langLabel.replace(/[_\s]+/g, " ").trim();
    const tab = findTab(langLabel);
    if (!tab) return null;

    const namePart = raw
      .slice(at + 1)
      .replace(/[_\s]+/g, " ")
      .trim();
    const wanted = namePart ? namePart.split(" & ")[0].trim() : "";
    const isTabWide =
      tab.key === langLabel ||
      tab.name === langLabel ||
      tab.name === langSpaced;
    const cv = wanted
      ? tab.cvs.find(
          (c) =>
            c.name === wanted &&
            (isTabWide || langMatches(c.lang, langLabel, langSpaced)),
        )
      : undefined;
    return { tab, target: cv ? cv.hash : "" };
  }

  const tab = findTab(raw);
  if (tab) return { tab, target: "" };

  const wanted = raw
    .replace(/[_\s]+/g, " ")
    .trim()
    .split(" & ")[0]
    .trim();
  if (!wanted) return null;
  for (const t of tabs) {
    const cv = t.cvs.find((c) => c.name === wanted);
    if (cv) return { tab: t, target: cv.hash };
  }
  return null;
}

async function fetchJson<T>(
  url: URL | string,
  label: string,
  signal?: AbortSignal,
): Promise<T> {
  const response = await fetch(url, signal ? { signal } : undefined);
  if (!response.ok) throw new Error(`${label} HTTP ${response.status}`);
  return (await response.json()) as T;
}

async function fetchCharaPages(signal?: AbortSignal): Promise<CharaCargoRow[]> {
  const rows: CharaCargoRow[] = [];
  const seenIds = new Set<string>();

  for (let page = 0; page < MAX_CARGO_PAGES; page++) {
    const offset = page * CARGO_LIMIT;
    const json = await fetchJson<{
      cargoquery?: unknown;
      error?: { code?: string; info?: string };
    }>(
      `/api.php?${new URLSearchParams({
        action: "cargoquery",
        format: "json",
        tables: "chara",
        fields: "charId, _pageName=pageName, rarity",
        order_by: "charId",
        limit: String(CARGO_LIMIT),
        offset: String(offset),
      })}`,
      "cargoquery(chara)",
      signal,
    );
    if (json.error || !Array.isArray(json.cargoquery)) {
      throw new Error(
        json.error?.info ?? json.error?.code ?? "Invalid cargoquery response",
      );
    }

    let added = 0;
    for (const item of json.cargoquery) {
      if (!isRecord(item) || !isRecord(item.title)) continue;
      const { charId, pageName, rarity } = item.title;
      if (typeof charId !== "string" || typeof pageName !== "string") continue;
      const trimmedId = charId.trim();
      const trimmedName = pageName.trim();
      if (!trimmedId || !trimmedName) continue;
      if (!seenIds.has(trimmedId)) {
        seenIds.add(trimmedId);
        added++;
      }
      rows.push({
        charId: trimmedId,
        pageName: trimmedName,
        rarity:
          typeof rarity === "string" || typeof rarity === "number"
            ? rarity
            : undefined,
      });
    }

    if (json.cargoquery.length < CARGO_LIMIT) {
      if (seenIds.size === 0) {
        throw new Error("cargoquery(chara) returned no valid operator pages");
      }
      return rows;
    }

    // 接口或缓存层忽略 offset 重复返回满页时及时中止，避免死循环请求
    if (added === 0) {
      throw new Error("cargoquery(chara) pagination made no progress");
    }
  }

  throw new Error("cargoquery(chara) exceeded maximum page limit");
}

function assertCharWordTable(value: unknown): asserts value is CharWordTable {
  if (
    !isRecord(value) ||
    !isRecord(value.voiceLangDict) ||
    !isRecord(value.voiceLangTypeDict) ||
    !isRecord(value.voiceLangGroupTypeDict) ||
    !Array.isArray(value.displayGroupTypeList)
  ) {
    throw new Error("Invalid charword_table payload");
  }
}

function assertSkinTable(value: unknown): asserts value is SkinTable {
  if (!isRecord(value) || !isRecord(value.charSkins)) {
    throw new Error("Invalid skin_table payload");
  }
}

export interface FetchCVListOptions {
  signal?: AbortSignal;
  loadPinyin?: () => Promise<{ pinyin: PinyinFn }>;
}

function defaultLoadPinyin(): Promise<{ pinyin: PinyinFn }> {
  return import("pinyin-pro");
}

export async function fetchCVListData(
  options: FetchCVListOptions = {},
): Promise<CvListData> {
  const controller = new AbortController();
  const externalSignal = options.signal;
  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) controller.abort();
    else
      externalSignal.addEventListener("abort", onExternalAbort, { once: true });
  }

  const loadPinyin = options.loadPinyin ?? defaultLoadPinyin;
  const loadPinyinSafe = async () => {
    try {
      const mod = await loadPinyin();
      if (typeof mod?.pinyin !== "function") {
        throw new TypeError("Invalid pinyin-pro export");
      }
      return mod;
    } catch (error) {
      throw new ModuleLoadError("Failed to load pinyin-pro chunk", {
        cause: error,
      });
    }
  };

  try {
    const [charWord, skinTable, charaRows, { pinyin }] = await Promise.all([
      fetchJson<unknown>(
        new URL("/gamedata/latest/excel/charword_table.json", TORAPPU_ENDPOINT),
        "charword_table",
        controller.signal,
      ),
      fetchJson<unknown>(
        new URL("/gamedata/latest/excel/skin_table.json", TORAPPU_ENDPOINT),
        "skin_table",
        controller.signal,
      ),
      fetchCharaPages(controller.signal),
      loadPinyinSafe(),
    ]);

    assertCharWordTable(charWord);
    assertSkinTable(skinTable);

    const data = buildCVListData(charWord, skinTable, charaRows, pinyin);
    if (data.tabs.length === 0) {
      throw new Error("CVList data resolved to zero voice actor groups");
    }
    return data;
  } catch (error) {
    // 任一并行请求失败时中止其余仍在途的请求（含 Cargo 翻页）
    controller.abort();
    throw error;
  } finally {
    externalSignal?.removeEventListener("abort", onExternalAbort);
  }
}

export const cvListQuery = defineQueryOptions({
  key: ["cv-list"],
  query: ({ signal }) =>
    fetchCVListData({ signal }).catch((error: unknown) => {
      console.error("[CVList] failed to load data:", error);
      throw error;
    }),
});
