// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { describe, expect, it, vi } from "vitest";

import { discoverPages } from "../../build/pages";
import {
  emitStandalonePages,
  serveStandalonePages,
} from "../../build/plugins/standalone-pages";

const REPO_ROOT = path.resolve(import.meta.dirname, "../..");

describe("discoverPages", () => {
  it("discovers colocated standalone pages and ignores shared directories", () => {
    const pages = discoverPages(REPO_ROOT);

    expect(pages).toEqual([
      {
        name: "CommunicationChannel",
        inputName: "CommunicationChannelPage",
        html: "src/pages/CommunicationChannel/index.html",
        entry: "src/pages/CommunicationChannel/main.ts",
      },
      {
        name: "StageMap",
        inputName: "StageMapPage",
        html: "src/pages/StageMap/index.html",
        entry: "src/pages/StageMap/main.ts",
      },
      {
        name: "StoryPlayer",
        inputName: "StoryPlayerPage",
        html: "src/pages/StoryPlayer/index.html",
        entry: "src/pages/StoryPlayer/main.ts",
      },
    ]);
  });

  it("throws when a standalone page is missing main.ts", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "prts-pages-"));
    try {
      const pageDir = path.join(tmp, "src/pages/BrokenPage");
      fs.mkdirSync(pageDir, { recursive: true });
      fs.writeFileSync(path.join(pageDir, "index.html"), "<html></html>");

      expect(() => discoverPages(tmp)).toThrow("缺少入口文件");
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("throws when a standalone page directory name is invalid", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "prts-pages-"));
    try {
      const pageDir = path.join(tmp, "src/pages/bad-page");
      fs.mkdirSync(pageDir, { recursive: true });
      fs.writeFileSync(path.join(pageDir, "index.html"), "<html></html>");
      fs.writeFileSync(path.join(pageDir, "main.ts"), "");

      expect(() => discoverPages(tmp)).toThrow("非法独立页名称");
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});

describe("standalone page plugins", () => {
  const samplePages = [
    {
      name: "StageMap",
      inputName: "StageMapPage",
      html: "src/pages/StageMap/index.html",
      entry: "src/pages/StageMap/main.ts",
    },
    {
      name: "StoryPlayer",
      inputName: "StoryPlayerPage",
      html: "src/pages/StoryPlayer/index.html",
      entry: "src/pages/StoryPlayer/main.ts",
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
      "/src/pages/StoryPlayer/index.html?path=test.txt&debug",
    );

    const bare = { url: "/pages/StageMap.html" };
    middleware!(bare, {}, next);
    expect(bare.url).toBe("/src/pages/StageMap/index.html");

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
        '<link href="../shared/page.css"><script type="module" src="./main.ts"></script><a href="https://prts.wiki/"></a>',
        { path: "/src/pages/StageMap/index.html" },
      ),
    ).toBe(
      '<link href="/src/pages/shared/page.css"><script type="module" src="/src/pages/StageMap/main.ts"></script><a href="https://prts.wiki/"></a>',
    );
    expect(
      hook.handler('<script src="./main.ts"></script>', {
        path: "/other/index.html",
      }),
    ).toBe('<script src="./main.ts"></script>');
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
      "src/pages/StageMap/index.html": {
        type: "asset",
        fileName: "src/pages/StageMap/index.html",
        source: "<!doctype html><title>StageMap</title>",
      },
      "src/pages/StoryPlayer/index.html": {
        type: "asset",
        fileName: "src/pages/StoryPlayer/index.html",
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
      "构建产物里没有 src/pages/StageMap/index.html",
    );
  });
});
