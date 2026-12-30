import type { Plugin } from "vite";

export const TIPPY_MODULE_RE = /[/\\]node_modules[/\\]tippy\.js[/\\]/;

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
export function tippyNamespace(): Plugin {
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
