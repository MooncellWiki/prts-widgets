// @vitest-environment node
import path from "node:path";

import { build, type Plugin } from "vite";
import { describe, expect, it } from "vitest";

import {
  fixedEntryViolations,
  isolateFixedEntries,
  PRODUCTION_BASE,
} from "../scripts/build/fixed-entries";

const chunk = (
  name: string,
  {
    isEntry = false,
    imports = [],
    dynamicImports = [],
    moduleIds,
  }: {
    isEntry?: boolean;
    imports?: string[];
    dynamicImports?: string[];
    moduleIds?: string[];
  } = {},
) => ({
  type: "chunk" as const,
  name,
  isEntry,
  imports,
  dynamicImports,
  ...(moduleIds ? { moduleIds } : {}),
});

describe("fixedEntryViolations", () => {
  it("accepts self-contained fixed entries next to regular chunks", () => {
    expect(
      fixedEntryViolations({
        "Tooltip.js": chunk("Tooltip", {
          isEntry: true,
          moduleIds: ["/repo/src/entries/widgets/Tooltip.ts"],
        }),
        "CharList.aaaaaaaa.js": chunk("CharList", {
          isEntry: true,
          imports: ["vue.bbbbbbbb.js"],
        }),
        "vue.bbbbbbbb.js": chunk("vue"),
        "CharList.cccccccc.css": { type: "asset" },
      }),
    ).toEqual([]);
  });

  it("reports hashed chunks importing a fixed entry", () => {
    expect(
      fixedEntryViolations({
        "sentry.js": chunk("sentry", { isEntry: true }),
        "CharList.aaaaaaaa.js": chunk("CharList", {
          isEntry: true,
          imports: ["sentry.js"],
        }),
      }),
    ).toEqual(["CharList.aaaaaaaa.js -> sentry.js"]);
  });

  it("reports static and dynamic imports from a fixed entry", () => {
    expect(
      fixedEntryViolations({
        "Tooltip.js": chunk("Tooltip", {
          isEntry: true,
          imports: ["vendor.aaaaaaaa.js"],
          dynamicImports: ["lazy.bbbbbbbb.js"],
        }),
        "vendor.aaaaaaaa.js": chunk("vendor"),
        "lazy.bbbbbbbb.js": chunk("lazy"),
      }),
    ).toEqual([
      "Tooltip.js -> vendor.aaaaaaaa.js",
      "Tooltip.js -> lazy.bbbbbbbb.js",
    ]);
  });

  it("reports explicit references to separately built fixed entries absent from the bundle", () => {
    expect(
      fixedEntryViolations({
        "ArkSign.aaaaaaaa.js": chunk("ArkSign", {
          isEntry: true,
          imports: [
            "sentry.js",
            "./sentry.js?v=2",
            "../production/sentry.js",
            `${PRODUCTION_BASE}sentry.js`,
            `${PRODUCTION_BASE}sentry.js?v=1#hash`,
            `${PRODUCTION_BASE}sentry%2Ejs`,
            `${PRODUCTION_BASE}%73entry.js`,
            "//static.prts.wiki/widgets/production/Tooltip.js",
            "/widgets/production/sw.js",
          ],
          dynamicImports: [`${PRODUCTION_BASE}DisplayController.js`],
        }),
        "pages/StoryPlayer.bbbbbbbb.js": chunk("StoryPlayerPage", {
          isEntry: true,
          imports: ["../sentry.js"],
        }),
      }),
    ).toEqual([
      "ArkSign.aaaaaaaa.js -> sentry.js",
      "ArkSign.aaaaaaaa.js -> ./sentry.js?v=2",
      "ArkSign.aaaaaaaa.js -> ../production/sentry.js",
      `ArkSign.aaaaaaaa.js -> ${PRODUCTION_BASE}sentry.js`,
      `ArkSign.aaaaaaaa.js -> ${PRODUCTION_BASE}sentry.js?v=1#hash`,
      `ArkSign.aaaaaaaa.js -> ${PRODUCTION_BASE}sentry%2Ejs`,
      `ArkSign.aaaaaaaa.js -> ${PRODUCTION_BASE}%73entry.js`,
      "ArkSign.aaaaaaaa.js -> //static.prts.wiki/widgets/production/Tooltip.js",
      "ArkSign.aaaaaaaa.js -> /widgets/production/sw.js",
      `ArkSign.aaaaaaaa.js -> ${PRODUCTION_BASE}DisplayController.js`,
      "pages/StoryPlayer.bbbbbbbb.js -> ../sentry.js",
    ]);
  });

  it("does not misclassify unrelated hosts, prefixes, case, reserved encoding, or hashed chunks", () => {
    expect(
      fixedEntryViolations({
        "ArkSign.aaaaaaaa.js": chunk("ArkSign", {
          isEntry: true,
          imports: [
            "sentry.abcdefgh.js",
            "https://other.example/widgets/production/sentry.js",
            "//other.example/widgets/production/sentry.js",
            "https://static.prts.wiki/assets/sentry.js",
            "https://static.prts.wiki/widgets/production-backup/sentry.js",
            "https://static.prts.wiki/widgets/production/sub/sentry.js",
            "https://static.prts.wiki/widgets/production/sub%2Fsentry.js",
            "https://static.prts.wiki/widgets/production/Sentry.js",
            "/sentry.js",
            "/widgets/production-backup/sentry.js",
          ],
        }),
        "pages/StoryPlayer.bbbbbbbb.js": chunk("StoryPlayerPage", {
          isEntry: true,
          imports: ["./sentry.js", "../../sentry.js"],
        }),
      }),
    ).toEqual([]);
  });

  it("handles custom and relative build bases while still catching production URLs", () => {
    expect(
      fixedEntryViolations(
        {
          "ArkSign.aaaaaaaa.js": chunk("ArkSign", {
            isEntry: true,
            imports: [
              "/sentry.js",
              "../sentry.js",
              `${PRODUCTION_BASE}sentry.js`,
            ],
          }),
        },
        { base: "/" },
      ),
    ).toEqual([
      "ArkSign.aaaaaaaa.js -> /sentry.js",
      "ArkSign.aaaaaaaa.js -> ../sentry.js",
      `ArkSign.aaaaaaaa.js -> ${PRODUCTION_BASE}sentry.js`,
    ]);

    expect(
      fixedEntryViolations(
        {
          "ArkSign.aaaaaaaa.js": chunk("ArkSign", {
            isEntry: true,
            imports: ["/preview/sentry.js", "/sentry.js"],
          }),
        },
        { base: "/preview/" },
      ),
    ).toEqual(["ArkSign.aaaaaaaa.js -> /preview/sentry.js"]);

    expect(
      fixedEntryViolations(
        {
          "ArkSign.aaaaaaaa.js": chunk("ArkSign", {
            isEntry: true,
            imports: [
              "./sentry.js",
              "/sentry.js",
              `${PRODUCTION_BASE}sentry.js`,
            ],
          }),
          "pages/StoryPlayer.bbbbbbbb.js": chunk("StoryPlayerPage", {
            isEntry: true,
            imports: ["../../sentry.js"],
          }),
        },
        { base: "./" },
      ),
    ).toEqual([
      "ArkSign.aaaaaaaa.js -> ./sentry.js",
      `ArkSign.aaaaaaaa.js -> ${PRODUCTION_BASE}sentry.js`,
    ]);

    expect(
      fixedEntryViolations(
        {
          "ArkSign.aaaaaaaa.js": chunk("ArkSign", {
            isEntry: true,
            imports: [
              "https://cdn.example.com/widgets/sentry.js",
              "/widgets/production/sentry.js",
            ],
          }),
        },
        { base: "https://cdn.example.com/widgets" },
      ),
    ).toEqual([
      "ArkSign.aaaaaaaa.js -> https://cdn.example.com/widgets/sentry.js",
    ]);

    expect(
      fixedEntryViolations(
        {
          "ArkSign.aaaaaaaa.js": chunk("ArkSign", {
            isEntry: true,
            imports: ["/widgets/production/sentry.js"],
          }),
        },
        { base: "https://static.prts.wiki/widgets/preview/" },
      ),
    ).toEqual(["ArkSign.aaaaaaaa.js -> /widgets/production/sentry.js"]);
  });

  it("reports executable fixed entry source files bundled into other chunks but allows asset queries", () => {
    expect(
      fixedEntryViolations({
        "ArkSign.aaaaaaaa.js": chunk("ArkSign", {
          isEntry: true,
          moduleIds: [
            "/repo/src/entries/widgets/sentry.ts",
            "/repo/src/entries/widgets/sentry.ts?inline",
            "C:\\repo\\src\\entries\\widgets\\Tooltip.ts",
            "/repo/src/entries/widgets/sw.prts.ts?url",
            "/repo/src/entries/widgets/DisplayController.ts?raw",
          ],
        }),
        "Tooltip.js": chunk("Tooltip", {
          isEntry: true,
          moduleIds: [
            "/repo/src/entries/widgets/Tooltip.ts",
            "/repo/src/entries/widgets/sentry.ts",
          ],
        }),
      }),
    ).toEqual([
      "ArkSign.aaaaaaaa.js -> src/entries/widgets/sentry.ts",
      "ArkSign.aaaaaaaa.js -> src/entries/widgets/sentry.ts",
      "ArkSign.aaaaaaaa.js -> src/entries/widgets/Tooltip.ts",
      "Tooltip.js -> src/entries/widgets/sentry.ts",
    ]);
  });
});

function virtualEntry(
  code: string,
  extraModules: Record<string, string> = {},
): Plugin {
  const entryId = "\0virtual:entry";
  return {
    name: "test:virtual-entry",
    resolveId(id) {
      if (id === entryId) return entryId;
      if (id in extraModules) return id;
      return null;
    },
    load(id) {
      if (id === entryId) return code;
      if (id in extraModules) return extraModules[id];
      return null;
    },
  };
}

describe("isolateFixedEntries Vite integration", () => {
  const runVirtualBuild = (
    code: string,
    extraModules: Record<string, string> = {},
    base: string = PRODUCTION_BASE,
    external: string[] = [],
  ) =>
    build({
      configFile: false,
      logLevel: "silent",
      base,
      plugins: [virtualEntry(code, extraModules), isolateFixedEntries()],
      build: {
        write: false,
        rollupOptions: {
          input: { widget: "\0virtual:entry" },
          external,
          output: {
            entryFileNames: "[name].[hash].js",
            chunkFileNames: "[name].[hash].js",
          },
        },
      },
    });

  it("allows unrelated CDN imports and ordinary bundled modules", async () => {
    const helper = "\0virtual:helper";
    const result = await runVirtualBuild(
      `import { x } from "https://other.example/widgets/production/sentry.js";\nimport { y } from "${helper}";\nconsole.log(x, y);`,
      { [helper]: "export const y = Math.random();" },
    );
    const outputs = Array.isArray(result)
      ? result.flatMap((item) => item.output)
      : "output" in result
        ? result.output
        : [];
    expect(
      outputs
        .filter((item) => item.type === "chunk")
        .map((chunkItem) => chunkItem.name),
    ).toEqual(["widget"]);
  });

  it("fails when a widget explicitly imports production sentry.js", async () => {
    await expect(
      runVirtualBuild(
        `import { t } from "${PRODUCTION_BASE}sentry.js";\nconsole.log(t);`,
      ),
    ).rejects.toThrow(/固定文件名的入口必须自包含/);
  });

  it("fails when a widget imports percent-encoded production sentry.js", async () => {
    await expect(
      runVirtualBuild(
        `import { t } from "${PRODUCTION_BASE}sentry%2Ejs";\nconsole.log(t);`,
      ),
    ).rejects.toThrow(/固定文件名的入口必须自包含/);
  });

  it("fails when a widget re-exports from production sentry.js", async () => {
    await expect(
      runVirtualBuild(`export { t } from "${PRODUCTION_BASE}sentry.js";`),
    ).rejects.toThrow(/固定文件名的入口必须自包含/);
  });

  it("fails when a widget dynamically imports production sentry.js", async () => {
    await expect(
      runVirtualBuild(
        `console.log(() => import("${PRODUCTION_BASE}sentry.js"));`,
      ),
    ).rejects.toThrow(/固定文件名的入口必须自包含/);
  });

  it("respects custom base via configResolved", async () => {
    await expect(
      runVirtualBuild(
        'import { t } from "/preview/sentry.js";\nconsole.log(t);',
        {},
        "/preview/",
        ["/preview/sentry.js"],
      ),
    ).rejects.toThrow(/固定文件名的入口必须自包含/);
  });

  it("fails when a widget bundles a fixed entry source file", async () => {
    const fakeSentrySource = path.posix.resolve(
      "/virtual-repo/src/entries/widgets/sentry.ts",
    );
    await expect(
      runVirtualBuild(`import "${fakeSentrySource}";`, {
        [fakeSentrySource]: 'console.log("sentry init");',
      }),
    ).rejects.toThrow(/src\/entries\/widgets\/sentry\.ts/);
  });
});
