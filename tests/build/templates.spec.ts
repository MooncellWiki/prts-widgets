// @vitest-environment node
import path from "node:path";

import { describe, expect, it } from "vitest";

import { discoverApps } from "../../build/apps";
import { renderPage, renderWikiTemplate } from "../../build/html";
import { unescapedSmartyParams } from "../../scripts/dev/widget";

const { widgets } = await discoverApps(
  path.resolve(import.meta.dirname, "../.."),
);

describe("Widget 模板参数转义", () => {
  it("能认出没有做 HTML 转义的参数（含引号内伪装、转义后反解与非 html 转义）", () => {
    expect(
      unescapedSmartyParams(
        `<!--{if isset($a)}--><i data-a="<!--{$a}-->" data-b="<!--{$b|escape:'html'}-->" data-c="<!--{ $c|escape:'quotes' }-->" data-d="<!--{$d|escape:html}-->" data-e="<!--{$e|default:'|escape|'}-->" data-f="<!--{$f|escape:'html'|unescape}-->"><!--{$g|default:''}--></i><!--{/if}-->`,
      ),
    ).toEqual([
      "<!--{$a}-->",
      "<!--{ $c|escape:'quotes' }-->",
      "<!--{$e|default:'|escape|'}-->",
      "<!--{$f|escape:'html'|unescape}-->",
      "<!--{$g|default:''}-->",
    ]);
  });

  // Widgets 扩展不会自动转义：漏一处，能编辑普通页面的人就能往站内注入 HTML
  it.each(widgets.map(({ name, source }) => [name, source]))(
    "%s 的参数全部转义",
    (_name, source) => {
      expect(unescapedSmartyParams(source)).toEqual([]);
    },
  );
});

const script = '<script type="module" src="/wiki.ts"></script>';
const doc = "{{Documentation}}[[分类:由机器人维护的小部件]]";

describe("renderWikiTemplate", () => {
  it("默认挂载点是 #root", () => {
    expect(renderWikiTemplate({}, "/wiki.ts")).toBe(
      `<includeonly><div id="root"></div><head></head>${script}</includeonly><noinclude>${doc}</noinclude>`,
    );
  });

  it("参数转义后写到 data-*，驼峰换成连字符", () => {
    expect(
      renderWikiTemplate(
        {
          root: { class: "map" },
          params: [{ name: "levelId", default: "" }, { name: "room" }],
          fallback: "加载中",
          noinclude: "说明",
        },
        "/wiki.ts",
      ),
    ).toBe(
      `<includeonly><div class="map" data-level-id="<!--{$levelId|default:''|escape:'html'}-->" data-room="<!--{$room|escape:'html'}-->">加载中</div><head></head>${script}</includeonly><noinclude>说明</noinclude>`,
    );
  });

  it("要预渲染的留出位置", () => {
    expect(renderWikiTemplate({ prerender: true }, "/wiki.ts")).toContain(
      '<div id="root"><!--PRTS_SSR--></div>',
    );
  });

  it("手写 markup 时可以指定资源标签的位置", () => {
    expect(
      renderWikiTemplate(
        { markup: "<i></i><b><head></head></b>", noinclude: "" },
        "/wiki.ts",
      ),
    ).toBe(
      `<includeonly><i></i><b><head></head>${script}</b></includeonly><noinclude></noinclude>`,
    );
    expect(renderWikiTemplate({ root: null }, "/wiki.ts")).toContain(
      `<includeonly><head></head>${script}</includeonly>`,
    );
  });

  it("拒绝非法参数名或含单引号的默认值", () => {
    expect(() =>
      renderWikiTemplate({ params: [{ name: "bad-name" }] }, "/wiki.ts"),
    ).toThrow("非法的模板参数名");
    expect(() =>
      renderWikiTemplate(
        { params: [{ name: "x", default: "a'b" }] },
        "/wiki.ts",
      ),
    ).toThrow("默认值包含非法字符");
  });
});

describe("renderPage", () => {
  it("填上标题和两段提示", () => {
    const html = renderPage(
      { title: "关卡地图" },
      { loading: "正在加载…", noscript: "请启用 JavaScript" },
      "/page.ts",
    );
    expect(html).toContain("<title>关卡地图 · PRTS</title>");
    expect(html).toContain(
      '<p class="page-status" role="status">正在加载…</p>',
    );
    expect(html).toContain("<noscript>请启用 JavaScript</noscript>");
    expect(html).toContain('<script type="module" src="/page.ts"></script>');
  });
});
