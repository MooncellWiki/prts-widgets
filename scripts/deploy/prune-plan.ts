import type { RemoteFile } from "./files.ts";
import type { BaselineRecord, ReleaseRecord } from "./release.ts";

/** 退役满这么多天才删：线上页面和浏览器缓存里的旧版本还会引用它们 */
export const RETENTION_DAYS = 30;
const DAY_MS = 86_400_000;

export interface PruneInput {
  /** 发布目录里现有的文件（相对路径，不含 releases/） */
  remote: readonly RemoteFile[];
  /** 发布记录：记录文件名 → 内容 */
  releases: ReadonlyMap<string, ReleaseRecord>;
  baseline: BaselineRecord | null;
  /** 旧皮肤兼容用的文件，永远保留 */
  legacy: ReadonlySet<string>;
  /** 仓库管理的 Widget 页面：名称 → 页面源码，读不到是 undefined */
  managedPages: ReadonlyMap<string, string | undefined>;
  /** 站内其他 Widget 页面 */
  otherPages: ReadonlyMap<string, string>;
  /** 发布目录前缀，用来从页面源码里认出引用的文件 */
  prefix: string;
  now: Date;
}

export interface PrunePlan {
  /** 可以删除的文件 */
  files: string[];
  /** 不再需要的发布记录 */
  records: string[];
  warnings: string[];
}

/** 页面源码里引用的发布文件 */
export function referencedFiles(content: string, prefix: string): string[] {
  const pattern = new RegExp(
    `${prefix.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`)}([\\w~./-]+\\.(?:js|css))`,
    "g",
  );
  return [...new Set(Array.from(content.matchAll(pattern), (m) => m[1]))];
}

/**
 * 算出哪些文件可以删。拿不准的情况一律抛错，一个都不删。
 *
 * 判断的是「退役」多久，不是文件有多旧：
 * - 旧皮肤文件不随发布重新上传，日期只会越来越旧，按日期删会最先删掉它们；
 * - 隔了很久才发版时，刚被替换下来的版本按日期算早就超期了，但缓存里的页面还在用它。
 */
export function planPrune(input: PruneInput): PrunePlan {
  const { remote, baseline, legacy, prefix } = input;
  const deadline = input.now.getTime() - RETENTION_DAYS * DAY_MS;
  const existing = new Set(remote.map(({ name }) => name));
  const releases = [...input.releases].sort(([, a], [, b]) =>
    a.publishedAt.localeCompare(b.publishedAt),
  );

  if (!baseline) throw new Error("没有存量基线，先完成一次发布再清理");
  const currentIndex = releases.findLastIndex(
    ([, release]) => release.status === "committed",
  );
  if (currentIndex === -1) throw new Error("没有已完成的发布记录");

  if (legacy.size === 0) throw new Error("旧皮肤清单是空的");
  const missingLegacy = [...legacy].filter((file) => !existing.has(file));
  if (missingLegacy.length > 0)
    throw new Error(`线上缺少旧皮肤文件：${missingLegacy.join("、")}`);

  const keep = new Set<string>(legacy);
  /** 仍被线上页面引用的记录，不能清掉 */
  const usedRecords = new Set<string>();
  const warnings: string[] = [];

  for (const [name, content] of input.managedPages) {
    if (content === undefined) throw new Error(`读不到 Widget:${name}`);
    for (const file of referencedFiles(content, prefix)) {
      if (legacy.has(file)) continue;
      const owners = releases.filter(([, { files }]) => files.includes(file));
      if (owners.length === 0)
        throw new Error(`Widget:${name} 引用的 ${file} 没有发布记录`);
      keep.add(file);
      for (const [record, { entries }] of owners) {
        usedRecords.add(record);
        for (const dep of entries[file] ?? []) keep.add(dep);
      }
    }
  }

  for (const [name, content] of input.otherPages) {
    const files = referencedFiles(content, prefix).filter((file) =>
      existing.has(file),
    );
    const extra = files.filter((file) => !legacy.has(file));
    for (const file of extra) keep.add(file);
    if (extra.length > 0)
      warnings.push(
        `Widget:${name} 不归本仓库管理，但引用了 ${extra.join("、")}，保留`,
      );
  }

  // 被下一个已完成的版本替换的时间；还没有被替换就是 null
  const supersededAt = releases.map((_, index) => {
    const next = releases
      .slice(index + 1)
      .find(([, { status }]) => status === "committed")?.[1];
    return next ? Date.parse(next.committedAt ?? next.publishedAt) : null;
  });
  const lastRelease = new Map<string, number>();
  for (const [index, [, { files }]] of releases.entries())
    for (const file of files) lastRelease.set(file, index);
  const baselineFiles = new Set(baseline.files);

  const retiredAt = ({ name, lastModified }: RemoteFile): number | null => {
    const index = lastRelease.get(name);
    if (index !== undefined) return supersededAt[index];
    if (baselineFiles.has(name)) return Date.parse(baseline.recordedAt);
    warnings.push(`${name} 没有发布记录，按上传时间计算`);
    return Date.parse(lastModified);
  };

  const files = remote
    .filter(
      ({ name }) => !keep.has(name) && !keep.has(name.replace(/\.map$/, "")),
    )
    .filter((file) => {
      const time = retiredAt(file);
      return time !== null && time <= deadline;
    })
    .map(({ name }) => name);

  const records = releases
    .filter(([record], index) => {
      const time = supersededAt[index];
      return time !== null && time <= deadline && !usedRecords.has(record);
    })
    .map(([record]) => record);

  return { files, records, warnings };
}
