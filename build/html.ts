import type {
  AppManifest,
  PageManifest,
  WikiManifest,
} from "../src/hosts/manifest.ts";

/** 外壳预渲染的内容填到这里，见 scripts/prerender.ts */
export const SSR_OUTLET = "<!--PRTS_SSR-->";

const DEFAULT_NOINCLUDE = "{{Documentation}}[[分类:由机器人维护的小部件]]";
/** Vite 把构建出的资源标签插进 <head>，发布时再去掉这层标签 */
const ASSETS_MARK = "<head></head>";

const PARAM_NAME_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;
const UNSAFE_DEFAULT_RE = /['}\r\n]/;

const kebabCase = (name: string) =>
  name.replaceAll(/[A-Z]/g, (char) => `-${char.toLowerCase()}`);

function renderRoot({
  root = { id: "root" },
  params = [],
  fallback = "",
  prerender = false,
}: WikiManifest): string {
  if (root === null) return "";
  const selector = "id" in root ? `id="${root.id}"` : `class="${root.class}"`;
  const data = params.map((param) => {
    if (!PARAM_NAME_RE.test(param.name))
      throw new Error(`[html] 非法的模板参数名：${param.name}`);
    if (param.default !== undefined && UNSAFE_DEFAULT_RE.test(param.default))
      throw new Error(
        `[html] 模板参数 ${param.name} 的默认值包含非法字符（单引号、花括号或换行）`,
      );
    const fallbackValue =
      param.default === undefined ? "" : `|default:'${param.default}'`;
    // Widgets 扩展不会自动转义，漏掉就能从普通页面注入 HTML
    return ` data-${kebabCase(param.name)}="<!--{$${param.name}${fallbackValue}|escape:'html'}-->"`;
  });
  const content = prerender === false ? fallback : SSR_OUTLET;
  return `<div ${selector}${data.join("")}>${content}</div>`;
}

/** Wiki 模板（`Widget:<Name>` 页面的源码） */
export function renderWikiTemplate(wiki: WikiManifest, entry: string): string {
  let body = wiki.markup ?? renderRoot(wiki);
  if (!body.includes(ASSETS_MARK)) body += ASSETS_MARK;
  body = body.replace(
    ASSETS_MARK,
    () => `${ASSETS_MARK}<script type="module" src="${entry}"></script>`,
  );
  return `<includeonly>${body}</includeonly><noinclude>${wiki.noinclude ?? DEFAULT_NOINCLUDE}</noinclude>`;
}

/** 独立页 */
export function renderPage(
  { title }: AppManifest,
  { loading, noscript }: PageManifest,
  entry: string,
): string {
  return `<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${title} · PRTS</title>
  </head>
  <body class="ak-scope">
    <div id="root">
      <p class="page-status" role="status">${loading}</p>
    </div>
    <noscript>${noscript}</noscript>
    <script type="module" src="${entry}"></script>
  </body>
</html>
`;
}
