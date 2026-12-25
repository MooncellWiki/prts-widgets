import { createApp } from "vue";

import AudioPlayerV2 from "@/widgets/AudioPlayerV2/index.vue";

// 样式来自皮肤：Arknights 皮肤已加载全套，其他皮肤动态加载；走 RLQ 的原因见 VoiceTable.ts
const STYLE_MODULES = ["skins.arknights.components", "skins.arknights.fonts"];

const players: NodeListOf<HTMLElement> =
  document.querySelectorAll("div.audio-player");

for (const element of Array.from(players)) {
  const props = {
    name: element.dataset?.name || "",
    lowSource: element.dataset?.low || "",
    highSource: element.dataset?.high || "",
    title: element.innerHTML,
    p: Number(element.dataset?.p || "0"),
  };

  const app = createApp(AudioPlayerV2, props);
  (window.RLQ = window.RLQ || []).push([
    STYLE_MODULES,
    () => app.mount(element),
  ]);
}
