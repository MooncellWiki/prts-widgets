// @vitest-environment node
import {
  dependencyViolations,
  layoutViolations,
} from "@tests/helpers/architecture";
import { describe, expect, it } from "vitest";

// 规则见 CONTRIBUTING「目录结构」
describe("架构", () => {
  it("目录与文件名符合约定", () => {
    expect(layoutViolations()).toEqual([]);
  });

  it("依赖方向符合约定", () => {
    expect(dependencyViolations()).toEqual([]);
  });
});
