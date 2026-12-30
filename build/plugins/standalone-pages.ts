import path from "node:path";

import type { PageDefinition } from "../pages.ts";
import type { Plugin } from "vite";

const RELATIVE_ATTR_RE = /(\b(?:src|href)\s*=\s*["'])(\.\.?\/[^"']+)/g;

/**
 * 开发服务器下把 `/pages/<Name>.html` 映射到内聚在 `src/pages/<Name>/index.html` 的页面壳，
 * 并在 HTML 转换前展开其中的相对资源引用（如 `./main.ts`），
 * 保持 dev、preview 与线上部署的 `/pages/<Name>.html` 访问地址一致。
 */
export function serveStandalonePages(pages: readonly PageDefinition[]): Plugin {
  const htmlByRoute = new Map(
    pages.map((page) => [`/pages/${page.name}.html`, `/${page.html}`]),
  );
  const dirByHtmlPath = new Map(
    pages.map((page) => [`/${page.html}`, path.posix.dirname(page.html)]),
  );

  return {
    name: "prts:serve-standalone-pages",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use((req, _res, next) => {
        const url = req.url;
        if (url) {
          const queryIndex = url.indexOf("?");
          const pathname = queryIndex === -1 ? url : url.slice(0, queryIndex);
          const target = htmlByRoute.get(pathname);
          if (target) {
            req.url =
              queryIndex === -1 ? target : `${target}${url.slice(queryIndex)}`;
          }
        }
        next();
      });
    },
    transformIndexHtml: {
      order: "pre",
      handler(html, ctx) {
        const pageDir = dirByHtmlPath.get(ctx.path);
        if (!pageDir) return html;
        return html.replace(
          RELATIVE_ATTR_RE,
          (_, prefix: string, rel: string) =>
            `${prefix}${path.posix.join("/", pageDir, rel)}`,
        );
      },
    },
  };
}

/**
 * 把内聚在 `src/pages/<Name>/index.html` 的独立页产物统一输出到 `dist/pages/<Name>.html`，
 * 保持与 OSS 部署、scripts/deploy/files.ts（PRUNE_SUBDIRS）及 vite preview 的路径契约一致。
 */
export function emitStandalonePages(pages: readonly PageDefinition[]): Plugin {
  return {
    name: "prts:emit-standalone-pages",
    apply: "build",
    enforce: "post",
    generateBundle(_, bundle) {
      for (const page of pages) {
        const asset = bundle[page.html];
        if (!asset || asset.type !== "asset") {
          throw new Error(`[standalone-pages] 构建产物里没有 ${page.html}`);
        }
        delete bundle[page.html];
        this.emitFile({
          type: "asset",
          fileName: `pages/${page.name}.html`,
          source: asset.source,
        });
      }
    },
  };
}
