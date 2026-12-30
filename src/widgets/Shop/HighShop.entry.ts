import "virtual:uno.css";
import { createApp } from "vue";

import { createStores, pagePinia } from "@/shared/store/pinia";
import HighShop from "@/widgets/Shop/HighShop.vue";
const STYLE_MODULES = ["skins.arknights.components", "skins.arknights.fonts"];

// 一页可能挂着好几个商店（含时装商店），共用整页的 pinia，同一份数据只取一次
for (const ele of document.querySelectorAll<HTMLElement>(".prts-high-shop")) {
  const app = createApp(HighShop).use(createStores({ pinia: pagePinia() }));
  (window.RLQ = window.RLQ || []).push([STYLE_MODULES, () => app.mount(ele)]);
}
