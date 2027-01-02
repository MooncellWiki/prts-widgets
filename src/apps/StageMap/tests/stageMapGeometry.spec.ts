import { describe, expect, it, vi } from "vitest";

import { motionLines } from "@/apps/StageMap/model/motionLines";
import type { MotionTrack } from "@/apps/StageMap/model/motionPreview";

const point = (x: number, y: number, part = 0) => ({ pos: { x, y }, part });
const track = (frames: ReturnType<MotionTrack["sample"]>[]): MotionTrack => ({
  duration: frames.length - 1,
  sample: vi.fn((f) => frames[f]),
});

describe("模拟轨迹线", () => {
  it("不人为圆滑转弯，保留折返；相同逐帧轨迹只采样一次", () => {
    const frames = [
      point(0, 0),
      point(0, 0),
      point(0.1, 0),
      point(0.2, 0),
      point(0.1, 0),
      point(0.8, 0.1),
      point(0.65, 0.4),
      point(0.65, 1),
    ];
    const t = track(frames),
      lines = motionLines(t);
    expect(lines).toEqual([
      [frames[0].pos, ...frames.slice(3).map((f) => f.pos)],
    ]);
    expect(motionLines(t)).toBe(lines);
    expect(t.sample).toHaveBeenCalledTimes(frames.length);
  });
  it("传送或不可见帧分段，即使前后是同一个格心也不连线", () => {
    const t = track([
      point(0, 0),
      point(1, 0),
      point(5, 0, 1),
      point(6, 0, 1),
      null,
      point(6, 0, 1),
      point(6, 1, 1),
    ]);
    expect(motionLines(t)).toEqual([
      [
        { x: 0, y: 0 },
        { x: 1, y: 0 },
      ],
      [
        { x: 5, y: 0 },
        { x: 6, y: 0 },
      ],
      [
        { x: 6, y: 0 },
        { x: 6, y: 1 },
      ],
    ]);
  });
  it("跨格时保留边界两侧的原始点，供立体投影采样台面高度", () => {
    const frames = [
      point(0, 0),
      point(0.2, 0),
      point(0.49, 0),
      point(0.51, 0),
      point(0.8, 0),
      point(1, 0),
    ];
    expect(motionLines(track(frames))).toEqual([
      [frames[0].pos, frames[2].pos, frames[3].pos, frames[5].pos],
    ]);
  });
  it("停留期间不产生虚假移动，不可见轨迹不补直线", () => {
    expect(motionLines(track([null, null]))).toEqual([]);
    expect(motionLines(track([point(4, 3), point(4, 3), point(4, 3)]))).toEqual(
      [[{ x: 4, y: 3 }]],
    );
  });
});
