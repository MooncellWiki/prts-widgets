import path from "node:path";

import type { WidgetDefinition } from "../widgets.ts";
import type { Plugin } from "vite";

const DEV_ENTRY_RE =
  /^\/(?:widgets|src\/entries(?:\/widgets)?)\/([A-Za-z][A-Za-z0-9]*)\.ts(?:\?.*)?$/;

/**
 * 统一解析 Wiki `/dev` 页面请求的微件入口：
 * - `/widgets/<Name>.ts`（当前规范的 dev 入口地址）
 * - `/src/entries/widgets/<Name>.ts` 与 `/src/entries/<Name>.ts`（兼容已发布的旧 `/dev` 页面）
 */
export function resolveWidgetDevEntries(
  widgets: readonly WidgetDefinition[],
  baseDir: string,
): Plugin {
  const byName = new Map(
    widgets.map((widget) => [widget.name, path.resolve(baseDir, widget.entry)]),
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

/**
 * 把内聚在 `src/widgets/<Dir>/*template.html` 的模板产物统一输出到 `dist/templates/<Name>.html`，
 * 保持与 legacySkinGate、scripts/prerender.ts、scripts/deploy/update.ts 的路径契约一致。
 */
export function emitWidgetTemplates(
  widgets: readonly WidgetDefinition[],
): Plugin {
  return {
    name: "prts:emit-widget-templates",
    apply: "build",
    enforce: "post",
    generateBundle(_, bundle) {
      for (const widget of widgets) {
        const asset = bundle[widget.template];
        if (!asset || asset.type !== "asset") {
          throw new Error(
            `[widget-templates] 构建产物里没有 ${widget.template}`,
          );
        }
        delete bundle[widget.template];
        this.emitFile({
          type: "asset",
          fileName: `templates/${widget.name}.html`,
          source: asset.source,
        });
      }
    },
  };
}
