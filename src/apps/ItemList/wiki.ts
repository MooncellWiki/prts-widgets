import { createPinia } from "pinia";

import { mountWikiApp } from "@/hosts/wiki/mountWikiApp";

import App from "./App.vue";
import { readItems } from "./data";

mountWikiApp(App, {
  root: "#root",
  // 页面上 #cargo-data 里 模板:道具筛选数据2 输出的每件道具一条
  props: () => ({ source: readItems(document.querySelector("#cargo-data")) }),
  plugins: () => [createPinia()],
});
