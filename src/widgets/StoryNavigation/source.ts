import { defineQueryOptions } from "@pinia/colada";

import { TORAPPU_ENDPOINT } from "@/shared/domain/consts";

export const categories = {
  all: "全部",
  main: "主线",
  sidestory: "支线",
  vignette: "故事集",
  roguelike: "集成战略",
  sandbox: "生息演算",
  april: "四月辑录",
  special: "特殊剧情",
};

export type Category = keyof typeof categories;

interface StoryItem {
  code: string;
  name: string;
  parts: { label: string; page: string }[];
}

export interface Chapter {
  id: string;
  category: Exclude<Category, "all">;
  name: string;
  code: string;
  items: StoryItem[];
}

function validItem(item: StoryItem) {
  return (
    typeof item.code === "string" &&
    typeof item.name === "string" &&
    Array.isArray(item.parts) &&
    item.parts.length > 0 &&
    item.parts.every(
      (part) =>
        typeof part.label === "string" &&
        typeof part.page === "string" &&
        part.page.length > 0,
    )
  );
}

function validChapter(chapter: Chapter) {
  return (
    typeof chapter.id === "string" &&
    chapter.id.length > 0 &&
    Object.hasOwn(categories, chapter.category) &&
    typeof chapter.name === "string" &&
    typeof chapter.code === "string" &&
    Array.isArray(chapter.items) &&
    chapter.items.length > 0 &&
    chapter.items.every(validItem)
  );
}

// 分组、合并行动前后、剧情页名及展示顺序均由 Torappu 生成。
export const storyNavigationQuery = defineQueryOptions({
  key: ["story-navigation"],
  async query(): Promise<Chapter[]> {
    const response = await fetch(
      `${TORAPPU_ENDPOINT}/assets/story_navigation/index.json`,
    );
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const { version, chapters } = await response.json();
    if (
      version !== 1 ||
      !Array.isArray(chapters) ||
      !chapters.length ||
      !chapters.every(validChapter)
    )
      throw new Error("剧情导航索引格式不正确");
    return chapters;
  },
});
