// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { discoverApps } from "../../build/apps";
import {
  emitStandalonePages,
  serveStandalonePages,
} from "../../build/plugins/standalone-pages";
import {
  emitWidgetTemplates,
  resolveWidgetDevEntries,
} from "../../build/plugins/widget-templates";

const REPO_ROOT = path.resolve(import.meta.dirname, "../..");

describe("discoverApps", () => {
  it("一个目录一个子应用，按文件认出两种宿主", () => {
    const { widgets, pages } = discoverApps(REPO_ROOT);

    expect(widgets).toHaveLength(29);
    expect(widgets.find(({ name }) => name === "HighShop")).toEqual({
      name: "HighShop",
      entry: "src/apps/HighShop/wiki.ts",
      template: "src/apps/HighShop/template.html",
    });
    expect(pages).toEqual(
      ["CommunicationChannel", "StageMap", "StoryPlayer"].map((name) => ({
        name,
        inputName: `${name}Page`,
        html: `src/apps/${name}/page.html`,
        entry: `src/apps/${name}/page.ts`,
      })),
    );
  });

  describe("目录不合规时报错", () => {
    let root: string;
    beforeEach(() => {
      root = fs.mkdtempSync(path.join(os.tmpdir(), "prts-apps-"));
    });
    afterEach(() => {
      fs.rmSync(root, { recursive: true, force: true });
    });

    it.each([
      ["Broken", ["template.html"], "缺少入口文件：src/apps/Broken/wiki.ts"],
      ["Broken", ["page.html"], "缺少入口文件：src/apps/Broken/page.ts"],
      ["Empty", ["App.vue"], "没有任何宿主"],
      ["bad-name", ["template.html", "wiki.ts"], "非法子应用名称"],
    ])("%s 只有 %j", (name, files, message) => {
      const dir = path.join(root, "src/apps", name);
      fs.mkdirSync(dir, { recursive: true });
      for (const file of files) fs.writeFileSync(path.join(dir, file), "");
      expect(() => discoverApps(root)).toThrow(message);
    });
  });
});

describe("widget template & dev entry plugins", () => {
  it("resolves canonical and legacy dev entry URLs", () => {
    const { widgets } = discoverApps(REPO_ROOT);
    const plugin = resolveWidgetDevEntries(widgets, REPO_ROOT);
    const resolveId = plugin.resolveId as (id: string) => string | null;

    expect(resolveId("/widgets/CharList.ts")).toBe(
      path.resolve(REPO_ROOT, "src/apps/CharList/wiki.ts"),
    );
    expect(resolveId("/widgets/HighShop.ts?t=123")).toBe(
      `${path.resolve(REPO_ROOT, "src/apps/HighShop/wiki.ts")}?t=123`,
    );
    expect(resolveId("/src/entries/widgets/MedalShowcase.ts")).toBe(
      path.resolve(REPO_ROOT, "src/apps/MedalShowcase/wiki.ts"),
    );
    expect(resolveId("/src/entries/CharList.ts")).toBe(
      path.resolve(REPO_ROOT, "src/apps/CharList/wiki.ts"),
    );
    expect(resolveId("/widgets/DoesNotExist.ts")).toBeNull();
  });

  it("remaps colocated widget templates to dist/templates/<Name>.html", () => {
    const widgets = [
      {
        name: "CharList",
        entry: "src/apps/CharList/wiki.ts",
        template: "src/apps/CharList/template.html",
      },
      {
        name: "HighShop",
        entry: "src/apps/HighShop/wiki.ts",
        template: "src/apps/HighShop/template.html",
      },
    ];
    const plugin = emitWidgetTemplates(widgets);
    const generateBundle = plugin.generateBundle as (
      this: {
        emitFile: (file: {
          type: "asset";
          fileName: string;
          source: string;
        }) => void;
      },
      options: unknown,
      bundle: Record<
        string,
        { type: "asset"; fileName: string; source: string }
      >,
    ) => void;

    const bundle: Record<
      string,
      { type: "asset"; fileName: string; source: string }
    > = {
      "src/apps/CharList/template.html": {
        type: "asset",
        fileName: "src/apps/CharList/template.html",
        source: "<includeonly>char</includeonly>",
      },
      "src/apps/HighShop/template.html": {
        type: "asset",
        fileName: "src/apps/HighShop/template.html",
        source: "<includeonly>shop</includeonly>",
      },
    };
    const emitted: Array<{ type: "asset"; fileName: string; source: string }> =
      [];

    generateBundle.call(
      {
        emitFile(file) {
          emitted.push(file);
        },
      },
      {},
      bundle,
    );

    expect(Object.keys(bundle)).toEqual([]);
    expect(emitted).toEqual([
      {
        type: "asset",
        fileName: "templates/CharList.html",
        source: "<includeonly>char</includeonly>",
      },
      {
        type: "asset",
        fileName: "templates/HighShop.html",
        source: "<includeonly>shop</includeonly>",
      },
    ]);
  });
});

describe("standalone page plugins", () => {
  const samplePages = [
    {
      name: "StageMap",
      inputName: "StageMapPage",
      html: "src/apps/StageMap/page.html",
      entry: "src/apps/StageMap/page.ts",
    },
    {
      name: "StoryPlayer",
      inputName: "StoryPlayerPage",
      html: "src/apps/StoryPlayer/page.html",
      entry: "src/apps/StoryPlayer/page.ts",
    },
  ];

  it("rewrites /pages/<Name>.html dev routes and resolves relative HTML asset paths", () => {
    const plugin = serveStandalonePages(samplePages);
    type Middleware = (
      req: { url?: string },
      res: unknown,
      next: () => void,
    ) => void;
    let middleware: Middleware | undefined;
    const configureServer = plugin.configureServer as (server: {
      middlewares: { use: (fn: Middleware) => void };
    }) => void;
    configureServer({
      middlewares: {
        use(fn) {
          middleware = fn;
        },
      },
    });

    const next = vi.fn();
    const withQuery = { url: "/pages/StoryPlayer.html?path=test.txt&debug" };
    middleware!(withQuery, {}, next);
    expect(withQuery.url).toBe(
      "/src/apps/StoryPlayer/page.html?path=test.txt&debug",
    );

    const bare = { url: "/pages/StageMap.html" };
    middleware!(bare, {}, next);
    expect(bare.url).toBe("/src/apps/StageMap/page.html");

    const unknown = { url: "/pages/Unknown.html?x=1" };
    middleware!(unknown, {}, next);
    expect(unknown.url).toBe("/pages/Unknown.html?x=1");
    expect(next).toHaveBeenCalledTimes(3);

    const hook = plugin.transformIndexHtml as {
      order: string;
      handler: (html: string, ctx: { path: string }) => string;
    };
    expect(hook.order).toBe("pre");
    expect(
      hook.handler(
        '<link href="../../hosts/page/page.css"><script type="module" src="./page.ts"></script><a href="https://prts.wiki/"></a>',
        { path: "/src/apps/StageMap/page.html" },
      ),
    ).toBe(
      '<link href="/src/hosts/page/page.css"><script type="module" src="/src/apps/StageMap/page.ts"></script><a href="https://prts.wiki/"></a>',
    );
    expect(
      hook.handler('<script src="./page.ts"></script>', {
        path: "/other/index.html",
      }),
    ).toBe('<script src="./page.ts"></script>');
  });

  it("remaps colocated standalone pages to dist/pages/<Name>.html", () => {
    const plugin = emitStandalonePages(samplePages);
    const generateBundle = plugin.generateBundle as (
      this: {
        emitFile: (file: {
          type: "asset";
          fileName: string;
          source: string;
        }) => void;
      },
      options: unknown,
      bundle: Record<
        string,
        { type: "asset"; fileName: string; source: string }
      >,
    ) => void;

    const bundle: Record<
      string,
      { type: "asset"; fileName: string; source: string }
    > = {
      "src/apps/StageMap/page.html": {
        type: "asset",
        fileName: "src/apps/StageMap/page.html",
        source: "<!doctype html><title>StageMap</title>",
      },
      "src/apps/StoryPlayer/page.html": {
        type: "asset",
        fileName: "src/apps/StoryPlayer/page.html",
        source: "<!doctype html><title>StoryPlayer</title>",
      },
    };
    const emitted: Array<{ type: "asset"; fileName: string; source: string }> =
      [];

    generateBundle.call(
      {
        emitFile(file) {
          emitted.push(file);
        },
      },
      {},
      bundle,
    );

    expect(Object.keys(bundle)).toEqual([]);
    expect(emitted).toEqual([
      {
        type: "asset",
        fileName: "pages/StageMap.html",
        source: "<!doctype html><title>StageMap</title>",
      },
      {
        type: "asset",
        fileName: "pages/StoryPlayer.html",
        source: "<!doctype html><title>StoryPlayer</title>",
      },
    ]);
  });

  it("throws when an expected standalone page asset is missing from bundle", () => {
    const plugin = emitStandalonePages(samplePages);
    const generateBundle = plugin.generateBundle as (
      this: {
        emitFile: (file: {
          type: "asset";
          fileName: string;
          source: string;
        }) => void;
      },
      options: unknown,
      bundle: Record<
        string,
        { type: "asset"; fileName: string; source: string }
      >,
    ) => void;

    expect(() => generateBundle.call({ emitFile() {} }, {}, {})).toThrow(
      "构建产物里没有 src/apps/StageMap/page.html",
    );
  });
});
