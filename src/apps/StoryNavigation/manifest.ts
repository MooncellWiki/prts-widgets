import type { AppManifest } from "@/hosts/manifest";

export default {
  title: "剧情导航",
  note: "（默认定位当前页面，可用 `page=TW-ST-1 老栎树下/NBT` 指定剧情页）",
  wiki: {
    root: { class: "story-navigation-root" },
    params: [{ name: "page", default: "" }],
    fallback: '<a href="/w/剧情一览">剧情一览</a>',
  },
} satisfies AppManifest;
