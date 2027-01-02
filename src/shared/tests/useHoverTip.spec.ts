import { describe, expect, it } from "vitest";

import { positionTip } from "@/shared/composables/useHoverTip";

describe("positionTip", () => {
  it("centers the tooltip above the anchor when space permits", () => {
    expect(
      positionTip(
        { left: 200, width: 40, top: 120, bottom: 140 },
        100,
        30,
        600,
        640,
      ),
    ).toEqual({ left: 170, top: 84 });
  });

  it("clamps within horizontal margins near viewport edges", () => {
    expect(
      positionTip(
        { left: 10, width: 20, top: 120, bottom: 140 },
        160,
        30,
        360,
        640,
      ),
    ).toEqual({ left: 8, top: 84 });
    expect(
      positionTip(
        { left: 330, width: 20, top: 120, bottom: 140 },
        160,
        30,
        360,
        640,
      ),
    ).toEqual({ left: 192, top: 84 });
  });

  it("never clamps left negative when the tooltip exceeds the padded viewport", () => {
    // 360px 视口留 8px 边距最多 344px；气泡略宽时居中不偏左
    expect(
      positionTip(
        { left: 300, width: 20, top: 120, bottom: 140 },
        350,
        30,
        360,
        640,
      ),
    ).toEqual({ left: 5, top: 84 });
    // 气泡比整个视口还宽时贴左边缘（0），不出现负坐标裁切
    expect(
      positionTip(
        { left: 300, width: 20, top: 120, bottom: 140 },
        380,
        30,
        360,
        640,
      ),
    ).toEqual({ left: 0, top: 84 });
  });

  it("flips below the anchor when there is not enough room above and below fits", () => {
    expect(
      positionTip(
        { left: 100, width: 40, top: 20, bottom: 40 },
        100,
        30,
        360,
        640,
      ),
    ).toEqual({ left: 70, top: 46 });
  });

  it("keeps a tall tooltip above when only the top margin is tight and below would clip", () => {
    // 回归用例（360×640 视口，ItemList border-box 下长文案气泡高度 291px）：
    // 放上方 top=3 可完整显示，不再因不足 8px 留白而盲目翻到下方导致底部裁切
    expect(
      positionTip(
        { left: 130, width: 100, top: 300, bottom: 400 },
        340,
        291,
        360,
        640,
      ),
    ).toEqual({ left: 10, top: 3 });
  });

  it.each([
    // [desc, anchorTop, anchorBottom, tipHeight, expectedTop]
    ["上方恰好留够 8px margin", 300, 400, 286, 8],
    ["上方留白不足、下方留白足够时翻到下方", 300, 320, 291, 326],
    ["两侧 margin 都不足、只有下方能完整显示", 240, 340, 291, 346],
    ["上方需压缩 gap 才能完整显示时贴顶不裁切", 300, 400, 298, 0],
    ["下方需压缩 gap 才能完整显示时贴底不裁切", 240, 340, 298, 342],
    ["小数高度贴底时向下取整不突破视口底边", 240, 343.75, 290.25, 349],
    ["两侧都放不下、上方空间更大时贴顶", 300, 400, 320, 0],
    ["两侧都放不下、下方空间更大时贴底", 240, 340, 320, 320],
    ["两侧都放不下且空间相等时优先上方", 270, 370, 320, 0],
    ["气泡与视口等高时贴顶", 300, 400, 640, 0],
  ])(
    "keeps tooltip inside the viewport vertically: %s",
    (_desc, anchorTop, anchorBottom, tipHeight, expectedTop) => {
      const result = positionTip(
        { left: 130, width: 100, top: anchorTop, bottom: anchorBottom },
        340,
        tipHeight,
        360,
        640,
      );
      expect(result.top).toBe(expectedTop);
      expect(result.top).toBeGreaterThanOrEqual(0);
      expect(result.top + tipHeight).toBeLessThanOrEqual(640);
    },
  );

  it("clamps top to 0 when the tooltip is taller than the viewport", () => {
    expect(
      positionTip(
        { left: 130, width: 100, top: 300, bottom: 400 },
        340,
        700,
        360,
        640,
      ),
    ).toEqual({ left: 10, top: 0 });
  });
});
