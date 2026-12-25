import { createApp } from "vue";

import XbMapViewer from "@/widgets/XbMapViewer/XbMapViewer.vue";

// 样式来自皮肤：Arknights 皮肤已加载全套，其他皮肤动态加载；走 RLQ 的原因见 VoiceTable.ts
const STYLE_MODULES = ["skins.arknights.components", "skins.arknights.fonts"];

const ele = document.querySelector("#root");
const data = document.querySelector("#MAPDATA")?.textContent;
if (!ele && !data) {
  console.error("data or ele not found", ele, data);
} else {
  const app = createApp(XbMapViewer, {
    map: JSON.parse(data!),
  });
  (window.RLQ = window.RLQ || []).push([STYLE_MODULES, () => app.mount(ele!)]);
}
