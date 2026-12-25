import { createApp } from "vue";

import ISEventCategory from "@/widgets/ISEvents/ISEventCategory.vue";
import ISEventFramework from "@/widgets/ISEvents/ISEventFramework.vue";

// 样式来自皮肤，见 HrCalculator.ts 的说明；走 RLQ 的原因见 VoiceTable.ts
const STYLE_MODULES = ["skins.arknights.components", "skins.arknights.fonts"];
// 场景数据就写在挂载的元素里，先全部读出来，等样式就位再一起挂载
const mounts: (() => void)[] = [];

// 数据表元素（根层级）
const eventDataRoot = document.querySelector<HTMLElement>(
  "#IS-event-data-root",
);
// 事件场景表元素组
const eventEles = eventDataRoot?.getElementsByClassName(
  "IS-event-data",
) as HTMLCollectionOf<HTMLElement>;

const isTheme = eventDataRoot?.dataset?.theme;

// nav app
const navArea = document.querySelector("#IS-event-nav");
const sceneCategoryData: string[][] = [];
const sceneCategoryTabList: string[] = [];
let sceneFloorList: string[] = [];

// events app
for (const eventEle of Array.from(eventEles)) {
  const scenes = (Array.from(eventEle.children) as HTMLElement[]).map(
    (scene) => {
      const data = scene.dataset;
      return {
        etype: data.etype,
        efloor: data.efloor?.split(",") || [],
        edesc: scene.querySelector(".edesc")?.innerHTML,
        name: data.name,
        ename: data.ename,
        nav: data.nav,
        index: data.index,
        image: data.image,
        text: scene.firstElementChild?.innerHTML,
        options: (
          Array.from(scene.querySelectorAll(".choose")) as HTMLElement[]
        ).map((choose, index) => {
          const chooseData = choose.dataset;
          return {
            title: chooseData.title,
            type: chooseData.type,
            icon: chooseData.icon,
            iconId: chooseData.iconid,
            desc1: choose.querySelector(".desc1")?.innerHTML,
            desc2: choose.querySelector(".desc2")?.innerHTML,
            dest: Number.parseInt(chooseData.dest || "0"),
            customBadgeText:
              choose.querySelector(".customBadgeText")?.innerHTML,
            subChoose: chooseData.subchoose,
            index,
          };
        }),
        prtsinfo: data.prtsinfo,
      };
    },
  );
  // add new Category
  if (scenes[0].etype) {
    sceneCategoryTabList.push(scenes[0].etype);
    sceneCategoryData.push([]);
  }
  if (scenes[0].efloor) {
    sceneFloorList.push(...scenes[0].efloor);
    sceneFloorList = Array.from(new Set(sceneFloorList));
    sceneFloorList.sort();
  }
  sceneCategoryData.at(-1)?.push(scenes[0].ename || scenes[0].name || "？？？");
  // create event
  const app = createApp(ISEventFramework, {
    sceneData: scenes,
    isTheme,
  });
  mounts.push(() => app.mount(eventEle));
}

const navApp = createApp(ISEventCategory, {
  eventNameList: sceneCategoryData,
  tabList: sceneCategoryTabList,
  floorList: ["ALL", ...sceneFloorList],
});
mounts.push(() => navApp.mount(navArea!));

(window.RLQ = window.RLQ || []).push([
  STYLE_MODULES,
  () => {
    for (const mount of mounts) mount();
  },
]);
