import type { RenderedShell } from "../src/prerender";

export function injectShell(
  source: string,
  { container, html, styles }: RenderedShell,
) {
  // 属性中的 Smarty 参数（如 data-item="<!--{$item}-->"）也含有 >。
  const pattern = new RegExp(
    `<div id="${container}"(?:[^>"']|"[^"]*"|'[^']*')*>(?=</div>)`,
  );
  if (!pattern.test(source)) return null;

  let result = source.replace(pattern, (open) => open + html);
  // 注入到 <head> 开头、bundle 样式 <link> 之前:与运行时 css-render 挂载到
  // document.head(位于正文里 uno 样式之前)的层叠顺序一致,同优先级时 uno 工具类胜出
  if (styles) result = result.replace("<head>", () => `<head>${styles}`);

  return result;
}
