import { defineComponent, h, inject, useId } from "vue";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useHost } from "@/hosts/host";
import { mountPageApp } from "@/hosts/page/mountPageApp";
import { mountWikiApp } from "@/hosts/wiki/mountWikiApp";
import {
  SKIN_STYLES,
  STYLE_READY_TIMEOUT_MS,
  whenStylesReady,
} from "@/hosts/wiki/styles";

type Using = (
  modules: string[],
  ready: () => void,
  error: (reason: unknown) => void,
) => void;

type Entry = (() => void) | [modules: string[], callback: () => void];

const wiki = window as unknown as {
  RLQ?: Entry[];
  mw?: { loader: { using?: Using } };
};

/**
 * 模拟 MediaWiki 处理 RLQ 的两个阶段：startup 结束时只执行函数（这时还没有 using），
 * 数组留到 mediawiki.base 就绪后再处理。
 */
function startupReady() {
  wiki.mw = { loader: {} };
  const entries = wiki.RLQ ?? [];
  wiki.RLQ = entries.filter((entry) => typeof entry !== "function");
  for (const entry of entries) if (typeof entry === "function") entry();
}
function baseReady(using: Using) {
  const run: Using = (modules, ready, error) => {
    if (modules.join() === "mediawiki.base") ready();
    else using(modules, ready, error);
  };
  wiki.mw = { loader: { using: run } };
  for (const entry of wiki.RLQ ?? [])
    if (typeof entry !== "function") run(entry[0], entry[1], () => {});
  wiki.RLQ = [];
}

const Probe = defineComponent({
  props: { label: String },
  setup(props) {
    const id = useId();
    const injected = inject<string>("injected", "");
    return () => h("p", { "data-id": id }, `${props.label ?? "-"}${injected}`);
  },
});

const texts = () =>
  Array.from(document.querySelectorAll("p"), (p) => p.textContent);

beforeEach(() => {
  document.body.innerHTML = "";
});

afterEach(() => {
  delete wiki.RLQ;
  delete wiki.mw;
  document.documentElement.removeAttribute("data-theme");
  document.documentElement.className = "";
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("mountWikiApp", () => {
  it("等皮肤样式就位才挂载，插件在创建时就装上", () => {
    document.body.innerHTML = '<div id="root"></div>';
    const install = vi.fn();
    mountWikiApp(Probe, { root: "#root", plugins: () => [{ install }] });
    expect(install.mock.calls).toHaveLength(1);
    expect(texts()).toEqual([]);

    // 只有 startup 就绪时 using 还不存在，不能当成「没有加载器」直接挂载
    startupReady();
    expect(texts()).toEqual([]);

    const using = vi.fn<Using>((_modules, ready) => ready());
    baseReady(using);
    expect(using.mock.calls[0][0]).toEqual([...SKIN_STYLES]);
    expect(texts()).toEqual(["-"]);
  });

  it("样式加载失败也挂载，且只挂一次", () => {
    document.body.innerHTML = '<div id="root"></div>';
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    mountWikiApp(Probe, { root: "#root" });
    startupReady();
    baseReady((_modules, ready, error) => {
      error(new Error("offline"));
      ready();
    });
    expect(texts()).toEqual(["-"]);
    expect(log.mock.calls).toHaveLength(1);
  });

  it("styles 为 false 时不经过 RLQ", () => {
    document.body.innerHTML = '<div id="root"></div>';
    mountWikiApp(Probe, { root: "#root", styles: false });
    expect(texts()).toEqual(["-"]);
    expect(wiki.RLQ).toBeUndefined();
  });

  it("类名选择器有几个挂几份，各自读 props，id 前缀不同", () => {
    document.body.innerHTML =
      '<i class="w" data-a="1"></i><i class="w" data-a="2"></i>';
    mountWikiApp(Probe, {
      root: ".w",
      props: ({ dataset }) => ({ label: dataset.a }),
      styles: false,
      idPrefix: "x",
    });
    expect(texts()).toEqual(["1", "2"]);
    const ids = Array.from(
      document.querySelectorAll<HTMLElement>("p"),
      (p) => p.dataset.id,
    );
    expect(ids).toEqual(["x-0-0", "x-1-0"]);
  });

  it("#id 只挂第一个，找不到时报错", () => {
    document.body.innerHTML = '<div id="root"></div><div id="root"></div>';
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    mountWikiApp(Probe, { root: "#root", styles: false });
    expect(texts()).toEqual(["-"]);
    mountWikiApp(Probe, { root: "#missing", styles: false });
    expect(log.mock.calls).toEqual([["#missing not found"]]);
  });

  it("RLQ 或样式加载超时后仍会挂载，迟到的成功或失败回调不再重复挂载或误报", () => {
    vi.useFakeTimers();
    document.body.innerHTML = '<div id="root"></div>';
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    let lateReady: (() => void) | undefined;
    let lateError: ((err: unknown) => void) | undefined;

    mountWikiApp(Probe, { root: "#root" });
    startupReady();
    baseReady((_modules, ready, error) => {
      lateReady = ready;
      lateError = error;
    });
    expect(texts()).toEqual([]);

    vi.advanceTimersByTime(STYLE_READY_TIMEOUT_MS);
    expect(texts()).toEqual(["-"]);
    expect(log).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledWith("等待皮肤样式超时，直接挂载");

    lateReady?.();
    lateError?.(new Error("late network error"));
    expect(texts()).toEqual(["-"]);
    expect(log).toHaveBeenCalledTimes(1);
  });

  it("挂载回调自身同步抛错时不误报样式加载失败", () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const boom = new Error("setup failed");
    const mount = vi.fn(() => {
      throw boom;
    });
    whenStylesReady(mount);
    startupReady();
    baseReady((_modules, ready, error) => {
      try {
        ready();
      } catch (err) {
        error(err);
      }
    });
    expect(mount).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledWith("微件挂载失败", boom);
  });

  it("mountPageApp 支持在 usePageTheme 前同步设定初始主题", () => {
    document.body.innerHTML = '<div id="root"></div>';
    const app = mountPageApp(Probe, { theme: "dark" });
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(
      document.documentElement.classList.contains(
        "skin-theme-clientpref-night",
      ),
    ).toBe(true);
    app.unmount();
  });

  it("props 返回 null 时跳过这一份，不影响其他几份", () => {
    document.body.innerHTML = '<i class="w"></i><i class="w" data-a="2"></i>';
    vi.spyOn(console, "error").mockImplementation(() => {});
    mountWikiApp(Probe, {
      root: ".w",
      props: ({ dataset: { a } }) => (a ? { label: a } : null),
      styles: false,
    });
    expect(document.body.innerHTML).toContain('<i class="w"></i>');
    expect(texts()).toEqual(["2"]);
  });
});

describe("useHost", () => {
  const Link = defineComponent({
    setup: () => {
      const { wikiUrl } = useHost();
      return () => h("p", wikiUrl("源石虫 α/1"));
    },
  });

  it("Wiki 上是站内路径，独立页上是完整地址", () => {
    const path = `/w/${encodeURIComponent("源石虫_α/1")}`;
    document.body.innerHTML = '<div id="root"></div>';
    mountWikiApp(Link, { root: "#root", styles: false });
    expect(texts()).toEqual([path]);

    document.body.innerHTML = '<div id="root"></div>';
    const app = mountPageApp(Link);
    expect(texts()).toEqual([`https://prts.wiki${path}`]);
    app.unmount();
  });
});
