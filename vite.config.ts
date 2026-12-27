import { readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import legacy from "@vitejs/plugin-legacy";
import vue from "@vitejs/plugin-vue";
import { visualizer } from "rollup-plugin-visualizer";
import UnoCSS from "unocss/vite";
import { defineConfig, type Plugin } from "vite";

import { channelAssets } from "./scripts/dev/channel-assets.ts";
import { devWidgetLinks } from "./scripts/dev/vite-plugin.ts";
import { gateTemplate, LEGACY_WIDGETS } from "./scripts/legacy/index.ts";

const TARGET = ["since 2020"];
const BASE_DIR = path.dirname(fileURLToPath(import.meta.url));

const entries = readdirSync(path.join(BASE_DIR, "src/entries/widgets/")).filter(
  (entry) => entry.endsWith(".ts"),
);
const templates = readdirSync(path.join(BASE_DIR, "templates/"));
const nohashEntries = new Set(["sentry", "sw", "DisplayController", "Tooltip"]);

const TIPPY_MODULE_RE = /[/\\]node_modules[/\\]tippy\.js[/\\]/;
// 改写后必须出现的记号，tippy 升级时用来兜住上游改类名的情况。
const TIPPY_NAMESPACE_MARKERS = [
  "tippy6-box",
  "tippy6-content",
  "tippy6-backdrop",
  "tippy6-arrow",
  "tippy6-svg-arrow",
  "data-tippy6-root",
];

/**
 * 把 npm 包里的 `tippy-` 前缀改写成 `tippy6-`。
 *
 * 站内 SMW 自带一份 tippy，占了 `window.tippy` 和 `.tippy-box`，所以 PRTS 一直用的
 * 是把前缀整体改名成 tippy6 的自定义构建。MediaWiki:Gadget-darkModeFix.css、
 * 微件:CharShow 的内联样式、MediaWiki:Gadget-TippyRef.css 都按 `tippy6-` 写死了，
 * 换成 npm 包打包后要继续保持这套命名。
 */
function tippyNamespace(): Plugin {
  return {
    name: "prts:tippy-namespace",
    enforce: "pre",
    transform(code, id) {
      if (!TIPPY_MODULE_RE.test(id)) return null;

      const transformed = code.replaceAll("tippy-", "tippy6-");
      if (id.includes("tippy.esm.js")) {
        const missing = TIPPY_NAMESPACE_MARKERS.filter(
          (marker) => !transformed.includes(marker),
        );
        if (missing.length > 0)
          throw new Error(
            `tippy 改名后缺少 ${missing.join("、")}，请确认 tippy 升级后的类名`,
          );
      }

      return { code: transformed, map: null };
    },
  };
}

/**
 * 旧皮肤上的干员一览 / 公招计算 / 敌人一览 / 道具一览照旧用改版前的构建产物（清单与原因见 scripts/legacy）。
 * 把这几个模板里 Vite 注入的 <script> / <link> 换成按皮肤分流的内联引导脚本。
 * enforce: "post" 的 generateBundle 排在 vite:build-html 之后，这时模板里的标签
 * （含 plugin-legacy 的 polyfills）已经注入完、地址已经带上 base。
 */
function legacySkinGate(): Plugin {
  return {
    name: "prts:legacy-skin-gate",
    apply: "build",
    enforce: "post",
    generateBundle(_, bundle) {
      for (const [name, legacy] of Object.entries(LEGACY_WIDGETS)) {
        const fileName = `templates/${name}.html`;
        const asset = bundle[fileName];
        if (asset?.type !== "asset" || typeof asset.source !== "string")
          throw new Error(`[legacy-skin-gate] 构建产物里没有 ${fileName}`);
        asset.source = gateTemplate(asset.source, legacy);
      }
    },
  };
}

const input: Record<string, string> = {};
for (const entry of entries) {
  input[entry.replace(".ts", "")] = `src/entries/widgets/${entry}`;
}

const templatesInput: Record<string, string> = {
  sentry: "src/entries/widgets/sentry.ts",
  sw: "src/entries/widgets/sw.prts.ts",
  DisplayController: "src/entries/widgets/DisplayController.ts",
  Tooltip: "src/entries/widgets/Tooltip.ts",
};
for (const template of templates) {
  templatesInput[template.replace(".html", "")] = `templates/${template}`;
}

const pagesInput: Record<string, string> = {};
for (const page of readdirSync(path.join(BASE_DIR, "pages/"))) {
  if (page.endsWith(".html"))
    pagesInput[`${page.slice(0, -5)}Page`] = `pages/${page}`;
}

// https://vitejs.dev/config/
export default defineConfig(({ command }) => {
  const useHtmlMode = command === "build";

  return {
    base: useHtmlMode ? "https://static.prts.wiki/widgets/production" : "/",
    resolve: {
      alias: [
        { find: "@", replacement: path.resolve(BASE_DIR, "./src") },
        // 已发布的 Wiki /dev 加载片段仍可能引用旧路径；迁移目录不要求先改线上页面。
        {
          find: /^\/src\/entries\/([^/]+)\.ts(?=\?|$)/,
          replacement: `${path.resolve(BASE_DIR, "src/entries/widgets")}/$1.ts`,
        },
      ],
    },
    plugins: [
      channelAssets(),
      devWidgetLinks(
        templates
          .filter((name) => name.endsWith(".html"))
          .map((name) => name.slice(0, -5))
          .sort(),
      ),
      vue(),
      UnoCSS(),
      legacy({
        modernTargets: TARGET,
        modernPolyfills: true,
        renderLegacyChunks: false,
      }),
      tippyNamespace(),
      legacySkinGate(),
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
          rewrite: (path) => path.replace(/^\/debug-static/, ""),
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
          : { ...input, ...pagesInput },
        output: {
          sourcemapBaseUrl: "https://static.prts.wiki/widgets/production/",
          codeSplitting: {
            groups: [
              {
                // Vite 动态 import 的 preload helper 优先单独成块，避免被 pixi 的递归依赖收编进去
                name: "preload-helper",
                test: /vite\/preload-helper/,
                priority: 10,
              },
              {
                debugName: "manual-chunks",
                name(id) {
                  // 独立页普通 import 的设计 CSS 单独成块，不能被下面的 vendor
                  // 规则并入 Wiki 各入口都会加载的公共样式。
                  if (id.includes("@mooncellwiki/prts-design-css"))
                    return "prts-design-css";
                  // Tooltip 入口是 <head> 里以固定文件名引用的，不能依赖带 hash 的共享
                  // chunk，tippy 必须内联进去。
                  if (TIPPY_MODULE_RE.test(id) || id.includes("@popperjs"))
                    return;

                  if (id.includes("workbox") || id.includes("hammer")) return;

                  if (id.includes("sentry")) return "sentry";
                  if (id.includes("naive-ui")) return "naive-ui";
                  if (id.includes("@mooncellwiki/prts-design-vue"))
                    return "prts-design";
                  if (id.includes("node_modules/pinia/")) return "pinia";
                  // Colada 和装它的 src/utils/pinia.ts 单独一块：只用 pinia 的（干员 / 道具一览）不用带上它，
                  // 也别让 src/utils 的 common 引用它们（上面的 pinia 规则匹配不到 @pinia/colada）
                  if (
                    id.includes("node_modules/@pinia/colada/") ||
                    id.includes("src/utils/pinia.ts")
                  )
                    return "pinia-colada";
                  if (id.includes("howler")) return "howler";
                  if (id.includes("pixi")) return "pixi";
                  if (id.includes("node_modules/pinyin-pro/"))
                    return "pinyin-pro";
                  // 只有动态频道的背景会按需加载 three，别并进各页都加载的 vendor
                  if (id.includes("node_modules/three/")) return "three";
                  // 这些重依赖只在特定小部件或动态 import 时用到，别并进各页都加载的 vendor
                  if (
                    id.includes("@zumer/snapdom") ||
                    id.includes("vue-draggable-plus") ||
                    id.includes("node_modules/gifenc/")
                  )
                    return;

                  if (
                    id.includes("commonjsHelpers") ||
                    id.includes("node_modules") ||
                    id.includes("uno")
                  )
                    return "vendor";

                  if (
                    id.includes("src/components/") ||
                    id.includes("src/utils/") ||
                    id.includes("src/stores/")
                  )
                    return "common";
                },
              },
            ],
          },
          chunkFileNames: "[name].[hash].js",
          entryFileNames: (chunk) =>
            nohashEntries.has(chunk.name) ? "[name].js" : "[name].[hash].js",
          assetFileNames: "[name].[hash].[ext]",
        },
      },
      assetsDir: ".",
    },
  };
});
