import { mountWikiApp } from "@/hosts/wiki/mountWikiApp";
import { createStores } from "@/shared/store/pinia";

import App from "./App.vue";
import { recruitSourceQuery } from "./data";

mountWikiApp(App, {
  root: "#root",
  plugins: () => [createStores({ prefetch: [recruitSourceQuery] })],
});
