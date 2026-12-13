import "virtual:uno.css";
import { createApp } from "vue";

import { createStores } from "@/utils/pinia";
import MedalList from "@/widgets/MedalList/MedalList.vue";
const STYLE_MODULES = ["skins.arknights.components", "skins.arknights.fonts"];

const ele = document.querySelector("#root");
if (ele) {
  const app = createApp(MedalList, {}).use(createStores());
  (window.RLQ = window.RLQ || []).push([STYLE_MODULES, () => app.mount(ele)]);
}
