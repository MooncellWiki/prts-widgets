import { existsSync, readdirSync } from "node:fs";
import path from "node:path";

const WIDGET_NAME_RE = /^[A-Za-z][A-Za-z0-9]*$/;
const NAMED_TEMPLATE_RE = /^([A-Za-z][A-Za-z0-9]*)\.template\.html$/;

export interface WidgetDefinition {
  /** Wiki 上对应的微件名（`Widget:<name>`） */
  name: string;
  /** 所在目录名（`src/widgets/<dir>`） */
  dir: string;
  /** 相对仓库根目录的 POSIX 路径，如 `src/widgets/CharList/entry.ts` */
  entry: string;
  /** 相对仓库根目录的 POSIX 路径，如 `src/widgets/CharList/template.html` */
  template: string;
}

/**
 * 扫描 `src/widgets/` 下全部微件定义：
 * - 单微件目录：`template.html` + `entry.ts`，微件名默认取目录名
 * - 多微件目录：`<Name>.template.html` + `<Name>.entry.ts`，微件名取文件前缀
 */
export function discoverWidgets(rootDir: string): WidgetDefinition[] {
  const widgetsDir = path.join(rootDir, "src/widgets");
  const seen = new Map<string, string>();
  const widgets: WidgetDefinition[] = [];

  for (const dirent of readdirSync(widgetsDir, { withFileTypes: true })) {
    if (!dirent.isDirectory()) continue;
    const dir = dirent.name;
    const dirPath = path.join(widgetsDir, dir);
    const files = readdirSync(dirPath);

    for (const file of files) {
      let name: string;
      let entryFile: string;
      if (file === "template.html") {
        name = dir;
        entryFile = "entry.ts";
      } else {
        const match = NAMED_TEMPLATE_RE.exec(file);
        if (!match) continue;
        name = match[1];
        entryFile = `${name}.entry.ts`;
      }

      if (!WIDGET_NAME_RE.test(name)) {
        throw new Error(
          `[widgets] 非法微件名称：${name}（来自 src/widgets/${dir}/${file}）`,
        );
      }

      const entryFullPath = path.join(dirPath, entryFile);
      if (!existsSync(entryFullPath)) {
        throw new Error(
          `[widgets] 微件 ${name} 缺少入口文件：src/widgets/${dir}/${entryFile}`,
        );
      }

      const prev = seen.get(name);
      if (prev) {
        throw new Error(
          `[widgets] 微件名称重复：${name} 同时出现在 ${prev} 和 src/widgets/${dir}/${file}`,
        );
      }

      const template = path.posix.join("src/widgets", dir, file);
      const entry = path.posix.join("src/widgets", dir, entryFile);
      seen.set(name, template);
      widgets.push({ name, dir, entry, template });
    }
  }

  return widgets.sort((a, b) => a.name.localeCompare(b.name));
}
