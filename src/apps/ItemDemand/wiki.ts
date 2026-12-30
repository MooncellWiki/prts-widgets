import { mountWikiApp } from "@/hosts/wiki/mountWikiApp";
import { createStores } from "@/shared/store/pinia";

import App from "./App.vue";
import { demandQuery } from "./data";

mountWikiApp(App, {
  root: "#root",
  props: ({ dataset: { item } }) => (item ? { item } : null),
  plugins: ({ dataset: { item } }) => [
    createStores({ prefetch: [demandQuery(item!)] }),
  ],
});
