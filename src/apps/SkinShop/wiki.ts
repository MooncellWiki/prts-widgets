import "virtual:uno.css";
import { mountWikiApp } from "@/hosts/wiki/mountWikiApp";
import { createStores, pagePinia } from "@/shared/store/pinia";

import App from "./App.vue";

// 一页可能挂着好几个商店（含高级凭证区），共用整页的 pinia，同一份数据只取一次
mountWikiApp(App, {
  root: ".prts-skin-shop",
  plugins: () => [createStores({ pinia: pagePinia() })],
  styles: false,
});
