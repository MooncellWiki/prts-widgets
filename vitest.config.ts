import path from "node:path";

import vue from "@vitejs/plugin-vue";
import { defineConfig } from "vitest/config";

import { discoverApps } from "./build/apps.ts";
import { prerenderShells } from "./build/plugins/prerender-shells.ts";

const { widgets } = await discoverApps(import.meta.dirname);

export default defineConfig({
  plugins: [vue(), prerenderShells(widgets)],
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "./src"),
      "@tests": path.resolve(import.meta.dirname, "./tests"),
    },
  },
  test: {
    environment: "happy-dom",
    include: ["src/**/tests/**/*.spec.ts", "tests/**/*.spec.ts"],
    // 构建产物检查走 pnpm test:dist（要先构建），不进普通单测
    // 全语料回归走 pnpm test:story-log（独立配置），不进普通单测
    exclude: [
      "**/node_modules/**",
      "tests/bundle/**",
      "src/engines/story-player/tests/story-log-corpus.spec.ts",
    ],
  },
});
