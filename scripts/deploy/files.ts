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

/** 文件名带 Vite 的 8 位 hash，内容不可变 */
export function isImmutable(file: string): boolean {
  return /\.[\w-]{8}\.[^.]+(?:\.map)?$/.test(path.posix.basename(file));
}

// 固定页面/入口五分钟缓存，带 hash 的资源永久缓存
export function cacheControlFor(file: string): string {
  return isImmutable(file)
    ? "public, max-age=31536000, immutable"
    : "public, max-age=300";
}

/** 两份脚本内容是否相同，不计 sourcemap 注释（线上那份是手工部署的，map 地址可能不同） */
export function sameScript(a: string, b: string): boolean {
  const strip = (code: string) =>
    code.replace(/^\/\/# sourceMappingURL=.*$/gm, "").trim();
  return strip(a) === strip(b);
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
