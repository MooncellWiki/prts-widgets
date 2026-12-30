import { createApp, type Component, type Plugin } from "vue";

import { whenStylesReady } from "./styles";

export interface WikiAppOptions {
  /** 挂载点的选择器：`#id` 只挂第一个，其他写法有几个挂几份 */
  root: string;
  /** 从挂载点（和页面上的其他数据节点）读出根组件的 props；返回 null 表示缺数据，不挂载 */
  props?: (root: HTMLElement) => Record<string, unknown> | null;
  /**
   * 给每份 app 安装的插件。创建 app 时就装，预取的数据和皮肤样式并行加载。
   *
   * Pinia 由调用方传进来，这里不能引用 shared/store：宿主层打在每页都加载的 common 里，
   * 一旦引用，所有微件都要连带下载 Pinia Colada（见 tests/bundle）。
   */
  plugins?: (root: HTMLElement) => Plugin[];
  /** 挂载前要等的皮肤样式；false 表示不等，给还没迁到 PRTS Design 的微件用 */
  styles?: readonly string[] | false;
  /** 实际挂载的元素，默认就是挂载点 */
  target?: (root: HTMLElement) => Element;
  /** 一页挂多份、组件里又用了 useId 时，给每份一个不同的前缀 */
  idPrefix?: string;
}

function findRoots(selector: string): HTMLElement[] {
  if (!selector.startsWith("#"))
    return [...document.querySelectorAll<HTMLElement>(selector)];
  // 一页上可能有几个微件都用 #root，只认第一个
  const root = document.querySelector<HTMLElement>(selector);
  if (!root) console.error(`${selector} not found`);
  return root ? [root] : [];
}

/** 把子应用挂到 Wiki 页面上。取数方式特殊、放不进这些选项的，在 wiki.ts 里直接用 whenStylesReady 编排 */
export function mountWikiApp(
  component: Component,
  options: WikiAppOptions,
): void {
  const { idPrefix, plugins, props, styles, target } = options;

  for (const [index, root] of findRoots(options.root).entries()) {
    const rootProps = props?.(root);
    if (rootProps === null) {
      console.error(`${options.root} 缺少必要的数据，不挂载`, root);
      continue;
    }

    const app = createApp(component, rootProps);
    if (idPrefix) app.config.idPrefix = `${idPrefix}-${index}`;
    for (const plugin of plugins?.(root) ?? []) app.use(plugin);

    const mount = () => {
      app.mount(target?.(root) ?? root);
    };
    if (styles === false) mount();
    else whenStylesReady(mount, styles);
  }
}
