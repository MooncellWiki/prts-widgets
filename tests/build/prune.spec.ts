// @vitest-environment node
import { describe, expect, it } from "vitest";

import {
  planPrune,
  referencedFiles,
  type PruneInput,
} from "../../scripts/deploy/prune-plan";

const PREFIX = "widgets/production/";
const NOW = new Date("2026-12-31T00:00:00.000Z");
const daysAgo = (days: number) =>
  new Date(NOW.getTime() - days * 86_400_000).toISOString();

const page = (...files: string[]) =>
  files
    .map(
      (file) =>
        `<script type="module" src="https://static.prts.wiki/${PREFIX}${file}"></script>`,
    )
    .join("\n");

const LEGACY = "Legacy.D2fCD57O.js";

function plan(
  remoteEntries: Array<readonly [name: string, days: number]>,
  overrides: Partial<PruneInput> = {},
  contents: Record<string, string> = {},
) {
  const remote = [
    { name: LEGACY, lastModified: daysAgo(500) },
    ...remoteEntries.map(([name, days]) => ({
      name,
      lastModified: daysAgo(days),
    })),
  ];
  return planPrune({
    remote,
    legacy: new Set([LEGACY]),
    managedPages: new Map([["A", page("A.Ab12Cd34.js")]]),
    otherPages: new Map(),
    standalonePages: new Map(),
    readFile: async (file) => contents[file] ?? "",
    prefix: PREFIX,
    now: NOW,
    ...overrides,
  });
}

describe("planPrune 删除条件", () => {
  it("只删严格超过 30 天且未被引用的构建产物；固定文件、HTML 与手工文件永不删", async () => {
    const result = await plan([
      ["A.Ab12Cd34.js", 500],
      ["A.DeAd1234.js", 31],
      ["A.DeAd1234.js.map", 31],
      ["A.Eq30Ab12.js", 30],
      ["A.Nw29Cd34.js", 29],
      ["A.Nw29Cd34.js.map", 29],
      ["sentry.js", 500],
      ["sentry.js.map", 500],
      ["Tooltip.js", 500],
      ["pages/StoryPlayer.html", 500],
      ["pages/archive.20261001.html", 500],
      ["manual.original.js", 500],
      ["logo.Original.png", 500],
      ["logo.backup01.png", 500],
      ["logo.v1_0_234.png", 500],
      ["guide.20260901.pdf", 500],
      ["manual-note.txt", 500],
    ]);
    expect(result.files).toEqual(["A.DeAd1234.js", "A.DeAd1234.js.map"]);
  });

  it("旧皮肤文件及其 .map 与传递依赖不受日期影响", async () => {
    const result = await plan(
      [
        ["A.Ab12Cd34.js", 10],
        [`${LEGACY}.map`, 500],
        ["legacy-dep.Bc34Ef56.js", 500],
        ["legacy-bg.Gh78Ij90.png", 500],
        ["Stale.Kl12Mn34.js", 40],
      ],
      {},
      {
        [LEGACY]: 'import("./legacy-dep.Bc34Ef56.js");',
        "legacy-dep.Bc34Ef56.js": 'const bg="./legacy-bg.Gh78Ij90.png";',
      },
    );
    expect(result.files).toEqual(["Stale.Kl12Mn34.js"]);
  });

  it("即使很久未发版，当前线上页面及其动态依赖与资源一律保留（含引号错配、空格、括号与大写后缀）", async () => {
    const result = await plan(
      [
        ["A.Ab12Cd34.js", 120],
        ["A.Ab12Cd34.js.map", 120],
        ["A.Ab12Cd34.css", 120],
        ["three.Dy22Nm33.js", 120],
        ["three.Dy22Nm33.js.map", 120],
        ["My File.5pyhBoXc.js", 120],
        ["Esc File.5pyhBoXc.js", 120],
        ["Css File.5pyhBoXc.png", 120],
        ["LOADER.JS", 120],
        ["deep.Dp12Qr34.js", 120],
        ["icon(1).5pyhBoXc.png", 120],
        ["hi.CD2fABc3.png", 120],
        ["scene.Gl33Bx44.glb", 120],
        ["font.Fn44Tx55.woff2", 120],
        ["unused.Ol55Du66.js", 120],
      ],
      {
        managedPages: new Map([
          [
            "A",
            `${page("A.Ab12Cd34.js", "A.Ab12Cd34.css")}<img srcset="https://static.prts.wiki/${PREFIX}icon(1).5pyhBoXc.png, https://static.prts.wiki/${PREFIX}hi.CD2fABc3.png 2x"><img srcset="https://static.prts.wiki/${PREFIX}icon(1).5pyhBoXc.png 2x, hi.CD2fABc3.png">`,
          ],
        ]),
      },
      {
        "A.Ab12Cd34.js":
          'const s="don\'t";const a=\'"\';import("./My File.5pyhBoXc.js");import("./Esc\\u0020File.5pyhBoXc.js");import(`./three.Dy22Nm33.js`)',
        "My File.5pyhBoXc.js": 'import("./LOADER.JS");',
        "LOADER.JS": 'import("./deep.Dp12Qr34.js");',
        "three.Dy22Nm33.js":
          'import("./A.Ab12Cd34.js");const u="./scene.Gl33Bx44.glb";',
        "A.Ab12Cd34.css":
          'src:url("./font.Fn44Tx55.woff2");background:url(./Css\\ File.5pyhBoXc.png)',
      },
    );
    expect(result.files).toEqual(["unused.Ol55Du66.js"]);
  });

  it("独立页支持相对路径、无 hash 中间脚本与 URL 编码的中文/空格资源名", async () => {
    const result = await plan(
      [
        ["A.Ab12Cd34.js", 10],
        ["pages/StoryPlayer.html", 90],
        ["StoryPage.Sp11Xy22.js", 90],
        ["loader.js", 90],
        ["deep.Dp12Qr34.js", 90],
        ["立绘.CLwNcIqc.png", 90],
        ["My File.5pyhBoXc.png", 90],
        ["OldPage.Op11Zx22.js", 90],
      ],
      {
        standalonePages: new Map([
          [
            "pages/StoryPlayer.html",
            `<script type="module" src="../StoryPage.Sp11Xy22.js"></script>`,
          ],
        ]),
      },
      {
        "StoryPage.Sp11Xy22.js":
          'import("./loader.js");console.log(`https://static.prts.wiki/widgets/production/%E7%AB%8B%E7%BB%98.CLwNcIqc.png`,`https://static.prts.wiki/widgets/production/My%20File.5pyhBoXc.png`);',
        "loader.js": 'import("./deep.Dp12Qr34.js");',
      },
    );
    expect(result.files).toEqual(["OldPage.Op11Zx22.js"]);
  });

  it("其他 Widget 页面引用的文件连同其动态依赖一起保留并警告，失效引用不影响清理", async () => {
    const result = await plan(
      [
        ["A.Ab12Cd34.js", 10],
        ["Other.Ot11Ab22.js", 60],
        ["three.Th22Cd33.js", 60],
        ["bgm.Bg33Ef44.mp3", 60],
        ["Stale.St44Gh55.js", 60],
      ],
      {
        otherPages: new Map([
          ["CustomWidget", page("Other.Ot11Ab22.js", "gone.DeAd0000.js")],
          ["Unrelated", "<div></div>"],
        ]),
      },
      {
        "Other.Ot11Ab22.js":
          'import("./three.Th22Cd33.js");const a="./bgm.Bg33Ef44.mp3";',
      },
    );
    expect(result.files).toEqual(["Stale.St44Gh55.js"]);
    expect(result.warnings).toEqual([
      "Widget:CustomWidget 不归本仓库管理，但引用了 Other.Ot11Ab22.js，保留（含其依赖）",
    ]);
  });

  it("从普通标签、含空格/括号路径和旧皮肤引导脚本里都能认出引用，且不会把 .json 误认成 .js", () => {
    expect(
      referencedFiles(
        `${page("A.Ab12Cd34.js")}<img src="https://static.prts.wiki/${PREFIX}icon(1).5pyhBoXc.png"><img src="https://static.prts.wiki/${PREFIX}My File.5pyhBoXc.png"><script>f({"css":["https://static.prts.wiki/${PREFIX}style.Ef56Gh78.css"]})</script><a href="https://static.prts.wiki/${PREFIX}meta.json"></a><img src="https://static.prts.wiki/other/x.js">`,
        PREFIX,
      ),
    ).toEqual([
      "A.Ab12Cd34.js",
      "icon(1).5pyhBoXc.png",
      "style.Ef56Gh78.css",
      "My File.5pyhBoXc.png",
    ]);
  });
});

describe("planPrune 拿不准就中止", () => {
  const baseRemote: Array<readonly [string, number]> = [["A.Ab12Cd34.js", 10]];

  it.each<[string, Partial<PruneInput>, string]>([
    ["旧皮肤清单为空", { legacy: new Set() }, "旧皮肤清单是空的"],
    [
      "线上缺旧皮肤文件",
      { legacy: new Set([LEGACY, "Legacy.Ms11Ab22.js"]) },
      "线上缺少旧皮肤文件：Legacy.Ms11Ab22.js",
    ],
    [
      "读不到自己管理的页面",
      { managedPages: new Map([["A", undefined]]) },
      "读不到 Widget:A",
    ],
    [
      "受管页面没有任何发布引用",
      { managedPages: new Map([["A", "<div>empty</div>"]]) },
      "Widget:A 没有引用任何当前发布文件",
    ],
    [
      "受管页面引用的文件在 OSS 上不存在",
      { managedPages: new Map([["A", page("Missing.Ms11Ab22.js")]]) },
      "Widget:A 引用的 Missing.Ms11Ab22.js 在 OSS 上不存在",
    ],
    [
      "读不到独立页 HTML",
      { standalonePages: new Map([["pages/StageMap.html", undefined]]) },
      "读不到独立页 pages/StageMap.html",
    ],
    [
      "独立页引用的文件在 OSS 上不存在",
      {
        standalonePages: new Map([
          ["pages/StageMap.html", page("Missing.Ms22Cd33.js")],
        ]),
      },
      "独立页 pages/StageMap.html 引用的 Missing.Ms22Cd33.js 在 OSS 上不存在",
    ],
    [
      "读取依赖文件失败",
      {
        readFile: async () => {
          throw new Error("OSS 503");
        },
      },
      "OSS 503",
    ],
  ])("%s", async (_name, overrides, message) => {
    await expect(plan(baseRemote, overrides)).rejects.toThrow(message);
  });

  it("OSS 修改时间非法时中止", async () => {
    await expect(
      planPrune({
        remote: [
          { name: LEGACY, lastModified: daysAgo(500) },
          { name: "A.Ab12Cd34.js", lastModified: daysAgo(10) },
          { name: "Bad.Bd11Ef22.js", lastModified: "not-a-date" },
        ],
        legacy: new Set([LEGACY]),
        managedPages: new Map([["A", page("A.Ab12Cd34.js")]]),
        otherPages: new Map(),
        standalonePages: new Map(),
        readFile: async () => "",
        prefix: PREFIX,
        now: NOW,
      }),
    ).rejects.toThrow("OSS 对象 Bad.Bd11Ef22.js 缺少有效的修改时间");
  });
});
