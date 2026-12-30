import fs from "node:fs";
import path from "node:path";

import type OSS from "ali-oss";

/** 发布记录所在的子目录（相对发布目录）。不属于构建产物，prune 不会把它当成旧文件 */
export const RELEASES_DIR = "releases/";
export const BASELINE_FILE = `${RELEASES_DIR}0000-baseline.json`;

/** 一次发布。先写 pending，Wiki 页面全部更新成功后改成 committed */
export interface ReleaseRecord {
  commit: string;
  status: "pending" | "committed";
  /** 上传完带 hash 的文件、写下记录的时间（ISO 8601） */
  publishedAt: string;
  /** Wiki 页面全部更新完的时间；从这一刻起，它替换下来的版本开始计退役时间 */
  committedAt?: string;
  /** 本次发布的全部文件（相对发布目录） */
  files: string[];
  /** 入口 JS → 它可能加载到的全部文件（含动态 import、样式、字体等资源和各自的 .map） */
  entries: Record<string, string[]>;
}

/** 启用发布记录之前就在线上的文件 */
export interface BaselineRecord {
  recordedAt: string;
  files: string[];
}

interface ManifestChunk {
  file: string;
  isEntry?: boolean;
  imports?: string[];
  dynamicImports?: string[];
  css?: string[];
  assets?: string[];
}

export type BuildManifest = Record<string, ManifestChunk>;

/** 每个入口的完整依赖。Widget 页面源码里只有首屏资源，动态加载的那些要靠它才能一起保留 */
export function entryClosures(
  manifest: BuildManifest,
  published: ReadonlySet<string>,
): Record<string, string[]> {
  const collect = (key: string, seen: Set<string>, files: Set<string>) => {
    if (seen.has(key)) return;
    seen.add(key);
    const chunk = manifest[key];
    if (!chunk) throw new Error(`构建清单里没有 ${key}`);
    for (const file of [
      chunk.file,
      ...(chunk.css ?? []),
      ...(chunk.assets ?? []),
    ]) {
      files.add(file);
      if (published.has(`${file}.map`)) files.add(`${file}.map`);
    }
    for (const dep of [
      ...(chunk.imports ?? []),
      ...(chunk.dynamicImports ?? []),
    ])
      collect(dep, seen, files);
  };

  const entries: Record<string, string[]> = {};
  for (const [key, chunk] of Object.entries(manifest)) {
    if (!chunk.isEntry) continue;
    const files = new Set<string>();
    collect(key, new Set(), files);
    entries[chunk.file] = [...files].sort();
  }
  return entries;
}

export function createRelease(
  buildDir: string,
  files: readonly string[],
  commit: string,
  now: Date,
): ReleaseRecord {
  const manifest = JSON.parse(
    fs.readFileSync(path.join(buildDir, ".vite/manifest.json"), "utf8"),
  ) as BuildManifest;
  return {
    commit,
    status: "pending",
    publishedAt: now.toISOString(),
    files: [...files],
    entries: entryClosures(manifest, new Set(files)),
  };
}

/** 文件名按时间排序：releases/20261231T000000Z-c4046b9.json */
export function releaseFile({
  publishedAt,
  commit,
}: Pick<ReleaseRecord, "publishedAt" | "commit">): string {
  const time = publishedAt.replace(/\.\d+Z$/, "Z").replaceAll(/[-:]/g, "");
  return `${RELEASES_DIR}${time}-${commit.slice(0, 7)}.json`;
}

type JsonStore = Pick<OSS, "get" | "put">;

export async function readJson<T>(store: JsonStore, name: string): Promise<T> {
  const { content } = await store.get(name);
  return JSON.parse(String(content)) as T;
}

export async function writeJson(
  store: JsonStore,
  name: string,
  value: unknown,
): Promise<void> {
  await store.put(name, Buffer.from(JSON.stringify(value)), {
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-cache",
    },
  });
}
