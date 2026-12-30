// @vitest-environment node
import { describe, expect, it } from "vitest";

import {
  planPrune,
  referencedFiles,
  type PruneInput,
} from "../../scripts/deploy/prune-plan";
import {
  entryClosures,
  releaseFile,
  type ReleaseRecord,
} from "../../scripts/deploy/release";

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

/** 第 days 天前发布的一个版本，entries 省略时每个文件各自是一个入口 */
function release(
  days: number,
  files: string[],
  overrides: Partial<ReleaseRecord> = {},
): [string, ReleaseRecord] {
  const record: ReleaseRecord = {
    commit: `${String(days).padStart(7, "0")}aaaa`,
    status: "committed",
    publishedAt: daysAgo(days),
    committedAt: daysAgo(days),
    files,
    entries: Object.fromEntries(files.map((file) => [file, [file]])),
    ...overrides,
  };
  return [PREFIX + releaseFile(record), record];
}

const LEGACY = "Legacy.old00000.js";

/** 线上文件默认就是各版本和基线文件的并集，再加旧皮肤文件；上传时间都很旧，确保结论不靠它 */
function plan(
  releases: [string, ReleaseRecord][],
  overrides: Partial<PruneInput> = {},
) {
  const baseline = overrides.baseline ?? {
    recordedAt: daysAgo(400),
    files: [],
  };
  const names = new Set([
    LEGACY,
    ...baseline.files,
    ...releases.flatMap(([, { files }]) => files),
  ]);
  return planPrune({
    remote: [...names].map((name) => ({ name, lastModified: daysAgo(500) })),
    releases: new Map(releases),
    legacy: new Set([LEGACY]),
    managedPages: new Map([["A", page(releases.at(-1)![1].files[0])]]),
    otherPages: new Map(),
    prefix: PREFIX,
    now: NOW,
    ...overrides,
    baseline,
  });
}

describe("planPrune 删除条件", () => {
  it("被替换满 30 天才删，仍在当前版本里的共用文件不删", () => {
    const result = plan([
      release(60, ["A.v1.js", "vue.js"]),
      release(40, ["A.v2.js", "vue.js"]),
      release(10, ["A.v3.js", "vue.js"]),
    ]);
    // v1 在 40 天前被替换；v2 在 10 天前才被替换
    expect(result.files).toEqual(["A.v1.js"]);
    expect(result.records).toEqual([release(60, [])[0]]);
  });

  it("隔很久才发版时，刚下线的版本虽然很旧也不删", () => {
    expect(
      plan([release(90, ["A.v1.js"]), release(1, ["A.v2.js"])]).files,
    ).toEqual([]);
  });

  it("旧皮肤文件和它的 .map 不受日期影响", () => {
    const map = `${LEGACY}.map`;
    const result = plan([release(60, ["A.v1.js"]), release(40, ["A.v2.js"])], {
      remote: [LEGACY, map, "A.v1.js", "A.v2.js"].map((name) => ({
        name,
        lastModified: daysAgo(500),
      })),
    });
    expect(result.files).toEqual(["A.v1.js"]);
  });

  it("失败的发布在下一个完成的版本之后开始计退役", () => {
    const failed = release(50, ["A.failed.js"], {
      status: "pending",
      committedAt: undefined,
    });
    expect(
      plan([release(60, ["A.v1.js"]), failed, release(35, ["A.v2.js"])]).files,
    ).toEqual(["A.v1.js", "A.failed.js"]);
    // 后面没有完成的版本时，它可能正在发布，不能动
    expect(
      plan([release(60, ["A.v1.js"]), failed], {
        managedPages: new Map([["A", page("A.v1.js")]]),
      }).files,
    ).toEqual([]);
  });

  it("启用前的存量文件从登记基线那天起算", () => {
    const current = release(45, ["A.v1.js"]);
    const baseline = (days: number) => ({
      recordedAt: daysAgo(days),
      files: ["Old.js"],
    });
    expect(plan([current], { baseline: baseline(29) }).files).toEqual([]);
    expect(plan([current], { baseline: baseline(31) }).files).toEqual([
      "Old.js",
    ]);
  });

  it("来历不明的文件按上传时间算，并给出警告", () => {
    const result = plan([release(45, ["A.v1.js"])], {
      remote: [
        { name: LEGACY, lastModified: daysAgo(500) },
        { name: "A.v1.js", lastModified: daysAgo(45) },
        { name: "Stray.new.js", lastModified: daysAgo(5) },
        { name: "Stray.old.js", lastModified: daysAgo(50) },
      ],
    });
    expect(result.files).toEqual(["Stray.old.js"]);
    expect(result.warnings).toEqual([
      "Stray.new.js 没有发布记录，按上传时间计算",
      "Stray.old.js 没有发布记录，按上传时间计算",
    ]);
  });
});

describe("planPrune 线上引用", () => {
  it("页面停在旧版本时，连同动态加载的文件一起保留", () => {
    const old = release(
      90,
      ["A.v1.js", "common.v1.js", "three.v1.js", "bgm.v1.mp3", "B.v1.js"],
      {
        entries: {
          "A.v1.js": ["A.v1.js", "common.v1.js", "three.v1.js", "bgm.v1.mp3"],
          "B.v1.js": ["B.v1.js", "common.v1.js"],
        },
      },
    );
    const result = plan([old, release(60, ["A.v2.js", "B.v2.js"])], {
      // 页面源码里看不到 three 和音频
      managedPages: new Map([
        ["A", page("A.v1.js", "common.v1.js")],
        ["B", page("B.v2.js")],
      ]),
    });
    expect(result.files).toEqual(["B.v1.js"]);
    expect(result.records).toEqual([]);
  });

  it("其他 Widget 页面引用的文件保留并警告，早已失效的引用不影响清理", () => {
    const result = plan([release(60, ["A.v1.js"]), release(40, ["A.v2.js"])], {
      otherPages: new Map([
        ["DisplayController", page("A.v1.js", "gone.js")],
        ["Unrelated", "<div></div>"],
      ]),
    });
    expect(result.files).toEqual([]);
    expect(result.warnings).toEqual([
      "Widget:DisplayController 不归本仓库管理，但引用了 A.v1.js，保留",
    ]);
  });

  it("从普通标签和旧皮肤引导脚本里都能认出引用", () => {
    expect(
      referencedFiles(
        `${page("A.aaaaaaaa.js")}<script>f({"css":["https://static.prts.wiki/${PREFIX}style.bbbbbbbb.css"]})</script><img src="https://static.prts.wiki/other/x.js">`,
        PREFIX,
      ),
    ).toEqual(["A.aaaaaaaa.js", "style.bbbbbbbb.css"]);
  });
});

describe("planPrune 拿不准就中止", () => {
  const releases = [release(60, ["A.v1.js"]), release(40, ["A.v2.js"])];

  it.each<[string, Partial<PruneInput>, string]>([
    ["旧皮肤清单为空", { legacy: new Set() }, "旧皮肤清单是空的"],
    [
      "线上缺旧皮肤文件",
      { legacy: new Set([LEGACY, "Legacy.missing.js"]) },
      "线上缺少旧皮肤文件：Legacy.missing.js",
    ],
    [
      "读不到自己管理的页面",
      { managedPages: new Map([["A", undefined]]) },
      "读不到 Widget:A",
    ],
    [
      "页面引用的文件没有记录",
      { managedPages: new Map([["A", page("A.unknown.js")]]) },
      "Widget:A 引用的 A.unknown.js 没有发布记录",
    ],
    [
      "没有已完成的发布",
      { releases: new Map([release(5, ["A.v1.js"], { status: "pending" })]) },
      "没有已完成的发布记录",
    ],
  ])("%s", (_name, overrides, message) => {
    expect(() => plan(releases, overrides)).toThrow(message);
  });

  it("没有存量基线", () => {
    expect(() =>
      planPrune({
        remote: [],
        releases: new Map(releases),
        baseline: null,
        legacy: new Set([LEGACY]),
        managedPages: new Map(),
        otherPages: new Map(),
        prefix: PREFIX,
        now: NOW,
      }),
    ).toThrow("没有存量基线");
  });
});

describe("entryClosures", () => {
  it("收齐静态、动态依赖和资源，带上存在的 .map，循环引用不会卡住", () => {
    const manifest = {
      "a.html": {
        file: "A.js",
        isEntry: true,
        imports: ["_common"],
        dynamicImports: ["_three"],
        css: ["A.css"],
      },
      _common: { file: "common.js", imports: ["_three"] },
      _three: {
        file: "three.js",
        imports: ["_common"],
        assets: ["scene.glb"],
      },
    };
    expect(entryClosures(manifest, new Set(["A.js.map"]))).toEqual({
      "A.js": [
        "A.css",
        "A.js",
        "A.js.map",
        "common.js",
        "scene.glb",
        "three.js",
      ],
    });
  });
});
