import { runeApplies } from "./timeline";

import type { EnemyRank } from "./enemies";
import type {
  BlackboardPair,
  Difficulty,
  LevelData,
  MapData,
  RuneData,
} from "./level";

// 对齐 2.8.01 Torappu.Battle.Runes.Rune / RuneManager：
// - 属性运算在 Q32.32 FP 上执行，每一步按 [Meta(6, 0.1)] 钳位到 >= FP(0.1) 并以 float32 写回；
// - PriorityQueue.Add (0x54E3110) 在 newItem.CompareTo(existing) <= 0 处插入，
//   即按 priorityQueue 升序、同优先级后加载者优先（LIFO）：
//   add_other_rune_blackb (499) < enemy_attribute_add / enemy_attribute_additive_mul / exclude_other_rune (500)
//   < enemy_attribute_mul / ebuff_attribute (501) < assign_other_rune_blackb (502)；
// - RuneManager.PreprocessRuneData (0xDAC0C0) 逆序遍历 PriorityQueue（priority 降序、同优先级 FIFO）：
//   assign_other_rune_blackb (502) → exclude_other_rune (500) → add_other_rune_blackb (499)；
// - RuneManager.PreprocessEnemy (0xDABAC0) 正序遍历 PriorityQueue，最后统一按首次注册的 group 顺序
//   执行 ApplyAdditiveMulAttribute（默认 group 为 "@DEFAULT_GROUP"）。
const FP_ONE = 1n << 32n;
const FP_SCALE = 2 ** 32;
const FP_INV = Math.fround(2 ** -32);
const DEFAULT_GROUP_KEY = "@DEFAULT_GROUP";

const toFP = (x: number): bigint =>
  BigInt(Math.trunc(Math.fround(x) * FP_SCALE));
const fromFP = (fp: bigint): number => Math.fround(Number(fp) * FP_INV);
const mulFP = (a: bigint, b: bigint): bigint => (a * b) >> 32n;
const FP_MIN_MOVE_SPEED = toFP(0.1);
const clampMoveSpeed = (fp: bigint): bigint =>
  fp < FP_MIN_MOVE_SPEED ? FP_MIN_MOVE_SPEED : fp;

const RANK_TO_LEVEL_TYPE: Record<EnemyRank, "NORMAL" | "ELITE" | "BOSS"> = {
  normal: "NORMAL",
  elite: "ELITE",
  boss: "BOSS",
};

// 2.8.01 AttributesData.get_fieldMetas() 中带 [Meta(AttributeType)] 的全部属性键（小写）；
// RegisterBlackboardInAdditiveByGroup (0xDB0B20) 对任意命中的属性都会首次注册对应 group。
const ATTRIBUTE_KEYS = new Set([
  "max_hp",
  "atk",
  "def",
  "magic_resistance",
  "cost",
  "block_cnt",
  "move_speed",
  "attack_speed",
  "base_attack_time",
  "hp_recovery_per_sec",
  "sp_recovery_per_sec",
  "ability_range_forward_extend",
  "max_deploy_count",
  "def_penetrate",
  "magic_resist_penetrate",
  "hp_recovery_per_sec_by_max_hp_ratio",
  "taunt_level",
  "respawn_time",
  "max_deck_stack_cnt",
  "mass_level",
  "base_force_level",
  "def_penetrate_fixed",
  "one_minus_status_resistance",
  "magic_resist_penetrate_fixed",
  "max_ep",
  "ep_recovery_per_sec",
  "sp_recover_ratio",
  "ep_damage_resistance",
  "ep_resistance",
  "damage_hitrate_physical",
  "damage_hitrate_magical",
  "ep_break_recover_speed",
  "slow_down",
  "block_radius_scale",
]);

type SpeedRuneKind = "add" | "mul" | "additive_mul";
type MetaRuneKind = "assign" | "exclude" | "add_bb";
type RuneKind = SpeedRuneKind | MetaRuneKind;

export interface EnemySpeedRule {
  readonly kind: SpeedRuneKind;
  /** null 仅用于 additive_mul 非移速属性占位：只影响 group 首次注册顺序，不直接乘算或触发钳位。 */
  readonly value: number | null;
  readonly group: string;
  readonly enemyIds: readonly string[] | null;
  readonly enemyExcludes: readonly string[] | null;
  readonly levelTypes: readonly string[] | null;
  readonly hiddenGroups: readonly string[] | null;
  readonly filterTags: readonly string[] | null;
  readonly filterTagExcludes: readonly string[] | null;
}

export interface EnemySpeedTarget {
  readonly key: string;
  readonly rank: EnemyRank;
  /** 仅用于模拟 Rune.Verify；Scheduler._CreateEnemyItem 预处理时尚未写入实例标签与动作。 */
  readonly tags?: readonly string[];
  readonly hiddenGroup?: string | null;
}

/** Blackboard.TryGetString (0x237ACE0)：键名忽略大小写，跳过空字符串。 */
function bbString(
  blackboard: readonly BlackboardPair[] | null | undefined,
  key: string,
): string | undefined {
  if (!blackboard || !key) return undefined;
  const keyLower = key.toLowerCase();
  for (const p of blackboard) {
    if (p.key.toLowerCase() === keyLower && p.valueStr) return p.valueStr;
  }
  return undefined;
}

/** Blackboard._TryGetNumber (0x237B0B0)：键名忽略大小写，仅接受数值条目（valueStr 为空）。 */
function bbFloat(
  blackboard: readonly BlackboardPair[] | null | undefined,
  key: string,
): number | undefined {
  if (!blackboard || !key) return undefined;
  const keyLower = key.toLowerCase();
  for (const p of blackboard) {
    if (
      p.key.toLowerCase() === keyLower &&
      !p.valueStr &&
      typeof p.value === "number" &&
      Number.isFinite(p.value)
    ) {
      return Math.fround(p.value);
    }
  }
  return undefined;
}

/**
 * RuneData._PopulateAdditionalFiltersFromBlackboard (0x2574410)：
 * 黑板未提供非空字符串时清为 null；提供时按 '|' 去除空项分割，并在非空 selector 列表后追加。
 * 即使分割结果为空数组（如 "||"）也保留空数组而非 null（匹配 0 个目标）。
 */
function populateFilter(
  blackboard: readonly BlackboardPair[] | null | undefined,
  selectorList: readonly string[] | null | undefined,
  key: string,
  lowercase = false,
): string[] | null {
  const raw = bbString(blackboard, key);
  if (raw === undefined) return null;
  const parts = raw.split("|").filter(Boolean);
  const merged = selectorList ? [...selectorList, ...parts] : parts;
  return lowercase ? merged.map((s) => s.toLowerCase()) : merged;
}

function runeMetaOf(key: string): { kind: RuneKind; priority: number } | null {
  switch (key.toLowerCase()) {
    case "enemy_attribute_add":
      return { kind: "add", priority: 500 };
    case "enemy_attribute_mul":
    case "ebuff_attribute":
      return { kind: "mul", priority: 501 };
    case "enemy_attribute_additive_mul":
      return { kind: "additive_mul", priority: 500 };
    case "assign_other_rune_blackb":
      return { kind: "assign", priority: 502 };
    case "exclude_other_rune":
      return { kind: "exclude", priority: 500 };
    case "add_other_rune_blackb":
      return { kind: "add_bb", priority: 499 };
    default:
      return null;
  }
}

function isMetaKind(kind: RuneKind): kind is MetaRuneKind {
  return kind === "assign" || kind === "exclude" || kind === "add_bb";
}

/** Blackboard.Assign (0x2378AA0)：覆盖已有首条同名字段（忽略大小写），不存在时追加。 */
function assignBlackboard(
  target: BlackboardPair[],
  source: readonly BlackboardPair[],
): void {
  if (!source.length) return;
  if (!target.length) {
    for (const pair of source) target.push({ ...pair });
    return;
  }
  for (const pair of source) {
    const keyLower = pair.key.toLowerCase();
    const index = target.findIndex((p) => p.key.toLowerCase() === keyLower);
    if (index >= 0) target[index] = { ...pair };
    else target.push({ ...pair });
  }
}

/** Blackboard.AddBlackboardStrictly (0x2378050)：仅对目标已有数值条目逐项按 float32 累加。 */
function addBlackboardStrictly(
  target: BlackboardPair[],
  source: readonly BlackboardPair[],
): void {
  for (let i = 0; i < target.length; i++) {
    const entry = target[i];
    if (entry.valueStr) continue;
    const delta = bbFloat(source, entry.key);
    if (delta === undefined) continue;
    target[i] = {
      key: entry.key,
      value: Math.fround(Math.fround(entry.value) + delta),
      valueStr: null,
    };
  }
}

/** 符文是否可能影响敌人移速（供 UI 筛选使用，忽略 mul=1 或 add/additive_mul=0 的占位字段）。 */
export function affectsMoveSpeed(
  rune: Pick<RuneData, "key" | "blackboard">,
): boolean {
  const key = rune.key.toLowerCase();
  const speed = bbFloat(rune.blackboard, "move_speed");
  switch (key) {
    case "enemy_attribute_mul":
    case "ebuff_attribute":
      return speed !== undefined && speed !== 1;
    case "enemy_attribute_add":
    case "enemy_attribute_additive_mul":
    case "add_other_rune_blackb":
      return speed !== undefined && speed !== 0;
    case "assign_other_rune_blackb":
      return (
        speed !== undefined || bbString(rune.blackboard, "group") !== undefined
      );
    default:
      return false;
  }
}

function hasAnyAttributeFloat(bb: readonly BlackboardPair[]): boolean {
  for (const p of bb) {
    if (
      !p.valueStr &&
      typeof p.value === "number" &&
      Number.isFinite(p.value) &&
      ATTRIBUTE_KEYS.has(p.key.toLowerCase())
    ) {
      return true;
    }
  }
  return false;
}

/**
 * 去除对正常移速（>= 0.1）完全恒等且未命中任何低于 0.1 基础移速敌人的规则。
 * 多分组 additive_mul 存在时保留活跃分组的 0 / 占位规则，以维持原生首次注册顺序。
 */
export function stripIdentitySpeedRules(
  rules: readonly EnemySpeedRule[],
  subMinTargets: readonly EnemySpeedTarget[] = [],
): EnemySpeedRule[] {
  const hitsSubMin = (rule: EnemySpeedRule) =>
    subMinTargets.some((target) => matchesTarget(rule, target));
  let activeAdditiveGroups: Set<string> | undefined;
  for (const rule of rules) {
    if (
      rule.kind === "additive_mul" &&
      rule.value !== null &&
      (rule.value !== 0 || hitsSubMin(rule))
    ) {
      activeAdditiveGroups ??= new Set();
      activeAdditiveGroups.add(rule.group);
    }
  }
  const hasMultiGroup = (activeAdditiveGroups?.size ?? 0) >= 2;
  return rules.filter((rule) => {
    if (rule.kind === "mul")
      return rule.value !== null && (rule.value !== 1 || hitsSubMin(rule));
    if (rule.kind === "add")
      return rule.value !== null && (rule.value !== 0 || hitsSubMin(rule));
    if (rule.value === null)
      return hasMultiGroup && activeAdditiveGroups!.has(rule.group);
    return (
      rule.value !== 0 ||
      hitsSubMin(rule) ||
      (hasMultiGroup && activeAdditiveGroups!.has(rule.group))
    );
  });
}

function sameList(
  a: readonly string[] | null,
  b: readonly string[] | null,
): boolean {
  if (a === b) return true;
  if (!a || !b || a.length !== b.length) return false;
  return a.every((v, i) => v === b[i]);
}

export function sameEnemySpeedRules(
  a: readonly EnemySpeedRule[],
  b: readonly EnemySpeedRule[],
): boolean {
  if (a.length !== b.length) return false;
  return a.every(
    (r, i) =>
      r.kind === b[i].kind &&
      r.value === b[i].value &&
      r.group === b[i].group &&
      sameList(r.enemyIds, b[i].enemyIds) &&
      sameList(r.enemyExcludes, b[i].enemyExcludes) &&
      sameList(r.levelTypes, b[i].levelTypes) &&
      sameList(r.hiddenGroups, b[i].hiddenGroups) &&
      sameList(r.filterTags, b[i].filterTags) &&
      sameList(r.filterTagExcludes, b[i].filterTagExcludes),
  );
}

interface QueuedRune {
  readonly kind: RuneKind;
  readonly priority: number;
  readonly order: number;
  valid: boolean;
  readonly bb: BlackboardPair[];
  readonly enemyIds: readonly string[] | null;
  readonly enemyExcludes: readonly string[] | null;
  readonly levelTypes: readonly string[] | null;
  readonly hiddenGroups: readonly string[] | null;
  readonly filterTags: readonly string[] | null;
  readonly filterTagExcludes: readonly string[] | null;
}

/**
 * 收集当前难度与自主符文下生效的敌人移速规则：
 * 1. 按 BattleController._InitRunes (0x66FF10) 先加载外部符文、再加载关卡内置符文；
 * 2. 于 Rune.Init 阶段冻结 selector 过滤列表，并通过 Rune.VerifySelf (0xDB18D0) 校验 filter_map_tag；
 * 3. 按 PriorityQueue<Rune> 排序，逆序执行 PreprocessRuneData（assign → exclude → add）；
 * 4. 按 PriorityQueue<Rune> 正序输出存活的属性符文规则（含恒等规则以保留 0.1 钳位语义）。
 */
export function collectEnemySpeedRules(
  level: Pick<LevelData, "runes"> & {
    mapData?: Pick<MapData, "tags"> | null;
  },
  difficulty: Difficulty,
  selectedRunes: readonly RuneData[],
): EnemySpeedRule[] {
  const active = [...selectedRunes, ...(level.runes ?? [])].filter((r) =>
    runeApplies(r, difficulty),
  );
  const queue: QueuedRune[] = [];
  for (const [order, rune] of active.entries()) {
    const meta = runeMetaOf(rune.key);
    if (!meta) continue;
    const selector = rune.selector;
    // Rune.VerifySelf (0xDB18D0)：filter_map_tag 非空且提供了 mapData 时必须命中地图标签
    const mapTags = populateFilter(
      rune.blackboard,
      selector?.mapTagFilter,
      "filter_map_tag",
    );
    if (
      mapTags !== null &&
      level.mapData != null &&
      !mapTags.some((tag) => level.mapData!.tags?.includes(tag))
    ) {
      continue;
    }
    const bb = (rune.blackboard ?? []).map((p) => ({ ...p }));
    if (isMetaKind(meta.kind)) {
      queue.push({
        kind: meta.kind,
        priority: meta.priority,
        order,
        valid: true,
        bb,
        enemyIds: null,
        enemyExcludes: null,
        levelTypes: null,
        hiddenGroups: null,
        filterTags: null,
        filterTagExcludes: null,
      });
    } else {
      queue.push({
        kind: meta.kind,
        priority: meta.priority,
        order,
        valid: true,
        bb,
        enemyIds: populateFilter(bb, selector?.enemyIdFilter, "enemy", true),
        enemyExcludes: populateFilter(
          bb,
          selector?.enemyIdExcludeFilter,
          "enemy_exclude",
          true,
        ),
        levelTypes: populateFilter(
          bb,
          selector?.enemyLevelTypeFilter,
          "enemy_level_type",
        ),
        hiddenGroups: populateFilter(
          bb,
          selector?.enemyActionHiddenGroupFilter,
          "action_hidden_group",
        ),
        filterTags: populateFilter(bb, selector?.filterTagFilter, "filter_tag"),
        filterTagExcludes: populateFilter(
          bb,
          selector?.filterTagExcludeFilter,
          "filter_tag_exclude",
        ),
      });
    }
  }

  // PriorityQueue.Add (0x54E3110)：priority 升序，同 priority 后加载者靠前（LIFO）
  queue.sort((a, b) => a.priority - b.priority || b.order - a.order);

  // RuneManager.PreprocessRuneData (0xDAC0C0)：逆序遍历 PriorityQueue（priority 降序、同 priority FIFO）
  // 预处理符文通过 (targetMask & 0x80) == 0 排除其它预处理符文，alias 匹配区分大小写。
  for (let i = queue.length - 1; i >= 0; i--) {
    const item = queue[i];
    if (!item.valid || !isMetaKind(item.kind)) continue;
    if (item.kind === "assign") {
      const alias = bbString(item.bb, "rune_alias");
      if (!alias) continue;
      for (const target of queue) {
        if (isMetaKind(target.kind)) continue;
        if (bbString(target.bb, "rune_alias") === alias)
          assignBlackboard(target.bb, item.bb);
      }
    } else if (item.kind === "exclude") {
      const rawKeys = bbString(item.bb, "key");
      if (!rawKeys) continue;
      const keys = rawKeys.split("|").filter(Boolean);
      for (const target of queue) {
        if (isMetaKind(target.kind)) continue;
        const alias = bbString(target.bb, "rune_alias");
        if (alias !== undefined && keys.includes(alias)) target.valid = false;
      }
    } else {
      const alias = bbString(item.bb, "rune_alias");
      if (!alias) continue;
      for (const target of queue) {
        if (isMetaKind(target.kind)) continue;
        if (bbString(target.bb, "rune_alias") === alias)
          addBlackboardStrictly(target.bb, item.bb);
      }
    }
  }

  // 统计各 additive group 最后一次出现 move_speed 的队列位置：
  // 当且仅当存在 >= 2 个移速分组且非移速属性符文排在同组移速符文之前时，
  // RegisterBlackboardInAdditiveByGroup (0xDB0B20) 才可能通过非移速属性改变分组应用顺序。
  const lastSpeedAdditiveIndex = new Map<string, number>();
  for (let i = 0; i < queue.length; i++) {
    const item = queue[i];
    if (!item.valid || item.kind !== "additive_mul") continue;
    if (bbFloat(item.bb, "move_speed") !== undefined)
      lastSpeedAdditiveIndex.set(
        bbString(item.bb, "group") ?? DEFAULT_GROUP_KEY,
        i,
      );
  }

  const rules: EnemySpeedRule[] = [];
  for (let i = 0; i < queue.length; i++) {
    const item = queue[i];
    if (!item.valid || isMetaKind(item.kind)) continue;
    const value = bbFloat(item.bb, "move_speed");
    const group = bbString(item.bb, "group") ?? DEFAULT_GROUP_KEY;
    if (value === undefined) {
      if (
        item.kind !== "additive_mul" ||
        lastSpeedAdditiveIndex.size < 2 ||
        (lastSpeedAdditiveIndex.get(group) ?? -1) <= i ||
        !hasAnyAttributeFloat(item.bb)
      )
        continue;
      rules.push({
        kind: "additive_mul",
        value: null,
        group,
        enemyIds: item.enemyIds,
        enemyExcludes: item.enemyExcludes,
        levelTypes: item.levelTypes,
        hiddenGroups: item.hiddenGroups,
        filterTags: item.filterTags,
        filterTagExcludes: item.filterTagExcludes,
      });
      continue;
    }
    rules.push({
      kind: item.kind,
      value,
      group,
      enemyIds: item.enemyIds,
      enemyExcludes: item.enemyExcludes,
      levelTypes: item.levelTypes,
      hiddenGroups: item.hiddenGroups,
      filterTags: item.filterTags,
      filterTagExcludes: item.filterTagExcludes,
    });
  }
  return rules;
}

function matchesTarget(
  rule: EnemySpeedRule,
  target: EnemySpeedTarget,
): boolean {
  if (rule.enemyIds !== null || rule.enemyExcludes !== null) {
    const keyLower = target.key.toLowerCase();
    if (rule.enemyIds !== null && !rule.enemyIds.includes(keyLower))
      return false;
    if (rule.enemyExcludes !== null && rule.enemyExcludes.includes(keyLower))
      return false;
  }
  if (rule.levelTypes !== null) {
    const levelType = RANK_TO_LEVEL_TYPE[target.rank];
    if (!rule.levelTypes.includes(levelType)) return false;
  }
  if (rule.hiddenGroups !== null) {
    if (!target.hiddenGroup || !rule.hiddenGroups.includes(target.hiddenGroup))
      return false;
  }
  if (rule.filterTags !== null) {
    const tags = target.tags;
    if (!tags?.length || !rule.filterTags.some((t) => tags.includes(t)))
      return false;
  }
  if (rule.filterTagExcludes !== null) {
    const tags = target.tags;
    if (tags?.length && rule.filterTagExcludes.some((t) => tags.includes(t)))
      return false;
  }
  return true;
}

/** 按 2.8.01 RuneManager.PreprocessEnemy 的优先级与 Q32.32 算术求有效敌人移速属性。 */
export function resolveEnemyMoveSpeed(
  baseSpeed: number,
  target: EnemySpeedTarget,
  rules: readonly EnemySpeedRule[],
): number {
  if (!rules.length || !Number.isFinite(baseSpeed)) return baseSpeed;

  let matched = false;
  let speed = Math.fround(baseSpeed);

  // 1. EAttribuesAdd (priorityQueue = 500，规则已按队列 LIFO 排好)
  for (const rule of rules) {
    if (
      rule.kind !== "add" ||
      rule.value === null ||
      !matchesTarget(rule, target)
    )
      continue;
    matched = true;
    speed = fromFP(clampMoveSpeed(toFP(speed) + toFP(rule.value)));
  }

  // 2. EAttribuesMul (priorityQueue = 501，规则已按队列 LIFO 排好)
  for (const rule of rules) {
    if (
      rule.kind !== "mul" ||
      rule.value === null ||
      !matchesTarget(rule, target)
    )
      continue;
    matched = true;
    speed = fromFP(clampMoveSpeed(mulFP(toFP(speed), toFP(rule.value))));
  }

  // 3. EAttributesAdditiveMul：按队列顺序注册 group（含非移速属性占位），在 ApplyAdditiveMulAttribute 阶段统一乘算
  let additiveGroups:
    Map<string, { factor: bigint; hasSpeed: boolean }> | undefined;
  for (const rule of rules) {
    if (rule.kind !== "additive_mul" || !matchesTarget(rule, target)) continue;
    additiveGroups ??= new Map();
    let entry = additiveGroups.get(rule.group);
    if (!entry) {
      entry = { factor: FP_ONE, hasSpeed: false };
      additiveGroups.set(rule.group, entry);
    }
    if (rule.value !== null) {
      entry.factor += toFP(rule.value);
      entry.hasSpeed = true;
      matched = true;
    }
  }
  if (additiveGroups) {
    for (const { factor, hasSpeed } of additiveGroups.values()) {
      if (!hasSpeed) continue;
      speed = fromFP(clampMoveSpeed(mulFP(toFP(speed), factor)));
    }
  }

  return matched ? speed : baseSpeed;
}
