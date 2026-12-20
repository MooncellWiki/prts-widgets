import { actionFilter, runeApplies, type SpawnGroup } from "./timeline";

import type {
  Board,
  Difficulty,
  GridPos,
  LevelData,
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

function rect(
  left: number,
  right: number,
  bottom: number,
  top: number,
): MapArea {
  return { left, bottom, width: right - left + 1, height: top - bottom + 1 };
}

/** 如 17-18 的上下两张地图。黑板边界包含两端，不能把行号当 JSON 行下标。 */
function declaredAreas(board: Board, runes: RuneData[]) {
  for (const rune of runes) {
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

export function mapPhases(
  level: LevelData,
  board: Board,
  difficulty: Difficulty,
) {
  const runes = (level.runes ?? []).filter((r) => runeApplies(r, difficulty));
  const enabled = actionFilter(runes);
  const moves: number[] = [];
  const waves = (level.waves ?? []).map((wave, index) => {
    const routes = [];
    for (const fragment of wave.fragments)
      for (const a of fragment.actions) {
        if (
          a.isValid === false ||
          a.managedByScheduler === false ||
          !enabled(a)
        )
          continue;
        if (a.actionType === "PLAY_OPERA" && isCameraMove(a.key))
          moves.push(index);
        if (a.actionType === "SPAWN" && a.key) {
          const route = level.routes?.[a.routeIndex];
          if (route && route.motionMode !== "E_NUM") routes.push(route);
        }
      }
    return routes;
  });
  const camera =
    level.cameraPlugin ||
    moves.length ||
    runes.some((r) =>
      r.blackboard?.some((p) => p.key === "camera_plugin_name" && p.valueStr),
    );
  let areas = declaredAreas(board, runes);
  let overlapping = false;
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
  // OS-10 等连续地形，镜头会回到中部。按两次切镜之间的出入口估算各自的窗口，允许重叠。
  if (!areas.length && moves.length && new Set(moves).size === moves.length) {
    const bounds = [0, ...moves, waves.length];
    const windows: MapArea[] = [];
    for (let i = 0; i < bounds.length - 1; i++) {
      const points = waves
        .slice(bounds[i], bounds[i + 1])
        .flat()
        .flatMap((r) => [r.startPosition, r.endPosition]);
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
      windows.length === moves.length + 1 &&
      new Set(windows.map((a) => JSON.stringify(a))).size === windows.length
    ) {
      areas = windows;
      overlapping = true;
    }
  }
  const at = (pos: GridPos) => areas.findIndex((area) => inArea(area, pos));
  const wavePhases = waves.map((routes, i) =>
    overlapping
      ? moves.filter((w) => w <= i).length
      : routes.map((r) => at(r.startPosition)).find((n) => n >= 0),
  );
  function groupPhase(g: SpawnGroup) {
    if (!areas.length) return 0;
    if (overlapping && !g.branch) return wavePhases[g.wave] ?? 0;
    const route = (g.extraRoute ? level.extraRoutes : level.routes)?.[
      g.routeIndex
    ];
    return route ? Math.max(0, at(route.startPosition)) : 0;
  }
  return { areas, at, groupPhase, wavePhases, overlapping };
}

/** 主波次独立时钟。切镜动作优先，没有动作的关卡（如 TL-10）使用新战场首波的实际开始帧。 */
export function phaseStarts(
  plan: ReturnType<typeof mapPhases>,
  waveFrames: readonly number[],
  cameraFrames: readonly number[],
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
  return starts;
}
