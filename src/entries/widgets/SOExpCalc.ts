import { createApp } from "vue";

import { createPinia } from "pinia";

import { createStores, prefetch } from "@/utils/pinia";
import { soExpMapQuery } from "@/widgets/SOExpCalc/data";
import SOExpCalc from "@/widgets/SOExpCalc/index.vue";

// 样式来自皮肤，见 HrCalculator.ts 的说明；走 RLQ 的原因见 VoiceTable.ts
const STYLE_MODULES = ["skins.arknights.components", "skins.arknights.fonts"];

// 经验表在组件里取（SOExpCalc/data.ts），读取中 / 失败 / 重试也在组件里；挂载前先 prefetch，不等样式
const ele = document.querySelector<HTMLElement>("#SOEC");
if (!ele) console.error("#SOEC not found");
else if (!ele.dataset.opid)
  console.error("data-opid attribute is missing on #SOEC element");
else {
  const { opid } = ele.dataset;
  const pinia = createPinia();
  const app = createApp(SOExpCalc, { opid }).use(createStores({ pinia }));
  prefetch(pinia, soExpMapQuery(opid));
  (window.RLQ = window.RLQ || []).push([STYLE_MODULES, () => app.mount(ele)]);
}
