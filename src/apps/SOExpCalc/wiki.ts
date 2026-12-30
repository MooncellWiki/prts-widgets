import "virtual:uno.css";
import { mountWikiApp } from "@/hosts/wiki/mountWikiApp";
import { createStores } from "@/shared/store/pinia";

import App from "./App.vue";

mountWikiApp(App, {
  root: "#SOEC",
  props: ({ dataset: { opid } }) => (opid ? { opid } : null),
  plugins: () => [createStores()],
  styles: false,
});
