import fs from "node:fs";
import path from "node:path";
import { gzipSync } from "node:zlib";

/** `pnpm build` 的产物目录；这组测试只读它，不负责构建 */
const DIST_DIR = path.resolve(import.meta.dirname, "../../dist");

interface ManifestChunk {
  file: string;
  name?: string;
  isEntry?: boolean;
  imports?: string[];
  css?: string[];
}

export interface EntryLoad {
  /** 首屏静态加载到的 chunk 名（含自己） */
  chunks: string[];
  /** 首屏 JS 的 gzip 体积（KB，不含每页都有的 polyfills） */
  js: number;
  /** 首屏 JS 文件数 */
  files: number;
}

const read = (file: string) =>
  fs.readFileSync(path.join(DIST_DIR, file), "utf8");

const manifest = JSON.parse(read(".vite/manifest.json")) as Record<
  string,
  ManifestChunk
>;

const gzipSizes = new Map<string, number>();
function gzipSize(file: string): number {
  let size = gzipSizes.get(file);
  if (size === undefined)
    gzipSizes.set(file, (size = gzipSync(read(file)).length));
  return size;
}

function closure(key: string, seen = new Set<string>()): Set<string> {
  if (seen.has(key)) return seen;
  seen.add(key);
  for (const dep of manifest[key].imports ?? []) closure(dep, seen);
  return seen;
}

/** HTML 入口（微件模板与独立页）→ 首屏加载情况 */
export const entries: ReadonlyMap<string, EntryLoad> = new Map(
  Object.entries(manifest)
    .filter(([key, chunk]) => chunk.isEntry && key.endsWith(".html"))
    .map(([key, chunk]) => {
      const loaded = [...closure(key)].map((dep) => manifest[dep]);
      const bytes = loaded.reduce((sum, dep) => sum + gzipSize(dep.file), 0);
      return [
        chunk.name!,
        {
          chunks: loaded.map((dep) => dep.name!),
          js: bytes / 1024,
          files: loaded.length,
        },
      ];
    }),
);

export const entriesLoading = (chunk: string): string[] =>
  [...entries]
    .filter(([, load]) => load.chunks.includes(chunk))
    .map(([name]) => name)
    .sort();

/** 打进某个 chunk 的源文件（取自 sourcemap） */
export function sourcesOf(chunkName: string): string[] {
  const files = Object.values(manifest).filter(
    (chunk) => chunk.name === chunkName && chunk.file.endsWith(".js"),
  );
  return files.flatMap(
    ({ file }) =>
      (JSON.parse(read(`${file}.map`)) as { sources: string[] }).sources,
  );
}

export interface HtmlFile {
  file: string;
  html: string;
  stylesheets: string[];
}

/** dist/templates 或 dist/pages 下的 HTML。旧皮肤分流的模板把样式表写在引导脚本里，一并认出来 */
export function htmlFiles(dir: "templates" | "pages"): HtmlFile[] {
  return fs
    .readdirSync(path.join(DIST_DIR, dir))
    .filter((file) => file.endsWith(".html"))
    .map((file) => {
      const html = read(`${dir}/${file}`);
      return {
        file,
        html,
        stylesheets: [
          ...new Set(
            [...html.matchAll(/production\/([\w~.-]+\.css)/g)].map((m) => m[1]),
          ),
        ],
      };
    });
}

/** 含有整页重置规则（pages 的 page.css）的样式表 */
export const pageResetStylesheets: string[] = fs
  .readdirSync(DIST_DIR)
  .filter((file) => file.endsWith(".css"))
  .filter((file) => /body\{[^}]*margin:0/.test(read(file)));

export const jsFiles: string[] = fs
  .readdirSync(DIST_DIR)
  .filter((file) => file.endsWith(".js"));

/** 文件里静态或动态 import 的相对路径 */
export const relativeImports = (file: string): string[] =>
  [
    ...read(file).matchAll(
      /(?:\bfrom|\bimport)\s*\(?\s*["'`](\.{1,2}\/[^"'`]+)["'`]/g,
    ),
  ].map((m) => m[1]);
