import { createApp } from "vue";

import { createPinia } from "pinia";

import { createStores, prefetch } from "@/utils/pinia";
import { cvListQuery } from "@/widgets/CVList/data";
import CVList from "@/widgets/CVList/index.vue";

const ele = document.querySelector("#root");

// 样式来自皮肤：Arknights 皮肤已加载全套，其他皮肤动态加载；走 RLQ 的原因见 VoiceTable.ts
const STYLE_MODULES = ["skins.arknights.components", "skins.arknights.fonts"];

if (ele) {
  const pinia = createPinia();
  const app = createApp(CVList).use(createStores({ pinia }));
  prefetch(pinia, cvListQuery);
  (window.RLQ = window.RLQ || []).push([STYLE_MODULES, () => app.mount(ele)]);
}
