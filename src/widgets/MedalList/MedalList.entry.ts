import "virtual:uno.css";
import { createApp } from "vue";

import { createPinia } from "pinia";

import { createStores, prefetch } from "@/shared/store/pinia";
import MedalList from "@/widgets/MedalList/MedalList.vue";
import { medalMetaQuery } from "@/widgets/MedalList/utils";

const STYLE_MODULES = ["skins.arknights.components", "skins.arknights.fonts"];

const ele = document.querySelector("#root");
if (ele) {
  const pinia = createPinia();
  const app = createApp(MedalList, {}).use(createStores({ pinia }));
  prefetch(pinia, medalMetaQuery);
  (window.RLQ = window.RLQ || []).push([STYLE_MODULES, () => app.mount(ele)]);
}
