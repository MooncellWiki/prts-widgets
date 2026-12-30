import { defineConfig } from "vitest/config";

// 构建产物检查，读 dist/，要先跑 pnpm build：pnpm test:dist
export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/bundle/**/*.spec.ts"],
  },
});
