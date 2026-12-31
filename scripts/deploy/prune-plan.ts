import path from "node:path";

import { isPrunableArtifact, type RemoteFile } from "./files.ts";

/** 只删带 hash 的自动更新文件，且 OSS 最后修改时间超过这么多天才删 */
export const RETENTION_DAYS = 30;
const DAY_MS = 86_400_000;
const READ_CONCURRENCY = 10;

const SCHEME_RE = /^[a-zA-Z][a-zA-Z\d+.-]*:/;
const SCRIPT_OR_STYLE_RE = /\.(?:js|css)$/i;
const MAP_SUFFIX_RE = /\.map$/i;
// 不依赖引号配对的 URL 词法片段：压缩 JS 里含 regex / 撇号时不会错位漏掉后面的 `import(`./chunk.js`)`
const URL_TOKEN_RE = /[^\s"'`<>\\(){}[\],;]+/g;
// 不消耗闭合引号，从每个引号位置向后扫描（允许非引号反斜杠转义如 \u0020 / \ ）：避免引号错配
const QUOTE_SCANNERS: ReadonlyArray<readonly [quote: string, pattern: RegExp]> =
  [
    ['"', /"((?:[^"\\\r\n]|\\[^"\\\r\n])+)/g],
    ["'", /'((?:[^'\\\r\n]|\\[^'\\\r\n])+)/g],
    ["`", /`((?:[^`\\\r\n]|\\[^`\\\r\n])+)/g],
  ];
const CSS_UNQUOTED_URL_RE =
  /url\(\s*((?:[^)"'\s(\\]|\\.|(?:\((?:[^)"'\s(\\]|\\.)*\)))+)\s*\)/gi;

export interface PruneInput {
  /** 发布目录里现有的文件（相对路径） */
  remote: readonly RemoteFile[];
  /** 旧皮肤兼容用的文件，永远保留 */
  legacy: ReadonlySet<string>;
  /** 仓库管理的 Widget 页面：名称 → 页面源码，读不到是 undefined */
  managedPages: ReadonlyMap<string, string | undefined>;
  /** 站内其他 Widget 页面 */
  otherPages: ReadonlyMap<string, string>;
  /** OSS 上的独立页 HTML：相对路径（如 pages/StoryPlayer.html）→ 源码，读不到是 undefined */
  standalonePages: ReadonlyMap<string, string | undefined>;
  /** 读取 OSS 上 .js / .css 文件内容，用于顺着引用找出动态 import 与静态资源 */
  readFile: (name: string) => Promise<string>;
  /** 发布目录前缀，用来从页面源码里认出引用的文件 */
  prefix: string;
  now: Date;
}

export interface PrunePlan {
  /** 可以删除的带 hash 文件（相对发布目录） */
  files: string[];
  warnings: string[];
}

function escapeRegExp(value: string): string {
  return value.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);
}

/** 还原 JS 字符串（\uXXXX / \xXX）与 CSS 反斜杠转义（\  / \( / \)） */
function unescapeRef(raw: string): string {
  if (!raw.includes("\\")) return raw;
  return raw
    .replaceAll(/\\u\{([0-9a-fA-F]+)\}/g, (_, hex: string) =>
      String.fromCodePoint(Number.parseInt(hex, 16)),
    )
    .replaceAll(/\\u([0-9a-fA-F]{4})/g, (_, hex: string) =>
      String.fromCodePoint(Number.parseInt(hex, 16)),
    )
    .replaceAll(/\\x([0-9a-fA-F]{2})/g, (_, hex: string) =>
      String.fromCodePoint(Number.parseInt(hex, 16)),
    )
    .replaceAll(/\\([^\r\n])/g, "$1");
}

/** 逐段解码 URL 编码路径（兼容中文、空格等），遇到非法 % 序列时原样保留该段 */
function decodePath(raw: string): string {
  return unescapeRef(raw)
    .split("/")
    .map((segment) => {
      try {
        return decodeURIComponent(segment);
      } catch {
        return segment;
      }
    })
    .join("/");
}

function resolveRef(
  rawRef: string,
  fromFile: string | null,
  prefixSuffixRe: RegExp,
): string | null {
  const bare = rawRef.split(/[?#]/, 1)[0];
  if (!bare) return null;

  const prefixed = prefixSuffixRe.exec(bare);
  if (prefixed) {
    const normalized = path.posix.normalize(decodePath(prefixed[1]));
    return normalized === ".." || normalized.startsWith("../")
      ? null
      : normalized;
  }

  if (fromFile === null) return null;
  if (bare.startsWith("//") || bare.startsWith("/") || SCHEME_RE.test(bare))
    return null;

  const decoded = decodePath(bare);
  const dir = path.posix.dirname(fromFile);
  const normalized = path.posix.normalize(
    dir === "." ? decoded : path.posix.join(dir, decoded),
  );
  return normalized === ".." || normalized.startsWith("../")
    ? null
    : normalized;
}

/** 页面源码里引用的发布文件（支持 URL 编码、空格与括号，按完整路径匹配，避免把 abc.json 误认成 abc.js） */
export function referencedFiles(content: string, prefix: string): string[] {
  const escaped = escapeRegExp(prefix);
  // 允许未加引号 URL 中出现平衡括号（如 icon(1).5pyhBoXc.png），同时不在 url(...) 或 srcset 的逗号/外层 ) 处吞字符
  const unquotedRe = new RegExp(
    `(?:^|/)${escaped}((?:[^\\s"'<>\\\\\`()?#,]|\\([^\\s"'<>\\\\\`()?#,]*\\))+)`,
    "g",
  );
  // 引号包裹的完整 URL（支持空格与括号，拒绝含 :、; 或 ", " 的拼接串如 srcset 多 URL）
  const quotedUrlRe = new RegExp(
    `^(?:(?:https?:)?//[^\\s"'<>\\\\\`]*/|/?)${escaped}((?!.*,\\s)[^"'<>\\\\\`?#\\r\\n\\t:;]+)(?:[?#].*)?$`,
  );
  const found = new Set<string>();
  const addCandidate = (rawPath: string) => {
    const normalized = path.posix.normalize(decodePath(rawPath));
    if (normalized === ".." || normalized.startsWith("../")) return;
    if (SCRIPT_OR_STYLE_RE.test(normalized) || isPrunableArtifact(normalized)) {
      found.add(normalized);
    }
  };

  for (const match of content.matchAll(unquotedRe)) addCandidate(match[1]);
  for (const [quote, pattern] of QUOTE_SCANNERS) {
    for (const match of content.matchAll(pattern)) {
      const end = match.index + match[0].length;
      const closed =
        content[end] === quote ||
        (content[end] === "\\" && content[end + 1] === quote);
      if (!closed) continue;
      const urlMatch = quotedUrlRe.exec(match[1]);
      if (urlMatch) addCandidate(urlMatch[1]);
    }
  }
  return [...found];
}

/** 从 OSS 上的 HTML / JS / CSS 中解析所有指向现有 OSS 对象的绝对与相对引用（含 URL 编码、空格、括号与无 hash 中间文件） */
export function extractOssRefs(
  content: string,
  fromFile: string,
  prefix: string,
  existing: ReadonlySet<string>,
): string[] {
  const escaped = escapeRegExp(prefix);
  const prefixUrlRe = new RegExp(
    `(?:^|/)${escaped}((?:[^\\s"'<>\\\\\`()?#,]|\\([^\\s"'<>\\\\\`()?#,]*\\))+)`,
    "g",
  );
  const prefixSuffixRe = new RegExp(`(?:^|/)${escaped}(.+)$`);

  const found = new Set<string>();
  const tryAdd = (raw: string) => {
    const resolved = resolveRef(raw, fromFile, prefixSuffixRe);
    if (resolved && !MAP_SUFFIX_RE.test(resolved) && existing.has(resolved))
      found.add(resolved);
  };

  for (const match of content.matchAll(prefixUrlRe))
    tryAdd(`${prefix}${match[1]}`);
  for (const match of content.matchAll(URL_TOKEN_RE)) tryAdd(match[0]);
  for (const [, pattern] of QUOTE_SCANNERS) {
    for (const match of content.matchAll(pattern)) tryAdd(match[1]);
  }
  for (const match of content.matchAll(CSS_UNQUOTED_URL_RE)) tryAdd(match[1]);

  return [...found];
}

/**
 * 算出哪些带 hash 的旧文件可以删。拿不准的情况一律抛错，一个都不删。
 *
 * 规则：
 * - 只清理发布目录顶层、构建产出的带 hash 文件（isPrunableArtifact）；固定入口、独立页 HTML 及手工文件永不删；
 * - 旧皮肤兼容文件（legacy）永远保留；
 * - 线上所有 Widget 页面与独立页正在引用的文件，以及顺着 JS / CSS（含无 hash 中间脚本）追溯到的全部传递依赖，无论多旧都保留；
 * - 其余可回收文件（含对应 .map），按 OSS 上的 lastModified 严格超过 30 天才删。
 */
export async function planPrune(input: PruneInput): Promise<PrunePlan> {
  const { remote, legacy, prefix, readFile } = input;
  const deadline = input.now.getTime() - RETENTION_DAYS * DAY_MS;
  const existing = new Set(remote.map(({ name }) => name));

  if (legacy.size === 0) throw new Error("旧皮肤清单是空的");
  const missingLegacy = [...legacy].filter((file) => !existing.has(file));
  if (missingLegacy.length > 0)
    throw new Error(`线上缺少旧皮肤文件：${missingLegacy.join("、")}`);

  const keep = new Set<string>();
  const queue: string[] = [];
  const warnings: string[] = [];

  const enqueue = (file: string) => {
    if (keep.has(file)) return;
    keep.add(file);
    if (SCRIPT_OR_STYLE_RE.test(file)) queue.push(file);
  };

  for (const file of legacy) enqueue(file);

  for (const [name, content] of input.managedPages) {
    if (content === undefined) throw new Error(`读不到 Widget:${name}`);
    const refs = referencedFiles(content, prefix);
    const liveRefs = refs.filter((file) => !legacy.has(file));
    if (liveRefs.length === 0)
      throw new Error(`Widget:${name} 没有引用任何当前发布文件`);
    for (const file of liveRefs) {
      if (!existing.has(file))
        throw new Error(`Widget:${name} 引用的 ${file} 在 OSS 上不存在`);
      enqueue(file);
    }
  }

  for (const [pagePath, content] of input.standalonePages) {
    if (content === undefined) throw new Error(`读不到独立页 ${pagePath}`);
    const absoluteRefs = referencedFiles(content, prefix);
    for (const file of absoluteRefs) {
      if (!existing.has(file))
        throw new Error(`独立页 ${pagePath} 引用的 ${file} 在 OSS 上不存在`);
      enqueue(file);
    }
    const allRefs = extractOssRefs(content, pagePath, prefix, existing);
    for (const file of allRefs) enqueue(file);
    if (absoluteRefs.length === 0 && allRefs.length === 0)
      throw new Error(`独立页 ${pagePath} 没有引用任何发布文件`);
  }

  for (const [name, content] of input.otherPages) {
    const extra = referencedFiles(content, prefix).filter(
      (file) => existing.has(file) && !legacy.has(file),
    );
    for (const file of extra) enqueue(file);
    if (extra.length > 0)
      warnings.push(
        `Widget:${name} 不归本仓库管理，但引用了 ${extra.join("、")}，保留（含其依赖）`,
      );
  }

  // 顺着在线 JS / CSS（含无 hash 中间文件）展开全部 OSS 传递依赖
  const scanned = new Set<string>();
  while (queue.length > 0) {
    const batch: string[] = [];
    while (queue.length > 0 && batch.length < READ_CONCURRENCY) {
      const next = queue.shift()!;
      if (!scanned.has(next)) {
        scanned.add(next);
        batch.push(next);
      }
    }
    const contents = await Promise.all(batch.map((file) => readFile(file)));
    for (const [index, content] of contents.entries()) {
      for (const dep of extractOssRefs(content, batch[index], prefix, existing))
        enqueue(dep);
    }
  }

  const files: string[] = [];
  for (const { name, lastModified } of remote) {
    // 只删自动构建产出的带 hash 文件（含对应 .map），固定入口、独立页及手工文件绝不触碰
    if (!isPrunableArtifact(name)) continue;
    if (keep.has(name) || keep.has(name.replace(MAP_SUFFIX_RE, ""))) continue;
    const modified = Date.parse(lastModified);
    if (!Number.isFinite(modified))
      throw new Error(`OSS 对象 ${name} 缺少有效的修改时间：${lastModified}`);
    if (modified < deadline) files.push(name);
  }

  return { files: files.sort(), warnings };
}
