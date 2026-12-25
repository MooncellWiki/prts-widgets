import { createApp } from "vue";

import { createPinia } from "pinia";

import { createStores, prefetch } from "@/utils/pinia";
import { gachaPoolQuery } from "@/widgets/GachaSimulatorV2/data";
import GachaSimulator from "@/widgets/GachaSimulatorV2/index.vue";

// 样式来自皮肤，见 HrCalculator.ts 的说明；走 RLQ 的原因见 VoiceTable.ts
const STYLE_MODULES = ["skins.arknights.components", "skins.arknights.fonts"];

// 卡池数据在组件里取（GachaSimulatorV2/data.ts），读取中 / 失败 / 重试也在组件里；挂载前先 prefetch，不等样式
const gachaDataRoot = document.querySelector<HTMLElement>("#gacha-data-root");
const ele = document.querySelector("#root");
if (ele) {
  const gachaPoolId = gachaDataRoot?.dataset.gachaPoolId ?? "";
  const pinia = createPinia();
  const app = createApp(GachaSimulator, {
    gachaPoolId,
    gachaBannerFile:
      gachaDataRoot?.dataset.gachaBannerFile?.replace(/ /g, "_") ?? "",
  }).use(createStores({ pinia }));
  prefetch(pinia, gachaPoolQuery(gachaPoolId));
  (window.RLQ = window.RLQ || []).push([STYLE_MODULES, () => app.mount(ele)]);
}
