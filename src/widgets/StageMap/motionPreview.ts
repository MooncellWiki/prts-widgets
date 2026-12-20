import {
  samePos,
  type Board,
  type CheckpointData,
  type GridPos,
  type RouteData,
  type Vec2,
} from "./level";
import {
  add,
  sub,
  mul,
  norm,
  unit,
  dt as DT,
  steer,
  displace,
  avoidance,
  zero as ZERO,
} from "./movement";
import { isValid, PathGrid, type NextMap } from "./pathfinding";
import { gridOf, RoutePlanner, type Steering } from "./routes";

/** 单实例最多预估十分钟；巡逻、驻留、无法到达的终点不代表已经退场。 */
export const MAX_MOTION_FRAMES = 18_000;
const SNAPSHOT_BUDGET = 256;
const SNAPSHOT_INTERVAL = Math.ceil(MAX_MOTION_FRAMES / (SNAPSHOT_BUDGET - 1));

/** 以逻辑帧计，total 为进入该次等待时实际还需等待的帧数。 */
export interface WaitCountdown {
  remaining: number;
  total: number;
}

export interface MotionTrack {
  /** 包含此帧。到达终点的那一帧仍可采样；空路线为 0。 */
  duration: number;
  sample: (ageFrame: number) => {
    pos: Vec2;
    part: number;
    wait?: WaitCountdown;
    stopIndex?: number;
  } | null;
}
export interface MotionOptions {
  kind: "enemy" | "cursor";
  steering?: Steering;
  /** 创建、波次开始、片段开始在同一条时间轴上的绝对帧（分支可用自己的时间轴）。 */
  startFrame: number;
  waveStartFrame: number;
  fragmentStartFrame: number;
  /** 秒；调用方已处理出生地块对 prefab 延时的修正。 */
  bornDelay?: number;
  spawnRandomOffset?: Vec2;
  footOffset?: Vec2;
  halfBodyWidth?: number;
  avoidance?: boolean;
  /** 调用方按全局逻辑帧提供部署/撤退事件；撤退当帧仍在场。 */
  obstacles?: readonly RouteObstacle[];
  attractions?: readonly Attraction[];
}

export interface Attraction {
  tile: GridPos;
  startFrame: number;
  endFrame: number;
  endOrder?: "MOVE_FIRST" | "ATTRACTED_FIRST";
}

export interface RouteObstacle {
  tile: GridPos;
  deployFrame: number;
  retreatFrame?: number | null;
}

const point = (tile: GridPos, offset = ZERO): Vec2 =>
  add({ x: tile.col, y: tile.row }, offset);
const distance = (a: Vec2, b: Vec2) => Math.hypot(a.x - b.x, a.y - b.y);
const finite = (n: number, fallback = 0) => (Number.isFinite(n) ? n : fallback);
const validAge = (f: number, end: number) =>
  Number.isSafeInteger(f) && f >= 0 && f <= end;
const inBounds = (board: Board, p: Vec2) =>
  p.x >= -0.5 &&
  p.x <= board.width - 0.5 &&
  p.y >= -0.5 &&
  p.y <= board.height - 0.5;

/** 最后一个 frame <= f 的记录（轨迹非空且从零开始）。 */
function atFrame<T extends { frame: number }>(items: T[], f: number): T {
  let lo = 0,
    hi = items.length;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >>> 1;
    if (items[mid].frame <= f) lo = mid;
    else hi = mid;
  }
  return items[lo];
}

interface Move {
  kind: "move";
  tile: GridPos;
  pos: Vec2;
  radius: number;
  map: NextMap;
}
type Action =
  | Move
  | { kind: "hide" }
  | { kind: "appear"; pos: Vec2 }
  | { kind: "wait"; ticks: number; deadline: number | null; stopIndex: number };

const waitTicks = (cp: CheckpointData) =>
  Math.max(0, Math.round(finite(cp.time) / DT));

/** 绝对等待的截止帧转成实例年龄。保留预览上限以外的真实截止帧供倒计时使用。 */
function waitDeadline(cp: CheckpointData, opts: MotionOptions) {
  let origin: number;
  switch (cp.type) {
    case "WAIT_FOR_PLAY_TIME":
      origin = 0;
      break;
    case "WAIT_CURRENT_WAVE_TIME":
      origin = opts.waveStartFrame;
      break;
    case "WAIT_CURRENT_FRAGMENT_TIME":
      origin = opts.fragmentStartFrame;
      break;
    default:
      return null;
  }
  const age =
    Math.round(finite(origin)) -
    Math.round(finite(opts.startFrame)) +
    waitTicks(cp) +
    1;
  return Math.max(1, age);
}

function actionsFor(
  planner: RoutePlanner,
  route: RouteData,
  opts: MotionOptions,
) {
  const move = (tile: GridPos, offset = ZERO, reach = 0): Move => ({
    kind: "move",
    tile,
    pos: point(tile, offset),
    radius: Math.fround(Math.max(0.05, reach)),
    map: planner.nextMap(
      tile,
      route.motionMode,
      route.allowDiagonalMove,
      opts.kind === "cursor" && route.visitEveryTileCenter,
    ),
  });
  const actions: Action[] = [];
  // 与 RoutePath.stops 顺序一致。巡逻回跳时复用原停驻点。
  let stopIndex = 0;
  let firstPatrol = -1,
    lastMoveIsPatrol = false;
  for (const cp of route.checkpoints ?? []) {
    switch (cp.type) {
      case "MOVE":
      case "PATROL_MOVE":
        lastMoveIsPatrol = cp.type !== "MOVE";
        if (lastMoveIsPatrol && firstPatrol < 0) firstPatrol = actions.length;
        actions.push(move(cp.position, cp.reachOffset, cp.reachDistance));
        break;
      case "APPEAR_AT_POS":
        actions.push({
          kind: "appear",
          pos: point(cp.position, cp.reachOffset),
        });
        break;
      case "DISAPPEAR":
        actions.push({ kind: "hide" });
        break;
      case "WAIT_FOR_SECONDS":
      case "WAIT_FOR_PLAY_TIME":
      case "WAIT_CURRENT_WAVE_TIME":
      case "WAIT_CURRENT_FRAGMENT_TIME":
        actions.push({
          kind: "wait",
          stopIndex: stopIndex++,
          ticks: waitTicks(cp),
          deadline: waitDeadline(cp, opts),
        });
        break;
      case "WAIT_BOSSRUSH_WAVE":
        // 缺少外部事件时不计时，静态路线仍包含这处停驻点。
        stopIndex++;
        break;
    }
  }
  return {
    actions,
    end: move(route.endPosition),
    patrol: lastMoveIsPatrol ? firstPatrol : -1,
  };
}
type Program = ReturnType<typeof actionsFor>;

/** 游标沿 next 链逐节点吸附；不是敌人逐格换向后得到的几何折线。 */
function cursorTrack(
  board: Board,
  route: RouteData,
  { actions, end, patrol }: Program,
): MotionTrack {
  const step = Math.fround(8 * DT);
  let pos = point(route.startPosition),
    frame = 0,
    part = 0,
    visible = true;
  const spans: {
    frame: number;
    pos: Vec2;
    part: number;
    visible: boolean;
    dx: number;
    dy: number;
  }[] = [];
  function move(target: Vec2, radius: number) {
    const len = distance(pos, target);
    if (len <= radius) return true;
    const ticks = Math.ceil((len - radius) / step);
    const n = Math.min(ticks, MAX_MOTION_FRAMES - frame);
    const dx = (target.x - pos.x) / len,
      dy = (target.y - pos.y) / len;
    spans.push({ frame, pos, part, visible, dx: dx * step, dy: dy * step });
    frame += n;
    pos =
      n * step >= len
        ? target
        : { x: pos.x + dx * n * step, y: pos.y + dy * n * step };
    return n === ticks;
  }
  function walk(action: Move) {
    const g = gridOf(pos);
    let node = action.map[g.row]?.[g.col];
    if (!node || !isValid(node)) return false;
    // 有效 next 的 distance 严格递减，表不会成环；末节点用带 reachOffset 的目标点。
    while (node.hasNext && !samePos(node.next, action.tile)) {
      if (!move(point(node.next), 0)) return false;
      node = action.map[node.next.row][node.next.col];
    }
    return move(action.pos, action.radius);
  }
  let reachable = true;
  for (const action of actions) {
    if (!route.visitEveryCheckPoint && distance(pos, end.pos) <= end.radius)
      break;
    if (action.kind === "move" && !walk(action)) {
      reachable = false;
      break;
    }
    if (action.kind === "hide") visible = false;
    if (action.kind === "appear") {
      pos = action.pos;
      visible = true;
      part++;
    }
  }
  // 游标只闭合一圈；敌人则一直巡逻。
  const closing = actions[patrol];
  if (reachable) walk(closing?.kind === "move" ? closing : end);
  spans.push({ frame, pos, part, visible, dx: 0, dy: 0 });
  return {
    duration: frame,
    sample(f) {
      if (!validAge(f, frame)) return null;
      const s = atFrame(spans, f);
      if (!s.visible) return null;
      const age = f - s.frame;
      const p = { x: s.pos.x + s.dx * age, y: s.pos.y + s.dy * age };
      return inBounds(board, p) ? { pos: p, part: s.part } : null;
    },
  };
}

/** 向量和寻路节点不就地修改，浅拷贝即可保存 / 恢复完整积分状态。 */
interface EnemyState {
  frame: number;
  pos: Vec2;
  velocity: Vec2;
  action: number;
  waitStart: number;
  waitThrough: number;
  frozenThrough: number;
  visible: boolean;
  part: number;
  done: boolean;
  tile: GridPos | null;
  expected: GridPos | null;
  centerRadius: number;
  visited: ReadonlySet<number>;
  avoid: Vec2;
  cooldown: number;
  attracted: boolean;
}

function navTarget(
  s: EnemyState,
  cursor: Vec2,
  move: Move,
  route: RouteData,
  planner: RoutePlanner,
) {
  const tile = gridOf(cursor);
  if (!planner.grid.passable(tile, route.motionMode)) return null;
  const node = planner.nextMap(
    move.tile,
    route.motionMode,
    route.allowDiagonalMove,
  )[tile.row]?.[tile.col];
  if (!node || !isValid(node)) return null;
  const key = tile.row * planner.grid.board.width + tile.col;
  if (!s.tile || !samePos(s.tile, tile)) {
    const expected = s.expected && samePos(s.expected, tile);
    if (route.visitEveryTileCenter || route.visitEveryNodeCenter)
      s.centerRadius =
        (route.visitEveryTileCenter || expected) && !s.visited.has(key)
          ? 0.05
          : 0;
    else
      s.centerRadius =
        expected && (route.visitEveryNodeStably || !route.checkpoints?.length)
          ? 0.25
          : 0;
    s.tile = tile;
  }
  s.expected = node.next;
  if (s.centerRadius) {
    const center = point(tile);
    if (norm(sub(cursor, center)) > s.centerRadius) return center;
    // 快照共享旧集合，写时复制，倒拖不能继承未来访问过的格子。
    if (!s.visited.has(key)) s.visited = new Set(s.visited).add(key);
    s.centerRadius = 0;
  }
  return samePos(node.next, move.tile) ? move.pos : point(node.next);
}

function obstacleTimeline(
  planner: RoutePlanner,
  obstacles: readonly RouteObstacle[],
) {
  const changes = new Set<number>([0]);
  for (const obstacle of obstacles) {
    changes.add(Math.max(0, Math.round(obstacle.deployFrame)));
    if (obstacle.retreatFrame != null)
      changes.add(Math.max(0, Math.round(obstacle.retreatFrame) + 1));
  }
  const states = new Map<string, RoutePlanner>([["", planner]]);
  return [...changes]
    .sort((a, b) => a - b)
    .map((frame) => {
      const keys = obstacles
        .filter(
          (o) =>
            frame >= o.deployFrame &&
            (o.retreatFrame == null || frame <= o.retreatFrame),
        )
        .map((o) => `${o.tile.col},${o.tile.row}`)
        .sort();
      const key = keys.join(";");
      let current = states.get(key);
      if (!current) {
        current = new RoutePlanner(
          new PathGrid(planner.grid.board, new Set(keys), true),
        );
        states.set(key, current);
      }
      return { frame, planner: current };
    });
}

function enemyTrack(
  planner: RoutePlanner,
  route: RouteData,
  { actions, end, patrol }: Program,
  steering: Steering,
  born: number,
  options: MotionOptions,
): MotionTrack {
  const board = planner.grid.board;
  const changes = options.obstacles?.length
    ? obstacleTimeline(planner, options.obstacles)
    : null;
  const offset = add(
    route.spawnOffset ?? ZERO,
    options.spawnRandomOffset ?? ZERO,
  );
  const cursorOf = (s: EnemyState) => sub(s.pos, offset);
  const foot = options.footOffset ?? { x: 0, y: -0.2 };
  const fly = route.motionMode === "FLY";
  const inHole = (pos: Vec2) => {
    if (fly) return false;
    const tile = gridOf(pos);
    return board.tile(tile.row, tile.col)?.tileKey === "tile_hole";
  };
  // 事件首次生效时保存可达性和寻路表。之后增删箱子只影响实时避障，不能改写该表。
  const targets = new Map<
    Attraction,
    { grid: PathGrid; map: NextMap; target: Vec2 } | null
  >();
  function attractionAt(frame: number, pos: Vec2, field: RoutePlanner) {
    let active = null;
    for (const event of options.attractions ?? []) {
      if (
        frame < event.startFrame ||
        frame > event.endFrame ||
        (frame === event.endFrame && event.endOrder === "ATTRACTED_FIRST")
      )
        continue;
      if (!targets.has(event)) {
        const tile = board.tile(event.tile.row, event.tile.col);
        const grid = new PathGrid(board, field.grid.obstacles, true, true);
        const map = new RoutePlanner(grid).nextMap(
          event.tile,
          route.motionMode,
          true,
        );
        const start = gridOf(pos);
        const node = map[start.row]?.[start.col];
        const reachable =
          tile?.heightType === "LOWLAND" &&
          tile.tileKey !== "tile_hole" &&
          (fly || tile.passableMask === "ALL") &&
          node &&
          isValid(node);
        targets.set(
          event,
          reachable ? { grid, map, target: point(event.tile) } : null,
        );
      }
      active = targets.get(event) ?? active;
    }
    return active;
  }
  const initial: EnemyState = {
    frame: 0,
    pos: point(route.startPosition, offset),
    velocity: ZERO,
    action: 0,
    waitStart: -1,
    waitThrough: -1,
    frozenThrough: born,
    visible: true,
    part: 0,
    done: false,
    tile: null,
    expected: null,
    centerRadius: 0,
    visited: new Set(),
    avoid: ZERO,
    cooldown: 0,
    attracted: false,
  };
  const plannerAt = (frame: number) =>
    changes ? atFrame(changes, frame).planner : planner;
  if (options.attractions?.length)
    initial.attracted = !!attractionAt(
      options.startFrame,
      initial.pos,
      plannerAt(options.startFrame),
    );

  function next(s: EnemyState) {
    s.action++;
    if (s.action === actions.length && patrol >= 0) s.action = patrol;
    s.waitThrough = -1;
    s.tile = s.expected = null;
  }

  function integrate(
    s: EnemyState,
    grid: PathGrid,
    collisionGrid: PathGrid,
    cursor: Vec2,
    direction: Vec2,
  ) {
    if (s.cooldown <= 0) {
      s.avoid =
        fly || options.avoidance === false
          ? ZERO
          : avoidance(
              grid,
              cursor,
              add(s.pos, foot),
              direction,
              s.velocity,
              steering.speed,
              options.halfBodyWidth ?? 0.2,
            );
      s.cooldown += 3;
    }
    s.velocity = steer(s.velocity, direction, s.avoid, steering);
    s.pos = displace(collisionGrid, s.pos, s.velocity, route.motionMode);
  }
  /** 走一逻辑帧。若已知位置、速度与检查点不变，可直接跳到下一次状态切换。 */
  function advance(s: EnemyState, limit: number) {
    const f = s.frame + 1;
    const globalFrame = options.startFrame + f;
    const field = plannerAt(globalFrame);
    const grid = field.grid;
    const lure = options.attractions?.length
      ? attractionAt(globalFrame, s.pos, field)
      : null;
    let action = actions[s.action] ?? end;
    if (lure) {
      s.attracted = true;
      if (action.kind === "wait" && s.waitThrough < 0) {
        s.waitStart = f;
        s.waitThrough = Math.max(f, action.deadline ?? f + action.ticks);
      }
      if (f > born) {
        const at = gridOf(s.pos),
          node = lure.map[at.row]?.[at.col];
        const valid = node && isValid(node);
        const target = valid ? point(node.next) : lure.target;
        const delta = sub(target, s.pos);
        if (norm(delta) <= Math.fround(steering.speed * DT) + 1e-12)
          s.pos = add(s.pos, delta);
        else {
          if (s.cooldown > 0) s.cooldown--;
          integrate(s, grid, lure.grid, s.pos, valid ? unit(delta) : ZERO);
        }
      }
      s.frame = f;
      s.done = inHole(s.pos);
      return;
    }
    if (s.attracted) {
      s.attracted = false;
      s.tile = s.expected = null;
      if (
        action.kind === "wait" &&
        action.deadline === null &&
        s.waitThrough >= 0 &&
        s.waitThrough < f
      ) {
        next(s);
        action = actions[s.action] ?? end;
      }
      if (action.kind === "wait" && s.waitThrough >= 0)
        s.waitThrough = Math.max(f, s.waitThrough);
    }
    while (action.kind === "appear" || action.kind === "hide") {
      s.visible = action.kind === "appear";
      if (action.kind === "appear") {
        s.pos = action.pos;
        s.part++;
        s.frozenThrough = Math.max(s.frozenThrough, f + 1);
      }
      next(s); // 唯一的回跳目标是 MOVE，不会在瞬时事件中死循环
      action = actions[s.action] ?? end;
    }
    const cursor = cursorOf(s);
    if (inHole(s.pos)) {
      s.frame = f;
      s.done = true;
      return;
    }
    const nav =
      action.kind === "move"
        ? navTarget(s, cursor, action, route, field)
        : null;
    // 没有有效 next 时仍以最终目标判断吸附，期望方向为零。
    const target = action.kind === "move" ? (nav ?? action.pos) : null;
    if (action.kind === "wait" && s.waitThrough < 0) {
      s.waitStart = f;
      s.waitThrough = Math.max(f, action.deadline ?? f + action.ticks);
    }
    let idleThrough = f;
    const step = Math.fround(steering.speed * DT);
    if (f > born && s.cooldown > 0) s.cooldown--;
    if (f <= s.frozenThrough) {
      idleThrough = options.attractions?.length ? f : s.frozenThrough;
    } else if (!s.visible || !step) {
      // DISAPPEAR 冻结速度，WAIT 仍按原时钟结算，APPEAR 后再恢复惯性。
      idleThrough = options.attractions?.length ? f : limit;
    } else if (!inBounds(board, s.pos)) {
      const inside = {
        x: Math.min(Math.max(0, s.pos.x), board.width - 1),
        y: Math.min(Math.max(0, s.pos.y), board.height - 1),
      };
      s.pos = add(s.pos, mul(unit(sub(inside, s.pos)), step));
    } else if (target && norm(sub(target, cursor)) <= step) {
      s.pos = add(s.pos, sub(target, cursor));
    } else {
      const direction = nav ? unit(sub(nav, cursor)) : ZERO;
      integrate(s, grid, grid, cursor, direction);
    }
    if (inHole(s.pos)) {
      s.frame = f;
      s.done = true;
      return;
    }
    const after = cursorOf(s);
    const atEnd = patrol < 0 && norm(sub(after, end.pos)) <= end.radius;
    const arrived =
      action.kind === "move" &&
      action !== end &&
      (norm(sub(after, action.pos)) <= action.radius ||
        (inBounds(board, after) &&
          !grid.passable(gridOf(after), route.motionMode)));
    if (
      arrived ||
      (atEnd && (!route.visitEveryCheckPoint || s.action === actions.length))
    )
      idleThrough = f;
    s.frame = Math.min(
      limit,
      idleThrough,
      action.kind === "wait" ? s.waitThrough : Infinity,
    );
    if (s.frame > f && !s.visible)
      s.cooldown = Math.max(
        0,
        s.cooldown - Math.max(0, s.frame - Math.max(f, born)),
      );
    if (arrived || (action.kind === "wait" && s.frame === s.waitThrough))
      next(s);
    s.done =
      atEnd && (!route.visitEveryCheckPoint || s.action === actions.length);
  }

  // 每条轨迹最多 SNAPSHOT_BUDGET 个状态。长等待/零速段直接跳过；
  // 任意 seek 从最近的状态重放，不对转弯、传送和 WAIT 边界做插值。
  const snapshots = [initial];
  const state = { ...initial };
  while (!state.done && state.frame < MAX_MOTION_FRAMES) {
    advance(state, MAX_MOTION_FRAMES);
    if (
      state.frame - snapshots[snapshots.length - 1].frame >=
      SNAPSHOT_INTERVAL
    )
      snapshots.push({ ...state });
  }
  const duration = state.frame;
  let recent = { ...initial };
  return {
    duration,
    sample(f) {
      if (!validAge(f, duration)) return null;
      const snap = atFrame(snapshots, f);
      if (recent.frame > f || recent.frame < snap.frame) recent = { ...snap };
      while (recent.frame < f) advance(recent, f);
      if (!recent.visible || !inBounds(board, recent.pos)) return null;
      const wait =
        recent.waitThrough > f
          ? {
              remaining: recent.waitThrough - f,
              total: recent.waitThrough - recent.waitStart,
            }
          : undefined;
      const action = actions[recent.action];
      const stopIndex =
        wait && action?.kind === "wait" ? action.stopIndex : undefined;
      return { pos: { ...recent.pos }, part: recent.part, wait, stopIndex };
    },
  };
}

// 静态关卡内重复出兵共用轨迹；没有绝对 WAIT 时，出发帧不属于缓存键。
// 仅保留每路线最近使用的几种参数；切图后 planner 和表均可回收。
const profiles = new WeakMap<
  RoutePlanner,
  WeakMap<RouteData, Map<string, MotionTrack>>
>();

/** 游标使用独立 next 链，敌人以计算器的单精度运动规则积分。 */
export function buildMotionTrack(
  planner: RoutePlanner,
  route: RouteData,
  options: MotionOptions,
): MotionTrack {
  if (route.motionMode === "E_NUM") return { duration: 0, sample: () => null };
  let routes = profiles.get(planner);
  if (!routes) profiles.set(planner, (routes = new WeakMap()));
  let cache = routes.get(route);
  if (!cache) routes.set(route, (cache = new Map()));
  planner = planner.forReplay();
  const fly = route.motionMode === "FLY";
  const steering = {
    speed: Math.fround(Math.max(0, finite(options.steering?.speed ?? 1))),
    factor: Math.max(0, finite(options.steering?.factor ?? (fly ? 20 : 8))),
    maxForce: Math.max(
      0,
      finite(options.steering?.maxForce ?? (fly ? 100 : 10)),
    ),
  };
  const born = Math.max(
    1,
    Math.ceil(Math.fround(finite(options.bornDelay ?? 0)) / DT),
  );
  const key =
    options.kind === "cursor"
      ? "cursor"
      : [
          steering.speed,
          steering.factor,
          steering.maxForce,
          born,
          options.spawnRandomOffset?.x ?? 0,
          options.spawnRandomOffset?.y ?? 0,
          options.avoidance !== false,
          options.footOffset?.x ?? 0,
          options.footOffset?.y ?? -0.2,
          options.halfBodyWidth ?? 0.2,
          options.obstacles?.length || options.attractions?.length
            ? JSON.stringify([
                options.startFrame,
                options.obstacles,
                options.attractions,
              ])
            : "",
          ...(route.checkpoints ?? [])
            .map((cp) => waitDeadline(cp, options))
            .filter((deadline) => deadline !== null),
        ].join(",");
  let track = cache.get(key);
  if (track) cache.delete(key);
  else {
    const program = actionsFor(planner, route, options),
      board = planner.grid.board;
    track =
      options.kind === "cursor"
        ? cursorTrack(board, route, program)
        : enemyTrack(planner, route, program, steering, born, options);
    if (cache.size >= 16) cache.delete(cache.keys().next().value!);
  }
  cache.set(key, track);
  return track;
}
