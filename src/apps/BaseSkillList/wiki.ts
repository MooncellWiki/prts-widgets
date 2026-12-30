import { mountWikiApp } from "@/hosts/wiki/mountWikiApp";
import { createStores, pagePinia } from "@/shared/store/pinia";

import App from "./App.vue";
import { baseSkillSourceQuery } from "./data";

/**
 * 后勤技能一览：{{#widget:BaseSkillList}} 是整张一览（后勤技能一览页面），
 * {{#widget:BaseSkillList|room=制造站}} 是设施页（罗德岛基建/制造站 …）里嵌着的那份，只看这个设施。
 * 容器不叫 #root：设施页上可能还有别的小部件。data-room 写在外面一层，外壳预渲染在里面那层。
 */
mountWikiApp(App, {
  root: ".base-skill-list",
  props: ({ dataset }) => ({ room: dataset.room }),
  // 一页几份共用整页的 pinia：数据只取一次
  plugins: () => [
    createStores({ pinia: pagePinia(), prefetch: [baseSkillSourceQuery] }),
  ],
  target: (root) => root.firstElementChild ?? root,
});
