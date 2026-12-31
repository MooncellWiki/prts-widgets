import type { AppManifest } from "@/hosts/manifest";

export default {
  title: "关卡地图",
  wiki: {
    root: { class: "stage-map-root" },
    params: [
      { name: "levelId", default: "" },
      { name: "stageId", default: "" },
    ],
  },
  page: {
    loading: "正在加载关卡地图…",
    noscript: "请启用 JavaScript 后查看关卡地图。",
  },
} satisfies AppManifest;
