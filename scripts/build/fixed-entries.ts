import type { Plugin, Rolldown } from "vite";

/** 产物的浏览器基线，主构建和 Sentry 的单独构建共用 */
export const BROWSER_TARGET = ["since 2020"];

/** 站内按固定文件名引用、产物不带 hash 的入口（见 README「全站脚本」） */
export const FIXED_ENTRIES: ReadonlySet<string> = new Set([
  "sentry",
  "sw",
  "DisplayController",
  "Tooltip",
]);

type Chunk = Pick<
  Rolldown.OutputChunk,
  "type" | "name" | "isEntry" | "imports" | "dynamicImports"
>;

/**
 * 固定文件名的产物只有短缓存，带 hash 的产物永久缓存，两边互相 import 就会新旧错配：
 * 固定入口引用带 hash 的 chunk，prune 之后旧缓存指向已删除的文件；
 * 带 hash 的 chunk 引用固定入口，固定入口更新后导出对不上，旧页面整个白屏。
 */
export function fixedEntryViolations(
  bundle: Record<string, Chunk | { type: "asset" }>,
): string[] {
  const chunks = Object.entries(bundle).filter(
    (item): item is [string, Chunk] => item[1].type === "chunk",
  );
  const fixedFiles = new Set(
    chunks
      .filter(([, chunk]) => chunk.isEntry && FIXED_ENTRIES.has(chunk.name))
      .map(([file]) => file),
  );
  return chunks.flatMap(([file, chunk]) =>
    [...chunk.imports, ...chunk.dynamicImports]
      .filter((dep) => fixedFiles.has(file) || fixedFiles.has(dep))
      .map((dep) => `${file} -> ${dep}`),
  );
}

/** 固定入口和其他 chunk 有任何一个方向的依赖就让构建失败 */
export function isolateFixedEntries(): Plugin {
  return {
    name: "prts:isolate-fixed-entries",
    apply: "build",
    enforce: "post",
    generateBundle(_, bundle) {
      const violations = fixedEntryViolations(bundle);
      if (violations.length > 0)
        this.error(
          `固定文件名的入口必须自包含，也不能被其他 chunk 引用：${violations.join("、")}`,
        );
    },
  };
}
