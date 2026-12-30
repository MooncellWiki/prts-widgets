import { defineQueryOptions } from "@pinia/colada";

import { TORAPPU_ENDPOINT } from "@/shared/domain/consts";

import { roomGlyph } from "./model/assets";
import { condId, ROOM_ORDER, TARGET_LABELS } from "./model/consts";
import { parseRichText, plainText, type RtNode } from "./model/richText";

import type {
  Buff,
  BuildingData,
  Char,
  CharacterData,
  GamedataConst,
  Holding,
  NoteData,
  RawSource,
  Room,
  Source,
} from "./model/types";

const phaseOf = (p: string | number) =>
  typeof p === "number" ? p : Number(p.replace(/^PHASE_/, "")) || 0;
/** TIER_6 → 6；旧数据是 0–5 的数 */
const starsOf = (r: string | number) =>
  typeof r === "number" ? r + 1 : Number(r.replace(/^TIER_/, "")) || 1;

/** 备注 → 结点树：只认 {{术语}}，别的模板只留文字 */
export function parseNote(note: NoteData): RtNode[] {
  if (typeof note === "string") return [{ type: "text", text: note }];
  const out: RtNode[] = [];
  const parts = note.text.split(/__(\d+)__/);
  parts.forEach((part, i) => {
    if (i % 2 === 0) {
      if (part) out.push({ type: "text", text: part });
      return;
    }
    const ins = note.insert?.[part];
    const args = ins?.param.args ?? {};
    const text = args["2"] ?? args["1"] ?? "";
    if (ins?.type === "template" && ins.param.title === "术语" && args["1"])
      out.push({
        type: "term",
        key: args["1"],
        children: [{ type: "text", text }],
      });
    else if (text) out.push({ type: "text", text });
  });
  return out;
}

const mostCommon = (values: string[]) => {
  const count = new Map<string, number>();
  for (const v of values) count.set(v, (count.get(v) ?? 0) + 1);
  return [...count].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "#565656";
};

/**
 * 游戏数据 → 页面用的数据。
 * 只收 building_data 里有的干员（= 现网「持有干员」里的那些；预备干员、召唤物没有后勤技能）。
 */
export function buildSource({
  building,
  characters,
  consts,
  notes = {},
}: RawSource): Source {
  const terms = new Map(
    Object.entries(consts.termDescriptionDict).map(([id, t]) => [
      id,
      `${t.termName}：${plainText(parseRichText(t.description)).trim()}`,
    ]),
  );

  /* 设施：已知的按游戏次序；新出的（有技能但不在表里）接在后面，光环色用技能名条的底色 */
  const raws = Object.values(building.buffs);
  const known = new Map<string, (typeof ROOM_ORDER)[number]>(
    ROOM_ORDER.map((r) => [r.id, r]),
  );
  const roomIds = [
    ...ROOM_ORDER.map((r) => r.id as string),
    ...new Set(raws.map((b) => b.roomType).filter((id) => !known.has(id))),
  ];
  const rooms: Room[] = [];
  for (const id of roomIds) {
    const mine = raws.filter((b) => b.roomType === id);
    if (mine.length === 0) continue;
    const color = mostCommon(mine.map((b) => b.buffColor.toLowerCase()));
    const dict = building.buffSortData?.[id]?.efficiencyTargetDict ?? {};
    rooms.push({
      index: rooms.length,
      id,
      name: building.rooms[id]?.name ?? id,
      glyph: roomGlyph(id),
      color,
      halo: known.get(id)?.halo ?? color,
      targets: Object.entries(dict)
        .filter(([key]) => key !== "all")
        .sort((a, b) => a[1].sortId - b[1].sortId)
        .map(([key, v]) => ({
          id: key,
          label: TARGET_LABELS[key] ?? key,
          targets: v.targets,
          room: id,
        })),
      count: mine.length,
    });
  }
  const roomById = new Map(rooms.map((r) => [r.id, r]));

  const buffs: Buff[] = raws
    .sort(
      (a, b) =>
        roomById.get(a.roomType)!.index - roomById.get(b.roomType)!.index ||
        a.sortId - b.sortId ||
        (a.buffId < b.buffId ? -1 : 1),
    )
    .map((b, index) => {
      const desc = parseRichText(b.description);
      const note = notes[b.buffName];
      return {
        index,
        id: b.buffId,
        name: b.buffName,
        room: roomById.get(b.roomType)!,
        icon: b.skillIcon,
        color: b.buffColor,
        eff: b.efficiency ?? 0,
        targets: b.targets ?? [],
        desc,
        holders: [],
        prev: [],
        next: [],
        note: note ? parseNote(note) : undefined,
        haystack: `${b.buffName}\n${plainText(desc)}`.toLowerCase(),
      };
    });
  const buffById = new Map(buffs.map((b) => [b.id, b]));

  const chars: Char[] = [];
  for (const [id, c] of Object.entries(building.chars)) {
    const info = characters[id];
    if (!info) {
      console.warn("[BaseSkillList] character_table 里没有", id);
      continue;
    }
    chars.push({
      index: 0,
      id,
      name: info.name,
      stars: starsOf(info.rarity),
      profession: info.profession,
      slots: [],
    });
    const char = chars[chars.length - 1];
    char.slots = c.buffChar.map((slot, si) => {
      const chain: Holding[] = [];
      for (const x of slot.buffData) {
        const buff = buffById.get(x.buffId);
        if (!buff) continue;
        const phase = phaseOf(x.cond.phase);
        const level = x.cond.level ?? 1;
        chain.push({
          char,
          buff,
          slot: si,
          step: chain.length,
          phase,
          level,
          cond: condId(phase, level),
        });
      }
      return chain;
    });
  }
  chars.sort((a, b) => b.stars - a.stars || (a.id < b.id ? -1 : 1));
  chars.forEach((c, i) => (c.index = i));

  /* 持有关系与技能链：按干员次序挂上去，持有干员就是稀有度高的在前 */
  for (const char of chars)
    for (const chain of char.slots)
      for (const h of chain) {
        const { buff } = h;
        buff.holders.push(h);
        const prev = chain[h.step - 1];
        const next = chain[h.step + 1];
        if (prev && !buff.prev.includes(prev.buff)) buff.prev.push(prev.buff);
        if (next && !buff.next.some((n) => n.buff === next.buff))
          buff.next.push(next);
      }

  const condMap = new Map<
    string,
    { id: string; phase: number; level: number }
  >();
  for (const b of buffs)
    for (const h of b.holders)
      condMap.set(h.cond, { id: h.cond, phase: h.phase, level: h.level });
  const conds = [...condMap.values()].sort(
    (a, b) => a.phase - b.phase || a.level - b.level,
  );

  return { rooms, buffs, chars, terms, conds };
}

/* ── 取数据 ── */

async function json<T>(url: string): Promise<T> {
  const resp = await fetch(url);
  if (!resp.ok) throw new Error(`HTTP ${resp.status}：${url}`);
  return resp.json();
}

const excel = <T>(name: string) =>
  json<T>(`${TORAPPU_ENDPOINT}/gamedata/latest/excel/${name}.json`);

/** 编辑写的备注：取不到就不显示，不挡整页 */
async function fetchNotes(): Promise<Record<string, NoteData>> {
  try {
    const data = await json<{ info?: Record<string, NoteData> }>(
      `/index.php?${new URLSearchParams({
        title: "Template:BaseSkill/info",
        action: "raw",
        ctype: "application/json",
      })}`,
    );
    return data.info ?? {};
  } catch (error) {
    console.warn("[BaseSkillList] 技能备注读取失败", error);
    return {};
  }
}

/** 游戏数据从 torappu 取最新一版（同 SOExpCalc / 抽卡模拟器），备注从站内取 */
async function fetchSource(): Promise<Source> {
  const [building, characters, consts, notes] = await Promise.all([
    excel<BuildingData>("building_data"),
    excel<Record<string, CharacterData>>("character_table"),
    excel<GamedataConst>("gamedata_const"),
    fetchNotes(),
  ]);
  return buildSource({ building, characters, consts, notes });
}

/**
 * 后勤技能数据。入口挂载前就先发出去（prefetch），和皮肤样式一起取；
 * 设施页上可能有好几份，共用整页的 pinia（pagePinia），只取一次。
 */
export const baseSkillSourceQuery = defineQueryOptions({
  key: ["base-skill-list", "source"],
  query: () =>
    fetchSource().catch((error: unknown) => {
      console.error("[BaseSkillList] 后勤技能数据读取失败", error);
      throw error;
    }),
});
