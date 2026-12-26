import { createApp } from "vue";

import { STATIC_ENDPOINT } from "@/utils/consts";
import PenguinWidget from "@/widgets/PenguinWidget.vue";

/**
 * 样式来自皮肤：Arknights 皮肤上已加载全套，这里是空操作；Vector / Minerva 上动态加载令牌 + 作用域 + 组件。
 * 走 RLQ 而不是直接调 mw.loader.using 的原因见 VoiceTable.ts。
 */
const STYLE_MODULES = ["skins.arknights.components"];

const ele = document.querySelector<HTMLElement>("#penguin-widget");
const type = ele?.dataset.type;
const id = ele?.dataset.id;
const isAct = !!Number.parseInt(ele?.dataset.isAct || "0");
const language = navigator.language.split("-")[0];

if (ele) {
  fetch(new URL("/skland/display_config_v3.json", STATIC_ENDPOINT))
    .then((response) => {
      if (!response.ok)
        throw new Error("[PenguinWidget] Received non-200 response");

      return response.json();
    })
    .then((data) => {
      if (navigator.userAgent.includes(data.userAgent)) return;

      const app = createApp(PenguinWidget, { type, id, isAct, language });
      (window.RLQ = window.RLQ || []).push([
        STYLE_MODULES,
        () => app.mount(ele),
      ]);
    })
    .catch((error) => console.error(error));
}
