import { createApp } from "vue";

import { createStores, pagePinia } from "@/utils/pinia";
import SkinShop from "@/widgets/Shop/SkinShop.vue";

// 样式来自皮肤，见 HrCalculator.ts 的说明；走 RLQ 的原因见 VoiceTable.ts
const STYLE_MODULES = ["skins.arknights.components", "skins.arknights.fonts"];

// 一页可能挂着好几个商店（含高级凭证区），共用整页的 pinia，同一份数据只取一次
for (const ele of document.querySelectorAll<HTMLElement>(".prts-skin-shop")) {
  const app = createApp(SkinShop).use(createStores({ pinia: pagePinia() }));
  (window.RLQ = window.RLQ || []).push([STYLE_MODULES, () => app.mount(ele)]);
}
