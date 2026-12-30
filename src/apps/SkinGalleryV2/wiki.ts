import { mountWikiApp } from "@/hosts/wiki/mountWikiApp";
import { createStores, pagePinia } from "@/shared/store/pinia";

import App from "./App.vue";

mountWikiApp(App, {
  root: ".prts-skin-gallery-v2",
  props: ({ dataset }) => ({ brand: dataset.brand, mode: dataset.mode }),
  plugins: () => [createStores({ pinia: pagePinia() })],
  styles: false,
});
