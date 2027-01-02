import { computed, shallowRef, ref, type Ref } from "vue";

import {
  fetchMatrixRunes,
  fetchSandboxLabels,
  type MatrixRune,
} from "../data/gamedata";

import type { Difficulty, LevelData, RuneData } from "../model/level";

interface Choice {
  id: string;
  text: string;
  score: number;
  runes: RuneData[];
}

interface Group {
  kind: "fixed" | "required" | "optional" | "tier";
  tier?: number;
  choices: Choice[];
}

export const affectsSpawns = ({ key }: Pick<RuneData, "key">) => {
  const lower = key.toLowerCase();
  return (
    lower === "level_hidden_group_enable" ||
    lower === "level_hidden_group_disable" ||
    lower === "level_enemy_replace"
  );
};

export const affectsEffectiveLevel = (rune: Pick<RuneData, "key">) => {
  const lower = rune.key.toLowerCase();
  return (
    affectsSpawns(rune) ||
    lower === "level_predefines_enable" ||
    lower === "level_predefine_tokens_random_spawn_on_tile"
  );
};

// 游戏文案中 <@...> 是格式标记，<敌人名> 是正文。只生成纯文本，不注入 HTML。
function describe({ packedRune }: MatrixRune) {
  const values = new Map<string, number>();
  for (const rune of packedRune.runes ?? [])
    for (const { key, value } of rune.blackboard ?? [])
      if (!values.has(key)) values.set(key, value);
  return (packedRune.description ?? "")
    .replace(/<@[^>]+>|<\/>/g, "")
    .replace(/\{([^{}:]+)(?::(0%?))?\}/g, (_, key, format) => {
      const n = values.get(key);
      if (n == null) return "—";
      if (format === "0%") return `${Math.round(n * 100)}%`;
      return String(format === "0" ? Math.round(n) : Number(n.toFixed(4)));
    })
    .trim();
}

function matrixGroups(items: MatrixRune[]) {
  const groups = new Map<string, Group>();
  for (const item of [...items].sort((a, b) => a.sortId - b.sortId)) {
    const { essential, exclusiveGroupId, runeId, score } = item;
    // 没有 exclusiveGroupId 的附加指标可以同时选，不能按描述或效果类型合并。
    const key = exclusiveGroupId
      ? `group/${exclusiveGroupId}`
      : `item/${runeId}`;
    let group = groups.get(key);
    if (!group) {
      group = {
        kind: essential
          ? exclusiveGroupId
            ? "required"
            : "fixed"
          : "optional",
        choices: [],
      };
      groups.set(key, group);
    }
    group.choices.push({
      id: runeId,
      text: describe(item),
      score,
      // 外部 RuneData 没有 LegacyInLevelRuneData 的 difficultyMask。
      runes: item.packedRune.runes.map(({ key, blackboard, selector }) => ({
        key,
        blackboard,
        ...(selector ? { selector } : {}),
        difficultyMask: "ALL",
      })),
    });
  }
  return [...groups.values()];
}

function sandboxGroups(level: LevelData) {
  const groups = new Map<number, Group>();
  const entries = Object.entries(level.optionalRunes ?? {})
    .map(([id, runes]) => {
      const match = /^rune_level(\d+)_(\d+)$/.exec(id);
      return match
        ? { id, runes, tier: Number(match[1]), order: Number(match[2]) }
        : null;
    })
    .filter((item): item is NonNullable<typeof item> => item !== null)
    .sort((a, b) => a.tier - b.tier || a.order - b.order);
  for (const { id, runes, tier } of entries) {
    let group = groups.get(tier);
    if (!group) {
      group = { kind: "tier", tier, choices: [] };
      groups.set(tier, group);
    }
    group.choices.push({
      id,
      runes,
      text: "",
      score: 0,
    });
  }
  return [...groups.values()];
}

function defaults(groups: Group[]) {
  return new Set(
    groups
      .filter((g) => g.kind === "fixed" || g.kind === "required")
      .map((g) => g.choices[0].id),
  );
}

export function createRuneChoices(
  level: LevelData,
  difficulty: Ref<Difficulty>,
  stageId: string,
  levelId = "",
) {
  const ids = [stageId, levelId].map((s) =>
    s
      .trim()
      .toLowerCase()
      .split("#")[0]
      .split("/")
      .pop()!
      .replace(/\.json$/, ""),
  );
  const matrixId = ids.find((id) => id.startsWith("level_recalrune_"));
  const mainId = ids
    .map((id) => id.replace(/^level_/, ""))
    .find((id) => id.startsWith("main_"));
  const matrix = !!matrixId;
  const groups = shallowRef<Group[]>(matrix ? [] : sandboxGroups(level));
  const selected = shallowRef(new Set<string>());
  const labels = shallowRef<Record<string, string>>({});
  const labelsLoaded = ref(false);
  const loading = ref(false);
  const failed = ref(false);
  const visible = computed(
    () =>
      matrix || (difficulty.value === "SIX_STAR" && groups.value.length > 0),
  );
  const active = computed(() =>
    visible.value
      ? groups.value.flatMap((g) =>
          g.choices.filter((o) => selected.value.has(o.id)),
        )
      : [],
  );
  const summary = computed(() => {
    if (!matrix) return `Lv.${active.value.length}`;
    if (loading.value) return "加载中";
    if (failed.value) return "读取失败";
    return `${active.value.reduce((n, o) => n + o.score, 0)} 分`;
  });

  function reset() {
    selected.value = defaults(groups.value);
  }
  async function load(refresh = false) {
    if (loading.value) return;
    loading.value = true;
    failed.value = false;
    try {
      if (matrixId) {
        const items = await fetchMatrixRunes(matrixId, { refresh });
        groups.value = matrixGroups(items);
        reset();
      } else if (mainId) {
        labels.value = (await fetchSandboxLabels(mainId, { refresh })) ?? {};
        labelsLoaded.value = true;
      } else {
        labelsLoaded.value = true;
      }
    } catch (error) {
      failed.value = true;
      console.warn("[StageMap] 符文数据读取失败", error);
    } finally {
      loading.value = false;
    }
  }
  if (matrix) load();

  function locked(group: Group) {
    if (group.kind === "fixed") return true;
    const { tier } = group;
    if (!tier || tier === 1) return false;
    return !groups.value.some(
      (g) =>
        g.tier === tier - 1 && g.choices.some((o) => selected.value.has(o.id)),
    );
  }
  function toggle(id: string) {
    if (!visible.value) return;
    const group = groups.value.find((g) => g.choices.some((o) => o.id === id));
    if (!group || locked(group)) return;
    const next = new Set(selected.value);
    if (next.has(id)) {
      if (group.kind === "required") return;
      next.delete(id);
      // 取消低等级假设时，高等级一并失效。仅切换同级选项则保留后续等级。
      if (group.tier)
        for (const g of groups.value)
          if (g.tier && g.tier > group.tier)
            for (const choice of g.choices) next.delete(choice.id);
    } else {
      for (const choice of group.choices) next.delete(choice.id);
      next.add(id);
    }
    selected.value = next;
  }

  const activeRunes = computed(() =>
    active.value.flatMap((item) => item.runes),
  );
  // 只改费用或属性的指标无需重算出兵、轨迹和随机结果。
  const effectiveLevel = computed<LevelData>((previous) => {
    const extra = activeRunes.value.filter(affectsEffectiveLevel);
    if (!extra.length) return level;
    const base = level.runes ?? [];
    const prior = previous?.runes;
    if (
      previous &&
      prior?.length === base.length + extra.length &&
      extra.every((r, i) => prior[base.length + i] === r)
    )
      return previous;
    return { ...level, runes: [...base, ...extra] };
  });

  return {
    matrix,
    visible,
    summary,
    groups,
    selected,
    labels,
    labelsLoaded,
    loading,
    failed,
    load,
    reset,
    locked,
    toggle,
    activeRunes,
    effectiveLevel,
  };
}
