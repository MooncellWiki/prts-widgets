import { existsSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

import { renderPage, renderWikiTemplate } from "./html.ts";

import type { AppManifest, WikiManifest } from "../src/hosts/manifest.ts";

const APPS_DIR = "src/apps";
const APP_NAME_RE = /^[A-Za-z][A-Za-z0-9]*$/;

/** 由清单生成的 HTML。磁盘上没有这个文件，由 build/plugins/app-html.ts 提供给 Vite */
export interface GeneratedHtml {
  /** 在 Vite 里的路径（相对仓库根目录，POSIX） */
  html: string;
  source: string;
  /** 相对 dist/ 的产物路径 */
  output: string;
}

/** 子应用的 Wiki 宿主（`Widget:<name>`） */
export interface WidgetDefinition extends GeneratedHtml {
  /** 子应用名，也是 Wiki 上的微件名 */
  name: string;
  /** 相对仓库根目录的 POSIX 路径，如 `src/apps/CharList/wiki.ts` */
  entry: string;
  /** 根组件，预渲染用 */
  component: string;
  prerender: NonNullable<WikiManifest["prerender"]>;
}

/** 子应用的独立页宿主（`/pages/<name>.html`） */
export interface PageDefinition extends GeneratedHtml {
  name: string;
  /** Rollup input 键名（`<name>Page`，避免与同名微件入口冲突） */
  inputName: string;
  entry: string;
}

export interface Apps {
  manifests: ReadonlyMap<string, AppManifest>;
  widgets: WidgetDefinition[];
  pages: PageDefinition[];
}

async function loadManifest(file: string): Promise<AppManifest> {
  // 带上修改时间：开发服务器因清单变化重启时，Node 的模块缓存里还是旧的那份
  const url = `${pathToFileURL(file).href}?t=${Math.trunc(statSync(file).mtimeMs)}`;
  return ((await import(/* @vite-ignore */ url)) as { default: AppManifest })
    .default;
}

/** 扫描 `src/apps/`：一个目录就是一个子应用，目录名即微件名，有哪些宿主写在 manifest.ts 里 */
export async function discoverApps(rootDir: string): Promise<Apps> {
  const manifests = new Map<string, AppManifest>();
  const widgets: WidgetDefinition[] = [];
  const pages: PageDefinition[] = [];

  const names = readdirSync(path.join(rootDir, APPS_DIR), {
    withFileTypes: true,
  })
    .filter((dirent) => dirent.isDirectory())
    .map((dirent) => dirent.name)
    .sort((a, b) => a.localeCompare(b));

  for (const name of names) {
    const dir = path.posix.join(APPS_DIR, name);
    if (!APP_NAME_RE.test(name))
      throw new Error(`[apps] 非法子应用名称：${name}（来自 ${dir}）`);

    /** 必须存在的文件，返回相对仓库根目录的路径 */
    const need = (file: string) => {
      if (!existsSync(path.join(rootDir, dir, file)))
        throw new Error(`[apps] 子应用 ${name} 缺少文件：${dir}/${file}`);
      return path.posix.join(dir, file);
    };

    const manifest = await loadManifest(
      path.join(rootDir, need("manifest.ts")),
    );
    const { wiki, page } = manifest;
    if (!wiki && !page)
      throw new Error(`[apps] ${dir}/manifest.ts 没有声明任何宿主`);
    manifests.set(name, manifest);

    if (wiki) {
      const entry = need("wiki.ts");
      widgets.push({
        name,
        entry,
        component: need("App.vue"),
        prerender: wiki.prerender ?? false,
        html: `${dir}/wiki.html`,
        source: renderWikiTemplate(wiki, `/${entry}`),
        output: `templates/${name}.html`,
      });
    }
    if (page) {
      const entry = need("page.ts");
      pages.push({
        name,
        inputName: `${name}Page`,
        entry,
        html: `${dir}/page.html`,
        source: renderPage(manifest, page, `/${entry}`),
        output: `pages/${name}.html`,
      });
    }
  }

  const widgetNames = new Set(widgets.map(({ name }) => name));
  for (const page of pages) {
    if (widgetNames.has(page.inputName))
      throw new Error(
        `[apps] 独立页入口名 ${page.inputName}（来自 ${page.name}）与微件名冲突`,
      );
  }

  return { manifests, widgets, pages };
}
