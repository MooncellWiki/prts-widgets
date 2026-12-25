import { createApp } from "vue";

import ArkSign from "@/widgets/ArkSign/outer.vue";

// 样式来自皮肤：Arknights 皮肤已加载全套，其他皮肤动态加载；走 RLQ 的原因见 VoiceTable.ts
const STYLE_MODULES = ["skins.arknights.components", "skins.arknights.fonts"];

const ele = document.querySelector("#root");
if (ele) {
  const app = createApp(ArkSign);
  (window.RLQ = window.RLQ || []).push([STYLE_MODULES, () => app.mount(ele)]);
}
