import { createApp } from "vue";

import { createPinia } from "pinia";

import { createStores, prefetch } from "@/utils/pinia";
import ItemDemand from "@/widgets/ItemDemand/index.vue";
import { itemDemandQuery } from "@/widgets/ItemDemand/source";

const ele = document.querySelector<HTMLElement>("#root");
const item = ele?.dataset.item;

/**
 * 样式来自皮肤：Arknights 皮肤已加载全套，这里是空操作；Vector / Minerva 上
 * 动态加载令牌 + 作用域 + 组件（skins.arknights.components），挂载前等它们就位。
 * 数据与样式并行取：挂载前先 prefetch，组件里的 useQuery 接上同一个请求。
 * 走 RLQ 而不是直接调 mw.loader.using 的原因见 VoiceTable.ts。
 */
const STYLE_MODULES = ["skins.arknights.components"];

if (ele && item) {
  const pinia = createPinia();
  const app = createApp(ItemDemand, { item }).use(createStores({ pinia }));
  prefetch(pinia, itemDemandQuery(item));
  (window.RLQ = window.RLQ || []).push([STYLE_MODULES, () => app.mount(ele)]);
} else console.error("data-item or ele not found", ele);
