import {
  computed,
  inject,
  reactive,
  ref,
  shallowRef,
  watch,
  type InjectionKey,
} from "vue";

import { fetchCharacterNames } from "../data/gamedata";
import { createCostClock } from "../model/cost";
import {
  deviceIcon,
  deviceKind,
  deviceState,
  hasPlacementTargets,
  placeTokens,
  type TrapInfoMap,
} from "../model/devices";
import {
  EnemyIndex,
  prefabOf,
  type EnemyDatabase,
  type EnemyInfo,
  type EnemyPrefab,
  type EnemyPrefabMap,
} from "../model/enemies";
import {
  collectEnemySpeedRules,
  resolveEnemyMoveSpeed,
  sameEnemySpeedRules,
  stripIdentitySpeedRules,
  type EnemySpeedRule,
  type EnemySpeedTarget,
} from "../model/enemySpeed";
import { Board, type Difficulty, type LevelData } from "../model/level";
import {
  inArea,
  isCameraMove,
  mapPhases,
  phaseStarts,
} from "../model/mapPhases";
import { motionLines } from "../model/motionLines";
import {
  buildMotionTrack,
  type MotionTrack,
  type RouteObstacle,
  type Attraction,
} from "../model/motionPreview";
import { effectiveSpeed, MapSpawnRandom, add, zero } from "../model/movement";
import { PathGrid } from "../model/pathfinding";
import { drawSpawns } from "../model/randomSpawns";
import {
  gridOf,
  RoutePlanner,
  type RoutePath,
  type Steering,
} from "../model/routes";
import {
  availableDifficulties,
  buildTimeline,
  runeApplies,
  sameSpawnOrigin,
  spawnOriginOf,
  type DeviceEvent,
  type PreviewDispatch,
  type SpawnGroup,
  type SpawnOrigin,
} from "../model/timeline";

import { createReplay, routeKey, scopeKey, type ReplayActor } from "./replay";
import { createRuneChoices } from "./runes";

import type { ViewMode } from "../model/camera";
import type { TileInfoMap } from "../model/tiles";
import type { BoardRoute, BoardToken } from "../ui/MapBoard.vue";

/** 同时画出的其它路线：选中那组出发前这么多秒内出发的（同 map.ark-nights.com 的默认值） */
export const TRAIL_SECONDS = 10;

export function createStageMap(
  level: LevelData,
  options: {
    stageId?: string;
    levelId?: string;
    random?: () => number;
    enemyDb?: Promise<EnemyDatabase>;
    enemyPrefabs?: Promise<EnemyPrefabMap>;
    tileInfo?: Promise<TileInfoMap>;
    trapInfo?: Promise<TrapInfoMap>;
    obstacles?: readonly RouteObstacle[];
    attractions?: (event: PreviewDispatch) => readonly Attraction[];
  },
) {
  const board = new Board(level.mapData);
  const planner = new RoutePlanner(new PathGrid(board));
  const routeCache = new Map<string, RoutePath | null>();
  /** 一组出兵用的路线数据：波次里的取 routes，分支里的取 extraRoutes */
  const routeData = (g: Pick<SpawnGroup, "extraRoute" | "routeIndex">) =>
    (g.extraRoute ? level.extraRoutes : level.routes)?.[g.routeIndex] ?? null;

  const stageId = options.stageId ?? "";
  const difficulties = availableDifficulties(level, stageId);
  // 突袭的关卡 id 带 #f#，险地的带 #s
  const preferred: Difficulty | undefined = stageId.endsWith("#f#")
    ? "FOUR_STAR"
    : stageId.endsWith("#s")
      ? "SIX_STAR"
      : undefined;
  const difficulty = ref<Difficulty>(
    preferred && difficulties.includes(preferred) ? preferred : difficulties[0],
  );

  const runes = createRuneChoices(level, difficulty, stageId, options.levelId);
  const { effectiveLevel } = runes;

  const enemyDbData = shallowRef<EnemyDatabase | null>(null);
  const enemyPrefabs = shallowRef<EnemyPrefabMap | null>(null);
  const tileInfoMap = shallowRef<TileInfoMap | null>(null);
  const trapInfoMap = shallowRef<TrapInfoMap | null>(null);
  const enemies = computed(() =>
    enemyDbData.value
      ? new EnemyIndex(enemyDbData.value, enemyPrefabs.value)
      : null,
  );
  const refs = new Map((level.enemyDbRefs ?? []).map((r) => [r.id, r]));
  const infoOf = (key: string) => enemies.value?.resolve(key, refs.get(key));

  // 关卡内所有可能出现的敌人键：收集基础移速 < 0.1 的目标，仅保留命中它们的恒等移速符文以触发原生 0.1 钳位。
  const staticEnemyKeys = new Set<string>();
  for (const r of level.enemyDbRefs ?? []) staticEnemyKeys.add(r.id);
  for (const w of level.waves ?? [])
    for (const f of w.fragments)
      for (const a of f.actions)
        if (a.actionType === "SPAWN" && a.key) staticEnemyKeys.add(a.key);
  for (const b of Object.values(level.branches ?? {}))
    for (const p of b.phases)
      for (const a of p.actions)
        if (a.actionType === "SPAWN" && a.key) staticEnemyKeys.add(a.key);
  const subMinEnemies = computed<readonly EnemySpeedTarget[]>((previous) => {
    if (!enemies.value) return [];
    const min = Math.fround(0.1);
    const next: EnemySpeedTarget[] = [];
    const seen = new Set<string>();
    const collect = (key: string) => {
      if (seen.has(key)) return;
      seen.add(key);
      const info = infoOf(key);
      if (info && info.moveSpeed < min)
        next.push({ key: info.id, rank: info.rank });
    };
    for (const key of staticEnemyKeys) collect(key);
    for (const r of effectiveLevel.value.runes ?? []) {
      if (r.key.toLowerCase() !== "level_enemy_replace") continue;
      for (const p of r.blackboard ?? [])
        if (p.key.toLowerCase() === "value" && p.valueStr) collect(p.valueStr);
    }
    if (
      previous &&
      previous.length === next.length &&
      previous.every((p, i) => p.key === next[i].key && p.rank === next[i].rank)
    )
      return previous;
    return next;
  });

  // 只有移速规则实际变化时才通知路线与回放重算，切换纯费用或攻防血量指标不触发重算。
  const speedRules = computed<readonly EnemySpeedRule[]>((previous) => {
    const raw = collectEnemySpeedRules(
      level,
      difficulty.value,
      runes.activeRunes.value,
    );
    const next = stripIdentitySpeedRules(raw, subMinEnemies.value);
    if (previous && sameEnemySpeedRules(previous, next)) return previous;
    return next;
  });
  // Scheduler._CreateEnemyItem (0x9AB390) 在实际 Spawn/Init 前对敌人模板执行 PreprocessEnemy，
  // 此时实例尚未绑定 actionData.hiddenGroup 或 enemy.data.enemyTags，同键敌人共享预处理移速。
  const speedOf = (info: EnemyInfo) =>
    resolveEnemyMoveSpeed(
      info.moveSpeed,
      { key: info.id, rank: info.rank },
      speedRules.value,
    );
  const phases = computed(() =>
    mapPhases(effectiveLevel.value, board, difficulty.value),
  );
  // -1 为全图。没有出兵行的阶段也允许手动取景，正常情况由表中选项或回放进度决定。
  const manualPhase = ref<number | null>(null);
  const isManualPhase = computed(
    () => manualPhase.value !== null && manualPhase.value >= 0,
  );
  function followPhase() {
    if (manualPhase.value !== -1) manualPhase.value = null;
  }
  function enemyOf(key: string): EnemyInfo {
    return (
      infoOf(key) ?? {
        id: key,
        name: "",
        rank: "normal",
        motion: "WALK",
        notCountInTotal: false,
        moveSpeed: 1,
        prefab: prefabOf(key, enemyPrefabs.value),
      }
    );
  }
  const START_TILES = new Set(["tile_start", "tile_flystart"]);
  function bornDelay(key: string, routeIndex: number, extraRoute: boolean) {
    const { prefab } = enemyOf(key);
    const start = (extraRoute ? level.extraRoutes : level.routes)?.[routeIndex]
      ?.startPosition;
    const tile = start && board.tile(start.row, start.col);
    return prefab.noDelayOnStartTile && tile && START_TILES.has(tile.tileKey)
      ? 0
      : prefab.delayToBorn;
  }
  // 抽取和手动指定分开保存。切换视角、翻表、跳帧及加载敌人资料均不消耗随机数。
  const draws = shallowRef(drawSpawns(level, options.random));
  const pins = reactive(new Map<string, number>());
  const selections = computed(() => new Map([...draws.value, ...pins]));
  const placementRunes = computed(() =>
    (effectiveLevel.value.runes ?? []).filter(
      (r) =>
        r.key.toLowerCase() === "level_predefine_tokens_random_spawn_on_tile" &&
        runeApplies(r, difficulty.value),
    ),
  );
  const canShufflePositions = computed(() =>
    hasPlacementTargets(
      board,
      level.predefines?.tokenInsts ?? [],
      placementRunes.value,
    ),
  );
  function place() {
    return placeTokens(
      board,
      level.predefines?.tokenInsts ?? [],
      placementRunes.value,
      options.random,
    );
  }
  const positions = shallowRef(place());
  function shufflePositions() {
    positions.value = place();
  }
  watch(
    placementRunes,
    (runes, old) => {
      if (runes.length !== old.length || runes.some((r, i) => r !== old[i]))
        shufflePositions();
    },
    { flush: "sync" },
  );

  const timingOptions = {
    get selections() {
      return selections.value;
    },
    get tokens() {
      return positions.value;
    },
    get trapInfo() {
      return trapInfoMap.value;
    },
    notCounted: (key: string) => infoOf(key)?.notCountInTotal ?? false,
    bornDelay,
  };
  const timeline = computed(() =>
    buildTimeline(effectiveLevel.value, difficulty.value, timingOptions),
  );
  function choose(id: string, index: number | null) {
    if (index === null) pins.delete(id);
    else if (
      timeline.value.randomGroups.find((g) => g.id === id)?.options[index]
        ?.probability
    )
      pins.set(id, index);
    else return;
    // 选定候选后，静态图立即指向这条路线。正在回放时保持所在范围及帧。
    if (!replay.enabled.value) {
      const row = timeline.value.groups.findIndex(
        (g) => g.randomGroupId === id,
      );
      if (row >= 0) {
        followPhase();
        state.selected = row;
      }
    }
  }
  function reroll() {
    draws.value = drawSpawns(level, options.random, (id) =>
      pins.has(id) ? draws.value.get(id) : undefined,
    );
  }
  const isNotCounted = (g: SpawnGroup) =>
    !!spawnOriginOf(g)?.action.notCountInTotal ||
    enemyOf(g.key).notCountInTotal;
  // 静态表沿用最短用时。模拟时同一秒的多个动作可能以不同顺序派发，按各自时钟的首只帧号排列。
  const spawnTable = computed(() => {
    const list = [...timeline.value.groups, ...timeline.value.branchGroups];
    if (!replay.enabled.value) return { groups: list, frames: null };
    const { waveFrames, enemyFrames, lastSpawn, lastCountedSpawn } =
      simulation.value;
    const mainRows: { group: SpawnGroup; frames: number[] }[] = [];
    const branchRows: { group: SpawnGroup; frames: number[] }[] = [];
    for (const group of list) {
      const origin = spawnOriginOf(group);
      const frames =
        (origin && enemyFrames.get(origin.fragment)?.[origin.index]) ?? [];
      (group.branch ? branchRows : mainRows).push({ group, frames });
    }
    // 主波次按波次号、首只帧号排序（修正静态时刻可能产生的跨波交错）。
    mainRows.sort(
      (a, b) =>
        a.group.wave - b.group.wave ||
        (a.frames[0] ?? Number.MAX_SAFE_INTEGER) -
          (b.frames[0] ?? Number.MAX_SAFE_INTEGER),
    );
    // 分支每段非随机行按首只帧号排序；互斥随机候选固定原位，但同一随机包内共同派发的行在各自槽位中按帧号排序。
    const packSlots = new Map<string, number[]>();
    let runStart = -1;
    const flushFixedRun = (end: number) => {
      if (runStart < 0) return;
      if (end - runStart > 1) {
        const slice = branchRows
          .slice(runStart, end)
          .sort(
            (a, b) =>
              (a.frames[0] ?? Number.MAX_SAFE_INTEGER) -
              (b.frames[0] ?? Number.MAX_SAFE_INTEGER),
          );
        branchRows.splice(runStart, slice.length, ...slice);
      }
      runStart = -1;
    };
    for (let i = 0; i < branchRows.length; i++) {
      const { group } = branchRows[i];
      if (group.chance != null && group.chance < 1) {
        flushFixedRun(i);
        const pack = spawnOriginOf(group)?.action.randomSpawnGroupPackKey;
        if (pack) {
          const key = `${scopeKey(group.branch)}:${pack}`;
          const slots = packSlots.get(key) ?? [];
          slots.push(i);
          packSlots.set(key, slots);
        }
      } else {
        if (runStart >= 0 && branchRows[i - 1].group.branch !== group.branch)
          flushFixedRun(i);
        if (runStart < 0) runStart = i;
      }
    }
    flushFixedRun(branchRows.length);
    for (const slots of packSlots.values()) {
      if (slots.length < 2) continue;
      const sorted = slots
        .map((idx) => branchRows[idx])
        .sort(
          (a, b) =>
            (a.frames[0] ?? Number.MAX_SAFE_INTEGER) -
            (b.frames[0] ?? Number.MAX_SAFE_INTEGER),
        );
      slots.forEach((idx, k) => {
        branchRows[idx] = sorted[k];
      });
    }
    const rows = [...mainRows, ...branchRows];
    return {
      groups: rows.map((r) => r.group),
      frames: {
        waves: waveFrames,
        last: lastSpawn,
        lastCounted: lastCountedSpawn,
        groups: rows.map((r) => r.frames),
      },
    };
  });
  const groups = computed(() => spawnTable.value.groups);
  const spawnFrames = computed(() => spawnTable.value.frames);
  /** 用户显式选中的出兵动作：预制体晚到导致出兵表重排时，按原始动作重新定位行号 */
  const selectedOrigin = shallowRef<SpawnOrigin | null>(null);
  /** 分支各随机组最近一次点选：跨组切换时不互相覆盖。 */
  const branchPicks = shallowRef<SpawnOrigin[]>([]);
  const selectedIndex = computed({
    get() {
      const list = groups.value;
      if (list.length === 0) return 0;
      if (selectedOrigin.value) {
        const index = list.findIndex((g) =>
          sameSpawnOrigin(g, selectedOrigin.value!),
        );
        if (index >= 0) return index;
      }
      return 0;
    },
    set(index: number) {
      const list = groups.value;
      if (list.length === 0) {
        selectedOrigin.value = null;
        return;
      }
      const clamped = Math.min(Math.max(index, 0), list.length - 1);
      const picked = list[clamped];
      const origin = spawnOriginOf(picked) ?? null;
      selectedOrigin.value = origin;
      if (
        origin &&
        picked.branch &&
        picked.chance != null &&
        picked.chance < 1
      ) {
        const groupKey = origin.action.randomSpawnGroupKey;
        branchPicks.value = [
          ...branchPicks.value.filter(
            (p) =>
              p.fragment !== origin.fragment ||
              (p.index !== origin.index &&
                (!groupKey || p.action.randomSpawnGroupKey !== groupKey)),
          ),
          origin,
        ];
      }
    },
  });
  const state = reactive({
    difficulty,
    /** 选中的出兵组（groups 的下标；用户选中后随原始出兵动作重排更新） */
    selected: selectedIndex,
    /** 鼠标停在出兵表哪一行上：先在地图上预览它的路线，不改选中 */
    hover: null as number | null,
    /** 画出全部路线，而不只是选中那组前后的 */
    showAll: false,
    /** 立体（同游戏镜头）/ 俯视 */
    view: "persp" as ViewMode,
    focusedRoute: null as string | null,
    routeGeometry: "sampled" as "schematic" | "sampled",
  });
  const current = computed<SpawnGroup | undefined>(
    () => groups.value[state.selected],
  );

  function select(index: number) {
    const n = groups.value.length;
    if (n === 0) return;
    followPhase();
    state.selected = index;
    if (replay.enabled.value && current.value) {
      const target = scopeKey(current.value.branch);
      if (replay.scopes.value.some((s) => s.key === target)) {
        replay.scope.value = target;
        if (target === "main") seekGroupPhase(current.value);
        state.focusedRoute = routeKey(current.value);
      } else {
        state.focusedRoute = null;
      }
    }
  }
  const step = (delta: number) => select(state.selected + delta);
  watch(
    [selections, effectiveLevel],
    () => {
      state.hover = null;
      state.focusedRoute = null;
    },
    { flush: "sync" },
  );
  // 换难度后出兵组变了：从头看
  watch(
    difficulty,
    () => {
      selectedOrigin.value = null;
      manualPhase.value = null;
      branchPicks.value = [];
      state.hover = null;
    },
    { flush: "sync" },
  );

  /**
   * 转向参数（MoveController._CalculateSteeringForce 0x958210）：
   * 关闭平滑转向时 factor / maxForce 均为 100；开启且预制体数据已就位时用预制体数值，
   * 否则退回地面 / 飞行的常见默认值。静态路线与模拟轨迹共用同一套口径。
   */
  function steeringParams(prefab: EnemyPrefab, fly: boolean) {
    if (level.options.steeringEnabled === false)
      return { factor: 100, maxForce: 100 };
    if (enemyPrefabs.value)
      return {
        factor: prefab.steeringFactor,
        maxForce: prefab.maxSteeringForce,
      };
    return {
      factor: fly ? 20 : 8,
      maxForce: fly ? 100 : 10,
    };
  }

  /** 这组敌人的转向数值；敌人数据还没回来时不知道，按瞬间转向画 */
  function steeringOf(
    g: Pick<SpawnGroup, "key" | "extraRoute" | "routeIndex">,
  ): Steering | undefined {
    const info = infoOf(g.key);
    if (!info) return undefined;
    const fly = routeData(g)?.motionMode === "FLY";
    return {
      speed: speedOf(info) * (level.options.moveMultiplier ?? 1),
      ...steeringParams(info.prefab, fly),
    };
  }

  /** 这组敌人的走法：同一条路线、转向数值相同的共用一份 */
  function pathOf(g: Pick<SpawnGroup, "key" | "extraRoute" | "routeIndex">) {
    const steering = steeringOf(g);
    const key = [
      g.extraRoute ? "x" : "",
      g.routeIndex,
      steering?.speed,
      steering?.factor,
      steering?.maxForce,
    ].join(",");
    if (!routeCache.has(key))
      routeCache.set(key, planner.plan(routeData(g), steering));
    return routeCache.get(key) ?? null;
  }

  // 负种子沿用计算器网页端的时钟种子。切换形状、跳帧、数据库加载都复用它。
  const seed = level.randomSeed;
  const mapSeed =
    seed != null && Number.isInteger(seed) && seed >= 0 && seed <= 0x7fffffff
      ? seed
      : Date.now() | 0;
  const simulation = computed(() => {
    const rawDevices: DeviceEvent[] = [];
    const tracks = new WeakMap<PreviewDispatch, MotionTrack>();
    const streams = new Map<string, MapSpawnRandom>();
    const multiplier =
      Number.isFinite(level.options.moveMultiplier) &&
      level.options.moveMultiplier >= 0
        ? level.options.moveMultiplier
        : 0.5;
    function trackOf(e: PreviewDispatch) {
      const route = routeData(e);
      if (!route || route.motionMode === "E_NUM") return null;
      const cached = tracks.get(e);
      if (cached) return cached;
      const enemy = e.kind === "enemy";
      const fly = route.motionMode === "FLY";
      const info = enemy ? enemyOf(e.key) : null;
      let jitter = zero;
      if (enemy) {
        const scope = scopeKey(e.branch);
        let rng = streams.get(scope);
        if (!rng) streams.set(scope, (rng = new MapSpawnRandom(mapSeed)));
        jitter = rng.offset(route);
      }
      const tile = gridOf(
        add(
          { x: route.startPosition.col, y: route.startPosition.row },
          add(route.spawnOffset ?? zero, jitter),
        ),
      );
      const startTile = board.tile(tile.row, tile.col);
      const delay =
        info?.prefab.noDelayOnStartTile &&
        startTile &&
        START_TILES.has(startTile.tileKey)
          ? 0
          : (info?.prefab.delayToBorn ?? 0);
      const track = buildMotionTrack(planner, route, {
        kind: e.kind,
        spawnRandomOffset: jitter,
        obstacles: options.obstacles,
        attractions: enemy ? options.attractions?.(e) : undefined,
        steering: info
          ? {
              speed: effectiveSpeed(speedOf(info), multiplier),
              ...steeringParams(info.prefab, fly),
            }
          : undefined,
        bornDelay: delay,
        startFrame: e.frame,
        waveStartFrame: e.waveStartFrame,
        fragmentStartFrame: e.fragmentStartFrame,
      });
      tracks.set(e, track);
      return track;
    }
    const waveFrames: number[] = [],
      cameraFrames: number[] = [];
    const plan = phases.value;
    const fallbackStarts = plan.areas.map(() => Infinity);
    // 静态表和回放分别预处理动作。用原始片段及动作下标关联，区分同名、同路或同一随机包内的出兵。
    const enemyFrames = new Map<SpawnOrigin["fragment"], number[][]>();
    let lastSpawn: number | undefined;
    let lastCountedSpawn: number | undefined;
    const data = buildTimeline(effectiveLevel.value, difficulty.value, {
      onWaveStart: (frame) => waveFrames.push(frame),
      onOpera: (key, frame) => {
        if (isCameraMove(key)) cameraFrames.push(frame);
      },
      ...timingOptions,
      branchSelections: branchPicks.value,
      // 调度始终先扣 prefab 时长，实际 BORN 再检查出生格。
      bornDelay: (key) => enemyOf(key).prefab.delayToBorn,
      onSpawn(event, { fragment, action, index }) {
        let rows = enemyFrames.get(fragment);
        if (!rows) enemyFrames.set(fragment, (rows = []));
        (rows[index] ??= []).push(event.frame);
        if (!event.branch) {
          lastSpawn = event.frame;
          if (!action.notCountInTotal && !enemyOf(event.key).notCountInTotal)
            lastCountedSpawn = event.frame;
          if (plan.areas.length > 1 && !plan.overlapping) {
            const route = routeData(event);
            const p = route ? plan.atRoute(route) : -1;
            if (p > 0)
              fallbackStarts[p] = Math.min(fallbackStarts[p], event.frame);
          }
        }
        trackOf(event);
      },
      onDevice: (event) => rawDevices.push(event),
      // 先检查已退场实例，再进行当帧的位移更新。
      enemyLifetime: (e) => {
        const t = trackOf(e);
        return t ? t.duration + 1 : 0;
      },
    });
    const list: ReplayActor[] = [];
    for (const e of data.dispatches) {
      const track = trackOf(e),
        route = (e.extraRoute ? level.extraRoutes : level.routes)?.[
          e.routeIndex
        ];
      if (track && route)
        list.push({
          event: e,
          track,
          fly: route.motionMode === "FLY",
          label:
            e.kind === "cursor" ? "路线预告" : enemyOf(e.key).name || e.key,
        });
    }
    // 仅保留实际引起显隐状态切换的装置事件，避免重复撤离/激活虚增回放时长。
    const stateByScope = new Map<string, Map<number, boolean>>();
    const devices: DeviceEvent[] = [];
    for (const e of rawDevices) {
      const scope = scopeKey(e.branch);
      let visible = stateByScope.get(scope);
      if (!visible) stateByScope.set(scope, (visible = new Map()));
      const prev = visible.get(e.index) ?? !data.predefines[e.index]?.hidden;
      if (prev === e.active) continue;
      visible.set(e.index, e.active);
      devices.push(e);
    }
    const starts = phaseStarts(plan, waveFrames, cameraFrames, fallbackStarts);
    return {
      actors: list,
      devices,
      starts,
      waveFrames,
      enemyFrames,
      lastSpawn,
      lastCountedSpawn,
    };
  });
  const replay: ReturnType<typeof createReplay> = createReplay(
    () => simulation.value.actors,
    () => current.value,
    () => {
      const hover = state.hover == null ? null : groups.value[state.hover];
      return hover && scopeKey(hover.branch) === replay.scope.value
        ? routeKey(hover)
        : state.focusedRoute;
    },
    {
      deviceScopes: () => {
        const seen = new Map<string, string>();
        for (const e of simulation.value.devices)
          if (e.branch)
            seen.set(
              scopeKey(e.branch),
              `${e.branch.key} · 第 ${e.branch.phase + 1} 段`,
            );
        return [...seen].map(([key, label]) => ({ key, label }));
      },
      lastDeviceFrame: (scope) => {
        // 「授法」主波次以切镜结束，后续出兵由独立分支触发。
        let last =
          scope === "main"
            ? Math.max(0, ...simulation.value.starts.filter(Number.isFinite))
            : 0;
        for (const e of simulation.value.devices)
          if (scopeKey(e.branch) === scope) last = Math.max(last, e.frame);
        return last;
      },
      plannedStop: (event, index) =>
        state.routeGeometry === "schematic"
          ? pathOf(event)?.stops[index]?.at
          : undefined,
    },
  );
  const naturalCost = computed(() =>
    createCostClock(level, difficulty.value, runes.activeRunes.value),
  );
  // 分支时钟从触发帧起算，无法确定对应的全局费用。
  const cost = computed(() =>
    replay.scope.value === "main"
      ? (naturalCost.value?.(replay.frame.value) ?? null)
      : null,
  );
  watch(
    () => state.difficulty,
    () => {
      state.focusedRoute = null;
      replay.scope.value = "main";
      replay.seek(0);
    },
    { flush: "sync" },
  );
  // 异步加载敌人资料/预制体或切换移速符文会改变各阶段起止帧：未切难度时按原阶段相对偏移重对齐，避免跳阶段或从头重播。
  watch(
    () =>
      [
        difficulty.value,
        replay.enabled.value ? simulation.value.starts : null,
      ] as const,
    ([diff, next], [prevDiff, prev]) => {
      if (
        diff !== prevDiff ||
        !replay.enabled.value ||
        replay.scope.value !== "main" ||
        !next ||
        !prev ||
        prev.length !== next.length
      )
        return;
      let oldPhase = 0;
      for (let i = prev.length - 1; i > 0; i--)
        if (prev[i] <= replay.frame.value) {
          oldPhase = i;
          break;
        }
      const oldStart = prev[oldPhase],
        newStart = next[oldPhase];
      if (!Number.isFinite(oldStart) || !Number.isFinite(newStart)) return;
      const nextPhaseStart = next[oldPhase + 1];
      const offset = replay.frame.value - oldStart;
      const target =
        oldPhase === 0
          ? Number.isFinite(nextPhaseStart) &&
            replay.frame.value >= nextPhaseStart
            ? Math.max(0, nextPhaseStart - 1)
            : replay.frame.value
          : Number.isFinite(nextPhaseStart)
            ? Math.min(
                newStart + offset,
                Math.max(newStart, nextPhaseStart - 1),
              )
            : newStart + offset;
      const clampedTarget = Math.max(
        0,
        Math.min(replay.maxFrame.value, Math.round(target)),
      );
      if (clampedTarget === replay.frame.value) return;
      const wasPlaying = replay.playing.value;
      replay.seek(clampedTarget);
      if (wasPlaying && replay.frame.value < replay.maxFrame.value)
        replay.togglePlay();
    },
    { flush: "sync" },
  );
  watch(
    replay.scope,
    () => {
      state.focusedRoute = null;
    },
    { flush: "sync" },
  );
  watch(replay.enabled, (on) => {
    if (!on) state.focusedRoute = null;
    else if (
      current.value &&
      replay.scope.value === "main" &&
      manualPhase.value === null
    )
      seekGroupPhase(current.value);
  });

  // 主波次按实际调度帧切镜（含等待放行）。分支独立计时，跨多阶段的分支跟随当前选中组取景。
  const replayPhase = computed(() => {
    const plan = phases.value;
    if (!plan.areas.length || !replay.enabled.value) return 0;
    const scope = replay.scope.value;
    if (scope !== "main") {
      const sel = current.value;
      if (sel && scopeKey(sel.branch) === scope) return plan.groupPhase(sel);
      const actor = simulation.value.actors.find(
        (a) => scopeKey(a.event.branch) === scope,
      );
      const route = actor && routeData(actor.event);
      if (route) return Math.max(0, plan.atRoute(route));
      const device = simulation.value.devices.find(
        (e) => scopeKey(e.branch) === scope,
      );
      const pos = device && timeline.value.predefines[device.index]?.position;
      return pos ? Math.max(0, plan.at(pos)) : 0;
    }
    const { starts } = simulation.value;
    for (let i = starts.length - 1; i > 0; i--)
      if (starts[i] <= replay.frame.value) return i;
    return 0;
  });
  const phaseIndex = computed(() => {
    if (manualPhase.value !== null) return manualPhase.value;
    if (replay.enabled.value) return replayPhase.value;
    const group = groups.value[state.hover ?? state.selected];
    return group ? phases.value.groupPhase(group) : 0;
  });
  const area = computed(() => phases.value.areas[phaseIndex.value]);
  function seekGroupPhase(group: SpawnGroup) {
    const plan = phases.value;
    if (!plan.areas.length || group.branch) return;
    const index = plan.groupPhase(group);
    if (index !== replayPhase.value) {
      const start = simulation.value.starts[index];
      if (Number.isFinite(start)) replay.seek(start);
      else if (manualPhase.value !== -1) manualPhase.value = index;
    }
  }
  function selectPhase(index: number) {
    if (index === -1) {
      manualPhase.value = -1;
      return;
    }
    const plan = phases.value;
    if (!plan.areas[index]) return;
    manualPhase.value = null;
    state.hover = null;
    // 从全图回到当前阶段只是改变取景，不重置播放进度或已选路线；若选行与阶段失同步（如全图期间开启了回放）则对齐首行。
    if (phaseIndex.value === index) {
      if (
        replay.enabled.value &&
        replay.scope.value === "main" &&
        current.value &&
        (scopeKey(current.value.branch) !== "main" ||
          plan.groupPhase(current.value) !== index)
      ) {
        const first = groups.value.find(
          (g) => !g.branch && plan.groupPhase(g) === index,
        );
        if (first) selectedOrigin.value = spawnOriginOf(first) ?? null;
      }
      return;
    }
    const row = groups.value.findIndex((g) => plan.groupPhase(g) === index);
    if (row < 0) {
      if (
        replay.enabled.value &&
        Number.isFinite(simulation.value.starts[index])
      ) {
        replay.selectScope("main");
        replay.seek(simulation.value.starts[index]);
      } else manualPhase.value = index;
      return;
    }
    select(row);
    if (replay.enabled.value) {
      state.focusedRoute = null;
      const target = groups.value[row];
      if (target.branch) replay.seek(0);
      else if (Number.isFinite(simulation.value.starts[index]))
        replay.seek(simulation.value.starts[index]);
      else manualPhase.value = index;
    }
  }
  watch([replayPhase, replay.scope], followPhase, { flush: "sync" });
  // 进度条跨过换景帧或下拉切换范围时同步定位出兵表。不监听 current，避免跨阶段分支选行或全图浏览被强制回弹。
  watch(
    [replayPhase, replay.scope],
    ([index, scope], [, prevScope]) => {
      if (!replay.enabled.value) return;
      const plan = phases.value;
      const selected = current.value;
      if (scope !== prevScope) {
        const inScope = (g: SpawnGroup) => scopeKey(g.branch) === scope;
        if (selected && inScope(selected)) return;
        const first =
          groups.value.find(
            (g) =>
              inScope(g) &&
              (!plan.areas.length || plan.groupPhase(g) === index),
          ) ?? groups.value.find(inScope);
        if (first) selectedOrigin.value = spawnOriginOf(first) ?? null;
        return;
      }
      if (!plan.areas.length || scope !== "main" || manualPhase.value === -1)
        return;
      const same = (g: SpawnGroup) => !g.branch && plan.groupPhase(g) === index;
      if (selected && same(selected)) return;
      state.focusedRoute = null;
      const first = groups.value.find(same);
      if (first) selectedOrigin.value = spawnOriginOf(first) ?? null;
    },
    { flush: "sync" },
  );
  const branchStart = computed(() => {
    const index = phaseIndex.value;
    if (!replay.enabled.value || replay.scope.value !== "main" || !area.value)
      return -1;
    const first = groups.value.findIndex(
      (g) => phases.value.groupPhase(g) === index,
    );
    return groups.value[first]?.branch ? first : -1;
  });
  watch(
    phases,
    (plan) => {
      if (manualPhase.value !== null && manualPhase.value >= plan.areas.length)
        manualPhase.value = null;
    },
    { flush: "sync" },
  );
  watch(
    groups,
    (list) => {
      if (
        selectedOrigin.value &&
        !list.some((g) => sameSpawnOrigin(g, selectedOrigin.value!))
      ) {
        if (replay.enabled.value) {
          const scope = replay.scope.value;
          const plan = phases.value;
          const index = replayPhase.value;
          const inScope = (g: SpawnGroup) => scopeKey(g.branch) === scope;
          const first =
            list.find(
              (g) =>
                inScope(g) &&
                (!plan.areas.length || plan.groupPhase(g) === index),
            ) ?? list.find(inScope);
          selectedOrigin.value = first ? (spawnOriginOf(first) ?? null) : null;
        } else {
          selectedOrigin.value = null;
        }
      }
      if (replay.enabled.value && state.focusedRoute !== null)
        state.focusedRoute = current.value ? routeKey(current.value) : null;
    },
    { flush: "sync" },
  );
  // 光标沿 next 链吸附，不能借用敌人的惯性轨迹。两种画法都按实际光标采样。
  const replayPaths = computed(() => {
    const paths = new Map<RoutePath, string>();
    const cursors = new Map<string, RoutePath>();
    const seen = new Set<MotionTrack>();
    const enemyKeys = new Set<string>();
    const tracks = new Map<RoutePath, MotionTrack>();
    for (const { event, track, fly } of simulation.value.actors) {
      if (scopeKey(event.branch) !== replay.scope.value || seen.has(track))
        continue;
      seen.add(track);
      const key = routeKey(event);
      const cursor = event.kind === "cursor";
      if (!cursor && state.routeGeometry === "schematic") {
        const path = pathOf(event);
        if (path) {
          paths.set(path, key);
          enemyKeys.add(key);
        }
        continue;
      }
      const lines = motionLines(track);
      if (!lines.length) continue;
      const path: RoutePath = {
        motion: fly ? "FLY" : "WALK",
        start: lines[0][0],
        end: lines.at(-1)!.at(-1)!,
        stops: [],
        patrol: false,
        legs: lines
          .filter((line) => line.length > 1)
          .map((points) => ({ kind: fly ? "fly" : "walk", points })),
      };
      if (cursor) cursors.set(key, path);
      else {
        tracks.set(path, track);
        paths.set(path, key);
        enemyKeys.add(key);
      }
    }
    return { paths, cursors, enemyKeys, tracks };
  });

  const boardRoutes = computed<BoardRoute[]>((previous) => {
    if (replay.enabled.value) {
      const { paths, cursors, enemyKeys, tracks } = replayPaths.value;
      const active = replay.highlights.value;
      const announced = replay.cursorRoutes.value;
      const routes: BoardRoute[] = [];
      for (const [path, key] of paths) {
        if (announced.has(key) && cursors.has(key) && active.has(key)) continue;
        const track = tracks.get(path);
        const bright =
          active.has(key) &&
          (!track ||
            !replay.visibleTracks.value.has(key) ||
            replay.visibleTracks.value.get(key)!.has(track));
        routes.push({ path, state: bright ? "active" : "dim" });
      }
      for (const [key, path] of cursors) {
        if (!enemyKeys.has(key) || (announced.has(key) && active.has(key)))
          routes.push({ path, state: active.has(key) ? "active" : "dim" });
      }
      // 播放时仅标记坐标变化，避免逐帧重新投影所有路线。
      if (
        previous?.length === routes.length &&
        previous.every(
          (old, i) =>
            old.path === routes[i].path && old.state === routes[i].state,
        )
      )
        return previous;
      return routes;
    }
    const cur = groups.value[state.hover ?? state.selected];
    const seen = new Set<RoutePath>();
    const out: BoardRoute[] = [];
    const add = (path: RoutePath | null, active: boolean) => {
      if (!path || seen.has(path)) return;
      seen.add(path);
      out.push({ path, state: active ? "active" : "dim" });
    };
    if (cur) add(pathOf(cur), true);
    for (const g of groups.value) {
      if (g === cur) continue;
      // 同时在场：波次里的按时间；分支里的只算同一段
      const near =
        cur &&
        (cur.branch
          ? g.branch?.key === cur.branch.key &&
            g.branch.phase === cur.branch.phase
          : !g.branch &&
            g.time <= cur.time + cur.interval * (cur.count - 1) &&
            g.time + g.interval * (g.count - 1) >= cur.time - TRAIL_SECONDS);
      if (state.showAll || near) add(pathOf(g), false);
    }
    return out;
  });

  const tokenNames = shallowRef<Record<string, string>>();
  const hasTokens =
    !!level.predefines?.tokenInsts?.length ||
    !!level.predefines?.characterInsts?.length;
  if (hasTokens && typeof window !== "undefined")
    fetchCharacterNames().then(
      (names) => (tokenNames.value = names),
      (error) => console.error("[StageMap] 装置名称读取失败", error),
    );

  const scopedDevices = computed(() =>
    replay.enabled.value
      ? simulation.value.devices.filter(
          (e) => scopeKey(e.branch) === replay.scope.value,
        )
      : null,
  );
  const deviceFrame = computed(() => {
    const events = scopedDevices.value;
    if (!events) return null;
    const frame = replay.frame.value;
    for (let i = events.length - 1; i >= 0; i--)
      if (events[i].frame <= frame) return events[i].frame;
    return -1;
  });
  const tokenName = (id: string) => tokenNames.value?.[id]?.trim() || id;
  const tokens = computed<BoardToken[]>(() => {
    const { predefines, activations } = timeline.value;
    const active =
      scopedDevices.value && deviceFrame.value !== null
        ? deviceState(scopedDevices.value, deviceFrame.value)
        : null;
    const out: BoardToken[] = [];
    for (const [index, p] of predefines.entries()) {
      const visible = active
        ? (active.get(index) ?? !p.hidden)
        : !p.hidden || activations.has(index);
      if (!visible || (area.value && !inArea(area.value, p.position))) continue;
      const id = p.inst.characterKey;
      out.push({
        id: String(index),
        pos: p.position,
        name: tokenName(id),
        hidden: !active && p.hidden,
        kind: deviceKind(id, trapInfoMap.value),
        icon: deviceIcon(id, trapInfoMap.value),
      });
    }
    return out;
  });

  const enemiesFailed = shallowRef(false);
  options.enemyDb?.then(
    (db) => (enemyDbData.value = db),
    (error) => {
      console.error("[StageMap] 敌人数据读取失败", error);
      enemiesFailed.value = true;
    },
  );
  options.enemyPrefabs?.then(
    (prefabs) => (enemyPrefabs.value = prefabs),
    (error) => console.error("[StageMap] 敌人预制体数据读取失败", error),
  );
  options.tileInfo?.then(
    (info) => (tileInfoMap.value = info),
    (error) => console.error("[StageMap] 地块说明读取失败", error),
  );
  options.trapInfo?.then(
    (info) => (trapInfoMap.value = info),
    (error) => console.error("[StageMap] 装置信息读取失败", error),
  );

  return {
    board,
    phases,
    phaseIndex,
    isManualPhase,
    area,
    selectPhase,
    branchStart,
    mapSeed,
    difficulties,
    runes,
    state,
    timeline,
    draws,
    pins,
    choose,
    reroll,
    placementRunes,
    canShufflePositions,
    shufflePositions,
    tokenName,
    groups,
    current,
    select,
    step,
    pathOf,
    routeData,
    boardRoutes,
    spawnFrames,
    isNotCounted,
    cost,
    replay,
    tokens,
    tileInfoMap,
    trapInfoMap,
    enemiesFailed,
    enemyOf,
  };
}

export type StageMapStore = ReturnType<typeof createStageMap>;
export const stageMapKey: InjectionKey<StageMapStore> = Symbol("stage-map");
export const useStageMap = () => inject(stageMapKey)!;
