import path from "node:path";

import {
  cacheControlFor,
  collectOwnedSubdirs,
  collectPublishFiles,
  isImmutable,
  listPruneRemoteFiles,
  listRemoteFiles,
} from "./files.ts";
import { BUILD_DIR, openBucket } from "./oss.ts";
import {
  BASELINE_FILE,
  createRelease,
  releaseFile,
  writeJson,
  type BaselineRecord,
} from "./release.ts";

// 文件名里带构建 hash（base64url，8 位）的产物内容不可变，可以让 CDN 和浏览器
// 永久缓存。build/fixed-entries.ts 里 FIXED_ENTRIES 指定的固定文件名入口（sentry.js、
// sw.js、Tooltip.js、DisplayController.js）是站内按名字引用的，改完要尽快生效，
// 只给短缓存。static.prts.wiki 的 CDN 在 /widgets/production/ 上开了「优先遵循
// 源站缓存策略」，两类文件的 CDN 缓存时长都以这里写进 OSS 的 Cache-Control 为准；
// 不写的话 CDN 按该目录规则缓存 1 年，部署后只能手动刷新。

const commit = process.env.GITHUB_SHA;
if (!commit) throw new Error("Missing GITHUB_SHA：发布记录要写明对应的提交");

const files = collectPublishFiles(BUILD_DIR);
const { store, prefix } = openBucket();

async function upload(file: string): Promise<void> {
  const cacheControl = cacheControlFor(file);
  const result = await store.put(
    path.posix.join(prefix, file),
    path.join(BUILD_DIR, file),
    { headers: { "Cache-Control": cacheControl } },
  );
  console.log(
    "[INFO] Uploaded",
    result.res.status,
    result.name,
    `(${cacheControl})`,
  );
}

/** 第一次启用发布记录时，把线上已有的文件登记下来，清理时从这一刻起算退役 */
async function ensureBaseline(): Promise<void> {
  const name = prefix + BASELINE_FILE;
  if ((await listRemoteFiles(store, name)).length > 0) return;
  const remote = await listPruneRemoteFiles(
    store,
    prefix,
    collectOwnedSubdirs(files),
  );
  const baseline: BaselineRecord = {
    recordedAt: new Date().toISOString(),
    files: remote.map((file) => file.name),
  };
  await writeJson(store, name, baseline);
  console.log(`[INFO] Baseline recorded: ${remote.length} files`);
}

await ensureBaseline();

// 先传带 hash 的文件，再写发布记录，最后才覆盖固定文件名的入口和页面：
// 中途失败时线上仍是完整的旧版本，已经传上去的新文件也都有记录可查。
for (const file of files.filter(isImmutable)) await upload(file);
const release = createRelease(BUILD_DIR, files, commit, new Date());
await writeJson(store, prefix + releaseFile(release), release);
console.log(`[INFO] Release recorded: ${releaseFile(release)} (pending)`);
for (const file of files.filter((name) => !isImmutable(name)))
  await upload(file);
