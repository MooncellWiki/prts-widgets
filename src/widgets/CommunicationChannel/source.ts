import { defineQueryOptions } from "@pinia/colada";

import { TORAPPU_ENDPOINT, WEEDY_ENDPOINT } from "@/utils/consts";

import type { FluidParams } from "./fluid";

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
    fluid?: FluidParams;
  };
  assets: Asset[];
}
export interface Snapshot {
  version: 1;
  categories: { id: number; name: string; sortOrder: number }[];
  emojis: Record<string, string>;
  posts: Post[];
}

const assetBase =
  (import.meta.env.DEV && import.meta.env.VITE_CHANNEL_ASSETS) ||
  `${TORAPPU_ENDPOINT}/assets`;
const mirror = `${assetBase}/communication_channel/`;
// 频道固定资源随微件打包。只有动态内容使用快照给出的地址。
const images = import.meta.glob<string>("./assets/*.{png,svg}", {
  eager: true,
  query: "?url",
  import: "default",
});
export function ui(name: string) {
  return images[`./assets/${name}.png`] ?? images[`./assets/${name}.svg`];
}

// 帖文中的曲目散列仅用于查找已在 Torappu 曲库中导入的本地音源。
export function audioUrl(url?: string) {
  if (!url) return "";
  const key =
    /^audio\/([a-f0-9]{64})\.mp3$/.exec(url)?.[1] ??
    /^https:\/\/web\.hycdn\.cn\/arknights\/webview\/communication_channel\/imports\/post-music\/([a-f0-9]{64})\.mp3$/.exec(
      url,
    )?.[1];
  return key ? `${mirror}audio/${key}.mp3` : "";
}
function media(url?: string, size: "w800" | "w96" | "w128" | "h1440" = "w800") {
  if (!url) return "";
  if (/^images\/[a-f0-9]{64}\.(?:png|jpe?g|webp|gif)$/.test(url))
    return mirror + url;
  if (!/^https:\/\//i.test(url)) return "";
  // 与任务一致。用 WebView 的公开规格，不直接请求上传原图。
  if (!url.startsWith("https://web.hycdn.cn/")) return url;
  const match =
    /\/(?:images|text-covers|avatars|emojis|post-image|text-cover|character-avatar|emoji)\/v1\/([^/?#]+)\.(png|jpe?g|gif|webp)$/i.exec(
      url,
    );
  if (!match || /-[wh]\d+$/.test(match[1])) return url;
  return `${url.slice(0, url.lastIndexOf("."))}-${size}.${
    /^jpe?g$/i.test(match[2]) ? "jpg" : "png"
  }`;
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
    Object.entries(data.emojis).map(([code, url]) => [
      code,
      media(url, "w128"),
    ]),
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
    const pictures = images.map((a) => media(a.url, "h1440")).filter(Boolean);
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
      audio: audioUrl(music?.url),
      author: { ...p.author, avatar: media(p.author.avatar, "w96") },
      likedBy: p.likedBy.map((a) => ({ ...a, avatar: media(a.avatar, "w96") })),
      labels: categories
        .filter((c) => p.categories.includes(c.id))
        .map((c) => c.name)
        .join(" · "),
    };
  });
  return { categories, emojis, posts };
}
export type Note = ReturnType<typeof normalize>["posts"][number];

// 官方 CDN 拒绝其他网站引用图片，线上需读取 Torappu 归档。weedy 仅用于核对原始快照。
export function channelQuery(source: string) {
  return defineQueryOptions({
    key: ["communication-channel", source],
    async query({ signal }) {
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
