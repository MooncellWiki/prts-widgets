// @vitest-environment node
import {
  dependencyViolations,
  layoutViolations,
} from "@tests/helpers/architecture";
import { describe, expect, it } from "vitest";

// 规则见 CONTRIBUTING「目录结构」。两份名单是存量问题，只减不增：修掉一条就删一条。
const KNOWN_LAYOUT: string[] = [
  "shared/utils/utils.ts：文件名要写明内容，不用 utils / common / helpers",
];

const KNOWN_DEPENDENCIES: string[] = [
  "apps/EquipList/ui/SubContainer.vue -> apps/CharList/model/assets：应用之间不能互相引用",
  "apps/EquipList/ui/filter/FilterChips.vue -> apps/CharList/model/assets：应用之间不能互相引用",
  "apps/NpcPortrait/data/resolve.ts -> apps/StoryAssetExplorer/data/resources：应用之间不能互相引用",
  "apps/StoryAssetExplorer/ui/ResourceDetail.vue -> apps/NpcPortrait/data/resolve：应用之间不能互相引用",
  "shared/composables/useHostTheme.ts -> hosts/wiki/night：shared 不能引用 hosts",
];

describe("架构", () => {
  it("目录与文件名符合约定", () => {
    expect(layoutViolations()).toEqual(KNOWN_LAYOUT);
  });

  it("依赖方向符合约定", () => {
    expect(dependencyViolations()).toEqual(KNOWN_DEPENDENCIES);
  });
});
