import type { ActionData, LevelData } from "./level";

type Requirements = Map<string, ActionData>;
interface CountTerm {
  count: number;
  requires: Requirements;
}
interface CountRange {
  min: number;
  max: number;
}

export interface RandomGroup {
  id: string;
  wave: number;
  fragment: number;
  key: string;
  selected: number;
  /** 本次同包保留的其他出兵或装置激活动作。 */
  followers: ActionData[];
  options: {
    action: ActionData;
    probability: number;
    enabled: boolean;
    retained: boolean;
  }[];
}

const groupId = (wave: number, fragment: number, key: string) =>
  `${wave}:${fragment}:${key}`;

/** 连续权重区间抽签（对应 JS [0, 1) 随机流）。权重和为零时取第一项，越界兜底取最后一项正权重。 */
export function weightedIndex(
  weights: readonly number[],
  random: () => number,
) {
  let total = 0;
  let lastPositive = 0;
  for (let i = 0; i < weights.length; i++) {
    const w = Math.max(0, weights[i]);
    if (w > 0) {
      total += w;
      lastPositive = i;
    }
  }
  if (!total) return 0;
  let ticket = random() * total;
  for (let i = 0; i < weights.length; i++) {
    const w = Math.max(0, weights[i]);
    if (!w) continue;
    ticket -= w;
    if (ticket < 0) return i;
  }
  return lastPositive;
}

/**
 * 2.7.91：RandomGroupSchedulerPreprocessor.DoPreprocess 0x9A31A0、
 * Roguelike2SchedulerPreprocessor.DoPreprocess 0x971190：先在完整阶段里抽签，之后 Scheduler
 * 才检查 hiddenGroup。未抽中的选项（抽中空 key 时包括它自己）会删除同阶段的整个 pack。
 * 所以一个包保留下来的条件是：所有带这个包名的抽签选项都必须抽中，且 key 非空。
 */
function groupActions(actions: ActionData[]) {
  const groups = new Map<string, ActionData[]>();
  for (const a of actions)
    if (
      a.randomSpawnGroupKey &&
      (a.actionType === "SPAWN" ||
        a.actionType === "ACTIVATE_PREDEFINED" ||
        a.actionType === "EMPTY")
    ) {
      const list = groups.get(a.randomSpawnGroupKey) ?? [];
      list.push(a);
      groups.set(a.randomSpawnGroupKey, list);
    }

  return groups;
}

/** 只抽主波次。一次抽取保存到下一次主动重抽，和出生偏移使用不同的随机流。 */
export function drawSpawns(
  level: LevelData,
  random = Math.random,
  keep?: (id: string) => number | undefined,
) {
  const draws = new Map<string, number>();
  for (const [w, wave] of (level.waves ?? []).entries())
    for (const [f, fragment] of wave.fragments.entries())
      for (const [key, list] of groupActions(fragment.actions)) {
        const id = groupId(w, f, key);
        draws.set(
          id,
          keep?.(id) ??
            weightedIndex(
              list.map((a) => a.weight),
              random,
            ),
        );
      }
  return draws;
}

export function randomSpawns(actions: ActionData[]) {
  const groups = groupActions(actions);
  const weights = new Map<ActionData, number>();
  const choices = new Map<string, ActionData[]>();
  for (const [key, list] of groups) {
    const total = list.reduce((sum, a) => sum + Math.max(0, a.weight), 0);
    for (const a of list)
      // RandomExtensions.UniformWithWeight 0x477CC50：总权重为 0 时返回第一项。
      weights.set(
        a,
        total > 0 ? Math.max(0, a.weight) / total : Number(a === list[0]),
      );
    choices.set(
      key,
      list.filter((a) => weights.get(a)! > 0),
    );
  }

  function requireChoice(requires: Requirements, a: ActionData) {
    const key = a.randomSpawnGroupKey!;
    if (
      !a.key ||
      !weights.get(a) ||
      (requires.has(key) && requires.get(key) !== a)
    )
      return false;
    requires.set(key, a);
    return true;
  }

  const packs = new Map<string, Requirements | null>();
  for (const list of groups.values())
    for (const a of list) {
      const pack = a.randomSpawnGroupPackKey;
      if (!pack) continue;
      const requires = packs.has(pack) ? packs.get(pack)! : new Map();
      packs.set(pack, requires && requireChoice(requires, a) ? requires : null);
    }

  const conditions = new Map<ActionData, Requirements | null>();
  for (const a of actions) {
    const pack = a.randomSpawnGroupPackKey
      ? packs.get(a.randomSpawnGroupPackKey)
      : undefined;
    const requires = pack === null ? null : new Map(pack ?? []);
    conditions.set(
      a,
      requires && (!weights.has(a) || requireChoice(requires, a))
        ? requires
        : null,
    );
  }

  /** 同一组的下标只在当前波的当前片段中有效。选中空项仍需删除关联包。 */
  function resolve(
    wave: number,
    fragment: number,
    selections: ReadonlyMap<string, number>,
    isEnabled: (action: ActionData) => boolean,
  ) {
    const winners = new Map<string, ActionData>();
    const ids = new Map<string, string>();
    const result: RandomGroup[] = [];
    function keep(action: ActionData) {
      const requires = conditions.get(action);
      if (!requires) return false;
      for (const [key, choice] of requires)
        if (winners.get(key) !== choice) return false;
      return true;
    }
    for (const [key, list] of groups) {
      const id = groupId(wave, fragment, key);
      ids.set(key, id);
      const pick = list[selections.get(id) ?? -1];
      winners.set(key, weights.get(pick) ? pick : choices.get(key)![0]);
    }
    const followers = new Map<string, ActionData[]>();
    for (const a of actions) {
      const pack = a.randomSpawnGroupPackKey;
      if (
        !pack ||
        (a.actionType !== "SPAWN" && a.actionType !== "ACTIVATE_PREDEFINED") ||
        !a.key ||
        !isEnabled(a) ||
        !keep(a)
      )
        continue;
      const members = followers.get(pack) ?? [];
      members.push(a);
      followers.set(pack, members);
    }
    for (const [key, list] of groups) {
      const winner = winners.get(key)!;
      result.push({
        id: ids.get(key)!,
        wave,
        fragment,
        key,
        selected: list.indexOf(winner),
        followers: (
          followers.get(winner.randomSpawnGroupPackKey ?? "") ?? []
        ).filter((a) => a !== winner),
        options: list.map((action) => ({
          action,
          probability: weights.get(action)!,
          enabled: isEnabled(action),
          retained: keep(action),
        })),
      });
    }
    return { keep, groups: result, ids };
  }

  /**
   * 2.8.01 PhaseData.FetchActionsWithRandomSpawn 0x2472940：分支回放按段解析，
   * 保留各组最近一次点选及其关联包；未点选的组优先取首个可生效的非空选项。
   */
  function resolveBranch(
    preferred: readonly ActionData[],
    isEnabled: (action: ActionData) => boolean,
  ) {
    const winners = new Map<string, ActionData>();
    for (const pick of preferred) {
      const requires = conditions.get(pick);
      if (!requires) continue;
      for (const [key, choice] of requires) winners.set(key, choice);
    }
    for (const [key, list] of groups) {
      if (winners.has(key)) continue;
      const candidate = list.find((a) => {
        if (a.actionType === "EMPTY" || !a.key || !isEnabled(a)) return false;
        const req = conditions.get(a);
        if (!req) return false;
        for (const [k, c] of req)
          if (winners.has(k) && winners.get(k) !== c) return false;
        return true;
      });
      if (candidate) {
        for (const [k, c] of conditions.get(candidate)!) winners.set(k, c);
      } else {
        winners.set(key, choices.get(key)![0]);
      }
    }
    function keep(action: ActionData) {
      const requires = conditions.get(action);
      if (!requires) return false;
      for (const [key, choice] of requires)
        if (winners.get(key) !== choice) return false;
      return true;
    }
    return { keep };
  }

  function chance(a: ActionData): number | null {
    const requires = conditions.get(a)!;
    if (!requires) return 0;
    if (requires.size === 0) return null;
    let probability = 1;
    for (const choice of requires.values()) probability *= weights.get(choice)!;
    return probability;
  }

  /** 对有关联的抽签条件求范围；没有关联的组分别求和，避免枚举整阶段的笛卡尔积。 */
  function countRange(counted: (a: ActionData) => number): CountRange {
    let fixed = 0;
    const terms: CountTerm[] = [];
    const neighbors = new Map<string, Set<string>>();
    for (const a of actions) {
      const count = counted(a);
      const condition = conditions.get(a);
      if (!count || !condition) continue;
      const requires = new Map(
        [...condition].filter(([, choice]) => weights.get(choice)! < 1),
      );
      if (requires.size === 0) {
        fixed += count;
        continue;
      }
      terms.push({ count, requires });
      const keys = [...requires.keys()];
      for (const key of keys) {
        const adjacent = neighbors.get(key) ?? new Set<string>();
        adjacent.add(keys[0]);
        neighbors.set(key, adjacent);
        neighbors.get(keys[0])!.add(key);
      }
    }

    function rangeOf(pending: CountTerm[]): CountRange {
      if (pending.length === 0) return { min: 0, max: 0 };
      const key = pending[0].requires.keys().next().value!;
      let min = Infinity;
      let max = -Infinity;
      for (const choice of choices.get(key)!) {
        let count = 0;
        const rest: CountTerm[] = [];
        for (const term of pending) {
          const required = term.requires.get(key);
          if (required && required !== choice) continue;
          const requires = new Map(term.requires);
          requires.delete(key);
          if (requires.size === 0) count += term.count;
          else rest.push({ count: term.count, requires });
        }
        const range = rangeOf(rest);
        min = Math.min(min, count + range.min);
        max = Math.max(max, count + range.max);
      }
      return { min, max };
    }

    const result = { min: fixed, max: fixed };
    const seen = new Set<string>();
    for (const key of neighbors.keys()) {
      if (seen.has(key)) continue;
      const component = new Set<string>();
      const queue = [key];
      for (const group of queue) {
        if (component.has(group)) continue;
        component.add(group);
        seen.add(group);
        queue.push(...neighbors.get(group)!);
      }
      const range = rangeOf(
        terms.filter((t) => component.has(t.requires.keys().next().value!)),
      );
      result.min += range.min;
      result.max += range.max;
    }
    return result;
  }

  return { chance, countRange, resolve, resolveBranch };
}
