import path from "node:path";

import { cacheControlFor, collectPublishFiles, isImmutable } from "./files.ts";
import { BUILD_DIR, openBucket } from "./oss.ts";

// 文件名里带构建 hash（base64url，8 位）的产物内容不可变，可以让 CDN 和浏览器
// 永久缓存。build/fixed-entries.ts 里 FIXED_ENTRIES 指定的固定文件名入口（sentry.js、
// sw.js、Tooltip.js、DisplayController.js）是站内按名字引用的，改完要尽快生效，
// 只给短缓存。static.prts.wiki 的 CDN 在 /widgets/production/ 上开了「优先遵循
// 源站缓存策略」，两类文件的 CDN 缓存时长都以这里写进 OSS 的 Cache-Control 为准；
// 不写的话 CDN 按该目录规则缓存 1 年，部署后只能手动刷新。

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

// 先传带 hash 的依赖，最后才覆盖固定文件名的入口和独立页：
// 避免新页面短暂引用尚未上传的资源，也顺带刷新在用资源的 OSS 修改时间。
for (const file of files.filter(isImmutable)) await upload(file);
for (const file of files.filter((name) => !isImmutable(name)))
  await upload(file);
