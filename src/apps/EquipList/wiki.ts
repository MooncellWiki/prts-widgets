import { mountWikiApp } from "@/hosts/wiki/mountWikiApp";
import { createStores } from "@/shared/store/pinia";

import App from "./App.vue";
import { equipListQuery } from "./data/query";

mountWikiApp(App, {
  root: "#root",
  plugins: () => [createStores({ prefetch: [equipListQuery] })],
});
