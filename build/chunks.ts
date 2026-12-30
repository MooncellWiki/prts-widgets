import { TIPPY_MODULE_RE } from "./plugins/tippy-namespace.ts";

/**
 * 生产构建的手工分包策略，直接对齐 `src/shared/` 的目录边界：
 * - `src/shared/legacy-naive/` → `naive-ui`
 * - `src/shared/store/` → `pinia-colada`
 * - `src/shared/` 其余共享基础层 → `common`
 */
export const codeSplittingGroups = [
  {
    // Vite 动态 import 的 preload helper 优先单独成块，避免被 pixi 的递归依赖收编进去
    name: "preload-helper",
    test: /vite\/preload-helper/,
    priority: 10,
  },
  {
    // 类字段降级等编译 helper，不单独拿出来会被某个大依赖的递归依赖收编，用到的小部件就得连它一起下载
    name: "runtime-helpers",
    test: /@oxc-project[\\/+]runtime/,
    priority: 10,
  },
  {
    // 先于下面的规则，免得 Vue 被 common / naive-ui 的递归依赖收编、跟着业务代码一起换 hash
    name: "vue",
    test: /node_modules[\\/](?:vue|@vue|@vueuse)[\\/]/,
    priority: 9,
  },
  {
    debugName: "manual-chunks",
    name(id: string) {
      const normalized = id.replaceAll("\\", "/");

      // 独立页普通 import 的设计 CSS 单独成块，不能被下面的 vendor
      // 规则并入 Wiki 各入口都会加载的公共样式。
      if (normalized.includes("@mooncellwiki/prts-design-css"))
        return "prts-design-css";
      // Tooltip 入口是 <head> 里以固定文件名引用的，不能依赖带 hash 的共享
      // chunk，tippy 必须内联进去。
      if (TIPPY_MODULE_RE.test(id) || normalized.includes("@popperjs")) return;

      if (normalized.includes("workbox") || normalized.includes("hammer"))
        return;

      // 依赖 naive-ui 的旧兼容层按目录跟它放一起：分组会带上递归依赖，进了 common 就等于
      // 所有小部件都要下载 naive-ui 的主题和语言包
      if (
        normalized.includes("naive-ui") ||
        normalized.includes("src/shared/legacy-naive/")
      )
        return "naive-ui";
      if (normalized.includes("@mooncellwiki/prts-design-vue"))
        return "prts-design";
      if (normalized.includes("node_modules/pinia/")) return "pinia";
      // Colada 和装它的 src/shared/store/ 单独一块：只用 pinia 的（干员 / 道具一览）不用带上它，
      // 也别让 src/shared 的 common 引用它们（上面的 pinia 规则匹配不到 @pinia/colada）
      if (
        normalized.includes("node_modules/@pinia/colada/") ||
        normalized.includes("src/shared/store/")
      )
        return "pinia-colada";
      if (normalized.includes("howler")) return "howler";
      if (normalized.includes("pixi")) return "pixi";
      if (normalized.includes("node_modules/pinyin-pro/")) return "pinyin-pro";
      // 只有动态频道的背景会按需加载 three，别并进各页都加载的 vendor
      if (normalized.includes("node_modules/three/")) return "three";
      // 这些重依赖只在特定小部件或动态 import 时用到，别并进各页都加载的 vendor。
      // vendor 里要留着有 JS 的小依赖（mitt、@vicons）：只剩 UnoCSS 时它会变成纯 CSS 块，
      // Vite 会把它挪到小部件样式后面，原子类就反过来盖掉小部件自己的样式
      if (
        normalized.includes("@zumer/snapdom") ||
        normalized.includes("vue-draggable-plus") ||
        normalized.includes("node_modules/gifenc/") ||
        normalized.includes("node_modules/modern-tar/") ||
        normalized.includes("node_modules/@urlpack/")
      )
        return;

      if (
        normalized.includes("commonjsHelpers") ||
        normalized.includes("node_modules") ||
        normalized.includes("uno")
      )
        return "vendor";

      if (normalized.includes("src/shared/")) return "common";
    },
  },
];
