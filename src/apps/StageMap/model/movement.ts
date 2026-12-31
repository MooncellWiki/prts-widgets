import { gridOf, type Steering } from "./routes";

import type { Vec2, GridPos, RouteData } from "./level";
import type { PathGrid } from "./pathfinding";

// 与计算器 engine.js 的 float32 上下文保持相同运算次序。
// 在每个运算符处取整，不能只在写入帧坐标时取整。
const f = Math.fround;
const plus = (a: number, b: number) => f(f(a) + f(b));
const minus = (a: number, b: number) => f(f(a) - f(b));
const times = (a: number, b: number) => f(f(a) * f(b));
const divide = (a: number, b: number) => f(f(a) / f(b));
export const dt = 69905 / 2 ** 21;
export const zero: Vec2 = { x: 0, y: 0 };
export const add = (a: Vec2, b: Vec2) => ({
  x: plus(a.x, b.x),
  y: plus(a.y, b.y),
});
export const sub = (a: Vec2, b: Vec2) => ({
  x: minus(a.x, b.x),
  y: minus(a.y, b.y),
});
export const mul = (a: Vec2, b: number) => ({
  x: times(a.x, b),
  y: times(a.y, b),
});
const div = (a: Vec2, b: number) => ({ x: divide(a.x, b), y: divide(a.y, b) });
const dot = (a: Vec2, b: Vec2) => plus(times(a.x, b.x), times(a.y, b.y));
export const norm = (a: Vec2) => f(Math.sqrt(dot(a, a)));
export function unit(a: Vec2) {
  const len = norm(a);
  return len > f(0.00001) ? div(a, len) : zero;
}
function clamp(a: Vec2, max: number) {
  const len = norm(a);
  return len > 0 && dot(a, a) > times(max, max) ? mul(div(a, len), max) : a;
}

export function effectiveSpeed(attribute: number, multiplier: number) {
  if (multiplier === 0) return 0;
  return times(
    Math.max(f(0.1), divide(attribute * multiplier, multiplier)),
    multiplier,
  );
}

/** LegacyRandom。每张地图一个流；零范围也消耗一对 XY。 */
export class MapSpawnRandom {
  private samples = new Int32Array(56);
  private first = 0;
  private second = 31;
  constructor(seed: number) {
    let previous = (161803398 - (Math.abs(seed) | 0)) | 0,
      next = 1;
    this.samples[55] = previous;
    for (let i = 1; i < 55; i++) {
      const slot = (21 * i) % 55;
      this.samples[slot] = next;
      next = this.subtract(previous, next);
      previous = this.samples[slot];
    }
    for (let pass = 0; pass < 4; pass++)
      for (let i = 1; i <= 55; i++)
        this.samples[i] = this.subtract(
          this.samples[i],
          this.samples[1 + ((i + 30) % 55)],
        );
  }
  private subtract(a: number, b: number) {
    const difference = (a - b) | 0;
    return difference < 0 ? difference + 2147483647 : difference;
  }
  private axis(range = 0) {
    this.first = (this.first % 55) + 1;
    this.second = (this.second % 55) + 1;
    const sample = this.subtract(
      this.samples[this.first],
      this.samples[this.second],
    );
    this.samples[this.first] = sample;
    const r = f(range);
    return minus(times(f(sample * (1 / 2147483647)), plus(r, r)), r);
  }
  offset(route: RouteData): Vec2 {
    return {
      x: this.axis(route.spawnRandomRange?.x),
      y: this.axis(route.spawnRandomRange?.y),
    };
  }
}

const priority = [
  [0, 1],
  [1, 1],
  [1, 0],
  [1, -1],
  [0, -1],
  [-1, -1],
  [-1, 0],
  [-1, 1],
];
const center = ({ row, col }: GridPos) => ({ x: col, y: row });
function baseAvoid(grid: PathGrid, cursor: Vec2, foot: Vec2, width: number) {
  const tile = gridOf(cursor);
  if (!grid.passable(tile, "WALK")) {
    let nearest = Infinity,
      best = zero;
    for (const [x, y] of priority) {
      if (!grid.passable({ col: tile.col + x, row: tile.row + y }, "WALK"))
        continue;
      const length = norm({ x, y });
      if (length < nearest) {
        nearest = length;
        best = { x, y };
      }
    }
    return unit(best);
  }
  let sum = zero;
  for (let dx = -1; dx <= 1; dx++)
    for (let dy = -1; dy <= 1; dy++) {
      if (!dx && !dy) continue;
      const at = { col: tile.col + dx, row: tile.row + dy };
      if (
        !grid.board.tile(at.row, at.col) ||
        (grid.passable(at, "WALK") && !grid.obstacle(at))
      )
        continue;
      const v = sub(
        { x: plus(foot.x, times(dx, width)), y: foot.y },
        center(tile),
      );
      const x = times(minus(Math.max(times(v.x, dx), 0), 0.25), Math.abs(dx));
      const y = times(minus(Math.max(times(v.y, dy), 0), 0.25), Math.abs(dy));
      if (!dx || !dy) {
        if (x > 0 || y > 0) sum = add(sum, { x: -x * dx, y: -y * dy });
      } else if (x > 0 && y > 0) {
        const avg = divide(plus(x, y), 2);
        sum = add(sum, { x: -avg * dx, y: -avg * dy });
      }
    }
  return unit(sum);
}

/** 方向光标决定邻格，脚点和半身宽决定避障量，最后去除沿前进方向的分量。 */
export function avoidance(
  grid: PathGrid,
  cursor: Vec2,
  foot: Vec2,
  direction: Vec2,
  velocity: Vec2,
  speed: number,
  width: number,
) {
  const middle = baseAvoid(grid, cursor, foot, width);
  const forward = unit(direction);
  const lateral = sub(middle, mul(forward, dot(middle, forward)));
  return mul(
    lateral,
    Math.max(speed > 0 ? divide(norm(velocity), speed) : 0, 0.5),
  );
}

export function steer(
  velocity: Vec2,
  direction: Vec2,
  avoid: Vec2,
  { speed, factor, maxForce }: Steering,
) {
  const desired = mul(direction, speed);
  const acceleration = clamp(
    add(mul(sub(desired, velocity), factor), avoid),
    maxForce,
  );
  return clamp(add(velocity, mul(acceleration, dt)), speed);
}

export function displace(
  grid: PathGrid,
  pos: Vec2,
  velocity: Vec2,
  mode: RouteData["motionMode"],
) {
  let delta = mul(velocity, dt);
  const from = gridOf(pos),
    to = gridOf(add(pos, delta));
  if (
    (from.row !== to.row || from.col !== to.col) &&
    !grid.passable(to, mode)
  ) {
    const toward = unit(sub(center(to), pos));
    delta = sub(delta, mul(mul(toward, dot(delta, toward)), 2));
  }
  return add(pos, delta);
}
