/**
 * 子应用清单（`src/apps/<Name>/manifest.ts`）的类型。
 *
 * 清单是登记子应用的唯一地方：Wiki 模板、独立页 HTML、开发路由、外壳预渲染和 README 列表都由它生成。
 * 构建脚本用 Node 直接读清单，所以里面只能写静态数据、只能有仅类型的 import（@/ 别名 Node 不认识）：
 *
 *     import type { AppManifest } from "@/hosts/manifest";
 *     export default { … } satisfies AppManifest;
 */
export interface AppManifest {
  /** 中文名：README 列表、独立页标题 */
  title: string;
  /** README 列表里跟在链接后面的补充说明（Markdown） */
  note?: string;
  /** 放在 Wiki 页面里（`Widget:<Name>`），入口是 wiki.ts */
  wiki?: WikiManifest;
  /** 有独立页（`/pages/<Name>.html`），入口是 page.ts */
  page?: PageManifest;
}

export interface WikiManifest {
  /** 模板里的挂载点，默认 `<div id="root"></div>`；挂载点由别的模板输出时写 null */
  root?: { id: string } | { class: string } | null;
  /** 模板参数，转义后写到挂载点的 data-* 上（levelId → data-level-id） */
  params?: readonly WikiParam[];
  /** 挂载之前显示的内容（HTML） */
  fallback?: string;
  /**
   * 上面几项表达不了的模板，手写挂载点部分的 HTML。参数要自己转义（有测试检查）。
   * 资源标签默认接在后面，要放到别处时写上 `<head></head>`。
   */
  markup?: string;
  /** 微件页面自己显示的内容，默认是说明文档加维护分类 */
  noinclude?: string;
  /** 构建时把组件的初始状态渲染进挂载点（骨架屏）；组件要能在 Node 里渲染 */
  prerender?: boolean | { props: Record<string, unknown> };
}

export interface WikiParam {
  name: string;
  /** 没传参数时的值 */
  default?: string;
}

export interface PageManifest {
  /** 脚本加载完之前显示的文字 */
  loading: string;
  /** 没开 JavaScript 时显示的文字 */
  noscript: string;
}
