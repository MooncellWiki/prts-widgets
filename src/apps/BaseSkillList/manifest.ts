import type { AppManifest } from "@/hosts/manifest";

export default {
  title: "后勤技能一览",
  wiki: {
    root: { class: "base-skill-list" },
    params: [{ name: "room" }],
    prerender: true,
  },
} satisfies AppManifest;
