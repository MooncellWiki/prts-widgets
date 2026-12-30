import path from "node:path";

import type { Plugin, Rolldown } from "vite";

/** 产物的浏览器基线，主构建和 Sentry 的单独构建共用 */
export const BROWSER_TARGET = ["since 2020"];

/** 生产产物的发布目录（始终带末尾斜杠），主构建、Sentry 单独构建和依赖检查共用 */
export const PRODUCTION_BASE = "https://static.prts.wiki/widgets/production/";

/** 站内按固定文件名引用、产物不带 hash 的入口及其源文件（见 README「全站脚本」） */
const FIXED_ENTRY_SOURCES: Readonly<Record<string, string>> = {
  sentry: "src/entries/widgets/sentry.ts",
  sw: "src/entries/widgets/sw.prts.ts",
  DisplayController: "src/entries/widgets/DisplayController.ts",
  Tooltip: "src/entries/widgets/Tooltip.ts",
};

/** 站内按固定文件名引用、产物不带 hash 的入口名（见 README「全站脚本」） */
export const FIXED_ENTRIES: ReadonlySet<string> = new Set(
  Object.keys(FIXED_ENTRY_SOURCES),
);

const FIXED_ENTRY_FILES: ReadonlySet<string> = new Set(
  [...FIXED_ENTRIES].map((name) => `${name}.js`),
);

const DUMMY_ORIGIN = "https://bundle.invalid";
const SCHEME_RE = /^[a-zA-Z][a-zA-Z\d+.-]*:/;
const PERCENT_HEX_RE = /%([0-9a-fA-F]{2})/g;
const UNRESERVED_RE = /^[A-Za-z0-9\-._~]$/;
const NON_EXECUTABLE_ASSET_QUERY_RE = /(?:^|&)(?:url|raw)(?:=|&|$)/;

type Chunk = Pick<
  Rolldown.OutputChunk,
  "type" | "name" | "isEntry" | "imports" | "dynamicImports"
> & {
  moduleIds?: readonly string[];
};

interface ParsedBase {
  protocol: string | null;
  host: string | null;
  pathname: string;
  relative: boolean;
}

function ensureTrailingSlash(value: string): string {
  return value.endsWith("/") ? value : `${value}/`;
}

function stripQueryAndHash(specifier: string): string {
  return specifier.split(/[?#]/, 1)[0];
}

/** 只解码 RFC 3986 非保留字符（如 %2E -> .、%73 -> s），避免将 %2F 误拆成路径分隔符 */
function decodeUnreserved(value: string): string {
  return value.replace(PERCENT_HEX_RE, (match, hex: string) => {
    const char = String.fromCharCode(Number.parseInt(hex, 16));
    return UNRESERVED_RE.test(char) ? char : match;
  });
}

function parseBase(base: string): ParsedBase {
  if (
    base === "" ||
    base === "." ||
    base.startsWith("./") ||
    base.startsWith("../")
  ) {
    return { protocol: null, host: null, pathname: "/", relative: true };
  }
  if (base.startsWith("//")) {
    const url = new URL(`https:${ensureTrailingSlash(base)}`);
    return {
      protocol: null,
      host: url.host,
      pathname: decodeUnreserved(url.pathname),
      relative: false,
    };
  }
  if (SCHEME_RE.test(base)) {
    const url = new URL(ensureTrailingSlash(base));
    return {
      protocol: url.protocol,
      host: url.host,
      pathname: decodeUnreserved(url.pathname),
      relative: false,
    };
  }
  const url = new URL(ensureTrailingSlash(base), DUMMY_ORIGIN);
  return {
    protocol: null,
    host: null,
    pathname: decodeUnreserved(url.pathname),
    relative: false,
  };
}

function resolveCandidateBases(base: string): ParsedBase[] {
  const candidates = [parseBase(base)];
  if (ensureTrailingSlash(base) !== PRODUCTION_BASE) {
    candidates.push(parseBase(PRODUCTION_BASE));
  }
  return candidates;
}

function matchUrlAgainstBases(
  url: URL,
  bases: readonly ParsedBase[],
  ignoreProtocol = false,
): string[] {
  const pathname = decodeUnreserved(url.pathname);
  return bases
    .filter((b) => {
      if (b.host === null || url.host !== b.host) return false;
      if (ignoreProtocol || b.protocol === null)
        return url.protocol === "https:" || url.protocol === "http:";
      return (
        url.protocol === b.protocol ||
        (b.protocol === "https:" && url.protocol === "http:")
      );
    })
    .filter((b) => pathname.startsWith(b.pathname))
    .map((b) => pathname.slice(b.pathname.length));
}

function normalizeDepFiles(
  dep: string,
  importer: string,
  activeBase: ParsedBase,
  urlBases: readonly ParsedBase[],
): string[] {
  if (dep.startsWith("//")) {
    let url: URL;
    try {
      url = new URL(`https:${dep}`);
    } catch {
      return [];
    }
    return matchUrlAgainstBases(url, urlBases, true);
  }

  if (SCHEME_RE.test(dep)) {
    let url: URL;
    try {
      url = new URL(dep);
    } catch {
      return [];
    }
    return matchUrlAgainstBases(url, urlBases);
  }

  if (dep.startsWith("/")) {
    if (activeBase.relative) return [];
    const origin = activeBase.host
      ? `${activeBase.protocol ?? "https:"}//${activeBase.host}`
      : DUMMY_ORIGIN;
    let url: URL;
    try {
      url = new URL(dep, origin);
    } catch {
      return [];
    }
    if (activeBase.host !== null) return matchUrlAgainstBases(url, urlBases);
    const pathname = decodeUnreserved(url.pathname);
    return pathname.startsWith(activeBase.pathname)
      ? [pathname.slice(activeBase.pathname.length)]
      : [];
  }

  const depPath = decodeUnreserved(stripQueryAndHash(dep));
  if (depPath.startsWith("./") || depPath.startsWith("../")) {
    if (!activeBase.relative) {
      const origin = activeBase.host
        ? `${activeBase.protocol ?? "https:"}//${activeBase.host}`
        : DUMMY_ORIGIN;
      let url: URL;
      try {
        const importerUrl = new URL(
          importer,
          `${origin}${activeBase.pathname}`,
        );
        url = new URL(dep, importerUrl);
      } catch {
        return [];
      }
      if (activeBase.host !== null) return matchUrlAgainstBases(url, urlBases);
      const pathname = decodeUnreserved(url.pathname);
      return pathname.startsWith(activeBase.pathname)
        ? [pathname.slice(activeBase.pathname.length)]
        : [];
    }
    const resolved = path.posix.normalize(
      path.posix.join(path.posix.dirname(importer), depPath),
    );
    if (resolved === ".." || resolved.startsWith("../")) return [];
    return [resolved];
  }

  const resolved = path.posix.normalize(depPath);
  if (resolved === ".." || resolved.startsWith("../")) return [];
  return [resolved];
}

function normalizeExecutableModuleId(id: string): string | null {
  const queryIndex = id.indexOf("?");
  if (queryIndex !== -1) {
    const query = id.slice(queryIndex + 1).split("#", 1)[0];
    if (NON_EXECUTABLE_ASSET_QUERY_RE.test(query)) return null;
  }
  return stripQueryAndHash(id).replaceAll("\\", "/");
}

function isOwnFixedEntry(
  file: string,
  chunk: Chunk,
  entryName: string,
): boolean {
  return (
    file === `${entryName}.js` || (chunk.isEntry && chunk.name === entryName)
  );
}

/**
 * 固定文件名的产物只有短缓存，带 hash 的产物永久缓存，两边互相 import 就会新旧错配：
 * 固定入口引用带 hash 的 chunk，prune 之后旧缓存指向已删除的文件；
 * 带 hash 的 chunk 引用固定入口，固定入口更新后导出对不上，旧页面整个白屏。
 */
export function fixedEntryViolations(
  bundle: Record<string, Chunk | { type: "asset" }>,
  options: { base?: string } = {},
): string[] {
  const chunks = Object.entries(bundle).filter(
    (item): item is [string, Chunk] => item[1].type === "chunk",
  );
  // 固定入口集合直接由 FIXED_ENTRIES 生成，不依赖本次 bundle 是否包含该入口
  // （例如 sentry.js 由 vite.config.sentry.ts 单独构建，不在主构建的 bundle 里）。
  const fixedFiles = new Set<string>(FIXED_ENTRY_FILES);
  for (const [file, chunk] of chunks) {
    if (chunk.isEntry && FIXED_ENTRIES.has(chunk.name)) fixedFiles.add(file);
  }
  const urlBases = resolveCandidateBases(options.base ?? PRODUCTION_BASE);
  const activeBase = urlBases[0];

  const violations: string[] = [];
  for (const [file, chunk] of chunks) {
    const isFixed = fixedFiles.has(file);
    for (const dep of [...chunk.imports, ...chunk.dynamicImports]) {
      const referencesFixed = normalizeDepFiles(
        dep,
        file,
        activeBase,
        urlBases,
      ).some((normalized) => fixedFiles.has(normalized));
      if (isFixed || referencesFixed) violations.push(`${file} -> ${dep}`);
    }

    if (chunk.moduleIds) {
      for (const moduleId of chunk.moduleIds) {
        const cleanId = normalizeExecutableModuleId(moduleId);
        if (!cleanId) continue;
        for (const [entryName, source] of Object.entries(FIXED_ENTRY_SOURCES)) {
          if (
            (cleanId === source || cleanId.endsWith(`/${source}`)) &&
            !isOwnFixedEntry(file, chunk, entryName)
          ) {
            violations.push(`${file} -> ${source}`);
          }
        }
      }
    }
  }
  return violations;
}

/** 固定入口和其他 chunk 有任何一个方向的依赖就让构建失败 */
export function isolateFixedEntries(): Plugin {
  let base = PRODUCTION_BASE;
  return {
    name: "prts:isolate-fixed-entries",
    apply: "build",
    enforce: "post",
    configResolved(config) {
      base = config.base;
    },
    generateBundle(_, bundle) {
      const violations = fixedEntryViolations(bundle, { base });
      if (violations.length > 0)
        this.error(
          `固定文件名的入口必须自包含，也不能被其他 chunk 引用：${violations.join("、")}`,
        );
    },
  };
}
