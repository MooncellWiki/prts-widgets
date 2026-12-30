import { createApp } from "vue";

import { createStores, pagePinia } from "@/shared/store/pinia";

import SkinGallery from "./App.vue";

for (const element of document.querySelectorAll<HTMLElement>(
  ".prts-skin-gallery-v2",
)) {
  createApp(SkinGallery, {
    brand: element.dataset.brand,
    mode: element.dataset.mode,
  })
    .use(createStores({ pinia: pagePinia() }))
    .mount(element);
}
