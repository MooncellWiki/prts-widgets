import path from "node:path";

import legacy from "@vitejs/plugin-legacy";

import {
  BROWSER_TARGET,
  FIXED_ENTRY_SOURCES,
  isolateFixedEntries,
  PRODUCTION_BASE,
} from "./fixed-entries.ts";
import { tippyNamespace } from "./plugins/tippy-namespace.ts";

import type { InlineConfig } from "vite";

const ROOT_DIR = path.resolve(import.meta.dirname, "..");

/**
 * 全站脚本（src/site/）的构建配置，一个入口构建一次，写进主构建的 dist/。
 *
 * 站内按固定文件名引用它们，产物必须自包含：一次构建里同一个模块只会落在一个 chunk，和小部件放在一起，
 * 公用的代码就会被抽成带 hash 的共享文件，发版清理之后缓存里的旧脚本会指向已删除的文件。
 * 单独构建时用到什么就打进自己的文件，可以放心引用 src/shared、src/hosts 里的代码。
 */
export function siteBuildConfig(name: string): InlineConfig {
  const source = FIXED_ENTRY_SOURCES[name];
  if (!source) throw new Error(`未知的全站脚本：${name}`);

  return {
    configFile: false,
    root: ROOT_DIR,
    base: PRODUCTION_BASE,
    resolve: {
      alias: [{ find: "@", replacement: path.join(ROOT_DIR, "src") }],
    },
    plugins: [
      // 只用来把浏览器基线换算成 build.target，不产出 polyfills
      legacy({ modernTargets: BROWSER_TARGET, renderLegacyChunks: false }),
      tippyNamespace(),
      isolateFixedEntries(),
    ],
    build: {
      minify: "oxc",
      sourcemap: true,
      emptyOutDir: false,
      rollupOptions: {
        input: { [name]: source },
        // sentry.ts 里过渡用的导出要保留，Vite 默认会丢掉入口的导出
        preserveEntrySignatures: "strict",
        output: {
          sourcemapBaseUrl: PRODUCTION_BASE,
          codeSplitting: false,
          entryFileNames: "[name].js",
        },
      },
    },
  };
}
