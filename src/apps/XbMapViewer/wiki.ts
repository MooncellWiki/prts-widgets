import "virtual:uno.css";
import { mountWikiApp } from "@/hosts/wiki/mountWikiApp";

import App from "./App.vue";

mountWikiApp(App, {
  root: "#root",
  props: () => {
    const data = document.querySelector("#MAPDATA")?.textContent;
    return data ? { map: JSON.parse(data) } : null;
  },
  styles: false,
});
