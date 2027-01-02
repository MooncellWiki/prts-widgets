import "virtual:uno.css";
import { mountWikiApp } from "@/hosts/wiki/mountWikiApp";

import App from "./App.vue";

mountWikiApp(App, {
  root: "div.audio-player",
  props: ({ dataset, innerHTML }) => ({
    name: dataset.name || "",
    lowSource: dataset.low || "",
    highSource: dataset.high || "",
    title: innerHTML,
    p: Number(dataset.p || "0"),
  }),
  styles: false,
});
