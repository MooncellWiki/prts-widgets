import { defineQueryOptions } from "@pinia/colada";

import { TORAPPU_ENDPOINT, WEEDY_ENDPOINT } from "@/utils/consts";

type Author = { name: string; avatar?: string };
interface Asset {
  type: "image" | "music";
  url?: string;
  width?: number;
  height?: number;
  coverUrl?: string;
  name?: string;
  artist?: string;
  durationSec?: number;
}
export const typeLabels = { text: "Text.", pic: "Pic.", music: "Music." };
export interface Post {
  id: string;
  type: keyof typeof typeLabels;
  title?: string;
  content?: string;
  author: Author;
  categories: number[];
  likedBy: Author[];
  coverUrl?: string;
  coverAspectRatio?: number;
  displayParams?: { authorNameColor?: string; detailAuthorNameColor?: string };
  coverParams?: {
    backgroundUrl?: string;
    textColor?: string;
    gradientColor?: string;
    backgroundBlur?: number;
    maskRange?: number;
    maskOpacity?: number;
    fontSize?: number;
    fluid?: { hue?: number };
  };
  assets: Asset[];
}
export interface Snapshot {
  version: 1;
  categories: { id: number; name: string; sortOrder: number }[];
  emojis: Record<string, string>;
  posts: Post[];
}

const mirror = `${TORAPPU_ENDPOINT}/assets/communication_channel/`;
function media(url?: string) {
  if (!url) return "";
  if (import.meta.env.DEV && url.startsWith("/src/pages/channel-demo/"))
    return url;
  if (/^images\/[a-f0-9]{64}\.(?:png|jpe?g|webp|gif)$/.test(url))
    return mirror + url;
  return /^https:\/\//i.test(url) ? url : "";
}
export function normalize(data: Snapshot) {
  if (
    data?.version !== 1 ||
    !Array.isArray(data.categories) ||
    !Array.isArray(data.posts) ||
    !data.emojis ||
    typeof data.emojis !== "object" ||
    Array.isArray(data.emojis) ||
    !data.categories.every(
      (c) =>
        Number.isInteger(c.id) &&
        typeof c.name === "string" &&
        Number.isFinite(c.sortOrder),
    )
  )
    throw new Error("频道快照格式错误");
  const categories = [...data.categories].sort(
    (a, b) => a.sortOrder - b.sortOrder || a.id - b.id,
  );
  const emojis = Object.fromEntries(
    Object.entries(data.emojis).map(([code, url]) => [code, media(url)]),
  );
  const posts = data.posts.map((p) => {
    if (
      !p.id ||
      !Object.hasOwn(typeLabels, p.type) ||
      !p.author?.name ||
      !Array.isArray(p.assets) ||
      !Array.isArray(p.categories) ||
      !Array.isArray(p.likedBy)
    )
      throw new Error("动态格式错误");
    const images = p.assets.filter((a) => a.type === "image");
    const pictures = images.map((a) => media(a.url)).filter(Boolean);
    const music = p.assets.find((a) => a.type === "music");
    const cover =
      media(p.coverUrl) ||
      media(p.coverParams?.backgroundUrl) ||
      pictures[0] ||
      media(music?.coverUrl);
    if (p.type === "pic" && !pictures.length && cover) pictures.push(cover);
    const ratio =
      p.coverAspectRatio ||
      (images[0]?.width && images[0]?.height
        ? images[0].width / images[0].height
        : 741 / 509);
    return {
      ...p,
      cover,
      pictures,
      music,
      ratio: Math.min(2.6, Math.max(0.55, ratio)),
      // 音频只使用 Torappu 从本地音源库导入的曲目。
      audio:
        music?.url && /^audio\/[a-f0-9]{64}\.mp3$/.test(music.url)
          ? mirror + music.url
          : "",
      author: { ...p.author, avatar: media(p.author.avatar) },
      likedBy: p.likedBy.map((a) => ({ ...a, avatar: media(a.avatar) })),
      labels: categories
        .filter((c) => p.categories.includes(c.id))
        .map((c) => c.name)
        .join(" · "),
    };
  });
  return { categories, emojis, posts };
}
export type Note = ReturnType<typeof normalize>["posts"][number];

export function channelQuery(source: string) {
  return defineQueryOptions({
    key: ["communication-channel", source],
    async query({ signal }) {
      if (import.meta.env.DEV && source === "demo") {
        const { demo } = await import("@/pages/channelDemo");
        return normalize(demo);
      }
      const url =
        source === "torappu"
          ? `${mirror}index.json`
          : `${WEEDY_ENDPOINT}/communication_channel.json`;
      const response = await fetch(url, {
        cache: "no-cache",
        signal,
        credentials: "omit",
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return normalize(await response.json());
    },
  });
}

export function color(value?: string) {
  return value && /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(value)
    ? value
    : undefined;
}
export function duration(seconds = 0) {
  const s = Math.floor(seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}
