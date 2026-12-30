import path from "node:path";
import { fileURLToPath } from "node:url";

import legacy from "@vitejs/plugin-legacy";
import vue from "@vitejs/plugin-vue";
import { visualizer } from "rollup-plugin-visualizer";
import UnoCSS from "unocss/vite";
import { defineConfig, type Plugin } from "vite";

import {
  BROWSER_TARGET,
  FIXED_ENTRIES,
  FIXED_ENTRY_SOURCES,
  isolateFixedEntries,
  PRODUCTION_BASE,
} from "./build/fixed-entries.ts";
import {
  gateTemplate,
  LEGACY_WIDGETS,
} from "./build/legacy-skin-gate/index.ts";
import { discoverPages } from "./build/pages.ts";
import { channelAssets } from "./build/plugins/channel-assets.ts";
import { devWidgetLinks } from "./build/plugins/dev-widget-links.ts";
import {
  emitStandalonePages,
  serveStandalonePages,
} from "./build/plugins/standalone-pages.ts";
import {
  TIPPY_MODULE_RE,
  tippyNamespace,
} from "./build/plugins/tippy-namespace.ts";
import {
  emitWidgetTemplates,
  resolveWidgetDevEntries,
} from "./build/plugins/widget-templates.ts";
import { discoverWidgets } from "./build/widgets.ts";

const BASE_DIR = path.dirname(fileURLToPath(import.meta.url));
const widgets = discoverWidgets(BASE_DIR);
const pages = discoverPages(BASE_DIR);

/**
 * 旧皮肤上的干员一览 / 公招计算 / 敌人一览 / 道具一览照旧用改版前的构建产物（清单与原因见 build/legacy-skin-gate）。
 * 把这几个模板里 Vite 注入的 <script> / <link> 换成按皮肤分流的内联引导脚本。
 * enforce: "post" 的 generateBundle 排在 vite:build-html 与 emitWidgetTemplates 之后，
 * 这时模板已经归一化到 templates/<Name>.html、标签（含 plugin-legacy 的 polyfills）已注入完。
 */
function legacySkinGate(): Plugin {
  return {
    name: "prts:legacy-skin-gate",
    apply: "build",
    enforce: "post",
    generateBundle(_, bundle) {
      for (const [name, legacyWidget] of Object.entries(LEGACY_WIDGETS)) {
        const fileName = `templates/${name}.html`;
        const asset = bundle[fileName];
        if (asset?.type !== "asset" || typeof asset.source !== "string")
          throw new Error(`[legacy-skin-gate] 构建产物里没有 ${fileName}`);
        asset.source = gateTemplate(asset.source, legacyWidget);
      }
    },
  };
}

// sentry 也是固定文件名的入口，由 build/vite.sentry.ts 单独构建
const siteInput: Record<string, string> = {
  sw: FIXED_ENTRY_SOURCES.sw,
  DisplayController: FIXED_ENTRY_SOURCES.DisplayController,
  Tooltip: FIXED_ENTRY_SOURCES.Tooltip,
};

const devInput: Record<string, string> = {
  ...siteInput,
  sentry: FIXED_ENTRY_SOURCES.sentry,
};
const templatesInput: Record<string, string> = { ...siteInput };
for (const widget of widgets) {
  devInput[widget.name] = widget.entry;
  templatesInput[widget.name] = widget.template;
}

const pagesInput: Record<string, string> = {};
for (const page of pages) {
  pagesInput[page.inputName] = page.html;
}

// https://vitejs.dev/config/
export default defineConfig(({ command }) => {
  const useHtmlMode = command === "build";

  return {
    base: useHtmlMode ? PRODUCTION_BASE : "/",
    resolve: {
      alias: [{ find: "@", replacement: path.resolve(BASE_DIR, "./src") }],
    },
    plugins: [
      resolveWidgetDevEntries(widgets, BASE_DIR),
      serveStandalonePages(pages),
      channelAssets(),
      devWidgetLinks(widgets.map((widget) => widget.name)),
      vue(),
      UnoCSS(),
      legacy({
        modernTargets: BROWSER_TARGET,
        modernPolyfills: true,
        renderLegacyChunks: false,
      }),
      tippyNamespace(),
      emitWidgetTemplates(widgets),
      emitStandalonePages(pages),
      legacySkinGate(),
      isolateFixedEntries(),
      visualizer({ sourcemap: true }),
    ],
    server: {
      cors: {
        origin:
          /^https?:\/\/(?:(?:[^:]+\.)?localhost|127\.0\.0\.1|(m\.)?prts\.wiki|\[::1\])(?::\d+)?$/,
      },
      port: 8080,
      hmr: {
        host: "localhost",
        protocol: "ws",
      },
      proxy: {
        // static.prts.wiki 的 OSS 桶有 Referer 防盗链：localhost 的跨源
        // FontFace/JSON 请求会被 403（如 StoryPlayer 对话字体），且 403 响应
        // 不带 CORS 头。dev 下走同源代理并把 Referer 改写成白名单来源。
        "/debug-static": {
          target: "https://static.prts.wiki",
          changeOrigin: true,
          rewrite: (p) => p.replace(/^\/debug-static/, ""),
          headers: { referer: "https://prts.wiki/" },
        },
      },
    },
    build: {
      minify: "oxc",
      sourcemap: true,
      manifest: true,
      cssCodeSplit: true,
      rollupOptions: {
        input: useHtmlMode
          ? { ...templatesInput, ...pagesInput }
          : { ...devInput, ...pagesInput },
        output: {
          sourcemapBaseUrl: PRODUCTION_BASE,
          // 生产构建的手工分包策略，直接对齐 `src/shared/` 的目录边界：
          // - `src/shared/legacy-naive/` → `naive-ui`
          // - `src/shared/store/` → `pinia-colada`
          // - `src/shared/` 其余共享基础层 → `common`
          codeSplitting: {
            groups: [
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
                name(id) {
                  const normalized = id.replaceAll("\\", "/");

                  // 独立页普通 import 的设计 CSS 单独成块，不能被下面的 vendor
                  // 规则并入 Wiki 各入口都会加载的公共样式。
                  if (normalized.includes("@mooncellwiki/prts-design-css"))
                    return "prts-design-css";
                  // Tooltip 入口是 <head> 里以固定文件名引用的，不能依赖带 hash 的共享
                  // chunk，tippy 必须内联进去。
                  if (
                    TIPPY_MODULE_RE.test(id) ||
                    normalized.includes("@popperjs")
                  )
                    return;

                  if (
                    normalized.includes("workbox") ||
                    normalized.includes("hammer")
                  )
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
                  if (normalized.includes("node_modules/pinia/"))
                    return "pinia";
                  // Colada 和装它的 src/shared/store/ 单独一块：只用 pinia 的（干员 / 道具一览）不用带上它，
                  // 也别让 src/shared 的 common 引用它们（上面的 pinia 规则匹配不到 @pinia/colada）
                  if (
                    normalized.includes("node_modules/@pinia/colada/") ||
                    normalized.includes("src/shared/store/")
                  )
                    return "pinia-colada";
                  if (normalized.includes("howler")) return "howler";
                  if (normalized.includes("pixi")) return "pixi";
                  if (normalized.includes("node_modules/pinyin-pro/"))
                    return "pinyin-pro";
                  // 只有动态频道的背景会按需加载 three，别并进各页都加载的 vendor
                  if (normalized.includes("node_modules/three/"))
                    return "three";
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
            ],
          },
          chunkFileNames: "[name].[hash].js",
          entryFileNames: (chunk) =>
            FIXED_ENTRIES.has(chunk.name) ? "[name].js" : "[name].[hash].js",
          assetFileNames: "[name].[hash].[ext]",
        },
      },
      assetsDir: ".",
    },
  };
});
