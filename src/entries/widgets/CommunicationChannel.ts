import { createApp } from "vue";

import { createStores, pagePinia } from "@/utils/pinia";
import CommunicationChannel from "@/widgets/CommunicationChannel/index.vue";

const styles = ["skins.arknights.components", "skins.arknights.fonts"];
for (const root of document.querySelectorAll<HTMLElement>(
  ".communication-channel-root",
)) {
  const source = root.dataset.source === "torappu" ? "torappu" : "weedy";
  (window.RLQ = window.RLQ || []).push([
    styles,
    () => {
      createApp(CommunicationChannel, { source })
        .use(createStores({ pinia: pagePinia() }))
        .mount(root);
    },
  ]);
}
