import path from "node:path";
import { fileURLToPath } from "node:url";

import legacy from "@vitejs/plugin-legacy";
import vue from "@vitejs/plugin-vue";
import { visualizer } from "rollup-plugin-visualizer";
import UnoCSS from "unocss/vite";
import { defineConfig, type Plugin } from "vite";

import { discoverApps } from "./build/apps.ts";
import {
  BROWSER_TARGET,
  isolateFixedEntries,
  PRODUCTION_BASE,
} from "./build/fixed-entries.ts";
import {
  gateTemplate,
  LEGACY_WIDGETS,
} from "./build/legacy-skin-gate/index.ts";
import { channelAssets } from "./build/plugins/channel-assets.ts";
import { devWidgetLinks } from "./build/plugins/dev-widget-links.ts";
import {
  emitStandalonePages,
  serveStandalonePages,
} from "./build/plugins/standalone-pages.ts";
import {
  emitWidgetTemplates,
  resolveWidgetDevEntries,
} from "./build/plugins/widget-templates.ts";

const BASE_DIR = path.dirname(fileURLToPath(import.meta.url));
const { widgets, pages } = discoverApps(BASE_DIR);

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

// src/site/ 的全站脚本不在这里，由 scripts/build-site.ts 逐个单独构建
const devInput: Record<string, string> = {};
const templatesInput: Record<string, string> = {};
for (const widget of widgets) {
  devInput[widget.name] = widget.entry;
  templatesInput[widget.name] = widget.template;
}

const pagesInput: Record<string, string> = {};
for (const page of pages) {
  pagesInput[page.inputName] = page.html;
}

/** 匹配 node_modules 里的包（兼容 pnpm 的 .pnpm 目录与 Windows 分隔符） */
const pkg = (...names: string[]) =>
  `node_modules[\\\\/](?:${names.join("|").replaceAll(".", "\\.").replaceAll("/", "[\\\\/]")})[\\\\/]`;

/**
 * 分包表：自上而下优先级递减，底层先切。
 * 每组会递归带走自己的依赖，所以被依赖的一方必须排在依赖方前面。
 */
const CHUNKS: ReadonlyArray<readonly [name: string, ...patterns: string[]]> = [
  ["preload-helper", "vite[\\\\/]preload-helper"],
  ["runtime-helpers", "@oxc-project[\\\\/+]runtime"],
  ["vue", pkg("vue", "@vue", "@vueuse")],
  ["prts-design-css", pkg("@mooncellwiki/prts-design-css")],
  ["pinia", pkg("pinia")],
  // 必须先于 common 和 list，否则会被它们吞并
  ["prts-design", pkg("@mooncellwiki/prts-design-vue")],
  // 必须先于 naive-ui：legacy-naive 引用了夜间模式判断，反过来会让所有微件加载 naive-ui
  [
    "common",
    "[\\\\/]src[\\\\/](?:shared[\\\\/](?!(?:legacy-naive|store|components[\\\\/]list)[\\\\/])|hosts[\\\\/]wiki[\\\\/](?!legacy-naive[\\\\/]))",
  ],
  [
    "pinia-colada",
    pkg("@pinia/colada"),
    "[\\\\/]src[\\\\/]shared[\\\\/]store[\\\\/]",
  ],
  [
    "naive-ui",
    pkg("naive-ui"),
    "[\\\\/]src[\\\\/](?:shared|hosts[\\\\/]wiki)[\\\\/]legacy-naive[\\\\/]",
  ],
  // 不用列表的子应用不加载它
  [
    "list",
    "[\\\\/]src[\\\\/](?:features[\\\\/]list|shared[\\\\/]components[\\\\/]list)[\\\\/]",
  ],
  ["howler", pkg("howler")],
  ["pixi", pkg("pixi.js", "@pixi")],
  ["pinyin-pro", pkg("pinyin-pro")],
  ["three", pkg("three")],
  // 白名单。要留着有 JS 的小依赖，否则变成纯 CSS 块，样式顺序会反
  ["vendor", pkg("mitt", "@vicons"), "__uno"],
];

const codeSplitting = {
  groups: CHUNKS.map(([name, ...patterns], index) => ({
    name,
    test: new RegExp(patterns.join("|")),
    priority: CHUNKS.length - index,
  })),
};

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
          codeSplitting,
          // Wiki 和独立页共用的根组件会自动成块，默认都叫 App，换成子应用名才认得出来
          chunkFileNames: ({ name, moduleIds }) => {
            const app = moduleIds
              .map((id) => /\/src\/apps\/(\w+)\/App\.vue/.exec(id)?.[1])
              .find(Boolean);
            return `${name === "App" && app ? app : "[name]"}.[hash].js`;
          },
          entryFileNames: "[name].[hash].js",
          assetFileNames: "[name].[hash].[ext]",
        },
      },
      assetsDir: ".",
    },
  };
});
