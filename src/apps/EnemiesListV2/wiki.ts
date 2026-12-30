import { mountWikiApp } from "@/hosts/wiki/mountWikiApp";
import { createStores } from "@/shared/store/pinia";

import App from "./App.vue";
import { enemySourceQuery } from "./data";

mountWikiApp(App, {
  root: "#root",
  plugins: () => [createStores({ prefetch: [enemySourceQuery] })],
});
