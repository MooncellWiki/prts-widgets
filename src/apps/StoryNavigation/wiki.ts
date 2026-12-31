import { mountWikiApp } from "@/hosts/wiki/mountWikiApp";
import { createStores, pagePinia } from "@/shared/store/pinia";

import App from "./App.vue";
import { storyNavigationQuery } from "./data";

mountWikiApp(App, {
  root: ".story-navigation-root",
  props: ({ dataset }) => ({ page: dataset.page }),
  plugins: () => [
    createStores({ pinia: pagePinia(), prefetch: [storyNavigationQuery] }),
  ],
  idPrefix: "sn",
});
