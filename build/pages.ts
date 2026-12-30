import { existsSync, readdirSync } from "node:fs";
import path from "node:path";

const PAGE_NAME_RE = /^[A-Za-z][A-Za-z0-9]*$/;

export interface PageDefinition {
  /** 独立页名称（构建产出为 `dist/pages/<name>.html`，开发与预览路由为 `/pages/<name>.html`） */
  name: string;
  /** Rollup input 键名（`<name>Page`，避免与同名微件入口冲突） */
  inputName: string;
  /** 相对仓库根目录的 POSIX 路径，如 `src/pages/StoryPlayer/index.html` */
  html: string;
  /** 相对仓库根目录的 POSIX 路径，如 `src/pages/StoryPlayer/main.ts` */
  entry: string;
}

/**
 * 扫描 `src/pages/` 下全部独立页定义：
 * - 包含 `index.html` 的直接子目录对应一个独立页（`src/pages/<Name>/index.html` + `main.ts`）
 * - 不含 `index.html` 的共享目录（如 `src/pages/shared/`）自动忽略
 */
export function discoverPages(rootDir: string): PageDefinition[] {
  const pagesDir = path.join(rootDir, "src/pages");
  if (!existsSync(pagesDir)) return [];

  const pages: PageDefinition[] = [];
  for (const dirent of readdirSync(pagesDir, { withFileTypes: true })) {
    if (!dirent.isDirectory()) continue;
    const dir = dirent.name;
    const dirPath = path.join(pagesDir, dir);
    if (!existsSync(path.join(dirPath, "index.html"))) continue;

    if (!PAGE_NAME_RE.test(dir)) {
      throw new Error(
        `[pages] 非法独立页名称：${dir}（来自 src/pages/${dir}/index.html）`,
      );
    }

    if (!existsSync(path.join(dirPath, "main.ts"))) {
      throw new Error(
        `[pages] 独立页 ${dir} 缺少入口文件：src/pages/${dir}/main.ts`,
      );
    }

    pages.push({
      name: dir,
      inputName: `${dir}Page`,
      html: path.posix.join("src/pages", dir, "index.html"),
      entry: path.posix.join("src/pages", dir, "main.ts"),
    });
  }

  return pages.sort((a, b) => a.name.localeCompare(b.name));
}
