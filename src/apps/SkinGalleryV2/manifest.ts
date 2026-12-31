import type { AppManifest } from "@/hosts/manifest";

export default {
  title: "时装回廊",
  wiki: {
    root: { class: "prts-skin-gallery-v2" },
    params: [
      { name: "brand", default: "" },
      { name: "mode", default: "gallery" },
    ],
  },
} satisfies AppManifest;
