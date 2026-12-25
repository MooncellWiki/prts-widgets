import { createApp } from "vue";

import { createStores, pagePinia } from "@/utils/pinia";
import SkinGallery from "@/widgets/SkinGallery/index.vue";

// 样式来自皮肤：Arknights 皮肤已加载全套，其他皮肤动态加载；走 RLQ 的原因见 VoiceTable.ts
const STYLE_MODULES = ["skins.arknights.components", "skins.arknights.fonts"];

for (const element of document.querySelectorAll<HTMLElement>(
  ".prts-skin-gallery-v2",
)) {
  const app = createApp(SkinGallery, {
    brand: element.dataset.brand,
    mode: element.dataset.mode,
  }).use(createStores({ pinia: pagePinia() }));
  (window.RLQ = window.RLQ || []).push([
    STYLE_MODULES,
    () => app.mount(element),
  ]);
}
