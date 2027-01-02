import { createApp } from "vue";

import { whenStylesReady } from "@/hosts/wiki/styles";

import App from "./App.vue";
import { readCvNames, readVoiceData } from "./data";

const root = document.querySelector("#voice-table-root");
const dataRoot = document.querySelector<HTMLElement>("#voice-data-root");
const { tocTitle, voiceKey } = dataRoot?.dataset ?? {};

const data = dataRoot ? readVoiceData(dataRoot) : null;
if (data) {
  // 只要页面有 #voice-data-root 就挂到 window 上给 CharinfoV2 试听用，不依赖展示容器
  window.charVoice = data.voiceData;
  if (import.meta.env.DEV) console.log("[VoiceTable] init data:", data);
}

if (root && data && tocTitle && voiceKey) {
  // 等样式就位再读 char_info：它由 CharinfoV2 的内联脚本挂出，不保证比这里先执行
  whenStylesReady(() => {
    createApp(App, {
      tocTitle,
      voiceKey,
      ...data,
      cvNames: readCvNames(window.char_info),
      // 干员页嵌入（{{:xx/语音记录}}）时默认折叠；独立的 /语音记录 页展开
      collapsible: !document.title.includes("/语音记录"),
    }).mount(root);
  });
} else {
  console.error("voice-data or ele not found", root);
}
