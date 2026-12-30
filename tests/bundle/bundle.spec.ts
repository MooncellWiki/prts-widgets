// @vitest-environment node
import { describe, expect, it } from "vitest";

import { FIXED_ENTRIES } from "../../build/fixed-entries";

import { BUDGETS } from "./budgets";
import {
  entries,
  entriesLoading,
  htmlFiles,
  jsFiles,
  pageResetStylesheets,
  relativeImports,
  sourcesOf,
} from "./dist";

// 分包规则写错时构建照样成功，只是每个页面默默多下载几百 KB，所以这里直接检查产物。
// 先 pnpm build，再 pnpm test:dist。
describe("分包", () => {
  it("只有仍在用 naive-ui 的微件加载它（名单只减不增）", () => {
    expect(entriesLoading("naive-ui")).toEqual([
      "AudioPlayerV2",
      "GachaSimulatorV2",
      "ISEvent",
      "MedalList",
      "PenguinWidget",
      "SOExpCalc",
      "XbMapViewer",
    ]);
  });

  // 分组会递归带走依赖：common 里任何一个文件引用了它们，就等于每个页面都要下载
  it("每页都加载的 common 里没有组件库和 Pinia Colada", () => {
    const heavy = sourcesOf("common").filter((source) =>
      /node_modules\/(?:@pinia\/colada|naive-ui|@mooncellwiki\/prts-design-vue)\//.test(
        source,
      ),
    );
    expect(heavy).toEqual([]);
  });

  it("不用 PRTS Design 组件的微件不加载它", () => {
    const loading = entriesLoading("prts-design");
    const without = [...entries.keys()].filter(
      (name) => !loading.includes(name),
    );
    expect(without.sort()).toEqual([
      "AudioPlayerV2",
      "GachaSimulatorV2",
      "ISEvent",
      "PenguinWidget",
      "SOExpCalc",
      "SkinGalleryV2",
      "SkinShop",
      "XbMapViewer",
    ]);
  });

  it("只有列表类微件加载列表组件", () => {
    expect(entriesLoading("list")).toEqual([
      "BaseSkillList",
      "CharList",
      "EnemiesListV2",
      "EquipList",
      "ItemList",
      "MemoryList",
      "StoryAssetExplorer",
    ]);
  });

  it("只用 pinia 的一览不加载 Pinia Colada", () => {
    const loading = entriesLoading("pinia-colada");
    expect(loading).not.toContain("CharList");
    expect(loading).not.toContain("ItemList");
  });

  it("vendor 里有 JS，不会退化成纯 CSS 块（否则原子类会盖掉小部件样式）", () => {
    expect(sourcesOf("vendor")).toContainEqual(
      expect.stringContaining("node_modules/mitt/"),
    );
  });
});

describe("体积上限", () => {
  it("每个入口都有上限", () => {
    expect(Object.keys(BUDGETS).sort()).toEqual([...entries.keys()].sort());
  });

  it.each([...entries])("%s 首屏 JS 不超过上限", (name, load) => {
    expect(load.js).toBeLessThanOrEqual(BUDGETS[name].js);
    expect(load.files).toBeLessThanOrEqual(BUDGETS[name].files);
  });
});

describe("样式", () => {
  it("独立页的整页重置样式存在，且只由独立页加载", () => {
    expect(pageResetStylesheets).not.toEqual([]);
    const leaked = htmlFiles("templates").filter(({ stylesheets }) =>
      stylesheets.some((css) => pageResetStylesheets.includes(css)),
    );
    expect(leaked.map(({ file }) => file)).toEqual([]);
  });

  it("预渲染注入的 css-render 样式排在构建样式之前", () => {
    const misplaced = htmlFiles("templates").filter(({ html }) => {
      const injected = html.indexOf("<style cssr-id");
      const linked = html.indexOf('<link rel="stylesheet"');
      return injected !== -1 && linked !== -1 && injected > linked;
    });
    expect(misplaced.map(({ file }) => file)).toEqual([]);
  });
});

describe("固定文件名的入口", () => {
  const fixedFiles = [...FIXED_ENTRIES].map((name) => `${name}.js`);

  it.each(fixedFiles)("%s 自包含", (file) => {
    expect(jsFiles).toContain(file);
    expect(relativeImports(file)).toEqual([]);
  });

  it("不被其他文件引用", () => {
    const importers = jsFiles.filter((file) =>
      relativeImports(file).some((dep) =>
        fixedFiles.includes(dep.replace(/^\.\//, "")),
      ),
    );
    expect(importers).toEqual([]);
  });
});
