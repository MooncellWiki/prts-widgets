import "virtual:uno.css";
import { createApp } from "vue";

import App from "./App.vue";
import ISEventCategory from "./ISEventCategory.vue";
import { buildNavigation, readScenes } from "./data";

const dataRoot = document.querySelector<HTMLElement>("#IS-event-data-root");
const elements = [
  ...(dataRoot?.querySelectorAll<HTMLElement>(".IS-event-data") ?? []),
];

const events = elements.map(readScenes);
for (const [index, sceneData] of events.entries()) {
  if (sceneData.length === 0) continue;
  createApp(App, { sceneData, isTheme: dataRoot?.dataset.theme }).mount(
    elements[index],
  );
}

const nav = document.querySelector("#IS-event-nav");
if (nav) createApp(ISEventCategory, buildNavigation(events)).mount(nav);
else console.error("#IS-event-nav not found");
