import {
  actionFilter,
  runeApplies,
  spawnOriginOf,
  type SpawnGroup,
} from "./timeline";

import type {
  ActionData,
  Board,
  CheckpointType,
  Difficulty,
  GridPos,
  LevelData,
  RouteData,
  RuneData,
  Vec2,
} from "./level";

/** 原图坐标下的可见格子，左下角为起点。窗口不参与寻路、调度或随机抽取。 */
export interface MapArea {
  left: number;
  bottom: number;
  width: number;
  height: number;
}

export const wholeMap = (board: Board): MapArea => ({
  left: 0,
  bottom: 0,
  width: board.width,
  height: board.height,
});

export function inArea(area: MapArea, { col, row }: GridPos) {
  return (
    col >= area.left &&
    col < area.left + area.width &&
    row >= area.bottom &&
    row < area.bottom + area.height
  );
}

export const inView = (area: MapArea, p: Vec2) =>
  inArea(area, { col: Math.round(p.x), row: Math.round(p.y) });

/**
 * Liang–Barsky 世界坐标线段裁剪。格心坐标中，格子 (col, row) 占据 [col − 0.5, col + 0.5] × [row − 0.5, row + 0.5]。
 * 用于防止横穿视口但起终点都在视口外的直线被漏画，并使 3D 透视裁剪边界与世界格子严格对齐。
 */
export function clipSegment(
  area: MapArea,
  a: Vec2,
  b: Vec2,
): [Vec2, Vec2] | null {
  const xMin = area.left - 0.5;
  const xMax = area.left + area.width - 0.5;
  const yMin = area.bottom - 0.5;
  const yMax = area.bottom + area.height - 0.5;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  let t0 = 0;
  let t1 = 1;
  const clip = (p: number, q: number) => {
    if (p === 0) return q >= 0;
    const r = q / p;
    if (p < 0) {
      if (r > t1) return false;
      if (r > t0) t0 = r;
    } else {
      if (r < t0) return false;
      if (r < t1) t1 = r;
    }
    return true;
  };
  if (
    !clip(-dx, a.x - xMin) ||
    !clip(dx, xMax - a.x) ||
    !clip(-dy, a.y - yMin) ||
    !clip(dy, yMax - a.y)
  )
    return null;
  return [
    t0 === 0 ? a : { x: a.x + t0 * dx, y: a.y + t0 * dy },
    t1 === 1 ? b : { x: a.x + t1 * dx, y: a.y + t1 * dy },
  ];
}

/** 将折线裁剪为落在视口世界边界内的一段或多段子折线。 */
export function clipPolyline(area: MapArea, points: readonly Vec2[]): Vec2[][] {
  const out: Vec2[][] = [];
  let current: Vec2[] | null = null;
  for (let i = 0; i < points.length - 1; i++) {
    const seg = clipSegment(area, points[i], points[i + 1]);
    if (!seg) {
      current = null;
      continue;
    }
    const [p0, p1] = seg;
    const tail = current?.at(-1);
    if (
      !current ||
      !tail ||
      Math.abs(tail.x - p0.x) > 1e-6 ||
      Math.abs(tail.y - p0.y) > 1e-6
    ) {
      current = [p0, p1];
      out.push(current);
    } else if (
      Math.abs(tail.x - p1.x) > 1e-6 ||
      Math.abs(tail.y - p1.y) > 1e-6
    ) {
      current.push(p1);
    }
  }
  return out;
}

export function polylineIntersectsView(
  area: MapArea,
  points: readonly Vec2[],
): boolean {
  if (points.length === 0) return false;
  if (points.length === 1) return inView(area, points[0]);
  for (let i = 0; i < points.length - 1; i++)
    if (clipSegment(area, points[i], points[i + 1])) return true;
  return false;
}

function rect(
  left: number,
  right: number,
  bottom: number,
  top: number,
): MapArea {
  return { left, bottom, width: right - left + 1, height: top - bottom + 1 };
}

/** 2.8.01 Mainline17Manager._LoadBoundariesFromBlackboard 0x8C1EB0：黑板边界双端包含，不把行号当 JSON 行下标。 */
function declaredAreas(board: Board, runes: RuneData[]) {
  for (const rune of runes) {
    if (rune.key !== "env_system_new") continue;
    const values = new Map(
      (rune.blackboard ?? []).map((p) => [p.key, p.value]),
    );
    const areas: MapArea[] = [];
    for (let i = 0; values.has(`boundary_min_col_${i}`); i++) {
      const [left, right, bottom, top] = [
        "min_col",
        "max_col",
        "min_row",
        "max_row",
      ].map((k) => values.get(`boundary_${k}_${i}`)!);
      if (
        ![left, right, bottom, top].every(Number.isInteger) ||
        left < 0 ||
        left > right ||
        right >= board.width ||
        bottom < 0 ||
        bottom > top ||
        top >= board.height
      ) {
        areas.length = 0;
        break;
      }
      areas.push(rect(left, right, bottom, top));
    }
    if (
      areas.length > 1 &&
      new Set(areas.map((a) => JSON.stringify(a))).size === areas.length
    )
      return areas;
  }
  return [];
}

/** 两格以上的纯禁入带分开战场。单列空隙可能隔开同一战场的空袭目标（如「授法」）。 */
function separatedAreas(board: Board, horizontal: boolean) {
  const size = horizontal ? board.width : board.height;
  const spans: { start: number; end: number }[] = [];
  for (let i = 0; i < size; i++) {
    let used = false;
    for (let j = 0; j < (horizontal ? board.height : board.width); j++) {
      const tile = horizontal ? board.tile(j, i) : board.tile(i, j);
      if (
        tile &&
        tile.tileKey !== "tile_forbidden" &&
        tile.tileKey !== "tile_empty"
      ) {
        used = true;
        break;
      }
    }
    if (!used) continue;
    const prev = spans.at(-1);
    if (!prev || i - prev.end >= 3) spans.push({ start: i, end: i });
    else prev.end = i;
  }
  return spans.map(({ start, end }) => {
    const lo = Math.max(0, start - 1),
      hi = Math.min(size - 1, end + 1);
    return horizontal
      ? rect(lo, hi, 0, board.height - 1)
      : rect(0, board.width - 1, lo, hi);
  });
}

export const isCameraMove = (key: string) => /^move_camera(?:_\d+)?$/.test(key);

/** 仅抖屏的相机插件不触发多战场切镜。 */
const NON_MOVE_CAMERA_PLUGINS = new Set(["common_camera_dither_plugin"]);

const POSITION_CHECKPOINTS = new Set<CheckpointType>([
  "MOVE",
  "PATROL_MOVE",
  "MAP_OFFSET_MOVE",
  "APPEAR_AT_POS",
]);

interface TimedPosition {
  wave: number;
  fragment: number;
  offset: number;
  order: number;
}

function isAtOrAfter(a: TimedPosition, b: TimedPosition) {
  return (
    a.wave > b.wave ||
    (a.wave === b.wave &&
      (a.fragment > b.fragment ||
        (a.fragment === b.fragment &&
          (a.offset > b.offset ||
            (a.offset === b.offset && a.order >= b.order)))))
  );
}

function routePoints(board: Board, r: RouteData): GridPos[] {
  const pts: GridPos[] = [r.startPosition, r.endPosition];
  for (const cp of r.checkpoints ?? [])
    if (POSITION_CHECKPOINTS.has(cp.type) && board.contains(cp.position))
      pts.push(cp.position);
  return pts;
}

export function mapPhases(
  level: LevelData,
  board: Board,
  difficulty: Difficulty,
) {
  const runes = (level.runes ?? []).filter((r) => runeApplies(r, difficulty));
  const enabled = actionFilter(runes);
  const moves: TimedPosition[] = [];
  const spawnEntries: (TimedPosition & {
    action: ActionData;
    route: RouteData;
  })[] = [];
  const waves = (level.waves ?? []).map((wave, index) => {
    const routes: RouteData[] = [];
    wave.fragments.forEach((fragment, fragIndex) => {
      fragment.actions.forEach((a, order) => {
        if (
          a.isValid === false ||
          a.managedByScheduler === false ||
          !enabled(a)
        )
          return;
        const offset = fragment.preDelay + a.preDelay;
        if (a.actionType === "PLAY_OPERA" && isCameraMove(a.key))
          moves.push({ wave: index, fragment: fragIndex, offset, order });
        if (a.actionType === "SPAWN" && a.key) {
          const route = level.routes?.[a.routeIndex];
          if (route && route.motionMode !== "E_NUM") {
            routes.push(route);
            spawnEntries.push({
              wave: index,
              fragment: fragIndex,
              offset,
              order,
              action: a,
              route,
            });
          }
        }
      });
    });
    return routes;
  });
  // 2.8.01 CameraController._TryCreatePluginByLevelData 0x6F8020：仅从 env_system_new 读取 camera_plugin_name。
  const camera =
    level.cameraPlugin ||
    moves.length ||
    runes.some(
      (r) =>
        r.key === "env_system_new" &&
        r.blackboard?.some(
          (p) =>
            p.key === "camera_plugin_name" &&
            p.valueStr &&
            !NON_MOVE_CAMERA_PLUGINS.has(p.valueStr),
        ),
    );
  let areas = declaredAreas(board, runes);
  let overlapping = false;
  const actionPhase = new WeakMap<ActionData, number>();
  // 普通地图可能也很宽或有隔墙，须有换景配置和独立战场。保留原始列、行号和一格外沿。
  if (!areas.length && camera) {
    const horizontalFirst = board.width >= board.height;
    for (const horizontal of [horizontalFirst, !horizontalFirst]) {
      const parts = separatedAreas(board, horizontal);
      if (
        parts.length < 2 ||
        (moves.length && parts.length !== moves.length + 1)
      )
        continue;
      const routes = [...waves.flat(), ...(level.extraRoutes ?? [])];
      if (
        !parts.every((area) =>
          routes.some(
            (r) =>
              r &&
              r.motionMode !== "E_NUM" &&
              inArea(area, r.startPosition) &&
              inArea(area, r.endPosition),
          ),
        )
      )
        continue;
      // 实际出兵顺序优先，剩下的区域（例如仅由分支触发的第二阶段）排在后面。
      const order = new Set<MapArea>();
      for (const routes of waves)
        for (const route of routes) {
          const area = parts.find((a) => inArea(a, route.startPosition));
          if (area) order.add(area);
        }
      areas = [...new Set([...order, ...parts])];
      break;
    }
  }
  // OS-10 等连续地形，镜头会回到中部。按切镜动作先后与出入口/检查点估算各自的窗口，允许重叠。
  if (!areas.length && moves.length) {
    const sortedMoves = [...moves].sort((a, b) =>
      isAtOrAfter(a, b) ? (isAtOrAfter(b, a) ? 0 : 1) : -1,
    );
    const buckets: RouteData[][] = Array.from(
      { length: sortedMoves.length + 1 },
      () => [],
    );
    for (const entry of spawnEntries) {
      let phase = 0;
      for (const m of sortedMoves) if (isAtOrAfter(entry, m)) phase++;
      buckets[phase].push(entry.route);
      actionPhase.set(entry.action, phase);
    }
    const windows: MapArea[] = [];
    for (const bucket of buckets) {
      const points = bucket.flatMap((r) => routePoints(board, r));
      if (!points.length) break;
      const xs = points.map((p) => p.col),
        ys = points.map((p) => p.row);
      windows.push(
        board.width >= board.height
          ? rect(
              Math.max(0, Math.min(...xs) - 1),
              Math.min(board.width - 1, Math.max(...xs) + 1),
              0,
              board.height - 1,
            )
          : rect(
              0,
              board.width - 1,
              Math.max(0, Math.min(...ys) - 1),
              Math.min(board.height - 1, Math.max(...ys) + 1),
            ),
      );
    }
    if (
      windows.length === sortedMoves.length + 1 &&
      new Set(windows.map((a) => JSON.stringify(a))).size === windows.length
    ) {
      areas = windows;
      overlapping = true;
    }
  }
  const at = (pos: GridPos) => areas.findIndex((area) => inArea(area, pos));
  const atRoute = (route: RouteData) => {
    const both = areas.findIndex(
      (area) =>
        inArea(area, route.startPosition) && inArea(area, route.endPosition),
    );
    return both >= 0 ? both : at(route.startPosition);
  };
  const wavePhases = waves.map((routes, i) =>
    overlapping
      ? moves.filter((m) => m.wave <= i).length
      : routes.map((r) => atRoute(r)).find((n) => n >= 0),
  );
  function groupPhase(g: SpawnGroup) {
    if (!areas.length) return 0;
    if (overlapping && !g.branch) {
      const origin = spawnOriginOf(g);
      if (origin && actionPhase.has(origin.action))
        return actionPhase.get(origin.action)!;
      return wavePhases[g.wave] ?? 0;
    }
    const route = (g.extraRoute ? level.extraRoutes : level.routes)?.[
      g.routeIndex
    ];
    return route ? Math.max(0, atRoute(route)) : 0;
  }
  return { areas, at, atRoute, groupPhase, wavePhases, overlapping };
}

/**
 * 主波次独立时钟。
 * 切镜指令（PLAY_OPERA 派发帧）优先——客户端在 OperaNode._preDelay 后切镜且平移动画暂停逻辑时钟
 * （CommonCameraMoveState.OnEnter 0x13751F0），这里以指令派发帧近似切镜点；
 * 没有指令的关卡（如 TL-10、17-18）使用新战场首波的实际开始帧，同波跨区时兜底取该阶段首只派发帧。
 */
export function phaseStarts(
  plan: ReturnType<typeof mapPhases>,
  waveFrames: readonly number[],
  cameraFrames: readonly number[],
  fallbackStarts?: readonly number[],
) {
  if (plan.areas.length < 2) return [0];
  if (cameraFrames.length === plan.areas.length - 1)
    return [0, ...cameraFrames];
  const starts = plan.areas.map(() => Infinity);
  starts[0] = 0;
  for (const [i, phase] of plan.wavePhases.entries()) {
    if (phase != null && waveFrames[i] != null)
      starts[phase] = Math.min(starts[phase], waveFrames[i]);
  }
  if (fallbackStarts) {
    for (let p = 1; p < starts.length; p++) {
      if (!Number.isFinite(starts[p]) && Number.isFinite(fallbackStarts[p]))
        starts[p] = fallbackStarts[p];
    }
  }
  return starts;
}
