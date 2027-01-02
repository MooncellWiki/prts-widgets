import "virtual:uno.css";
import { medalMetaQuery } from "@/domains/medal/data";
import { mountWikiApp } from "@/hosts/wiki/mountWikiApp";
import { createStores } from "@/shared/store/pinia";

import App from "./App.vue";

mountWikiApp(App, {
  root: "#root",
  plugins: () => [createStores({ prefetch: [medalMetaQuery] })],
});
