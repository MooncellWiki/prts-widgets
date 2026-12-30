import { createApp } from "vue";

import { createStores, pagePinia } from "@/shared/store/pinia";
import CommunicationChannel from "@/widgets/CommunicationChannel/index.vue";

const styles = ["skins.arknights.components", "skins.arknights.fonts"];
for (const root of document.querySelectorAll<HTMLElement>(
  ".communication-channel-root",
)) {
  (window.RLQ = window.RLQ || []).push([
    styles,
    () => {
      createApp(CommunicationChannel)
        .use(createStores({ pinia: pagePinia() }))
        .mount(root);
    },
  ]);
}
