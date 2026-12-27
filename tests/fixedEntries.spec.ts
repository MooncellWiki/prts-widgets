import { describe, expect, it } from "vitest";

import { fixedEntryViolations } from "../scripts/build/fixed-entries";

const chunk = (
  name: string,
  {
    isEntry = false,
    imports = [],
    dynamicImports = [],
  }: {
    isEntry?: boolean;
    imports?: string[];
    dynamicImports?: string[];
  } = {},
) => ({ type: "chunk" as const, name, isEntry, imports, dynamicImports });

describe("fixedEntryViolations", () => {
  it("accepts self-contained fixed entries next to regular chunks", () => {
    expect(
      fixedEntryViolations({
        "Tooltip.js": chunk("Tooltip", { isEntry: true }),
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
});
