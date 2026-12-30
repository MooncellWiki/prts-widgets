import { createApp } from "vue";

import { createPinia } from "pinia";

import { createStores, prefetch } from "@/shared/store/pinia";
import { cvListQuery } from "@/widgets/CVList/data";
import CVList from "@/widgets/CVList/index.vue";

const STYLE_MODULES = ["skins.arknights.components", "skins.arknights.fonts"];

const ele = document.querySelector<HTMLElement>("#root");
if (ele) {
  const pinia = createPinia();
  const app = createApp(CVList).use(createStores({ pinia }));
  prefetch(pinia, cvListQuery);

  let mounted = false;
  const mount = () => {
    if (mounted) return;
    mounted = true;
    app.mount(ele);
  };

  // 通过 RLQ 等 mediawiki.base 就绪后显式传入失败回调，避免样式模块加载失败时永远停留在预渲染骨架
  (window.RLQ = window.RLQ || []).push(() => {
    const loader = window.mw?.loader;
    if (typeof loader?.using === "function") {
      loader.using(STYLE_MODULES, mount, (err: unknown) => {
        console.error("[CVList] failed to load skin style modules:", err);
        mount();
      });
    } else {
      mount();
    }
  });
} else console.error("#root not found");
