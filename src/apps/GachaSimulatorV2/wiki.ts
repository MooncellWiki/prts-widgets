import "virtual:uno.css";
import { mountWikiApp } from "@/hosts/wiki/mountWikiApp";
import { createStores } from "@/shared/store/pinia";

import App from "./App.vue";

// 卡池数据在组件里取（data.ts），读取中 / 失败 / 重试也在组件里
mountWikiApp(App, {
  root: "#root",
  props: () => {
    const data = document.querySelector<HTMLElement>("#gacha-data-root");
    return {
      gachaPoolId: data?.dataset.gachaPoolId ?? "",
      gachaBannerFile: data?.dataset.gachaBannerFile?.replace(/ /g, "_") ?? "",
    };
  },
  plugins: () => [createStores()],
  styles: false,
});
