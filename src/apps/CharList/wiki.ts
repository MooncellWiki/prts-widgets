import { createPinia } from "pinia";

import { mountWikiApp } from "@/hosts/wiki/mountWikiApp";

import App from "./App.vue";
import { readChars } from "./data";

mountWikiApp(App, {
  root: "#root",
  props: () => ({ source: readChars(document.querySelector("#filter-data")) }),
  plugins: () => [createPinia()],
});
