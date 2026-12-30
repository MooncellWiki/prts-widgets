// @vitest-environment node
import fs from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { discoverApps } from "../../build/apps";

const ROOT_DIR = path.resolve(import.meta.dirname, "../..");
const SMARTY_OUTPUT_RE = /<!--\{\$[^}]*\}-->/g;

/** 输出参数却没有 escape 的 Smarty 表达式；{if isset($x)} 这类判断不输出内容，不算 */
function unescapedParams(html: string): string[] {
  return (html.match(SMARTY_OUTPUT_RE) ?? []).filter(
    (expression) => !/\|\s*escape\b/.test(expression),
  );
}

describe("Widget 模板参数转义", () => {
  it("能认出没有转义的参数", () => {
    expect(
      unescapedParams(
        `<!--{if isset($a)}--><i data-a="<!--{$a}-->" data-b="<!--{$b|escape:'html'}-->"><!--{$c|default:''}--></i><!--{/if}-->`,
      ),
    ).toEqual(["<!--{$a}-->", "<!--{$c|default:''}-->"]);
  });

  // Widgets 扩展不会自动转义：漏一处，能编辑普通页面的人就能往站内注入 HTML
  it.each(
    discoverApps(ROOT_DIR).widgets.map(({ name, template }) => [
      name,
      template,
    ]),
  )("%s 的参数全部转义", (_name, template) => {
    const html = fs.readFileSync(path.join(ROOT_DIR, template), "utf8");
    expect(unescapedParams(html)).toEqual([]);
  });
});
