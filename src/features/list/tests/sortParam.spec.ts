import { describe, expect, it } from "vitest";

import { formatSortParam, parseSortParam } from "../sortParam";

const isKey = (key: string): key is "hp" | "atk" => ["hp", "atk"].includes(key);

describe("排序参数", () => {
  it.each([
    ["hp-a", { key: "hp", dir: 1 }],
    ["atk-d", { key: "atk", dir: -1 }],
  ] as const)("%s 可以来回转换", (value, sort) => {
    expect(parseSortParam(value, isKey)).toEqual(sort);
    expect(formatSortParam(sort)).toBe(value);
  });

  it.each(["", "hp", "hp-x", "hp-a-d", "def-a", "-a"])(
    "认不出 %j 时不排序",
    (value) => {
      expect(parseSortParam(value, isKey)).toBeUndefined();
    },
  );
});
