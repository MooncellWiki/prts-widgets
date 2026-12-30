import { createApp } from "vue";

import { createPinia } from "pinia";

import { createStores, prefetch } from "@/shared/store/pinia";
import { demandQuery } from "@/widgets/ItemDemand/data";
import ItemDemand from "@/widgets/ItemDemand/index.vue";

const STYLE_MODULES = ["skins.arknights.components", "skins.arknights.fonts"];

const ele = document.querySelector<HTMLElement>("#root");
const item = ele?.dataset.item;
if (ele && item) {
  const pinia = createPinia();
  const app = createApp(ItemDemand, { item }).use(createStores({ pinia }));
  prefetch(pinia, demandQuery(item));
  (window.RLQ = window.RLQ || []).push([STYLE_MODULES, () => app.mount(ele)]);
} else console.error("data-item or ele not found", ele);
