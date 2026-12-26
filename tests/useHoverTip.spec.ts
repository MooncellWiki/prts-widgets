import { describe, expect, it } from "vitest";

import { positionTip } from "../src/utils/useHoverTip";

describe("positionTip", () => {
  it("centers the tooltip above the anchor when space permits", () => {
    expect(
      positionTip(
        { left: 200, width: 40, top: 120, bottom: 140 },
        100,
        30,
        600,
      ),
    ).toEqual({ left: 170, top: 84 });
  });

  it("clamps within horizontal margins near viewport edges", () => {
    expect(
      positionTip({ left: 10, width: 20, top: 120, bottom: 140 }, 160, 30, 360),
    ).toEqual({ left: 8, top: 84 });
    expect(
      positionTip(
        { left: 330, width: 20, top: 120, bottom: 140 },
        160,
        30,
        360,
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
      ),
    ).toEqual({ left: 5, top: 84 });
    // 气泡比整个视口还宽时贴左边缘（0），不出现负坐标裁切
    expect(
      positionTip(
        { left: 300, width: 20, top: 120, bottom: 140 },
        380,
        30,
        360,
      ),
    ).toEqual({ left: 0, top: 84 });
  });

  it("flips below the anchor when there is not enough room above", () => {
    expect(
      positionTip({ left: 100, width: 40, top: 20, bottom: 40 }, 100, 30, 360),
    ).toEqual({ left: 70, top: 46 });
  });
});
