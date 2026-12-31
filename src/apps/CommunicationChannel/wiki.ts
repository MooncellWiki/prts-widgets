import { mountWikiApp } from "@/hosts/wiki/mountWikiApp";
import { createStores, pagePinia } from "@/shared/store/pinia";

import App from "./App.vue";

mountWikiApp(App, {
  root: ".communication-channel-root",
  plugins: () => [createStores({ pinia: pagePinia() })],
  idPrefix: "cc",
});
