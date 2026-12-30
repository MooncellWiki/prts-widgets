import { existsSync, readdirSync } from "node:fs";
import path from "node:path";

const APPS_DIR = "src/apps";
const APP_NAME_RE = /^[A-Za-z][A-Za-z0-9]*$/;

/** 子应用的 Wiki 宿主（`Widget:<name>`） */
export interface WidgetDefinition {
  /** 子应用名，也是 Wiki 上的微件名 */
  name: string;
  /** 相对仓库根目录的 POSIX 路径，如 `src/apps/CharList/wiki.ts` */
  entry: string;
  /** 相对仓库根目录的 POSIX 路径，如 `src/apps/CharList/template.html` */
  template: string;
}

/** 子应用的独立页宿主（`/pages/<name>.html`） */
export interface PageDefinition {
  name: string;
  /** Rollup input 键名（`<name>Page`，避免与同名微件入口冲突） */
  inputName: string;
  /** 相对仓库根目录的 POSIX 路径，如 `src/apps/StoryPlayer/page.html` */
  html: string;
  /** 相对仓库根目录的 POSIX 路径，如 `src/apps/StoryPlayer/page.ts` */
  entry: string;
}

export interface AppHosts {
  widgets: WidgetDefinition[];
  pages: PageDefinition[];
}

/**
 * 扫描 `src/apps/`：一个目录就是一个子应用，目录名即微件名。
 * - 有 `template.html` 的带 Wiki 宿主，入口是 `wiki.ts`
 * - 有 `page.html` 的带独立页宿主，入口是 `page.ts`
 */
export function discoverApps(rootDir: string): AppHosts {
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

    const has = (file: string) => existsSync(path.join(rootDir, dir, file));
    const entryFor = (html: string, entry: string) => {
      if (!has(entry))
        throw new Error(
          `[apps] ${dir} 有 ${html}，但缺少入口文件：${dir}/${entry}`,
        );
      return path.posix.join(dir, entry);
    };

    const isWidget = has("template.html");
    const isPage = has("page.html");
    if (!isWidget && !isPage)
      throw new Error(
        `[apps] ${dir} 没有任何宿主（template.html / page.html）`,
      );

    if (isWidget)
      widgets.push({
        name,
        entry: entryFor("template.html", "wiki.ts"),
        template: path.posix.join(dir, "template.html"),
      });
    if (isPage)
      pages.push({
        name,
        inputName: `${name}Page`,
        html: path.posix.join(dir, "page.html"),
        entry: entryFor("page.html", "page.ts"),
      });
  }

  return { widgets, pages };
}
