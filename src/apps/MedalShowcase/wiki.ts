import "virtual:uno.css";
import { medalMetaQuery } from "@/domains/medal/data";
import { mountWikiApp } from "@/hosts/wiki/mountWikiApp";
import { createStores, pagePinia } from "@/shared/store/pinia";

import App from "./App.vue";

mountWikiApp(App, {
  root: ".medal-showcase",
  props: ({ dataset }) => ({
    medalList: dataset.medal ? dataset.medal.split(";") : [],
    medalGroupList: dataset.medalgroup ? dataset.medalgroup.split(";") : [],
    spoiler: dataset.spoiler !== undefined,
  }),
  // 一页上的几个展示共用整页的 pinia：奖章数据（光荣之路/data）只取一次
  plugins: () => [
    createStores({ pinia: pagePinia(), prefetch: [medalMetaQuery] }),
  ],
});
