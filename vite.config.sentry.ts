import legacy from "@vitejs/plugin-legacy";
import { defineConfig } from "vite";

import {
  BROWSER_TARGET,
  isolateFixedEntries,
} from "./scripts/build/fixed-entries.ts";

// sentry.js 单独构建，排在主构建之后、写进同一个 dist。
// 它和小部件都用到类字段降级的 helper，而一次构建里同一个模块只会落在一个 chunk：
// 放在一起，不是小部件反过来 import sentry.js，就是 sentry.js 依赖带 hash 的 chunk。
export default defineConfig({
  base: "https://static.prts.wiki/widgets/production",
  plugins: [
    // 只用来把浏览器基线换算成 build.target，不产出 polyfills
    legacy({ modernTargets: BROWSER_TARGET, renderLegacyChunks: false }),
    isolateFixedEntries(),
  ],
  build: {
    minify: "oxc",
    sourcemap: true,
    emptyOutDir: false,
    rollupOptions: {
      input: { sentry: "src/entries/widgets/sentry.ts" },
      // 保留 sentry.ts 里过渡用的导出，Vite 默认会丢掉入口的导出
      preserveEntrySignatures: "strict",
      output: {
        sourcemapBaseUrl: "https://static.prts.wiki/widgets/production/",
        codeSplitting: false,
        entryFileNames: "[name].js",
      },
    },
  },
});
