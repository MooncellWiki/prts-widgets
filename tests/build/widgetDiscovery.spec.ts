// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { describe, expect, it } from "vitest";

import {
  emitWidgetTemplates,
  resolveWidgetDevEntries,
} from "../../build/plugins/widget-templates";
import { discoverWidgets } from "../../build/widgets";

const REPO_ROOT = path.resolve(import.meta.dirname, "../..");

describe("discoverWidgets", () => {
  it("discovers all single-widget and multi-widget colocated definitions", () => {
    const widgets = discoverWidgets(REPO_ROOT);
    const byName = new Map(widgets.map((widget) => [widget.name, widget]));

    expect(widgets).toHaveLength(29);
    expect(byName.get("CharList")).toEqual({
      name: "CharList",
      dir: "CharList",
      entry: "src/widgets/CharList/entry.ts",
      template: "src/widgets/CharList/template.html",
    });
    expect(byName.get("HighShop")).toEqual({
      name: "HighShop",
      dir: "Shop",
      entry: "src/widgets/Shop/HighShop.entry.ts",
      template: "src/widgets/Shop/HighShop.template.html",
    });
    expect(byName.get("MedalShowcase")).toEqual({
      name: "MedalShowcase",
      dir: "MedalList",
      entry: "src/widgets/MedalList/MedalShowcase.entry.ts",
      template: "src/widgets/MedalList/MedalShowcase.template.html",
    });
  });

  it("throws when a template is missing its paired entry file", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "prts-widgets-"));
    try {
      const widgetDir = path.join(tmp, "src/widgets/BrokenWidget");
      fs.mkdirSync(widgetDir, { recursive: true });
      fs.writeFileSync(path.join(widgetDir, "template.html"), "<div></div>");

      expect(() => discoverWidgets(tmp)).toThrow("缺少入口文件");
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});

describe("widget template & dev entry plugins", () => {
  it("resolves canonical and legacy dev entry URLs for both single and multi widgets", () => {
    const widgets = discoverWidgets(REPO_ROOT);
    const plugin = resolveWidgetDevEntries(widgets, REPO_ROOT);
    const resolveId = plugin.resolveId as (id: string) => string | null;

    expect(resolveId("/widgets/CharList.ts")).toBe(
      path.resolve(REPO_ROOT, "src/widgets/CharList/entry.ts"),
    );
    expect(resolveId("/widgets/HighShop.ts?t=123")).toBe(
      `${path.resolve(REPO_ROOT, "src/widgets/Shop/HighShop.entry.ts")}?t=123`,
    );
    expect(resolveId("/src/entries/widgets/MedalShowcase.ts")).toBe(
      path.resolve(REPO_ROOT, "src/widgets/MedalList/MedalShowcase.entry.ts"),
    );
    expect(resolveId("/src/entries/CharList.ts")).toBe(
      path.resolve(REPO_ROOT, "src/widgets/CharList/entry.ts"),
    );
    expect(resolveId("/widgets/DoesNotExist.ts")).toBeNull();
  });

  it("remaps colocated widget templates to dist/templates/<Name>.html", () => {
    const widgets = [
      {
        name: "CharList",
        dir: "CharList",
        entry: "src/widgets/CharList/entry.ts",
        template: "src/widgets/CharList/template.html",
      },
      {
        name: "HighShop",
        dir: "Shop",
        entry: "src/widgets/Shop/HighShop.entry.ts",
        template: "src/widgets/Shop/HighShop.template.html",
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
      "src/widgets/CharList/template.html": {
        type: "asset",
        fileName: "src/widgets/CharList/template.html",
        source: "<includeonly>char</includeonly>",
      },
      "src/widgets/Shop/HighShop.template.html": {
        type: "asset",
        fileName: "src/widgets/Shop/HighShop.template.html",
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
