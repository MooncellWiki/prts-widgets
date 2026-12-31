import { normalizeCharacterMap } from "@/engines/story-player/context";
import type { StoryFaceRect } from "@/engines/story-player/types";
import { TORAPPU_ENDPOINT } from "@/shared/endpoints";

export const CHARACTER_MAP_URL = `${TORAPPU_ENDPOINT}/assets/avg/character.json`;

export interface CharacterOverlayGroup {
  base: string;
  faceRect: StoryFaceRect;
}

interface CharacterLinkItem {
  group: number;
  face?: string;
  image?: string;
}

export interface CharacterLinkNode {
  /** face_overlay 组索引 → 身体底图与脸部区域 */
  overlays: Map<number, CharacterOverlayGroup>;
  /** 表情名（如 `1$1`、`10$1`）→ 差分条目，保持文件顺序 */
  items: Map<string, CharacterLinkItem>;
}

export type CharacterLinkMap = Map<string, CharacterLinkNode>;

/** 复用 StoryPlayer 的归一化结果，只转换成卡片预览所需的 Map 结构 */
export function parseCharacterMap(raw: unknown): CharacterLinkMap {
  const output: CharacterLinkMap = new Map();
  const normalized = normalizeCharacterMap(raw);

  for (const [base, node] of Object.entries(normalized)) {
    const overlays = new Map<number, CharacterOverlayGroup>();
    const items = new Map<string, CharacterLinkItem>();

    for (const [groupIndex, group] of node.groups.entries()) {
      if (group.mode !== "face_overlay") continue;
      overlays.set(groupIndex, {
        base: group.base,
        faceRect: group.faceRect,
      });
    }

    for (const item of node.array) {
      const entry: CharacterLinkItem = { group: item.group };
      if (item.face) entry.face = item.face;
      if (item.image) entry.image = item.image;
      if (!items.has(item.name)) items.set(item.name, entry);
    }

    output.set(base, { overlays, items });
  }
  return output;
}

/**
 * 拉取 `avg/character.json`（约 1.3MB，gzip 后约 130KB）。缓存与失败重取由
 * 调用方的查询管，只在用到角色时取。
 */
export async function fetchCharacterMap(
  signal?: AbortSignal,
): Promise<CharacterLinkMap> {
  const response = await fetch(CHARACTER_MAP_URL, { signal });
  if (!response.ok) {
    throw new Error(`character.json ${response.status}`);
  }
  return parseCharacterMap(await response.json());
}
