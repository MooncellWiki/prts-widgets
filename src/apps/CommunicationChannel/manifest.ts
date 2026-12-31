import type { AppManifest } from "@/hosts/manifest";

export default {
  title: "罗德岛动态频道",
  wiki: {
    root: { class: "communication-channel-root" },
    fallback: "正在加载罗德岛动态频道…",
  },
  page: {
    loading: "正在加载罗德岛动态频道…",
    noscript: "请启用 JavaScript 后浏览动态。",
  },
} satisfies AppManifest;
