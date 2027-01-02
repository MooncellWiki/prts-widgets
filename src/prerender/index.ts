import { createSSRApp } from "vue";

import { setup } from "@css-render/vue3-ssr";
import { shells } from "virtual:prerender-shells";
import { renderToString } from "vue/server-renderer";

import { createStores } from "@/shared/store/pinia";

import type { RenderedShell } from "./types";

// 清单里声明了 prerender 的子应用，由 build/plugins/prerender-shells.ts 收集
export { shells };

export async function renderShell(name: string): Promise<RenderedShell> {
  const { component, props } = shells[name];

  // 有的外壳用 pinia / Pinia Colada。预渲染时不取数（enabled: false），查询停在 pending，外壳里是加载中的样子；
  // 组件里自己写了 enabled 的查询会盖掉这一条，预渲染的组件里别写
  const app = createSSRApp(component, props).use(
    createStores({ queryOptions: { enabled: false } }),
  );
  const { collect } = setup(app);
  const html = await renderToString(app);

  return { html, styles: collect() };
}
