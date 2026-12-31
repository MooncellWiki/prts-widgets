import path from "node:path";

import type { Apps, GeneratedHtml, WidgetDefinition } from "../apps.ts";
import type { Plugin } from "vite";

const DEV_ENTRY_RE =
  /^\/(?:widgets|src\/entries(?:\/widgets)?)\/([A-Za-z][A-Za-z0-9]*)\.ts(?:\?.*)?$/;
const MANIFEST_RE = /\/src\/apps\/[^/]+\/manifest\.ts$/;

const toPosix = (file: string) => file.replaceAll("\\", "/");

/**
 * 统一解析 Wiki `/dev` 页面请求的微件入口：
 * - `/widgets/<Name>.ts`（当前规范的 dev 入口地址）
 * - `/src/entries/widgets/<Name>.ts` 与 `/src/entries/<Name>.ts`（兼容已发布的旧 `/dev` 页面）
 */
export function resolveWidgetDevEntries(
  widgets: readonly Pick<WidgetDefinition, "name" | "entry">[],
  rootDir: string,
): Plugin {
  const byName = new Map(
    widgets.map((widget) => [widget.name, path.resolve(rootDir, widget.entry)]),
  );

  return {
    name: "prts:widget-dev-entries",
    enforce: "pre",
    resolveId(id) {
      const match = DEV_ENTRY_RE.exec(id);
      if (!match) return null;
      const target = byName.get(match[1]);
      if (!target) return null;
      const queryIndex = id.indexOf("?");
      return queryIndex === -1 ? target : `${target}${id.slice(queryIndex)}`;
    },
  };
}

/** 把清单生成的 HTML 当成真实文件提供给 Vite 构建，产物放到 dist/templates 和 dist/pages */
export function buildAppHtml(
  { widgets, pages }: Pick<Apps, "widgets" | "pages">,
  rootDir: string,
): Plugin[] {
  const files: GeneratedHtml[] = [...widgets, ...pages];
  const sources = new Map(
    files.map(({ html, source }) => [
      toPosix(path.resolve(rootDir, html)),
      source,
    ]),
  );

  return [
    {
      name: "prts:app-html",
      apply: "build",
      enforce: "pre",
      resolveId(id) {
        const file = toPosix(path.resolve(rootDir, id));
        return sources.has(file) ? file : null;
      },
      load(id) {
        return sources.get(toPosix(id)) ?? null;
      },
    },
    {
      name: "prts:app-html-output",
      apply: "build",
      enforce: "post",
      generateBundle(_, bundle) {
        for (const { html, output } of files) {
          const asset = bundle[html];
          if (asset?.type !== "asset")
            throw new Error(`[app-html] 构建产物里没有 ${html}`);
          delete bundle[html];
          this.emitFile({
            type: "asset",
            fileName: output,
            source: asset.source,
          });
        }
      },
    },
  ];
}

/** 开发服务器：独立页放在与线上一致的 `/pages/<Name>.html`；清单改了就重启，重新生成 HTML 和路由 */
export function serveAppHtml({ pages }: Pick<Apps, "pages">): Plugin {
  const byRoute = new Map(pages.map((page) => [`/${page.output}`, page]));

  return {
    name: "prts:serve-app-html",
    apply: "serve",
    configureServer(server) {
      server.watcher.on("all", (_event, file) => {
        if (!MANIFEST_RE.test(toPosix(file))) return;
        server.restart().catch((error: unknown) => {
          server.config.logger.error(String(error));
        });
      });
      server.middlewares.use((req, res, next) => {
        const url = req.url ?? "";
        const page = byRoute.get(url.split("?", 1)[0]);
        if (!page) {
          next();
          return;
        }
        server.transformIndexHtml(url, page.source, req.originalUrl).then(
          (html) => {
            res.setHeader("Content-Type", "text/html; charset=utf-8");
            res.end(html);
          },
          (error: unknown) => next(error),
        );
      });
    },
  };
}
