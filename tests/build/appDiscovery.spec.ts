// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { discoverApps, type Apps } from "../../build/apps";
import {
  buildAppHtml,
  resolveWidgetDevEntries,
} from "../../build/plugins/app-html";
import { prerenderShells } from "../../build/plugins/prerender-shells";
import { updateReadme } from "../../build/readme";

const REPO_ROOT = path.resolve(import.meta.dirname, "../..");
const apps: Apps = await discoverApps(REPO_ROOT);

type Hook = (this: unknown, ...args: never[]) => unknown;
const call = (hook: unknown, self: unknown, ...args: unknown[]) =>
  (hook as Hook).apply(self, args as never[]);

describe("discoverApps", () => {
  it("一个目录一个子应用，宿主按清单来", () => {
    expect(apps.widgets.length).toBeGreaterThanOrEqual(29);
    expect(apps.widgets.find(({ name }) => name === "HighShop")).toMatchObject({
      entry: "src/apps/HighShop/wiki.ts",
      component: "src/apps/HighShop/App.vue",
      html: "src/apps/HighShop/wiki.html",
      output: "templates/HighShop.html",
      prerender: false,
    });
    expect(
      apps.pages.map(({ name, inputName, output }) => [
        name,
        inputName,
        output,
      ]),
    ).toEqual(
      ["CommunicationChannel", "StageMap", "StoryPlayer"].map((name) => [
        name,
        `${name}Page`,
        `pages/${name}.html`,
      ]),
    );
  });

  describe("不合规时报错", () => {
    let root: string;
    beforeEach(() => {
      root = fs.mkdtempSync(path.join(os.tmpdir(), "prts-apps-"));
    });
    afterEach(() => {
      fs.rmSync(root, { recursive: true, force: true });
    });

    const manifest = (hosts: string) =>
      `export default { title: "测试", ${hosts} };`;

    it.each<[string, Record<string, string>, string]>([
      [
        "NoManifest",
        { "App.vue": "" },
        "缺少文件：src/apps/NoManifest/manifest.ts",
      ],
      ["NoHost", { "manifest.ts": manifest("") }, "没有声明任何宿主"],
      [
        "NoEntry",
        { "manifest.ts": manifest("wiki: {}"), "App.vue": "" },
        "缺少文件：src/apps/NoEntry/wiki.ts",
      ],
      [
        "NoPage",
        { "manifest.ts": manifest('page: { loading: "", noscript: "" }') },
        "缺少文件：src/apps/NoPage/page.ts",
      ],
      ["bad-name", {}, "非法子应用名称"],
    ])("%s", async (name, files, message) => {
      const dir = path.join(root, "src/apps", name);
      fs.mkdirSync(dir, { recursive: true });
      for (const [file, content] of Object.entries(files))
        fs.writeFileSync(path.join(dir, file), content);
      await expect(discoverApps(root)).rejects.toThrow(message);
    });

    it("独立页 inputName 与同名微件冲突时报错", async () => {
      const writeApp = (name: string, files: Record<string, string>) => {
        const dir = path.join(root, "src/apps", name);
        fs.mkdirSync(dir, { recursive: true });
        for (const [file, content] of Object.entries(files))
          fs.writeFileSync(path.join(dir, file), content);
      };
      writeApp("Foo", {
        "manifest.ts": manifest('page: { loading: "", noscript: "" }'),
        "page.ts": "",
      });
      writeApp("FooPage", {
        "manifest.ts": manifest("wiki: {}"),
        "wiki.ts": "",
        "App.vue": "",
      });
      await expect(discoverApps(root)).rejects.toThrow(
        "独立页入口名 FooPage（来自 Foo）与微件名冲突",
      );
    });
  });
});

describe("开发入口地址", () => {
  it("认当前地址和两种旧地址", () => {
    const { resolveId } = resolveWidgetDevEntries(apps.widgets, REPO_ROOT);
    const resolve = (id: string) => call(resolveId, null, id);
    const entry = (name: string) =>
      path.resolve(REPO_ROOT, `src/apps/${name}/wiki.ts`);

    expect(resolve("/widgets/CharList.ts")).toBe(entry("CharList"));
    expect(resolve("/widgets/HighShop.ts?t=123")).toBe(
      `${entry("HighShop")}?t=123`,
    );
    expect(resolve("/src/entries/widgets/MedalShowcase.ts")).toBe(
      entry("MedalShowcase"),
    );
    expect(resolve("/src/entries/CharList.ts")).toBe(entry("CharList"));
    expect(resolve("/widgets/DoesNotExist.ts")).toBeNull();
  });
});

describe("生成的 HTML", () => {
  const [source, output] = buildAppHtml(
    {
      widgets: [
        {
          name: "A",
          entry: "src/apps/A/wiki.ts",
          component: "src/apps/A/App.vue",
          prerender: false,
          html: "src/apps/A/wiki.html",
          source: "<p>A</p>",
          output: "templates/A.html",
        },
      ],
      pages: [],
    },
    "/repo",
  );

  it("像真实文件一样被解析和读取，其他路径不管", () => {
    expect(call(source.resolveId, null, "src/apps/A/wiki.html")).toBe(
      "/repo/src/apps/A/wiki.html",
    );
    expect(call(source.load, null, "/repo/src/apps/A/wiki.html")).toBe(
      "<p>A</p>",
    );
    expect(call(source.resolveId, null, "src/apps/B/wiki.html")).toBeNull();
    expect(call(source.load, null, "/repo/src/apps/A/wiki.ts")).toBeNull();
  });

  it("产物移到 dist/templates，构建漏掉时报错", () => {
    const bundle: Record<string, unknown> = {
      "src/apps/A/wiki.html": { type: "asset", source: "built" },
    };
    const emitted: unknown[] = [];
    const context = { emitFile: (file: unknown) => emitted.push(file) };
    call(output.generateBundle, context, {}, bundle);
    expect(bundle).toEqual({});
    expect(emitted).toEqual([
      { type: "asset", fileName: "templates/A.html", source: "built" },
    ]);
    expect(() => call(output.generateBundle, context, {}, {})).toThrow(
      "构建产物里没有 src/apps/A/wiki.html",
    );
  });
});

describe("预渲染登记表", () => {
  it("只收声明了 prerender 的子应用，带上初始 props", () => {
    const { load, resolveId } = prerenderShells([
      { name: "A", component: "src/apps/A/App.vue", prerender: true },
      { name: "B", component: "src/apps/B/App.vue", prerender: false },
      {
        name: "C",
        component: "src/apps/C/App.vue",
        prerender: { props: { id: "" } },
      },
    ]);
    const id = call(resolveId, null, "virtual:prerender-shells");
    expect(call(load, null, id)).toBe(`import A from "/src/apps/A/App.vue";
import C from "/src/apps/C/App.vue";
export const shells = {
  A: { component: A, props: {} },
  C: { component: C, props: {"id":""} },
};
`);
  });

  it("改用清单之前预渲染的都还在", () => {
    expect(
      apps.widgets
        .filter(({ prerender }) => prerender !== false)
        .map(({ name }) => name),
    ).toEqual(
      expect.arrayContaining([
        "BaseSkillList",
        "CVList",
        "EnemiesListV2",
        "EquipList",
        "GachaSimulatorV2",
        "HrCalculator",
        "MedalList",
        "MemoryList",
      ]),
    );
  });
});

describe("README", () => {
  it("子应用列表是最新的（不是的话运行 pnpm readme）", () => {
    const readme = fs.readFileSync(path.join(REPO_ROOT, "README.md"), "utf8");
    expect(updateReadme(readme, apps)).toBe(readme);
  });
});
