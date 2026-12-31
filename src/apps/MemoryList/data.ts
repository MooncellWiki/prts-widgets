import { defineQueryOptions } from "@pinia/colada";

import type { Medal, RawMedalMetaData } from "@/domains/medal/model";

import type {
  CargoCharMemory,
  CharMemory,
  Memory,
  MemoryTime,
} from "./model/types";

export interface MedalIndex {
  byMethod: Map<string, Medal>;
  byDecrypt: Map<string, Medal>;
  byId: Map<string, Medal>;
}

function eq(
  memory: Memory,
  elite: string,
  level: string,
  favor: string,
): boolean {
  return (
    memory.elite === elite && memory.level === level && memory.favor === favor
  );
}

async function fetchRawJson<T>(title: string): Promise<T> {
  const resp = await fetch(
    `/index.php?${new URLSearchParams({
      action: "raw",
      title,
    })}`,
  );
  if (!resp.ok) throw new Error(`${title} ${resp.status}`);
  return (await resp.json()) as T;
}

/** 从光荣之路全量奖章字典建索引，不依赖可能改版的 category 层级结构 */
export function buildMedalIndex(
  medals: RawMedalMetaData["medal"] | null | undefined,
): MedalIndex {
  const byMethod = new Map<string, Medal>();
  const byDecrypt = new Map<string, Medal>();
  const byId = new Map<string, Medal>();
  if (!medals || typeof medals !== "object" || Array.isArray(medals)) {
    return { byMethod, byDecrypt, byId };
  }
  for (const [key, raw] of Object.entries(medals)) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
    const id = raw.id || key;
    if (!id) continue;
    const medal = raw.id ? raw : { ...raw, id };
    if (!byId.has(id)) byId.set(id, medal);
    if (raw.method && !byMethod.has(raw.method))
      byMethod.set(raw.method, medal);
    if (raw.decrypt && !byDecrypt.has(raw.decrypt))
      byDecrypt.set(raw.decrypt, medal);
  }
  return { byMethod, byDecrypt, byId };
}

/** 按获取条件 > 加密破译条件 > 奖章 ID 兜底解析密录对应奖章 */
export function resolveMemoryMedal(
  index: MedalIndex,
  row: Pick<CargoCharMemory, "page" | "storySetName" | "medal">,
): Medal | undefined {
  const condition = `解锁干员${row.page}的干员密录《${row.storySetName}》`;
  return (
    index.byMethod.get(condition) ??
    index.byDecrypt.get(condition) ??
    (row.medal ? index.byId.get(row.medal) : undefined)
  );
}

/** 缺失或无效时间回退到 epoch 0，避免缺条时整页崩溃或污染最新批次判定 */
export function resolveMemoryTime(
  times: Record<string, MemoryTime> | null | undefined,
  row: Pick<CargoCharMemory, "page" | "storySetName">,
): Date {
  if (
    !times ||
    typeof times !== "object" ||
    Array.isArray(times) ||
    !Object.hasOwn(times, row.page)
  ) {
    return new Date(0);
  }
  const stories = times[row.page]?.stories;
  if (!Array.isArray(stories)) return new Date(0);
  const entry = stories.find((t) => t?.story === row.storySetName);
  const rawTime: unknown = entry?.time;
  const seconds =
    typeof rawTime === "number"
      ? rawTime
      : typeof rawTime === "string" && rawTime.trim() !== ""
        ? Number(rawTime)
        : Number.NaN;
  if (!Number.isFinite(seconds)) return new Date(0);
  const date = new Date(seconds * 1000);
  return Number.isNaN(date.getTime()) ? new Date(0) : date;
}

function isCargoMemoryRow(item: unknown): item is { title: CargoCharMemory } {
  if (!item || typeof item !== "object") return false;
  const { title } = item as { title?: unknown };
  if (!title || typeof title !== "object" || Array.isArray(title)) return false;
  const row = title as Partial<CargoCharMemory>;
  return (
    typeof row.page === "string" &&
    typeof row.charID === "string" &&
    typeof row.rarity === "string" &&
    typeof row.elite === "string" &&
    typeof row.level === "string" &&
    typeof row.favor === "string" &&
    typeof row.storySetName === "string" &&
    typeof row.storyIntro === "string" &&
    typeof row.storyTxt === "string" &&
    typeof row.storyIndex === "string"
  );
}

async function getMemoryData() {
  const result: CharMemory[] = [];
  const [jsonMedal, jsonTime] = await Promise.all([
    fetchRawJson<Partial<RawMedalMetaData>>("光荣之路/data"),
    fetchRawJson<Record<string, MemoryTime>>("干员密录一览/time"),
  ]);
  const medalIndex = buildMedalIndex(jsonMedal?.medal);

  let offset = 0;
  while (offset % 500 === 0) {
    const resp = await fetch(
      `/api.php?${new URLSearchParams({
        action: "cargoquery",
        format: "json",
        tables: "char_memory,chara",
        join_on: "char_memory._pageName=chara._pageName",
        limit: "5000",
        offset: String(offset),
        fields:
          "char_memory._pageName=page,elite,level,favor,storySetName,storyIntro,storyTxt,storyIndex,medal,charIndex=charID,eid=charEID,rarity",
      })}`,
    );
    if (!resp.ok) throw new Error(`cargoquery ${resp.status}`);
    const json = (await resp.json()) as {
      cargoquery?: unknown;
      error?: { code?: string; info?: string };
    };
    if (
      json.error ||
      !Array.isArray(json.cargoquery) ||
      !json.cargoquery.every(isCargoMemoryRow)
    ) {
      throw new Error(
        json.error?.info ?? json.error?.code ?? "Invalid cargoquery response",
      );
    }
    if (json.cargoquery.length === 0) break;
    offset += json.cargoquery.length;

    const temp = new Map<string, CharMemory>();
    json.cargoquery.sort((a, b) => {
      const i =
        Number.parseInt(a.title.charID) - Number.parseInt(b.title.charID);
      if (i !== 0) return i;
      const e = Number.parseInt(a.title.elite) - Number.parseInt(b.title.elite);
      if (e !== 0) return e;
      const l = Number.parseInt(a.title.level) - Number.parseInt(b.title.level);
      if (l !== 0) return l;
      const f = Number.parseInt(a.title.favor) - Number.parseInt(b.title.favor);
      if (f !== 0) return f;
      return (
        Number.parseInt(a.title.storyIndex) -
        Number.parseInt(b.title.storyIndex)
      );
    });
    for (const ele of json.cargoquery) {
      let charm = temp.get(ele.title.page);
      if (!charm) {
        charm = {
          char: ele.title.page,
          charID: ele.title.charID,
          charEID: ele.title.charEID,
          rarity: ele.title.rarity,
          memories: [],
        };
        temp.set(ele.title.page, charm);
      }
      const prev = charm.memories.at(-1);
      if (prev && eq(prev, ele.title.elite, ele.title.level, ele.title.favor)) {
        prev.info.push({
          intro: ele.title.storyIntro,
          link: ele.title.storyTxt,
        });
      } else {
        charm.memories.push({
          elite: ele.title.elite,
          favor: ele.title.favor,
          level: ele.title.level,
          name: ele.title.storySetName,
          time: resolveMemoryTime(jsonTime, ele.title),
          isNew: false,
          medal: resolveMemoryMedal(medalIndex, ele.title),
          info: [{ intro: ele.title.storyIntro, link: ele.title.storyTxt }],
        });
      }
    }
    result.push(...temp.values());
  }
  return result;
}

/** 全部干员密录；最新那一批（上线时间最晚的）标上 isNew */
export const memoryQuery = defineQueryOptions({
  key: ["memory-list"],
  query: async () => {
    try {
      const data = await getMemoryData();
      let latest = 0;
      for (const charm of data) {
        for (const m of charm.memories) {
          const ts = m.time.getTime();
          if (Number.isFinite(ts) && ts > latest) latest = ts;
        }
      }
      if (latest > 0) {
        for (const charm of data) {
          for (const m of charm.memories) {
            if (m.time.getTime() === latest) m.isNew = true;
          }
        }
      }
      return data;
    } catch (error) {
      console.error("[MemoryList]", error);
      throw error;
    }
  },
});
