// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { describe, expect, it, vi } from "vitest";

import {
  cacheControlFor,
  collectOwnedSubdirs,
  collectPublishFiles,
  deleteObjects,
  isPrunableArtifact,
  listPruneRemoteFiles,
  listRemoteFiles,
  remotePrefix,
} from "../../scripts/deploy/files";
import {
  collectTemplates,
  resolveCredentials,
} from "../../scripts/deploy/update";

const lastModified = "2026-12-01T00:00:00.000Z";

describe("standalone deployment", () => {
  it("publishes nested pages and assets, excluding wiki templates, metadata and symlinks", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "prts-deploy-"));
    try {
      for (const name of [
        "main.ABCDef12.js",
        "pages/StoryPlayer.html",
        "pages/nested/help.html",
        "templates/StoryPlayer.html",
        ".vite/manifest.json",
        ".DS_Store",
      ]) {
        fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
        fs.writeFileSync(path.join(dir, name), "test");
      }
      fs.symlinkSync(path.join(dir, "pages"), path.join(dir, "alias"));
      expect(collectPublishFiles(dir)).toEqual([
        "main.ABCDef12.js",
        "pages/StoryPlayer.html",
        "pages/nested/help.html",
      ]);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it.each([
    ["pages/StoryPlayer.html", "public, max-age=300"],
    ["Tooltip.js", "public, max-age=300"],
    [
      "nested/prts-design.min.Ab12_-CD.css",
      "public, max-age=31536000, immutable",
    ],
    ["main.Ab12_-CD.js.map", "public, max-age=31536000, immutable"],
  ])("sets cache policy for %s", (file, expected) => {
    expect(cacheControlFor(file)).toBe(expected);
  });

  it.each([
    ["CharList.Ab12Cd34.js", true],
    ["CharList.Ab12Cd34.js.map", true],
    ["立绘.CLwNcIqc.png", true],
    ["chunk.DPYNP2YP.js", true],
    ["chunk.D36W847_.js", true],
    ["legacy.3a9f0c1b.js", true],
    ["manual.original.js", false],
    ["logo.Original.png", false],
    ["logo.ORIGINAL.png", false],
    ["logo.backup01.png", false],
    ["logo.Backup01.png", false],
    ["logo.BACKUP01.png", false],
    ["logo.final_v2.png", false],
    ["manual.v1_0_rc1.js", false],
    ["logo.old_copy.png", false],
    ["logo.Old_Copy.png", false],
    ["logo.v1_0_234.png", false],
    ["logo.v1_final.png", false],
    ["logo.2026-091.png", false],
    ["logo.2026_bak.png", false],
    ["guide.20260901.pdf", false],
    ["pages/archive.20261001.html", false],
    ["Tooltip.js", false],
  ])("identifies prunable build artifact %s -> %s", (file, expected) => {
    expect(isPrunableArtifact(file)).toBe(expected);
  });

  it("normalizes the directory boundary and refuses a bucket-root prefix", () => {
    expect(remotePrefix("/widgets/production/")).toBe("widgets/production/");
    expect(remotePrefix("widgets/production")).toBe("widgets/production/");
    expect(() => remotePrefix("/")).toThrow("non-root directory");
  });

  it("lists nested objects across pages without a delimiter", async () => {
    const listV2 = vi
      .fn()
      .mockResolvedValueOnce({
        objects: [{ name: "widgets/production/old.js", lastModified }],
        isTruncated: true,
        nextContinuationToken: "next",
      })
      .mockResolvedValueOnce({
        objects: [{ name: "widgets/production/pages/Old.html", lastModified }],
        isTruncated: false,
      });
    expect(await listRemoteFiles({ listV2 }, "widgets/production/")).toEqual([
      { name: "widgets/production/old.js", lastModified },
      { name: "widgets/production/pages/Old.html", lastModified },
    ]);
    expect(listV2.mock.calls).toEqual([
      [{ prefix: "widgets/production/", "max-keys": 1000 }],
      [
        {
          prefix: "widgets/production/",
          "max-keys": 1000,
          "continuation-token": "next",
        },
      ],
    ]);
  });

  it("accepts an empty remote directory", async () => {
    const listV2 = vi.fn().mockResolvedValue({ isTruncated: false });
    expect(await listRemoteFiles({ listV2 }, "widgets/production/")).toEqual(
      [],
    );
  });

  it.each([undefined, "repeat"])(
    "aborts incomplete enumeration with token %s",
    async (token) => {
      const listV2 = vi.fn().mockResolvedValue({
        objects: [],
        isTruncated: true,
        nextContinuationToken: token,
      });
      await expect(
        listRemoteFiles({ listV2 }, "widgets/production/"),
      ).rejects.toThrow("without a new continuation token");
    },
  );

  it("only lists top-level objects and build-owned subdirectories during prune", async () => {
    const listV2 = vi
      .fn()
      .mockResolvedValueOnce({
        objects: [{ name: "widgets/production/old.js", lastModified }],
        isTruncated: false,
      })
      .mockResolvedValueOnce({
        objects: [{ name: "widgets/production/pages/Old.html", lastModified }],
        isTruncated: false,
      });

    const owned = collectOwnedSubdirs(["main.js", "pages/StoryPlayer.html"]);
    expect([...owned]).toEqual(["pages"]);
    expect(
      await listPruneRemoteFiles({ listV2 }, "widgets/production/", owned),
    ).toEqual([
      { name: "old.js", lastModified },
      { name: "pages/Old.html", lastModified },
    ]);
    expect(listV2.mock.calls).toEqual([
      [{ prefix: "widgets/production/", delimiter: "/", "max-keys": 1000 }],
      [{ prefix: "widgets/production/pages/", "max-keys": 1000 }],
    ]);
  });

  it("verifies every requested key is confirmed deleted by OSS deleteMulti", async () => {
    const deleteMulti = vi
      .fn()
      .mockResolvedValueOnce({
        deleted: [{ Key: "p/a.js" }, "p/b.js"],
      })
      .mockResolvedValueOnce({
        deleted: [{ Key: "p/a.js" }],
      });

    expect(await deleteObjects({ deleteMulti }, ["p/a.js", "p/b.js"])).toEqual([
      "p/a.js",
      "p/b.js",
    ]);
    await expect(
      deleteObjects({ deleteMulti }, ["p/a.js", "p/b.js"]),
    ).rejects.toThrow("未确认全部成功");
  });
});

describe("update script guards", () => {
  it("reads credentials from env or argv and throws when missing", () => {
    expect(
      resolveCredentials(["node", "update.ts"], {
        PRTS_USERNAME: "bot",
        PRTS_PASSWORD: "secret",
      }),
    ).toEqual({ username: "bot", password: "secret" });
    expect(
      resolveCredentials(["node", "update.ts", "cli-user", "cli-pass"], {}),
    ).toEqual({ username: "cli-user", password: "cli-pass" });
    expect(() => resolveCredentials(["node", "update.ts"], {})).toThrow(
      "缺少 Wiki 登录凭据",
    );
    expect(() =>
      resolveCredentials(["node", "update.ts", "only-user"], {}),
    ).toThrow("缺少 Wiki 登录凭据");
  });

  it("verifies expected templates exist, contain an executable entry script, and strips <head> tags", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "prts-templates-"));
    const base = "https://static.prts.wiki/widgets/production/";
    try {
      const moduleTag = `<script type="module" crossorigin src="${base}A.Ab12Cd34.js"></script>`;
      fs.writeFileSync(
        path.join(dir, "A.html"),
        `<includeonly><div id='root'></div><head>${moduleTag}</head></includeonly>`,
      );
      expect(collectTemplates(dir, ["A"])).toEqual([
        {
          title: "Widget:A",
          content: `<includeonly><div id='root'></div>${moduleTag}</includeonly>`,
        },
      ]);

      // 旧皮肤分流引导脚本（LEGACY_WIDGETS）必须检查 current.scripts 含新版入口，不能被 legacy.scripts 掩盖
      const validGate = `<includeonly><script>(function(a,s){})(document.currentScript, ${JSON.stringify({ current: { scripts: [`${base}CharList.BcLA3W8O.js`] }, legacy: { scripts: [`${base}CharList.Old12345.js`] } })});</script></includeonly>`;
      fs.writeFileSync(path.join(dir, "CharList.html"), validGate);
      expect(collectTemplates(dir, ["A", "CharList"])).toHaveLength(2);

      const missingCurrentGate = `<includeonly><script>(function(a,s){})(document.currentScript, ${JSON.stringify({ current: { scripts: [`${base}polyfills.BbWdZuy0.js`] }, legacy: { scripts: [`${base}CharList.Old12345.js`] } })});</script></includeonly>`;
      fs.writeFileSync(path.join(dir, "CharList.html"), missingCurrentGate);
      expect(() => collectTemplates(dir, ["A", "CharList"])).toThrow(
        "缺少可执行入口 <script> 标签",
      );
      fs.rmSync(path.join(dir, "CharList.html"));

      expect(() => collectTemplates(dir, ["A", "B"])).toThrow(
        "dist/templates 缺少模板：B.html",
      );

      fs.writeFileSync(
        path.join(dir, "B.html"),
        `<div><!--PRTS_SSR--></div><script type="module" src="${base}B.Ef56Gh78.js"></script>`,
      );
      expect(() => collectTemplates(dir, ["A", "B"])).toThrow(
        "未替换的预渲染占位符",
      );

      fs.writeFileSync(path.join(dir, "B.html"), "   ");
      expect(() => collectTemplates(dir, ["A", "B"])).toThrow("内容为空");

      for (const broken of [
        "<div>no script</div>",
        "<script></script>",
        `<!-- <script type="module" src="${base}B.Ef56Gh78.js"></script> -->`,
        `<script type="application/json">{"src":"${base}B.Ef56Gh78.js"}</script>`,
        `<script type="module" data-src="${base}B.Ef56Gh78.js"></script>`,
        `<script>/* import("${base}B.Ef56Gh78.js") */</script>`,
        `<script type="module" src="${base}polyfills.BbWdZuy0.js"></script>`,
      ]) {
        fs.writeFileSync(path.join(dir, "B.html"), broken);
        expect(() => collectTemplates(dir, ["A", "B"])).toThrow(
          "缺少可执行入口 <script> 标签",
        );
      }
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
