import { mountWikiApp } from "@/hosts/wiki/mountWikiApp";
import { createStores } from "@/shared/store/pinia";

import App from "./App.vue";

mountWikiApp(App, {
  root: "#root",
  props: ({ dataset }) => ({ type: dataset.type, id: dataset.id }),
  plugins: () => [createStores()],
});
