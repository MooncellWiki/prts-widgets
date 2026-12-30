import "virtual:uno.css";
import { mountWikiApp } from "@/hosts/wiki/mountWikiApp";
import { STATIC_ENDPOINT } from "@/shared/domain/consts";

import App from "./App.vue";

// 森空岛内嵌浏览器里不显示企鹅数据，和 DisplayController 用同一份配置判断
fetch(new URL("/skland/display_config_v3.json", STATIC_ENDPOINT))
  .then((response) => {
    if (!response.ok)
      throw new Error("[PenguinWidget] Received non-200 response");
    return response.json();
  })
  .then((config: { userAgent: string }) => {
    if (navigator.userAgent.includes(config.userAgent)) return;
    mountWikiApp(App, {
      root: "#penguin-widget",
      props: ({ dataset }) => ({
        type: dataset.type,
        id: dataset.id,
        isAct: !!Number.parseInt(dataset.isAct || "0"),
        language: navigator.language.split("-")[0],
      }),
      styles: false,
    });
  })
  .catch((error) => console.error(error));
