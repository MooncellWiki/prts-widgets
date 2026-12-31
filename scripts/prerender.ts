import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { SSR_OUTLET } from "../build/html.ts";

import type { PrerenderBundle } from "../src/prerender/types.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const bundlePath = path.join(__dirname, "../dist-ssr/index.js");
const templatesDir = path.join(__dirname, "../dist/templates");

if (!fs.existsSync(bundlePath)) {
  throw new Error(
    `SSR bundle not found at ${bundlePath}, run "vite build -c build/vite.prerender.ts" first`,
  );
}

const { renderShell, shells } = (await import(
  pathToFileURL(bundlePath).href
)) as PrerenderBundle;

for (const name of Object.keys(shells)) {
  const templatePath = path.join(templatesDir, `${name}.html`);
  const source = fs.readFileSync(templatePath, { encoding: "utf8" });
  if (!source.includes(SSR_OUTLET))
    throw new Error(`[prerender] ${name}.html 里没有 ${SSR_OUTLET}`);

  const { html, styles } = await renderShell(name);
  let result = source.replace(SSR_OUTLET, () => html);
  // 注入到 <head> 开头、bundle 样式 <link> 之前:与运行时 css-render 挂载到
  // document.head(位于正文里 uno 样式之前)的层叠顺序一致,同优先级时 uno 工具类胜出
  if (styles) result = result.replace("<head>", () => `<head>${styles}`);

  fs.writeFileSync(templatePath, result);
  console.log(
    `[prerender] ${name}: +${(html.length / 1024).toFixed(1)}KiB html, +${(
      styles.length / 1024
    ).toFixed(1)}KiB styles`,
  );
}
