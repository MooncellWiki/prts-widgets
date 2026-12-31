import fs from "node:fs";
import path from "node:path";

import ts from "typescript";
import { parse } from "vue/compiler-sfc";

const ROOT_DIR = path.resolve(import.meta.dirname, "../..");
const SRC_DIR = path.join(ROOT_DIR, "src");

/** 上层可以引用哪些层（自己这一层总是可以，应用之间除外） */
const LAYERS: Record<string, readonly string[]> = {
  apps: ["features", "domains", "engines", "hosts", "shared"],
  site: ["hosts", "shared"],
  features: ["domains", "engines", "shared"],
  domains: ["engines", "shared"],
  hosts: ["shared"],
  engines: ["shared"],
  shared: [],
  prerender: ["shared"],
};

/** 应用内的职责，数字大的可以引用数字小的；data 和 engine 同级但互不引用 */
const ROLES: Record<string, number> = {
  manifest: -1,
  model: 0,
  data: 1,
  engine: 1,
  state: 2,
  ui: 3,
  app: 4,
  debug: 5,
  page: 6,
  entry: 7,
};
const ROLE_NAMES = ["state", "data", "engine", "model"];
const APP_DIRS = new Set([...ROLE_NAMES, "ui", "assets", "tests"]);
const APP_FILES = new Set([
  "manifest.ts",
  "App.vue",
  "Page.vue",
  "wiki.ts",
  "page.ts",
  ...ROLE_NAMES.map((role) => `${role}.ts`),
]);
/** 只在开发环境异步加载的调试工具 */
const DEBUG_APPS = new Set(["StoryPlayer"]);
/** 代码文件超过这么多，组件必须放进 ui/ */
const FLAT_LIMIT = 8;
const BANNED_NAMES = /^(?:utils?|common|helpers?)\.(?:ts|vue)$/;

interface SourceFile {
  /** 相对 src/ 的 POSIX 路径 */
  file: string;
  imports: { specifier: string; typeOnly: boolean }[];
  /** 用到的浏览器全局：fetch / document / window */
  globals: Set<string>;
}

const isCode = (file: string) =>
  /\.(?:ts|vue)$/.test(file) && !file.endsWith(".d.ts");
const isTest = (file: string) => file.split("/").includes("tests");

function listFiles(dir: string, prefix = ""): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    // 跳过 .DS_Store 等隐藏文件，避免 macOS Finder 元数据误报布局违规
    if (entry.name.startsWith(".")) return [];
    const file = path.posix.join(prefix, entry.name);
    return entry.isDirectory()
      ? listFiles(path.join(dir, entry.name), file)
      : [file];
  });
}

function readSource(file: string): SourceFile {
  let code = fs.readFileSync(path.join(SRC_DIR, file), "utf8");
  if (file.endsWith(".vue")) {
    const { descriptor } = parse(code, { sourceMap: false });
    code = [descriptor.script?.content, descriptor.scriptSetup?.content].join(
      "\n",
    );
  }

  const imports: SourceFile["imports"] = [];
  const globals = new Set<string>();
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      const { moduleSpecifier } = node;
      if (moduleSpecifier && ts.isStringLiteral(moduleSpecifier))
        imports.push({
          specifier: moduleSpecifier.text,
          typeOnly: isTypeOnly(node),
        });
      return;
    }
    if (ts.isCallExpression(node)) {
      const [arg] = node.arguments;
      if (
        node.expression.kind === ts.SyntaxKind.ImportKeyword &&
        arg &&
        ts.isStringLiteral(arg)
      )
        imports.push({ specifier: arg.text, typeOnly: false });
      if (ts.isIdentifier(node.expression) && node.expression.text === "fetch")
        globals.add("fetch");
    }
    if (
      ts.isPropertyAccessExpression(node) &&
      ts.isIdentifier(node.expression) &&
      (node.expression.text === "document" || node.expression.text === "window")
    )
      globals.add(node.expression.text);
    if (ts.isImportTypeNode(node)) {
      // 内联类型引用 `import("…").T`（含泛型参数里嵌套的）同样受分层与跨应用约束
      if (
        ts.isLiteralTypeNode(node.argument) &&
        ts.isStringLiteral(node.argument.literal)
      ) {
        imports.push({
          specifier: node.argument.literal.text,
          typeOnly: true,
        });
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile(file, code, ts.ScriptTarget.Latest, false));
  return { file, imports, globals };
}

function isTypeOnly(node: ts.ImportDeclaration | ts.ExportDeclaration) {
  if (ts.isExportDeclaration(node)) return node.isTypeOnly;
  const clause = node.importClause;
  if (!clause) return false;
  if (clause.phaseModifier === ts.SyntaxKind.TypeKeyword) return true;
  const { name, namedBindings } = clause;
  return (
    !name &&
    !!namedBindings &&
    ts.isNamedImports(namedBindings) &&
    namedBindings.elements.length > 0 &&
    namedBindings.elements.every((element) => element.isTypeOnly)
  );
}

/** 引用的仓库内文件（相对 src/）；第三方包返回 null */
function resolveImport(from: string, specifier: string): string | null {
  const bare = specifier.replace(/[?#].*$/, "");
  if (bare.startsWith("@/")) return bare.slice(2);
  if (bare.startsWith("."))
    return path.posix.join(path.posix.dirname(from), bare);
  return null;
}

/** `apps/CharList/state/store.ts` → state */
function roleOf(file: string): string {
  const [, , head, ...rest] = file.split("/");
  if (rest.length > 0) return head;
  const base = head.replace(/\.(?:ts|vue)$/, "");
  if (ROLE_NAMES.includes(base)) return base;
  if (base === "manifest") return "manifest";
  if (base === "App") return "app";
  if (base === "Page") return "page";
  if (base === "wiki" || base === "page") return "entry";
  return "ui";
}

/** 目录与文件名是否合规 */
export function layoutViolations(): string[] {
  const files = listFiles(SRC_DIR);
  const violations = files
    .filter((file) => BANNED_NAMES.test(path.posix.basename(file)))
    .map((file) => `${file}：文件名要写明内容，不用 utils / common / helpers`);

  const apps = new Map<string, string[]>();
  for (const file of files) {
    const [layer, app, ...rest] = file.split("/");
    if (layer === "apps") {
      const list = apps.get(app) ?? [];
      list.push(rest.join("/"));
      apps.set(app, list);
    }
  }

  for (const [app, appFiles] of apps) {
    const report = (message: string) =>
      violations.push(`apps/${app}：${message}`);
    const dirs = new Set(
      appFiles.filter((file) => file.includes("/")).map((f) => f.split("/")[0]),
    );
    for (const file of ["manifest.ts", "App.vue"])
      if (!appFiles.includes(file)) report(`缺少 ${file}`);
    for (const dir of dirs)
      if (!APP_DIRS.has(dir) && !(dir === "debug" && DEBUG_APPS.has(app)))
        report(`不认识的目录 ${dir}/`);
    for (const role of ROLE_NAMES)
      if (dirs.has(role) && appFiles.includes(`${role}.ts`))
        report(`${role}.ts 和 ${role}/ 只能有一个`);

    const extra = appFiles.filter(
      (file) => !file.includes("/") && !APP_FILES.has(file),
    );
    for (const file of extra)
      if (!/^[A-Z]\w*\.vue$|\.s?css$/.test(file))
        report(`根目录不能放 ${file}`);

    const size = appFiles.filter(
      (file) =>
        isCode(file) &&
        !isTest(file) &&
        !file.includes("runtime/") &&
        file !== "manifest.ts",
    ).length;
    if (size > FLAT_LIMIT && extra.length > 0)
      report(`有 ${size} 个代码文件，${extra.join("、")} 要放进 ui/`);
  }
  return violations.sort();
}

/** 依赖方向是否合规。仅类型引用也算：类型放错地方，早晚会带出运行时依赖 */
export function dependencyViolations(): string[] {
  const violations: string[] = [];
  const sources = listFiles(SRC_DIR)
    .filter((file) => isCode(file) && !isTest(file))
    .filter((file) => file.split("/")[0] in LAYERS)
    .map(readSource);

  for (const { file, imports, globals } of sources) {
    const [layer, unit] = file.split("/");
    const role = layer === "apps" ? roleOf(file) : null;
    const report = (message: string) => violations.push(`${file} ${message}`);

    for (const { specifier, typeOnly } of imports) {
      const target = resolveImport(file, specifier);
      if (target === null) {
        const vue = /^(?:vue|pinia|@vueuse\/core|@pinia\/colada)$/.test(
          specifier,
        );
        if (vue && !typeOnly && (role === "model" || role === "engine"))
          report(`是 ${role}，不能引用 ${specifier}`);
        if (vue && !typeOnly && layer === "engines")
          report(`是引擎，不能引用 ${specifier}`);
        continue;
      }

      const [targetLayer, targetUnit] = target.split("/");
      if (!(targetLayer in LAYERS)) continue;
      if (targetLayer !== layer) {
        if (!LAYERS[layer].includes(targetLayer))
          report(`-> ${target}：${layer} 不能引用 ${targetLayer}`);
      } else if (layer === "apps") {
        if (targetUnit !== unit) report(`-> ${target}：应用之间不能互相引用`);
        else if (role !== null) {
          const targetRole = roleOf(target);
          if (
            ROLES[targetRole] > ROLES[role] ||
            (ROLES[targetRole] === ROLES[role] && targetRole !== role)
          )
            report(`-> ${target}：${role} 不能引用 ${targetRole}`);
        }
      }
    }

    if (role === "manifest" && imports.some(({ typeOnly }) => !typeOnly))
      report("是清单，只能有仅类型的 import（构建脚本用 Node 直接读它）");
    if (role === "model")
      for (const name of globals) report(`是 model，不能用 ${name}`);
    if ((role === "ui" || role === "app") && globals.has("fetch"))
      report("是组件，不能直接 fetch");
  }
  return violations.sort();
}
