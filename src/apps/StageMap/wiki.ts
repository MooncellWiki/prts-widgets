import { createApp } from "vue";

import { whenStylesReady } from "@/hosts/wiki/styles";

import App from "./App.vue";
import { fetchStageMapExtras, loadStageMapLevel } from "./data/stage";

// 关卡页的普通 / 突袭各放一份，也可能同页展示几关
const roots = document.querySelectorAll<HTMLElement>(".stage-map-root");
if (roots.length > 0) {
  // 敌人数据、预制体数值、地块说明与装置元信息不挡地图渲染：几份共用一次请求，交给组件自己等
  const extras = fetchStageMapExtras();
  for (const [index, root] of roots.entries()) {
    const { levelId = "", stageId = "" } = root.dataset;
    const loading = loadStageMapLevel(levelId);
    whenStylesReady(async () => {
      const { level, mapPreviewId } = await loading;
      const app = createApp(App, {
        level,
        levelId,
        mapPreviewId,
        stageId,
        ...extras,
      });
      // 同页多张地图各自独立 createApp，隔离 useId() 避免 SVG clipPath / marker ID 冲突
      app.config.idPrefix = `sm-${index}`;
      app.mount(root);
    });
  }
} else console.error(".stage-map-root not found");
