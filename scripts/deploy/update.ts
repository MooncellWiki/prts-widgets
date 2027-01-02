import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";

import { discoverApps } from "../../build/apps.ts";
import { PRODUCTION_BASE } from "../../build/fixed-entries.ts";
import { SSR_OUTLET } from "../../build/html.ts";
import { LEGACY_WIDGETS } from "../../build/legacy-skin-gate/index.ts";
import { edit, type EditResult, login } from "../api.ts";

const EXECUTABLE_SCRIPT_TYPES = new Set([
  "",
  "module",
  "text/javascript",
  "application/javascript",
]);

function escapeRegExp(value: string): string {
  return value.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);
}

function readAttr(attrs: string, name: string): string | undefined {
  const match = new RegExp(
    `(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`,
    "i",
  ).exec(attrs);
  return match?.[1] ?? match?.[2] ?? match?.[3];
}

function parseSkinGateCurrentScripts(body: string): string[] | null {
  const marker = "(document.currentScript, ";
  const start = body.lastIndexOf(marker);
  if (start < 0) return null;
  const end = body.lastIndexOf(");");
  if (end <= start + marker.length) return null;
  try {
    const parsed: unknown = JSON.parse(body.slice(start + marker.length, end));
    if (typeof parsed !== "object" || parsed === null) return null;
    const current = (parsed as { current?: { scripts?: unknown } }).current;
    if (!Array.isArray(current?.scripts)) return null;
    return current.scripts.filter(
      (item): item is string => typeof item === "string",
    );
  } catch {
    return null;
  }
}

/**
 * 核对模板里存在指向生产环境本微件入口 JS 的可执行 <script>：
 * - 普通微件：必须是 <script src="...">（排除注释、data-src 与非 JS 数据脚本）；
 * - 旧皮肤分流微件（LEGACY_WIDGETS）：校验内联引导脚本的 current.scripts 含新版入口。
 */
function hasEntryScript(html: string, widgetName: string): boolean {
  const withoutComments = html.replace(/<!--[\s\S]*?-->/g, "");
  const entryRe = new RegExp(
    `^${escapeRegExp(PRODUCTION_BASE)}${escapeRegExp(widgetName)}\\.[^"'\\s<>\\\\]+\\.js(?:[?#].*)?$`,
  );
  const usesSkinGate = Object.hasOwn(LEGACY_WIDGETS, widgetName);
  for (const match of withoutComments.matchAll(
    /<script\b([^>]*)>([\s\S]*?)<\/script>/gi,
  )) {
    const [, attrs, body] = match;
    const scriptType = (readAttr(attrs, "type") ?? "").trim().toLowerCase();
    if (!EXECUTABLE_SCRIPT_TYPES.has(scriptType)) continue;
    const src = readAttr(attrs, "src");
    if (src) {
      if (entryRe.test(src)) return true;
      continue;
    }
    if (usesSkinGate) {
      const currentScripts = parseSkinGateCurrentScripts(body);
      if (currentScripts?.some((url) => entryRe.test(url))) return true;
    }
  }
  return false;
}

const ROOT_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../..",
);
const TEMPLATES_DIR = path.join(ROOT_DIR, "dist/templates/");

// 以前所有页面一次并发提交，每次都有一批随机页面请求失败，又被 Promise.allSettled
// 吞掉，CI 照样是绿的。现在逐个提交，失败的隔一会儿重试。
const RETRY_DELAYS_MS = [5000, 15_000];

export interface WikiCredentials {
  username: string;
  password: string;
}

/** 优先从环境变量读取凭据（CI 使用 env 传递 secret），本地也兼容命令行参数。缺失时抛错，避免静默成功。 */
export function resolveCredentials(
  argv: readonly string[] = process.argv,
  env: Readonly<Record<string, string | undefined>> = process.env,
): WikiCredentials {
  const username = env.PRTS_USERNAME || argv[2] || "";
  const password = env.PRTS_PASSWORD || argv[3] || "";
  if (!username || !password) {
    throw new Error(
      "缺少 Wiki 登录凭据：请设置 PRTS_USERNAME / PRTS_PASSWORD 环境变量或传入命令行参数",
    );
  }
  return { username, password };
}

/** 核对 dist/templates 里的产物与清单声明的微件完全一致，避免漏编或空目录静默通过。 */
export function collectTemplates(
  templatesDir: string,
  expectedWidgets: readonly string[],
): { title: string; content: string }[] {
  if (expectedWidgets.length === 0)
    throw new Error("清单里没有任何 Wiki 微件，中止更新");
  if (!fs.existsSync(templatesDir))
    throw new Error(`找不到模板目录：${templatesDir}`);

  const actual = new Set(
    fs.readdirSync(templatesDir).filter((file) => file.endsWith(".html")),
  );
  const expected = expectedWidgets.map((name) => `${name}.html`);
  const missing = expected.filter((file) => !actual.has(file));
  if (missing.length > 0)
    throw new Error(`dist/templates 缺少模板：${missing.join("、")}`);
  const extra = [...actual].filter((file) => !expected.includes(file));
  if (extra.length > 0)
    throw new Error(`dist/templates 存在未登记模板：${extra.join("、")}`);

  return [...expectedWidgets].sort().map((name) => {
    const content = fs
      .readFileSync(path.join(templatesDir, `${name}.html`), {
        encoding: "utf8",
      })
      .replace("<head>", "")
      .replace("</head>", "");
    if (!content.trim()) throw new Error(`模板 ${name}.html 内容为空`);
    if (content.includes(SSR_OUTLET))
      throw new Error(`模板 ${name}.html 仍含未替换的预渲染占位符`);
    if (!hasEntryScript(content, name))
      throw new Error(`模板 ${name}.html 缺少可执行入口 <script> 标签`);
    return { title: `Widget:${name}`, content };
  });
}

function describeError(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  // fetch 网络错误的 message 只有 "fetch failed"，具体原因在 cause 里
  const { cause } = error;
  return cause instanceof Error
    ? `${error.message}（${cause.message}）`
    : error.message;
}

async function editWithRetry(
  title: string,
  content: string,
): Promise<EditResult> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await edit(title, content);
    } catch (error) {
      const delay = RETRY_DELAYS_MS[attempt];
      if (delay === undefined) throw error;
      console.warn(
        `[update] ${title} 第 ${attempt + 1} 次提交失败，${delay / 1000}s 后重试：${describeError(error)}`,
      );
      await sleep(delay);
    }
  }
}

async function main(): Promise<void> {
  if (process.argv[2] === "-h" || process.argv[2] === "--help") {
    console.log(
      "PRTS_USERNAME=... PRTS_PASSWORD=... tsx scripts/deploy/update.ts",
    );
    return;
  }

  const { username, password } = resolveCredentials();
  const { widgets } = await discoverApps(ROOT_DIR);
  const templates = collectTemplates(
    TEMPLATES_DIR,
    widgets.map(({ name }) => name),
  );

  await login(username, password);

  const failed: string[] = [];
  for (const { title, content } of templates) {
    try {
      const result = await editWithRetry(title, content);
      console.log(
        `[update] ${title} ${result.nochange ? "无变化" : `已更新（rev ${result.newrevid}）`}`,
      );
    } catch (error) {
      failed.push(title);
      console.error(`[update] ${title} 更新失败：${describeError(error)}`);
    }
  }

  if (failed.length > 0) {
    console.error(
      `[update] ${failed.length} 个页面更新失败：${failed.join("、")}`,
    );
    process.exitCode = 1;
  }
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  await main();
}
