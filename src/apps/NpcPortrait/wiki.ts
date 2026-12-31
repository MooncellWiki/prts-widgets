import { createApp } from "vue";

import { whenStylesReady } from "@/hosts/wiki/styles";
import { createStores, pagePinia } from "@/shared/store/pinia";

import App from "./App.vue";
import { observePortraits } from "./data/observe";

// 第一个条目展开时才加载样式，整页一次
let styles: Promise<void> | null = null;
function loadStyles(): Promise<void> {
  styles ??= new Promise((resolve) => {
    whenStylesReady(resolve, ["skins.arknights.components"]);
  });
  return styles;
}

// 模板:角色考据 在每个条目里放一个占位：
// <div class="npc-portrait" data-keys="avg_npc_048,avg_npc_1360" data-exclude="…" data-files="…" data-name="…">
// 每个条目一个 app，共用整页的 pinia：character.json 整页只取一次
function mount(element: HTMLElement): void {
  const { keys = "", exclude = "", files = "", name = "" } = element.dataset;
  loadStyles().then(() => {
    createApp(App, { keys, exclude, files, name })
      .use(createStores({ pinia: pagePinia() }))
      .mount(element);
  });
}

const seen = new WeakSet<Element>();
observePortraits(document, mount, seen);

// 实时预览等异步插入的正文
window.mw
  ?.hook?.("wikipage.content")
  .add(($content: ArrayLike<HTMLElement>) => {
    if ($content[0]) observePortraits($content[0], mount, seen);
  });
