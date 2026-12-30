import "virtual:uno.css";
import { createApp } from "vue";

import { createStores, pagePinia, prefetch } from "@/shared/store/pinia";
import MedalShowcase from "@/widgets/MedalList/MedalShowcase.vue";
import { medalMetaQuery } from "@/widgets/MedalList/utils";

const STYLE_MODULES = ["skins.arknights.components", "skins.arknights.fonts"];

const eles = document.querySelectorAll<HTMLElement>(".medal-showcase");

// 一页上的几个展示共用整页的 pinia：奖章数据（光荣之路/data）只取一次，并与皮肤样式并行预取
if (eles.length > 0) {
  const pinia = pagePinia();
  const apps = [...eles].map((showcaseEle) => {
    const data = showcaseEle.dataset;
    return {
      el: showcaseEle,
      app: createApp(MedalShowcase, {
        medalList: data.medal ? data.medal.split(";") : [],
        medalGroupList: data.medalgroup ? data.medalgroup.split(";") : [],
        spoiler: data.spoiler !== undefined,
      }).use(createStores({ pinia })),
    };
  });
  prefetch(pinia, medalMetaQuery);
  (window.RLQ = window.RLQ || []).push([
    STYLE_MODULES,
    () => {
      for (const { el, app } of apps) app.mount(el);
    },
  ]);
}
