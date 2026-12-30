<script setup lang="ts">
import { computed, useId } from "vue";

import {
  bounds,
  createCamera,
  HIGHLAND_HEIGHT,
  UNIT,
  polygon,
  type ScreenPoint,
  type ViewMode,
} from "../model/camera";
import { deviceLabels, type DeviceKind } from "../model/devices";
import { gridLabel, type Board, type GridPos, type Vec2 } from "../model/level";
import {
  clipPolyline,
  inArea,
  inView,
  wholeMap,
  type MapArea,
} from "../model/mapPhases";
import {
  markOf,
  terrainOf,
  tileInfo,
  type TileInfoMap,
  type TileMark,
} from "../model/tiles";

import DeviceGlyph from "./DeviceGlyph.vue";

import type { RoutePath } from "../model/routes";
import type { PreviewMarker } from "../state/replay";

/**
 * 地图：格子 + 敌人路线 + 预设装置，按 camera.ts 的投影画成 SVG，随容器宽度缩放。
 * 立体：同游戏战斗镜头的斜俯视，高台是凸起的方块（看得见朝镜头的侧面），起点 / 终点是红 / 蓝线框立方体（同游戏）；
 * 俯视：正交的示意图，高台靠深浅和底边的阴影区分。
 * 底色按高度深浅（越高越接近前景色），其余功能地块画右上角的黄色角标；
 * 每格的 data-tip 是「坐标 · 名称 · 说明」，提示气泡由外层的 useHoverTip 接。
 */
export interface BoardRoute {
  path: RoutePath;
  /** active：当前选中的那组；dim：同时在场的其它路线 */
  state: "active" | "dim";
}

export interface BoardToken {
  id?: string;
  pos: GridPos;
  name: string;
  kind?: DeviceKind;
  icon?: string;
  /** 默认不出场（hidden 预设，由出兵动作激活） */
  hidden: boolean;
}

const props = defineProps<{
  board: Board;
  area?: MapArea;
  routes: BoardRoute[];
  tokens: BoardToken[];
  tileInfoMap?: TileInfoMap | null;
  mode: ViewMode;
  /** 不传时只显示静态地图；空数组表示已开启预览，但当前帧没有标记。 */
  markers?: readonly PreviewMarker[];
}>();

/** 格子之间留的缝（格） */
const GAP = 0.04;
/** 起点 / 终点线框立方体的高（格） */
const CUBE = 0.9;
/** 立体时路线离地多高（格）：地面的浮起一点、飞行的悬在高台之上，地上各画一道影子 */
const WALK_LIFT = 0.15;
const FLY_HEIGHT = 0.8;

const area = computed(() => props.area ?? wholeMap(props.board));
const camera = computed(() =>
  createCamera(props.mode, area.value.width, area.value.height),
);
// 地块、轨迹、装置、停驻点共用原图坐标，只在投影时减去视口原点。
const P = (x: number, y: number, z = 0) =>
  camera.value.project(x - area.value.left, y - area.value.bottom, z);
const persp = computed(() => props.mode === "persp");

function heightAt(row: number, col: number) {
  const tile = props.board.tile(row, col);
  return tile && terrainOf(tile) === "high" ? HIGHLAND_HEIGHT : 0;
}
function cellHeightAt(row: number, col: number) {
  return props.area && !inArea(props.area, { row, col })
    ? 0
    : heightAt(row, col);
}

/** 世界坐标里的四边形（逆时针）投影成 polygon 的 points */
const quad = (pts: [number, number, number][]) =>
  polygon(pts.map(([x, y, z]) => P(x, y, z)));

interface Face {
  points: string;
  kind: "front" | "side";
}

interface Cell {
  key: string;
  terrain: string;
  mark: TileMark | null;
  tip: string;
  top: string;
  faces: Face[];
  /** 俯视时高台底边的阴影 */
  ledge: string | null;
  /** 地块上的小标记（地穴 / 通道 / 角标）的轮廓 */
  inset: string;
  corner: string;
  center: ScreenPoint;
  /** 起点 / 终点 / 空袭点的线框立方体：12 条棱 */
  cube: string | null;
  depth: number;
}

const cells = computed(() => {
  const { board } = props;
  const { left, bottom, width, height } = area.value;
  const camX = left + width / 2;
  const out: Cell[] = [];
  for (let row = bottom; row < bottom + height; row++)
    for (let col = left; col < left + width; col++) {
      const tile = board.tile(row, col);
      if (!tile) continue;
      const terrain = terrainOf(tile);
      if (terrain === "none") continue;
      const mark = markOf(tile);
      const h = heightAt(row, col);
      const x0 = col + GAP;
      const x1 = col + 1 - GAP;
      const y0 = row + GAP;
      const y1 = row + 1 - GAP;
      const faces: Face[] = [];
      if (persp.value && h > 0) {
        // 朝镜头的正面：前一行（row − 1）比自己低时露出来
        const below = cellHeightAt(row - 1, col);
        if (below < h)
          faces.push({
            kind: "front",
            points: quad([
              [x0, y0, below],
              [x1, y0, below],
              [x1, y0, h],
              [x0, y0, h],
            ]),
          });
        // 侧面：镜头在左边看得见左侧面，在右边看得见右侧面
        const leftH = cellHeightAt(row, col - 1);
        if (camX < x0 && leftH < h)
          faces.push({
            kind: "side",
            points: quad([
              [x0, y0, leftH],
              [x0, y1, leftH],
              [x0, y1, h],
              [x0, y0, h],
            ]),
          });
        const rightH = cellHeightAt(row, col + 1);
        if (camX > x1 && rightH < h)
          faces.push({
            kind: "side",
            points: quad([
              [x1, y0, rightH],
              [x1, y1, rightH],
              [x1, y1, h],
              [x1, y0, h],
            ]),
          });
      }
      const inset = (d: number) =>
        quad([
          [col + d, row + d, h],
          [col + 1 - d, row + d, h],
          [col + 1 - d, row + 1 - d, h],
          [col + d, row + 1 - d, h],
        ]);
      let cube: string | null = null;
      if (mark === "start" || mark === "end" || mark === "flystart") {
        const c0 = col + 0.08;
        const c1 = col + 0.92;
        const r0 = row + 0.08;
        const r1 = row + 0.92;
        const ring = (z: number) =>
          [
            P(c0, r0, z),
            P(c1, r0, z),
            P(c1, r1, z),
            P(c0, r1, z),
          ] as ScreenPoint[];
        const lo = ring(0);
        const hi = ring(persp.value ? CUBE : 0);
        const loop = (pts: ScreenPoint[]) =>
          `M${pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join("L")}Z`;
        cube = persp.value
          ? loop(lo) +
            loop(hi) +
            lo
              .map(
                (p, i) =>
                  `M${p.x.toFixed(1)},${p.y.toFixed(1)}L${hi[i].x.toFixed(1)},${hi[i].y.toFixed(1)}`,
              )
              .join("")
          : loop(lo);
      }
      const { name, description } = tileInfo(tile, props.tileInfoMap);
      const center = P(col + 0.5, row + 0.5, h);
      out.push({
        key: `${row}-${col}`,
        terrain,
        mark,
        tip: [`${gridLabel({ row, col })} · ${name}`, description]
          .filter(Boolean)
          .join("\n"),
        top: inset(GAP),
        faces,
        ledge:
          !persp.value && h > 0
            ? quad([
                [x0, y0, h],
                [x1, y0, h],
                [x1, y0 + 0.12, h],
                [x0, y0 + 0.12, h],
              ])
            : null,
        inset: inset(mark === "hole" ? 0.25 : 0.22),
        corner: quad([
          [x1 - 0.3, y1, h],
          [x1, y1, h],
          [x1, y1 - 0.3, h],
        ]),
        center,
        cube,
        // 远的先画：先按离镜头的远近，同一行里离中线远的先画（它的侧面会被近中线的那格挡住）
        depth: P(col + 0.5, row + 0.5).depth * 100 + Math.abs(col + 0.5 - camX),
      });
    }
  return out.sort((a, b) => b.depth - a.depth);
});

const rows = computed(() =>
  Array.from({ length: area.value.height }, (_, row) => ({
    label: String(row + area.value.bottom),
    at: P(area.value.left - 0.62, area.value.bottom + row + 0.5),
  })),
);
const cols = computed(() =>
  Array.from({ length: area.value.width }, (_, col) => ({
    label: String(col + area.value.left),
    at: P(area.value.left + col + 0.5, area.value.bottom - 0.42),
  })),
);

const viewBox = computed(() => {
  const { left, bottom, width, height } = area.value;
  const right = left + width,
    top = bottom + height;
  const pts = [
    P(left - 0.8, bottom - 0.8),
    P(right, bottom - 0.8),
    P(left - 0.8, top),
    P(right, top),
    P(left - 0.8, top, CUBE),
    P(right, top, CUBE),
  ];
  const b = bounds(pts, 6);
  return `${b.x.toFixed(1)} ${b.y.toFixed(1)} ${b.width.toFixed(1)} ${b.height.toFixed(1)}`;
});

/**
 * 路线上的点（格中心是整数）投影到屏幕：踩着高台走的（玉门天灾工事）抬到台面；
 * 立体时地面的浮起 WALK_LIFT、飞行的悬在 FLY_HEIGHT，shadow 取落在地上的影子
 */
function routePoint(p: Vec2, fly: boolean, shadow = false) {
  let col = Math.round(p.x);
  let row = Math.round(p.y);
  if (props.area) {
    col = Math.min(
      Math.max(col, props.area.left),
      props.area.left + props.area.width - 1,
    );
    row = Math.min(
      Math.max(row, props.area.bottom),
      props.area.bottom + props.area.height - 1,
    );
  }
  const ground = heightAt(row, col);
  const z =
    !persp.value || shadow
      ? ground + 0.01
      : fly
        ? FLY_HEIGHT
        : ground + WALK_LIFT;
  return P(p.x + 0.5, p.y + 0.5, z);
}
// 共享地形上，路线可能从当前镜头边界穿过，裁掉镜头外的折线和光标尾迹。
const routeClip = computed(() => {
  const { left, bottom, width, height } = area.value;
  const right = left + width,
    top = bottom + height;
  return polygon([
    P(left, bottom),
    P(right, bottom),
    P(right, bottom, CUBE),
    P(right, top, CUBE),
    P(left, top, CUBE),
    P(left, bottom, CUBE),
  ]);
});
const points = (pts: Vec2[], fly: boolean, shadow = false) =>
  polygon(pts.map((p) => routePoint(p, fly, shadow)));

// 相邻停驻点等比例收小，环心始终在路线原坐标上。只比较横向距离在一圈内的点。
const STOP_RADIUS = UNIT * 0.32;
function fitRings(rings: { at: ScreenPoint; scale: number }[]) {
  const diameter = STOP_RADIUS * 2 + 4;
  const sorted = [...rings].sort((a, b) => a.at.x - b.at.x);
  for (let i = 0; i < sorted.length; i++) {
    const a = sorted[i];
    for (let j = i + 1; j < sorted.length; j++) {
      const b = sorted[j];
      const dx = b.at.x - a.at.x;
      if (dx >= diameter) break;
      const gap = Math.hypot(dx, b.at.y - a.at.y);
      const scale = Math.max(0.74, gap / diameter);
      a.scale = Math.min(a.scale, scale);
      b.scale = Math.min(b.scale, scale);
    }
  }
}
const ringTransform = (at: ScreenPoint, scale: number) =>
  `translate(${at.x} ${at.y}) scale(${scale})`;

// 最后十秒显示到十分之一秒，倒计时归零的那一帧立即切回圆点。
const remainingSeconds = (frames: number) =>
  frames <= 300 ? Math.ceil(frames / 3) / 10 : Math.ceil(frames / 30);

const markerMarks = computed(() => {
  const view = props.area;
  const raw: {
    marker: PreviewMarker;
    scale: number;
    at: ScreenPoint;
    headVisible: boolean;
    tails: string[];
    waitLabel: string;
    waitTip: string;
  }[] = [];
  for (const m of props.markers ?? []) {
    const headVisible = !view || inView(view, m.pos);
    const tailSegments =
      m.kind === "cursor" && m.trail.length > 1
        ? view
          ? clipPolyline(view, m.trail)
          : [m.trail]
        : [];
    if (!headVisible && !tailSegments.length) continue;
    raw.push({
      marker: m,
      scale: 1,
      at: routePoint(m.pos, m.fly),
      headVisible,
      tails: tailSegments.map((seg) => points(seg, m.fly)),
      waitLabel: "",
      waitTip: "",
    });
  }
  const marks: typeof raw = [];
  // 同坐标同时停驻的多只敌人聚合为一个倒计时环，优先展示高亮 / 最先结束停驻的实例。
  const waitGroups: { at: ScreenPoint; entries: typeof raw }[] = [];
  for (const item of raw) {
    if (item.marker.kind === "enemy" && item.marker.wait) {
      const existing = waitGroups.find(
        (g) => Math.hypot(g.at.x - item.at.x, g.at.y - item.at.y) < 0.5,
      );
      if (existing) existing.entries.push(item);
      else waitGroups.push({ at: item.at, entries: [item] });
    } else {
      marks.push(item);
    }
  }
  for (const { entries } of waitGroups) {
    entries.sort(
      (a, b) =>
        Number(b.marker.active) - Number(a.marker.active) ||
        a.marker.wait!.remaining - b.marker.wait!.remaining,
    );
    const lead = entries[0];
    const sec = remainingSeconds(lead.marker.wait!.remaining);
    marks.push({
      ...lead,
      marker:
        entries.length === 1
          ? lead.marker
          : {
              ...lead.marker,
              active: entries.some((e) => e.marker.active),
              label: entries.map((e) => e.marker.label).join("、"),
            },
      waitLabel: entries.length === 1 ? `${sec}s` : `${sec}s×${entries.length}`,
      waitTip: entries
        .map(
          (e) =>
            `${e.marker.label} · 停驻剩余 ${(e.marker.wait!.remaining / 30).toFixed(2)} 秒`,
        )
        .join("；"),
    });
  }
  marks.sort(
    (a, b) =>
      Number(a.marker.active) - Number(b.marker.active) ||
      b.at.depth - a.at.depth,
  );
  fitRings(marks.filter((m) => m.marker.wait));
  return marks;
});

interface RenderLeg {
  kind: RoutePath["legs"][number]["kind"];
  unreachable?: boolean;
  points: Vec2[];
  arrow: boolean;
}
interface RenderRoute extends BoardRoute {
  legs: RenderLeg[];
  showStart: boolean;
}

/** 先在世界坐标裁剪折线（保证横穿视口的直线可见且与 3D 边界严格一致），再按明暗分层。 */
const visibleRoutes = computed<RenderRoute[]>(() => {
  const view = props.area;
  const out: RenderRoute[] = [];
  for (const route of props.routes) {
    const { path } = route;
    const lastLeg = path.legs.length - 1;
    if (!view) {
      out.push({
        ...route,
        showStart: true,
        legs: path.legs.map((leg, j) => ({
          kind: leg.kind,
          unreachable: leg.unreachable,
          points: leg.points,
          arrow: j === lastLeg,
        })),
      });
      continue;
    }
    const showStart = inView(view, path.start);
    const legs: RenderLeg[] = [];
    path.legs.forEach((leg, j) => {
      const clipped = clipPolyline(view, leg.points);
      const endInView =
        j === lastLeg &&
        leg.points.length > 0 &&
        inView(view, leg.points.at(-1)!);
      clipped.forEach((seg, k) => {
        legs.push({
          kind: leg.kind,
          unreachable: leg.unreachable,
          points: seg,
          arrow: endInView && k === clipped.length - 1,
        });
      });
    });
    if (showStart || legs.length) out.push({ ...route, showStart, legs });
  }
  return out;
});
const ordered = computed(() =>
  [...visibleRoutes.value].sort(
    (a, b) => Number(a.state === "active") - Number(b.state === "active"),
  ),
);

// 每种明暗只合成一次。把透明度加到单条折线上会让共线路段越来越深。
const layers = computed(() => [
  { key: "dim", routes: visibleRoutes.value.filter((r) => r.state === "dim") },
  {
    key: "active",
    routes: visibleRoutes.value.filter((r) => r.state === "active"),
  },
]);

const tokenMarks = computed(() => {
  const cells = new Map<string, BoardToken[]>();
  for (const t of props.tokens) {
    if (props.area && !inArea(props.area, t.pos)) continue;
    const key = gridLabel(t.pos);
    const list = cells.get(key) ?? [];
    list.push(t);
    cells.set(key, list);
  }
  return [...cells.values()].flatMap((list) =>
    list.map((t, i) => {
      const { row, col } = t.pos;
      const h = heightAt(row, col);
      const n = Math.ceil(Math.sqrt(list.length));
      const rows = Math.ceil(list.length / n);
      const x = col + ((i % n) + 0.5) / n,
        y = row + 1 - (Math.floor(i / n) + 0.5) / rows;
      // 装置以格心为基准，在俯视图占格宽的八成，立体图随地面缩放。
      const radius = 0.4 / n;
      const width = P(x + radius, y, h).x - P(x - radius, y, h).x;
      const height = P(x, y - radius, h).y - P(x, y + radius, h).y;
      const label =
        t.kind && !t.name.includes(deviceLabels[t.kind])
          ? ` · ${deviceLabels[t.kind]}`
          : "";
      return {
        ...t,
        width,
        height,
        center: P(x, y, h),
        tip: `${gridLabel(t.pos)} · ${t.name}${label}${t.hidden ? "（之后出现）" : ""}`,
      };
    }),
  );
});

const STOP_LABEL: Record<string, string> = {
  WAIT_FOR_SECONDS: "停留",
  WAIT_FOR_PLAY_TIME: "等到战斗开始后",
  WAIT_CURRENT_FRAGMENT_TIME: "等到本阶段开始后",
  WAIT_CURRENT_WAVE_TIME: "等到本波开始后",
  WAIT_BOSSRUSH_WAVE: "等到下一波",
};
const labelSize = (text: string) => Math.min(11, 38 / Math.max(1, text.length));
const plannedStops = computed(() => {
  const raw = ordered.value.flatMap(({ path, state }) =>
    state === "active"
      ? path.stops
          .filter((s) => !props.area || inView(props.area, s.at))
          .map(({ at, type, time }) => {
            const seconds = Math.round(time * 10) / 10;
            return {
              at: routePoint(at, path.motion === "FLY"),
              type,
              seconds,
              tip: `${STOP_LABEL[type] ?? type} ${seconds} 秒`,
            };
          })
      : [],
  );
  // 同坐标多次停驻（如连续等待）合并为一个环，环心仍在原坐标，避免文字叠在一起。
  const groups: {
    at: ScreenPoint;
    scale: number;
    entries: typeof raw;
  }[] = [];
  for (const item of raw) {
    const existing = groups.find(
      (g) => Math.hypot(g.at.x - item.at.x, g.at.y - item.at.y) < 0.5,
    );
    if (existing) existing.entries.push(item);
    else groups.push({ at: item.at, scale: 1, entries: [item] });
  }
  const stops = groups.map(({ at, scale, entries }) => {
    const label =
      entries.length === 1
        ? `${entries[0].seconds}s`
        : entries.every((e) => e.type === "WAIT_FOR_SECONDS")
          ? `${entries.map((e) => e.seconds).join("+")}s`
          : entries.map((e) => `${e.seconds}s`).join("/");
    return {
      at,
      scale,
      label,
      tip: entries.map((e) => e.tip).join("；"),
    };
  });
  fitRings(stops);
  return stops;
});

const id = useId();
const arrow = (state: string) => `url(#${id}-arrow-${state})`;
</script>

<template>
  <svg
    :class="[
      'sm-board',
      `sm-board--${mode}`,
      { 'sm-board--replay': markers !== undefined },
    ]"
    :viewBox="viewBox"
    role="img"
    :aria-label="`地图 ${area.width} × ${area.height}`"
  >
    <defs>
      <clipPath v-if="props.area" :id="`${id}-view`">
        <polygon :points="routeClip" />
      </clipPath>
      <marker
        v-for="state in ['active', 'dim']"
        :id="`${id}-arrow-${state}`"
        :key="state"
        :class="`sm-arrow sm-arrow--${state}`"
        viewBox="0 0 10 10"
        refX="7"
        refY="5"
        markerWidth="4"
        markerHeight="4"
        orient="auto-start-reverse"
      >
        <path d="M0,0 L10,5 L0,10 Z" />
      </marker>
    </defs>

    <!-- 播放时只更新随帧变化的图层，不重复生成整张底图。 -->
    <g v-memo="[rows, cols]" class="sm-axis" aria-hidden="true">
      <text
        v-for="r in rows"
        :key="r.label"
        :x="r.at.x"
        :y="r.at.y"
        dominant-baseline="central"
        text-anchor="middle"
      >
        {{ r.label }}
      </text>
      <text
        v-for="c in cols"
        :key="c.label"
        :x="c.at.x"
        :y="c.at.y"
        dominant-baseline="central"
        text-anchor="middle"
      >
        {{ c.label }}
      </text>
    </g>

    <g v-memo="[cells]" class="sm-tiles">
      <g
        v-for="c in cells"
        :key="c.key"
        :class="[
          'sm-tile',
          `sm-tile--${c.terrain}`,
          c.mark && `sm-mark--${c.mark}`,
        ]"
        :data-tip="c.tip"
      >
        <polygon
          v-for="(f, i) in c.faces"
          :key="i"
          :class="`sm-tile__${f.kind}`"
          :points="f.points"
        />
        <polygon class="sm-tile__face" :points="c.top" />
        <polygon v-if="c.ledge" class="sm-tile__ledge" :points="c.ledge" />
        <polygon
          v-if="c.mark === 'hole'"
          class="sm-tile__pit"
          :points="c.inset"
        />
        <template v-else-if="c.mark === 'telin' || c.mark === 'telout'">
          <polygon class="sm-tile__portal" :points="c.inset" />
          <text
            class="sm-tile__glyph"
            :x="c.center.x"
            :y="c.center.y"
            dominant-baseline="central"
            text-anchor="middle"
          >
            {{ c.mark === "telin" ? "入" : "出" }}
          </text>
        </template>
        <polygon
          v-else-if="c.mark === 'special'"
          class="sm-tile__corner"
          :points="c.corner"
        />
        <path v-if="c.cube" class="sm-tile__cube" :d="c.cube" />
      </g>
    </g>

    <g
      v-memo="[layers, cells, markers !== undefined, Boolean(props.area)]"
      class="sm-routes"
      :clip-path="props.area ? `url(#${id}-view)` : undefined"
      aria-hidden="true"
    >
      <g
        v-for="layer in layers"
        :key="layer.key"
        :class="`sm-routes--${layer.key}`"
      >
        <g
          v-for="(r, i) in layer.routes"
          :key="i"
          :class="[
            'sm-route',
            `sm-route--${r.state}`,
            `sm-route--${r.path.motion.toLowerCase()}`,
          ]"
        >
          <template v-for="(leg, j) in r.legs" :key="j">
            <polyline
              v-if="
                persp &&
                leg.kind !== 'teleport' &&
                (markers === undefined || r.state === 'active')
              "
              class="sm-route__shadow"
              :points="points(leg.points, r.path.motion === 'FLY', true)"
            />
            <polyline
              :class="[
                'sm-route__line',
                `sm-route__line--${leg.kind}`,
                { 'is-unreachable': leg.unreachable },
              ]"
              :points="points(leg.points, r.path.motion === 'FLY')"
              :marker-end="leg.arrow ? arrow(r.state) : undefined"
            />
            <polyline
              v-if="
                r.state === 'active' &&
                (leg.kind === 'walk' || leg.kind === 'fly')
              "
              class="sm-route__flow"
              :points="points(leg.points, r.path.motion === 'FLY')"
            />
          </template>
          <rect
            v-if="r.showStart"
            class="sm-route__start"
            :x="routePoint(r.path.start, r.path.motion === 'FLY').x - 2.5"
            :y="routePoint(r.path.start, r.path.motion === 'FLY').y - 2.5"
            width="5"
            height="5"
          />
        </g>
      </g>
    </g>

    <g v-memo="[tokenMarks]" class="sm-tokens">
      <g
        v-for="(t, i) in tokenMarks"
        :key="t.id ?? i"
        :class="['sm-token', { 'is-hidden': t.hidden }]"
        :data-tip="t.tip"
        :transform="`translate(${t.center.x} ${t.center.y})`"
        tabindex="0"
        role="img"
        :aria-label="t.tip"
      >
        <DeviceGlyph
          :kind="t.kind"
          :icon="t.icon"
          :label="t.name"
          :planned="t.hidden"
          :x="-t.width / 2"
          :y="-t.height / 2"
          :width="t.width"
          :height="t.height"
        />
      </g>
    </g>

    <g v-if="markers !== undefined" class="sm-markers" pointer-events="none">
      <g
        v-for="{
          marker,
          at,
          headVisible,
          tails,
          scale,
          waitLabel,
          waitTip,
        } in markerMarks"
        :key="marker.id"
        :class="[
          'sm-marker',
          `sm-marker--${marker.kind}`,
          { 'is-dim': !marker.active, 'is-flying': marker.fly },
        ]"
      >
        <title>{{ marker.label }}</title>
        <template v-if="marker.kind === 'enemy'">
          <g
            v-if="marker.wait"
            class="sm-wait"
            fill="none"
            :transform="ringTransform(at, scale)"
          >
            <title>{{ waitTip }}</title>
            <circle class="sm-wait__track" :r="STOP_RADIUS" />
            <circle
              class="sm-wait__arc"
              transform="rotate(-90)"
              :r="STOP_RADIUS"
              pathLength="100"
              stroke-dasharray="100 100"
              :stroke-dashoffset="
                100 * (1 - marker.wait.remaining / marker.wait.total)
              "
            />
            <text
              class="sm-stop__seconds"
              dominant-baseline="central"
              text-anchor="middle"
              :font-size="labelSize(waitLabel)"
            >
              {{ waitLabel }}
            </text>
          </g>
          <circle v-else :cx="at.x" :cy="at.y" r="4.5" />
        </template>
        <template v-else>
          <polyline
            v-for="(tail, ti) in tails"
            :key="ti"
            class="sm-marker__tail"
            :points="tail"
            :clip-path="props.area ? `url(#${id}-view)` : undefined"
          />
          <g v-if="headVisible" :transform="`translate(${at.x} ${at.y})`">
            <path d="M0,-5.5 5.5,0 0,5.5 -5.5,0 Z" />
            <circle class="sm-marker__core" r="1.6" />
          </g>
        </template>
      </g>
    </g>

    <g v-if="markers === undefined" class="sm-stops">
      <g
        v-for="({ at, scale, tip, label }, i) in plannedStops"
        :key="i"
        class="sm-stop"
        fill="none"
        :transform="ringTransform(at, scale)"
        :data-tip="tip"
        role="img"
        :aria-label="tip"
        tabindex="0"
      >
        <circle class="sm-wait__track" :r="STOP_RADIUS" />
        <circle class="sm-stop__ring" :r="STOP_RADIUS" />
        <text
          class="sm-stop__seconds"
          dominant-baseline="central"
          text-anchor="middle"
          :font-size="labelSize(label)"
        >
          {{ label }}
        </text>
      </g>
    </g>
  </svg>
</template>

<style scoped lang="scss">
// 颜色变量（--sm-*）定义在根节点上，图例的色块共用
.sm-board {
  display: block;
  width: 100%;
  height: auto;
  user-select: none;
}

// 只在预览时改路线本身（含箭头与起点），不覆盖地图主题。
.sm-board--replay {
  --sm-route: var(--ak-red-500);
  --sm-route-dim: var(--sm-route);

  .sm-routes--dim {
    opacity: 0.38;
  }
  .sm-route--dim .sm-route__line {
    opacity: 1;
  }
}

.sm-marker {
  color: var(--ak-red-500);
  fill: currentColor;
  stroke: var(--ak-gray-950);
  stroke-width: 1.5;
  stroke-linejoin: round;

  &.is-dim {
    opacity: 0.7;
  }
}

.sm-wait {
  pointer-events: stroke;
}

.sm-stop {
  cursor: help;
  pointer-events: all;
}

.sm-wait__track {
  stroke: var(--ak-gray-950);
  stroke-width: 3.6;
  stroke-opacity: 0.52;
}

.sm-stop__ring,
.sm-wait__arc {
  stroke: var(--ak-red-500);
  stroke-width: 2.8;
}

.sm-stop__seconds {
  fill: #fff;
  stroke: #222;
  stroke-width: 1.75;
  stroke-linejoin: round;
  paint-order: stroke fill;
  font-family: var(--ak-font-label);
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.sm-marker--cursor {
  color: var(--ak-yellow-500);

  &.is-flying {
    color: var(--ak-blue-500);
  }
}

.sm-marker__tail {
  fill: none;
  stroke: currentColor;
  stroke-width: 2;
  stroke-linecap: round;
}

.sm-marker__core {
  fill: var(--ak-gray-950);
  stroke: none;
}

.sm-axis text {
  font-family: var(--ak-font-label);
  font-weight: 700;
  font-size: 13px;
  fill: var(--ak-fg-muted);
}

.sm-tile__face {
  fill: var(--sm-floor);
}

.sm-tile--void .sm-tile__face {
  fill: var(--sm-void);
}

.sm-tile--ground .sm-tile__face {
  fill: var(--sm-ground);
}

.sm-tile--high .sm-tile__face {
  fill: var(--sm-high);
}

// 高台的侧面：比台面暗，正面最暗（同游戏里朝镜头那面背光）
.sm-tile__front {
  fill: var(--sm-high-front);
}

.sm-tile__side {
  fill: var(--sm-high-side);
}

.sm-tile__ledge {
  fill: var(--sm-high-front);
}

// 围栏：地面上一圈粗框，不能走
.sm-tile--fence .sm-tile__face {
  fill: var(--sm-ground);
  stroke: var(--sm-high-front);
  stroke-width: 3;
  stroke-linejoin: round;
}

.sm-mark--start .sm-tile__face,
.sm-mark--flystart .sm-tile__face {
  fill: color-mix(in srgb, var(--sm-start) 22%, var(--sm-floor));
}

.sm-mark--end .sm-tile__face {
  fill: color-mix(in srgb, var(--sm-end) 22%, var(--sm-floor));
}

// 起点 / 终点：同游戏的线框立方体
.sm-tile__cube {
  fill: none;
  stroke-width: 2.5;
  stroke-linejoin: round;

  .sm-mark--start &,
  .sm-mark--flystart & {
    stroke: var(--sm-start);
  }

  .sm-mark--flystart & {
    stroke-dasharray: 6 4;
  }

  .sm-mark--end & {
    stroke: var(--sm-end);
  }
}

// 地穴：两套主题里都是黑洞
.sm-tile__pit {
  fill: var(--sm-pit);
}

.sm-tile__portal {
  fill: none;
  stroke: var(--sm-start);
  stroke-width: 2;

  .sm-mark--telout & {
    stroke: var(--sm-end);
  }
}

.sm-tile__glyph {
  font-size: 13px;
  font-weight: 700;
  fill: var(--ak-fg);
}

// 功能地块：右上角黄色角标（设计系统的角标三角），名字和说明在提示里
.sm-tile__corner {
  fill: var(--ak-yellow-500);
}

.sm-tile:hover .sm-tile__face {
  stroke: var(--ak-fg);
  stroke-width: 2;
}

.sm-token {
  cursor: help;
}

// 立体时路线在地上的影子：同游戏里单位脚下的阴影，看得出路线离地多高
.sm-route__shadow {
  fill: none;
  stroke: #000;
  stroke-opacity: 0.45;
  stroke-width: 1.6;
  stroke-linejoin: round;
  stroke-linecap: round;

  .sm-route--dim & {
    stroke-width: 1.2;
    stroke-opacity: 0.25;
  }
}

.sm-route__line {
  fill: none;
  stroke-linejoin: round;
  stroke-linecap: round;
}

.sm-route--dim .sm-route__line {
  stroke: var(--sm-route-dim);
  stroke-width: 1.6;
  opacity: 0.6;
}

.sm-route--active .sm-route__line {
  stroke: var(--sm-route);
  stroke-width: 2.4;
}

// 飞行路线虚线
.sm-route__line--fly {
  stroke-dasharray: 8 6;
}

// 隐身时走的：点线；直接放过去的：更稀的点线、细一点
.sm-route__line--hidden {
  stroke-dasharray: 1 6;
}

.sm-route .sm-route__line--teleport {
  stroke-dasharray: 1 9;
  stroke-width: 1.4;
}

.sm-route__line.is-unreachable {
  stroke-dasharray: 2 6;
}

// 选中的路线上一串小段朝终点流动，表示方向
.sm-route__flow {
  fill: none;
  stroke: var(--ak-bg-canvas);
  stroke-width: 1.1;
  stroke-linecap: round;
  stroke-dasharray: 3 13;
  animation: sm-flow 0.8s linear infinite;
}

@keyframes sm-flow {
  to {
    stroke-dashoffset: -16;
  }
}

@media (prefers-reduced-motion: reduce) {
  .sm-route__flow {
    animation: none;
  }
}

.sm-arrow path {
  fill: var(--sm-route-dim);
}

.sm-arrow--active path {
  fill: var(--sm-route);
}

.sm-route__start {
  .sm-route--active & {
    fill: var(--sm-route);
  }

  .sm-route--dim & {
    fill: var(--sm-route-dim);
  }
}
</style>
