import {
  deviceKey,
  predefineIndexMap,
  summonBranches,
  type TrapInfoMap,
} from "./devices";
import { randomSpawns, type RandomGroup } from "./randomSpawns";

import type {
  ActionData,
  Difficulty,
  FragmentData,
  LevelData,
  PredefinedInst,
  RuneData,
  WaveData,
} from "./level";

/**
 * 出兵时间表，照 2.7.81 的 Torappu.Battle.Scheduler（RVA 见各处注释），按「出现即被击倒」算——
 * 跟关卡页「最短用时」同一个口径（一倍速下所有敌人出场即被歼灭的理论用时）：
 * - 波（_DealWave 0x951ED0）：等 preDelay → 各阶段依次执行 → 等本波敌人清空（这里为 0）→ 等 postDelay；
 * - 阶段（_DealFragment 0x951A70）：各动作展开成若干项、按偏移排进同一个队列（_DealAction 0x919FB0），
 *   偏移都从阶段开始量，fragment.preDelay 只加在每项的偏移上、本身不单独等；
 *   队列逐项执行（ExecuteActionQueue 0x94E650），阶段时长 = 最大偏移，下一阶段不等敌人被击倒；
 *   偏移为负（自动路线预览在出兵前 3 秒）时整个阶段往后推；
 * - 出兵的偏移先减去敌人预制体的出生动画时长 delayToBorn（_CreateEnemyItem），敌人在原定时刻播完出生动画；
 * - 非出兵动作只占偏移、不占时间（剧情 / 对话要等玩家看完的那段不算）。
 * 分支（branches）由装置 / 关卡脚本在战斗中触发（波次不会启动它们），每段的时间从触发那一刻算，见 branchGroups。
 */

/** 一个出兵动作（SPAWN）：同一种敌人、同一条路线，按间隔出 count 只 */
export interface SpawnGroup {
  /** 第几波（从 0 数）；分支里的是 -1 */
  wave: number;
  /** 首只出现的时间（秒）；分支里的从这一段被触发时算 */
  time: number;
  /** 敌人 id（已按 level_enemy_replace 替换） */
  key: string;
  count: number;
  interval: number;
  routeIndex: number;
  /** 路线取 extraRoutes（分支里的出兵都是：_DealAction 把 useExtraRoute 改写成「是不是分支」） */
  extraRoute: boolean;
  /** 随机出兵：本动作保留下来的概率（含随包）；没有抽签条件时为 null */
  chance: number | null;
  /** 直接控制这个出兵动作的主波次随机组。 */
  randomGroupId?: string;
  /** 分支：哪一个分支的第几段 */
  branch: { key: string; phase: number } | null;
}

export interface WaveInfo {
  /** 本波开始的时间（秒） */
  start: number;
  /**
   * 进入下一波前等本波敌人：-1 = 等到全部被击倒，N = 最多等 N 秒（maxTimeWaitingForNextWave）。
   * 按「出现即被击倒」算时都不用等
   */
  maxWait: number;
}

/** 30 Hz、从 F0 数的调度派发帧（不是出生动画播完、路线移动或屏幕绘制的帧）。 */
export interface PreviewDispatch {
  kind: "enemy" | "cursor";
  frame: number;
  routeIndex: number;
  key: string;
  extraRoute: boolean;
  branch: SpawnGroup["branch"];
  waveStartFrame: number;
  fragmentStartFrame: number;
  /** 同源动作的候选概率；null 表示无抽签条件。 */
  chance: number | null;
}

export interface Timeline {
  /** 先主线，再按分支、段列出（各段独立从触发 F0 起算）。随机候选合排，不代表一次实战抽签。 */
  dispatches: PreviewDispatch[];
  groups: SpawnGroup[];
  randomGroups: RandomGroup[];
  /** 当前组合中由主波次或非召唤分支激活的预设下标（对应 predefines，首匹配）。 */
  activations: Set<number>;
  /** 分支里的出兵：按分支、段排，时间从各段被触发时算 */
  branchGroups: SpawnGroup[];
  waves: WaveInfo[];
  /** 关卡内的预设装置（hidden 已按 level_predefines_enable 改好） */
  predefines: PredefinedInst[];
  /** 计入总数的敌人只数（游戏左上角的 0 / N）；有随机出兵时是最少 / 最多 */
  enemyCount: { min: number; max: number };
  /** 当前难度所有组合的理论计数范围。 */
  possibleCount: { min: number; max: number };
  /** 最后一只出现的时间（秒）= 关卡页的「最短用时」 */
  duration: number;
}

export interface DeviceEvent {
  /** 在 Timeline.predefines 中的实例下标（同 BattleController 首匹配语义）。 */
  index: number;
  key: string;
  frame: number;
  active: boolean;
  branch: SpawnGroup["branch"];
}

export interface TimelineOptions {
  /** 敌人数据里的 notCountInTotal（数据还没回来时都算） */
  notCounted?: (key: string) => boolean;
  /** 出兵提前多少秒：敌人预制体的 delayToBorn（数据还没回来时按 0） */
  bornDelay?: (key: string, routeIndex: number, extraRoute: boolean) => number;
  /**
   * 仅供预览门控：返回 N 帧表示从派发帧起，到 frame + N 可放行。不提供时按立即退场。
   * N 向上取整、负数按 0；为免巡逻等不能结束的路线锁死预览，每只最多等 10 分钟（NaN / +Infinity 同上限）。
   */
  enemyLifetime?: (event: PreviewDispatch) => number;
  /** 按实际派发顺序消耗出生随机数，包括不阻塞波次的实例。 */
  onSpawn?: (event: PreviewDispatch, origin: SpawnOrigin) => void;
  /** 未提供时汇总所有候选。传入后，主波次的两套时钟只使用本局保留的动作。 */
  selections?: ReadonlyMap<string, number>;
  /** 传入后（含空数组），分支回放按段各自解析随机组，保留各组最近一次点选及其关联包。 */
  branchSelections?: readonly SpawnOrigin[];
  tokens?: readonly PredefinedInst[];
  trapInfo?: TrapInfoMap | null;
  onDevice?: (event: DeviceEvent) => void;
  /** 只记录主波次的逻辑帧，分支从自己的 F0 起算。 */
  onWaveStart?: (frame: number) => void;
  onOpera?: (key: string, frame: number) => void;
}

const DIFFICULTY_BITS: Record<RuneData["difficultyMask"], number> = {
  NONE: 0,
  NORMAL: 1,
  FOUR_STAR: 2,
  EASY: 4,
  SIX_STAR: 8,
  ALL: 15,
};

/** LegacyInLevelRuneData.CheckValidForDifficulty 0x251D2F0：(difficulty & mask) == difficulty */
export const runeApplies = (rune: RuneData, difficulty: Difficulty) => {
  const bit = DIFFICULTY_BITS[difficulty];
  return (bit & DIFFICULTY_BITS[rune.difficultyMask]) === bit;
};

/**
 * 这份关卡文件用在哪几个难度上。一份文件至多两个：普通 + 突袭（#f#）或常规 + 险地（#s）；
 * easy_ / tough_ 开头的关卡单独一份文件（BattleInOut.InParams.GetFinalDifficulty 0x5E0F50：
 * diffGroup EASY → EASY，TOUGH → FOUR_STAR）。没有关卡 id 时看符文里出现过的难度
 */
export function availableDifficulties(
  level: LevelData,
  stageId = "",
): Difficulty[] {
  if (stageId.startsWith("easy_")) return ["EASY"];
  if (stageId.startsWith("tough_")) return ["FOUR_STAR"];
  const masks = new Set(level.runes?.map((r) => r.difficultyMask));
  const out: Difficulty[] = ["NORMAL"];
  if (masks.has("FOUR_STAR")) out.push("FOUR_STAR");
  if (masks.has("SIX_STAR") || Object.keys(level.optionalRunes ?? {}).length)
    out.push("SIX_STAR");
  return out;
}

const bbStrings = (rune: RuneData, key: string) =>
  (rune.blackboard ?? [])
    .filter((p) => p.key.toLowerCase() === key && p.valueStr)
    .map((p) => p.valueStr!);

export function actionFilter(runes: readonly RuneData[]) {
  // 2.7.81 Scheduler.Init 0x9135C0：启用的隐藏组 = enable 的 − disable 的
  const enabled = new Set(
    runes
      .filter((r) => r.key.toLowerCase() === "level_hidden_group_enable")
      .flatMap((r) => bbStrings(r, "key")),
  );
  for (const r of runes.filter(
    (r) => r.key.toLowerCase() === "level_hidden_group_disable",
  ))
    for (const k of bbStrings(r, "key")) enabled.delete(k);
  /** 2.7.81 Scheduler.CheckActionEnabled 0x912B50（2.8.01 0x9A4580） */
  return (a: ActionData) =>
    a.hiddenGroup === null || enabled.has(a.hiddenGroup);
}

export interface SpawnOrigin {
  readonly fragment: FragmentData;
  readonly action: ActionData;
  readonly index: number;
}
const origins = new WeakMap<PreviewDispatch | SpawnGroup, SpawnOrigin>();

export function spawnOriginOf(group: SpawnGroup): SpawnOrigin | undefined {
  return origins.get(group);
}

export function sameSpawnOrigin(
  group: SpawnGroup,
  origin: SpawnOrigin,
): boolean {
  const current = origins.get(group);
  return (
    !!current &&
    current.fragment === origin.fragment &&
    current.action === origin.action &&
    current.index === origin.index
  );
}

export function belongsToGroup(
  event: PreviewDispatch,
  group: SpawnGroup | undefined,
) {
  if (!group) return false;
  const a = origins.get(event),
    b = origins.get(group);
  return (
    !!a &&
    !!b &&
    a.fragment === b.fragment &&
    (a.action === b.action ||
      (!!a.action.randomSpawnGroupPackKey &&
        a.action.randomSpawnGroupPackKey === b.action.randomSpawnGroupPackKey))
  );
}

interface PreparedAction {
  origin: SpawnOrigin;
  randomGroupId?: string;
  action: ActionData;
  bornDelay: number;
  chance: number | null;
}

interface PreparedFragment {
  resolved: boolean;
  preDelay: number;
  actions: PreparedAction[];
}

type PreparedWave = Omit<WaveData, "fragments"> & {
  fragments: PreparedFragment[];
};
interface PreparedPhase {
  branch: NonNullable<SpawnGroup["branch"]>;
  fragment: PreparedFragment;
}

/** 静态秒表只需要每组首只和片段偏移的两端，不必物化逐只队列。保留负偏移平移片段的口径。 */
function scheduleGroups(
  fragment: PreparedFragment,
  clock: number,
  where: Pick<SpawnGroup, "wave" | "extraRoute" | "branch">,
) {
  const groups: SpawnGroup[] = [];
  let first = 0;
  let last = -Infinity;
  const include = (t: number) => {
    first = Math.min(first, t);
    last = Math.max(last, t);
  };
  for (const {
    action,
    bornDelay,
    chance,
    origin,
    randomGroupId,
  } of fragment.actions) {
    const t = fragment.preDelay + action.preDelay;
    if (action.actionType !== "SPAWN") {
      include(t);
      if (action.actionType === "PREVIEW_CURSOR") include(t + 0.3);
      continue;
    }
    const start = Math.max(0, t - bornDelay);
    const count = Math.floor(action.count);
    if (count > 0) {
      include(start);
      include(start + (count - 1) * action.interval);
      groups.push({
        ...where,
        time: clock + start,
        key: action.key,
        count: action.count,
        interval: action.interval,
        routeIndex: action.routeIndex,
        chance,
        randomGroupId,
      });
      origins.set(groups[groups.length - 1], origin);
    }
    if (action.autoPreviewRoute) {
      include(start - 3);
      include(start - 2.7);
    }
  }
  for (const g of groups) g.time -= first;
  return { groups, length: last === -Infinity ? 0 : last - first };
}

const f32 = Math.fround;
const FRAME_SECONDS = f32(1 / 30);
const MAX_LIFETIME_FRAMES = 10 * 60 * 30;

/** WaitForFixedSeconds：float32 除法、半帧取偶数，正等待至少一帧。 */
function delayFrames(seconds: number) {
  if (!(seconds > 0)) return 0;
  const frames = f32(f32(seconds) / FRAME_SECONDS);
  const floor = Math.floor(frames);
  return Math.max(
    1,
    frames - floor === 0.5 ? floor + (floor % 2) : Math.round(frames),
  );
}

interface QueueItem {
  offset: number;
  type: ActionData["actionType"];
  source: PreparedAction;
}

/** Scheduler 的中轴双向快排：同偏移也会交换，不是稳定排序；须连不可见的动作一起排。 */
function sortQueue(items: QueueItem[]) {
  const stack = [[0, items.length - 1]];
  while (stack.length) {
    const [left, right] = stack.pop()!;
    if (left >= right) continue;
    const pivot = items[(left + right) >>> 1].offset;
    let lo = left;
    let hi = right;
    while (lo <= hi) {
      while (items[lo].offset < pivot) lo++;
      while (items[hi].offset > pivot) hi--;
      if (lo <= hi) {
        [items[lo], items[hi]] = [items[hi], items[lo]];
        lo++;
        hi--;
      }
    }
    if (left < hi) stack.push([left, hi]);
    if (lo < right) stack.push([lo, right]);
  }
}

function expandQueue(fragment: PreparedFragment) {
  const items: QueueItem[] = [];
  for (const source of fragment.actions) {
    const { action, bornDelay } = source;
    if (action.managedByScheduler === false) continue;
    const delay = f32(f32(fragment.preDelay) + f32(action.preDelay));
    const start = Math.max(0, f32(delay - f32(bornDelay)));
    const add = (type: QueueItem["type"], offset: number) => {
      items.push({ type, offset: f32(offset), source });
    };
    const cursors = (at: number) => {
      add("PREVIEW_CURSOR", at);
      add("PREVIEW_CURSOR", at + f32(0.3));
    };
    if (action.actionType === "SPAWN") {
      const count = Math.floor(action.count);
      if (!(count > 0)) continue;
      const interval = f32(Math.max(0, action.interval));
      for (let i = 0; i < count; i++) add("SPAWN", start + f32(i * interval));
      if (action.autoPreviewRoute) cursors(Math.max(0, f32(start - 3)));
      if (action.autoDisplayEnemyInfo) add("DISPLAY_ENEMY_INFO", start);
    } else if (action.actionType === "PREVIEW_CURSOR") cursors(start);
    else add(action.actionType, start);
  }
  sortQueue(items);
  return items;
}

function buildDispatches(
  waves: PreparedWave[],
  phases: PreparedPhase[],
  predefineIndex: ReadonlyMap<string, number>,
  { enemyLifetime, onSpawn, onDevice, onWaveStart, onOpera }: TimelineOptions,
) {
  const dispatches: PreviewDispatch[] = [];
  function dispatchFragment(
    fragment: PreparedFragment,
    waveStartFrame: number,
    fragmentStartFrame: number,
    branch: SpawnGroup["branch"],
  ) {
    let frame = fragmentStartFrame;
    let previousOffset = 0;
    let fragmentClear = 0;
    let waveClear = 0;
    for (const { offset, source, type } of expandQueue(fragment)) {
      const { action } = source;
      // 表中保留基础概率。已抽签的回放无需在标记层再次按选中行筛选。
      const chance = fragment.resolved ? null : source.chance;
      frame += delayFrames(f32(offset - previousOffset));
      previousOffset = offset;
      // 无效项及空预设激活仍等偏移，但既不派发也不占执行帧。
      if (
        action.isValid === false ||
        (!action.key &&
          (type === "ACTIVATE_PREDEFINED" || type === "TRIGGER_PREDEFINED"))
      )
        continue;
      if (!branch && type === "PLAY_OPERA") onOpera?.(action.key, frame);
      if (
        action.key &&
        (type === "ACTIVATE_PREDEFINED" || type === "WITHDRAW_PREDEFINED")
      ) {
        const index = predefineIndex.get(action.key);
        if (index !== undefined)
          onDevice?.({
            index,
            key: action.key,
            frame,
            active: type === "ACTIVATE_PREDEFINED",
            branch,
          });
      }
      if (type === "SPAWN" || type === "PREVIEW_CURSOR") {
        const event: PreviewDispatch = {
          kind: type === "SPAWN" ? "enemy" : "cursor",
          frame,
          routeIndex: action.routeIndex,
          key: action.key ?? "",
          extraRoute: branch !== null,
          branch,
          waveStartFrame,
          fragmentStartFrame,
          chance,
        };
        if (chance !== null) origins.set(event, source.origin);
        dispatches.push(event);
        if (type === "SPAWN") onSpawn?.(event, source.origin);
        if (
          enemyLifetime &&
          type === "SPAWN" &&
          !branch &&
          !action.isUnharmfulAndAlwaysCountAsKilled &&
          (action.blockFragment || !action.dontBlockWave)
        ) {
          const n = enemyLifetime(event);
          const clear =
            frame +
            (Number.isNaN(n)
              ? MAX_LIFETIME_FRAMES
              : Math.min(MAX_LIFETIME_FRAMES, Math.max(0, Math.ceil(n))));
          if (action.blockFragment)
            fragmentClear = Math.max(fragmentClear, clear);
          if (!action.dontBlockWave) waveClear = Math.max(waveClear, clear);
        }
      }
      frame++; // 动作执行时偏移计时器暂停一帧（剧情、自动图鉴等也占这一帧）。
    }
    return { nextFragment: Math.max(frame + 1, fragmentClear), waveClear };
  }

  let frame = 0;
  for (const wave of waves) {
    const start = frame + Math.max(1, delayFrames(wave.preDelay));
    frame = start;
    onWaveStart?.(start);
    let waveClear = start;
    for (const fragment of wave.fragments) {
      const done = dispatchFragment(fragment, start, frame, null);
      frame = done.nextFragment;
      waveClear = Math.max(waveClear, done.waveClear);
    }
    if (!wave.fragments.length) frame++;
    // 所有片段已放行后才开始算波次超时；首次检查也算一帧。波后和下一波波前分帧检查。
    const wait = wave.maxTimeWaitingForNextWave;
    if (wait != null && wait >= 0)
      waveClear = Math.min(
        waveClear,
        frame + Math.max(0, delayFrames(wait) - 1),
      );
    frame =
      Math.max(frame, waveClear) + Math.max(1, delayFrames(wave.postDelay));
  }
  for (const { fragment, branch } of phases)
    dispatchFragment(fragment, 0, 0, branch);
  return dispatches;
}

export function buildTimeline(
  level: LevelData,
  difficulty: Difficulty,
  {
    notCounted = () => false,
    bornDelay = () => 0,
    selections,
    branchSelections,
    tokens = level.predefines?.tokenInsts ?? [],
    trapInfo,
    ...hooks
  }: TimelineOptions = {},
): Timeline {
  const runes = (level.runes ?? []).filter((r) => runeApplies(r, difficulty));
  const byKey = (key: string) =>
    runes.filter((r) => r.key.toLowerCase() === key);

  const isEnabled = actionFilter(runes);

  // LEnemyKeyReplace.PreprocessLevelData 0xCFB030：只改波次里的 SPAWN / DISPLAY_ENEMY_INFO，分支不改
  const replace = new Map<string, string>();
  for (const r of byKey("level_enemy_replace")) {
    const [from] = bbStrings(r, "key");
    const [to] = bbStrings(r, "value");
    if (from && to) replace.set(from, to);
  }

  // LPredefinesInstEnable.PreprocessLevelData 0xD001E0：别名（没有别名时用 characterKey）在黑板里的，hidden = (值 == 0)
  const predefineSwitch = new Map<string, boolean>();
  for (const r of byKey("level_predefines_enable"))
    for (const p of r.blackboard ?? [])
      predefineSwitch.set(p.key, p.value === 0);
  const predefines = [
    ...(level.predefines?.characterInsts ?? []),
    ...tokens,
  ].map((inst) => {
    const hidden = predefineSwitch.get(deviceKey(inst));
    return hidden === undefined ? inst : { ...inst, hidden };
  });
  const predefineIndex = predefineIndexMap(predefines);

  const enemyCount = { min: 0, max: 0 };
  const possibleCount = { min: 0, max: 0 };

  const randomGroups: RandomGroup[] = [];
  const activations = new Set<number>();

  /** 两套时钟共用同一次难度、随机与出生动画预处理，不在预览层重新抽签。 */
  function prepare(
    fragment: FragmentData,
    wave: number,
    fragmentIndex: number,
  ) {
    const extraRoute = wave < 0;
    const allActions = fragment.actions.map((a) =>
      !extraRoute &&
      (a.actionType === "SPAWN" || a.actionType === "DISPLAY_ENEMY_INFO") &&
      replace.has(a.key)
        ? { ...a, key: replace.get(a.key)! }
        : a,
    );
    // 2.7.91 SchedulerDriver._InitScheduler 0x97CDC0：随机预处理先于隐藏组检查。
    // 未启用的选项仍占权重，抽中它时本组可能不出兵；随包动作也要一起计数。
    const random = randomSpawns(allActions);
    const draw =
      !extraRoute && selections
        ? random.resolve(wave, fragmentIndex, selections, isEnabled)
        : null;
    const branchDraw =
      extraRoute && branchSelections !== undefined
        ? random.resolveBranch(
            branchSelections
              .filter((o) => o.fragment === fragment)
              .map((o) => allActions[o.index])
              .filter((a): a is ActionData => a !== undefined),
            isEnabled,
          )
        : null;
    const keeper = draw?.keep ?? branchDraw?.keep ?? null;
    if (draw) randomGroups.push(...draw.groups);
    const counted = (a: ActionData) =>
      a.actionType !== "SPAWN" ||
      !isEnabled(a) ||
      !a.key ||
      a.notCountInTotal ||
      notCounted(a.key)
        ? 0
        : a.count;
    let total = 0;
    // 空 key 的出兵、EMPTY 都是随机组里「这次不出」的那一项（只出现在肉鸽关卡），随机预处理最后会删掉
    const actions: PreparedAction[] = [];
    for (const [index, action] of allActions.entries()) {
      if (
        !isEnabled(action) ||
        action.actionType === "EMPTY" ||
        (action.actionType === "SPAWN" && !action.key)
      )
        continue;
      if (keeper && !keeper(action)) continue;
      const chance = random.chance(action);
      if (chance === 0) continue;
      if (draw) total += counted(action);
      if (
        action.actionType === "ACTIVATE_PREDEFINED" &&
        action.key &&
        action.managedByScheduler !== false &&
        action.isValid !== false
      ) {
        const target = predefineIndex.get(action.key);
        if (target !== undefined) activations.add(target);
      }
      actions.push({
        origin: { fragment, action: fragment.actions[index], index },
        randomGroupId: draw?.ids.get(action.randomSpawnGroupKey ?? ""),
        action,
        chance,
        bornDelay:
          action.actionType === "SPAWN"
            ? bornDelay(action.key, action.routeIndex, extraRoute)
            : 0,
      });
    }
    const possible = random.countRange(counted);
    const range = draw ? { min: total, max: total } : possible;
    return {
      preDelay: fragment.preDelay,
      actions,
      range,
      possible,
      resolved: !!(draw || branchDraw),
    };
  }

  const main = (level.waves ?? []).map((wave, w) => ({
    ...wave,
    fragments: wave.fragments.map((fragment, f) => prepare(fragment, w, f)),
  }));
  const groups: SpawnGroup[] = [];
  const waves: WaveInfo[] = [];
  let clock = 0;
  main.forEach((wave, w) => {
    clock += wave.preDelay;
    waves.push({ start: clock, maxWait: wave.maxTimeWaitingForNextWave });
    for (const fragment of wave.fragments) {
      const done = scheduleGroups(fragment, clock, {
        wave: w,
        extraRoute: false,
        branch: null,
      });
      // Scheduler.Init：总数 = 波次里启用的 SPAWN 的 count 之和，去掉 notCountInTotal 的；随机组按每组最少 / 最多算
      enemyCount.min += fragment.range.min;
      enemyCount.max += fragment.range.max;
      possibleCount.min += fragment.possible.min;
      possibleCount.max += fragment.possible.max;
      groups.push(...done.groups);
      clock += done.length;
    }
    clock += wave.postDelay;
  });
  // 同一时刻的按动作在数据里的先后（排序是稳定的）
  groups.sort((a, b) => a.time - b.time);
  const duration = Math.max(
    0,
    ...groups.map((g) => g.time + g.interval * (g.count - 1)),
  );

  // Scheduler._DealBranchPhase 0x951450：每段像阶段一样排，时间从被触发时算
  const branchGroups: SpawnGroup[] = [];
  const phases: PreparedPhase[] = [];
  const summons = summonBranches(tokens, trapInfo);
  for (const [key, branch] of Object.entries(level.branches ?? {})) {
    if (summons.has(key)) continue;
    branch.phases.forEach((phase, i) => {
      const fragment = prepare(phase, -1, i);
      const where = { key, phase: i };
      phases.push({ branch: where, fragment });
      const done = scheduleGroups(fragment, 0, {
        wave: -1,
        extraRoute: true,
        branch: where,
      });
      branchGroups.push(...done.groups.sort((a, b) => a.time - b.time));
    });
  }

  let dispatches: PreviewDispatch[] | undefined;
  return {
    groups,
    branchGroups,
    randomGroups,
    activations,
    waves,
    predefines,
    enemyCount,
    possibleCount,
    duration,
    // 只读静态表的调用方不排序逐只队列，也不做退场估算。
    get dispatches() {
      return (dispatches ??= buildDispatches(
        main,
        phases,
        predefineIndex,
        hooks,
      ));
    },
  };
}
