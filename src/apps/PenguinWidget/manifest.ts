import type { AppManifest } from "@/hosts/manifest";

export default {
  title: "企鹅数据小组件",
  wiki: {
    root: { id: "penguin-widget" },
    params: [
      { name: "type", default: "item" },
      { name: "id", default: "0" },
      { name: "isAct", default: "0" },
    ],
  },
} satisfies AppManifest;
