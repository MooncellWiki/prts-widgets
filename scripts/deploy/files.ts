import fs from "node:fs";
import path from "node:path";

import type OSS from "ali-oss";

/** OSS 产物清单：保留 POSIX 相对路径，Wiki 模板和构建元数据不发布。 */
export function collectPublishFiles(buildDir: string): string[] {
  const files: string[] = [];
  function walk(relative: string) {
    for (const entry of fs.readdirSync(path.join(buildDir, relative), {
      withFileTypes: true,
    })) {
      if (entry.name.startsWith(".")) continue;
      if (!relative && entry.name === "templates") continue;
      const name = path.posix.join(relative, entry.name);
      if (entry.isDirectory()) walk(name);
      else if (entry.isFile()) files.push(name);
    }
  }
  walk("");
  return files.sort();
}

/** 文件名带 Vite 的 8 位 hash，内容不可变（排除 HTML 页面） */
export function isImmutable(file: string): boolean {
  const base = path.posix.basename(file);
  if (/\.html$/i.test(base)) return false;
  return /\.[\w-]{8}\.[^.]+(?:\.map)?$/.test(base);
}

const PRUNABLE_ARTIFACT_RE =
  /^[^/]+\.([\w-]{8})\.(?:(?:js|css)(?:\.map)?|png|svg|webp|jpe?g|gif|woff2?|ttf|otf|mp3|ogg|wav|glb|wasm)$/i;

const MANUAL_HASH_PATTERNS = [
  /^[\d_-]{8}$/, // 纯数字或日期（20260901、2026-091）
  /^[a-z_-]{8}$/, // 纯小写词或 snake/kebab（original、old_copy）
  /^[A-Z_-]{8}$/, // 纯大写词（ORIGINAL、OLD_COPY）
  /^[A-Z][a-z]+(?:[_-][A-Za-z][a-z]*)?$/, // 首字母大写的词（Original、Old_Copy）
  /^(?:[A-Z]?[a-z]+|[A-Z]+)[_-]?[vV]?\d+$/, // 单词 + 序号/版本/日期（backup01、final_v2、ver_2026）
  /^\d+[_-]?(?:[A-Z]?[a-z]+|[A-Z]+)$/, // 序号/日期 + 单词（01backup、2026_bak）
  /^[a-z]?\d+(?:[_-](?:\d+|rc\d+|alpha|beta))+$/i, // 版本号（v1_0_234、v1_0_rc1、1-2-3456）
  /^v\d+[_-][a-z]+$/i, // 版本 + 词（v1_final、v2-draft）
];

/**
 * 是否为本仓库自动构建产出的带 hash 文件（可由 prune 按时间回收）。
 * 仅允许发布目录顶层、构建产物后缀（绝不含 .html / .pdf 等），且 8 位 hash 排除日期、版本号
 * 与常见英文/序号命名（original / Original / backup01 / v1_0_234 等），避免误删手工上传文件。
 */
export function isPrunableArtifact(file: string): boolean {
  const match = PRUNABLE_ARTIFACT_RE.exec(file);
  if (!match) return false;
  const hash = match[1];
  return !MANUAL_HASH_PATTERNS.some((pattern) => pattern.test(hash));
}

// 固定页面/入口五分钟缓存，带 hash 的资源永久缓存
export function cacheControlFor(file: string): string {
  return isImmutable(file)
    ? "public, max-age=31536000, immutable"
    : "public, max-age=300";
}

/** 末尾必须有 /，避免 production 前缀误匹配 production-backup。 */
export function remotePrefix(remotePath: string): string {
  const prefix = remotePath.replace(/^\/+|\/+$/g, "");
  if (!prefix) throw new Error("REMOTE_PATH must name a non-root directory");
  return `${prefix}/`;
}

/** 本仓库构建明确拥有的子目录；即使某次构建清空，也允许 prune 回收。 */
export const PRUNE_SUBDIRS = ["pages"] as const;

/** 合并默认拥有子目录与本次发布清单中的顶层子目录，避免误删前缀下的外部子目录。 */
export function collectOwnedSubdirs(published: Iterable<string>): Set<string> {
  const dirs = new Set<string>(PRUNE_SUBDIRS);
  for (const file of published) {
    const slash = file.indexOf("/");
    if (slash > 0) dirs.add(file.slice(0, slash));
  }
  return dirs;
}

export interface RemoteFile {
  name: string;
  /** OSS 上的最后修改时间；每次发布都会重新上传全部产物，所以是最后一次发布它的时间 */
  lastModified: string;
}

type ObjectLister = {
  listV2: (query: OSS.ListV2ObjectsQuery) => Promise<
    Pick<OSS.ListV2ObjectResult, "isTruncated" | "nextContinuationToken"> & {
      objects?: RemoteFile[];
    }
  >;
};

/** 收齐 OSS 对象清单后才允许进入删除阶段；可选传 delimiter 仅列当前目录。 */
export async function listRemoteFiles(
  store: ObjectLister,
  prefix: string,
  options?: { delimiter?: string },
): Promise<RemoteFile[]> {
  const files: RemoteFile[] = [];
  let token: string | undefined;
  const seenTokens = new Set<string>();
  for (;;) {
    const result = await store.listV2({
      prefix,
      "max-keys": 1000,
      ...(options?.delimiter ? { delimiter: options.delimiter } : {}),
      ...(token ? { "continuation-token": token } : {}),
    });
    for (const { name, lastModified } of result.objects ?? [])
      files.push({ name, lastModified });
    if (!result.isTruncated) return files;
    token = result.nextContinuationToken;
    if (!token || seenTokens.has(token))
      throw new Error(
        "OSS listing is truncated without a new continuation token",
      );
    seenTokens.add(token);
  }
}

/** 仅列举顶层对象及本仓库拥有的子目录，不递归扫描前缀下的外部子目录。返回相对发布目录的路径 */
export async function listPruneRemoteFiles(
  store: ObjectLister,
  prefix: string,
  ownedSubdirs: Iterable<string>,
): Promise<RemoteFile[]> {
  const files = await listRemoteFiles(store, prefix, { delimiter: "/" });
  const subdirs = [...new Set(ownedSubdirs)]
    .map((dir) => dir.replace(/^\/+|\/+$/g, ""))
    .filter(Boolean)
    .sort();
  for (const subdir of subdirs) {
    files.push(...(await listRemoteFiles(store, `${prefix}${subdir}/`)));
  }
  return files
    .filter(({ name }) => name.startsWith(prefix) && !name.endsWith("/"))
    .map((file) => ({ ...file, name: file.name.slice(prefix.length) }));
}

type DeletedItem = string | { Key: string };

type ObjectDeleter = {
  deleteMulti: (
    names: string[],
  ) => Promise<{ deleted?: readonly DeletedItem[] }>;
};

/** 分批删除 OSS 对象，并核对每批的 deleted 返回集合与请求完全一致，防止部分失败被吞。 */
export async function deleteObjects(
  store: ObjectDeleter,
  names: readonly string[],
): Promise<string[]> {
  const confirmed: string[] = [];
  // OSS DeleteMultipleObjects 单次最多 1000 个对象。
  for (let offset = 0; offset < names.length; offset += 1000) {
    const batch = names.slice(offset, offset + 1000);
    const result = await store.deleteMulti(batch);
    const deletedKeys = new Set(
      (result.deleted ?? []).map((item) =>
        typeof item === "string" ? item : item.Key,
      ),
    );
    const unconfirmed = batch.filter((key) => !deletedKeys.has(key));
    if (unconfirmed.length > 0)
      throw new Error(
        `OSS 批量删除未确认全部成功（缺少 ${unconfirmed.length} 项）：${unconfirmed.slice(0, 10).join("、")}`,
      );
    confirmed.push(...batch);
  }
  return confirmed;
}
