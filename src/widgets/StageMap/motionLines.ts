import type { Vec2 } from "./level";
import type { MotionTrack } from "./motionPreview";

const cache = new WeakMap<MotionTrack, Vec2[][]>();

export function motionLines(track: MotionTrack): Vec2[][] {
  const known = cache.get(track);
  if (known) return known;
  const lines: Vec2[][] = [];
  let part: number | undefined, line: Vec2[] | undefined;
  for (let frame = 0; frame <= track.duration; frame++) {
    const sample = track.sample(frame);
    if (!sample) {
      line = undefined;
      continue;
    }
    const { pos, part: nextPart } = sample;
    if (!line || nextPart !== part) {
      lines.push((line = [pos]));
      part = nextPart;
      continue;
    }
    const last = line[line.length - 1];
    if (last.x === pos.x && last.y === pos.y) continue;
    const prev = line[line.length - 2];
    // 跨格时保留边界两侧采样，立体投影的台面高度可能不同。
    if (
      prev &&
      Math.round(prev.x) === Math.round(pos.x) &&
      Math.round(prev.y) === Math.round(pos.y)
    ) {
      const ax = last.x - prev.x,
        ay = last.y - prev.y,
        bx = pos.x - last.x,
        by = pos.y - last.y;
      // 只合并同向直线，不能把共线折返或实际转弯裁掉。
      const dot = ax * bx + ay * by;
      if (dot > 0 && Math.abs(ax * by - ay * bx) <= 1e-12 * dot) {
        line[line.length - 1] = pos;
        continue;
      }
    }
    line.push(pos);
  }
  cache.set(track, lines);
  return lines;
}
