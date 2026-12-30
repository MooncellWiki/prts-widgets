import { createApp, h, type App, type Component, type Plugin } from "vue";

import "@mooncellwiki/prts-design-css/standalone.css";
import "./page.css";

import { hostKey, pageHost } from "../host";

import { usePageTheme } from "./usePageTheme";

/** 把子应用挂成独立页：带上设计系统全套样式和整页样式，主题跟随系统（或 data-theme） */
export function mountPageApp(
  page: Component,
  { plugins = [] }: { plugins?: Plugin[] } = {},
): App {
  const app = createApp({
    setup() {
      usePageTheme();
      return () => h(page);
    },
  });
  app.provide(hostKey, pageHost);
  for (const plugin of plugins) app.use(plugin);
  app.mount("#root");
  return app;
}
