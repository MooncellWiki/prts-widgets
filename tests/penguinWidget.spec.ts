import { createApp, nextTick, type App } from "vue";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import PenguinWidget from "@/widgets/PenguinWidget.vue";

import type { IBrowserSettings } from "happy-dom";

const RESULT = "https://widget.penguin-stats.cn/result";

const { settings } = (
  window as unknown as { happyDOM: { settings: IBrowserSettings } }
).happyDOM;
const { enableIframePageLoading } = settings;
const { interceptor } = settings.fetch;

// iframe 只核对地址，用空页面顶替，不真的去请求企鹅物流（关掉加载的话 happy-dom 每次都打一条报错）
beforeEach(() => {
  settings.enableIframePageLoading = true;
  settings.fetch.interceptor = {
    beforeAsyncRequest: async ({ window }) => new window.Response(""),
  };
});

afterEach(() => {
  settings.enableIframePageLoading = enableIframePageLoading;
  settings.fetch.interceptor = interceptor;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

function group(host: Element, label: string) {
  return host.querySelector(`[role="radiogroup"][aria-label="${label}"]`);
}

function radios(host: Element, label: string) {
  return Array.from(
    group(host, label)?.querySelectorAll<HTMLButtonElement>('[role="radio"]') ??
      [],
  );
}

function checked(host: Element, label: string) {
  return radios(host, label)
    .filter((radio) => radio.getAttribute("aria-checked") === "true")
    .map((radio) => radio.textContent?.trim());
}

async function pick(host: Element, label: string, text: string) {
  radios(host, label)
    .find((radio) => radio.textContent?.trim() === text)!
    .click();
  await nextTick();
}

const src = (host: Element) => host.querySelector("iframe")?.src;

describe("企鹅数据小组件", () => {
  const apps: App[] = [];

  afterEach(() => {
    for (const app of apps.splice(0)) app.unmount();
  });

  function mount(props: Record<string, unknown>) {
    const host = document.createElement("div");
    document.body.append(host);
    const app = createApp(PenguinWidget, props);
    app.mount(host);
    apps.push(app);
    return host;
  }

  it("道具与主线关卡只有服务器一组，切换后换成对应服务器的数据", async () => {
    const host = mount({ type: "item", id: "30012", language: "zh" });

    expect(host.querySelectorAll('[role="radiogroup"]')).toHaveLength(1);
    expect(radios(host, "服务器").map((r) => r.textContent?.trim())).toEqual([
      "国服(CN)",
      "日服(JP)",
      "美服(US)",
      "韩服(KR)",
    ]);
    expect(checked(host, "服务器")).toEqual(["国服(CN)"]);
    expect(src(host)).toBe(`${RESULT}/CN/item/30012?lang=zh`);

    await pick(host, "服务器", "日服(JP)");
    expect(checked(host, "服务器")).toEqual(["日服(JP)"]);
    expect(src(host)).toBe(`${RESULT}/JP/item/30012?lang=zh`);
  });

  it("活动关卡多一组关卡类型，常驻与复刻各加后缀，换服务器时保留", async () => {
    const host = mount({
      type: "stage",
      id: "act18d0_01",
      isAct: true,
      language: "zh",
    });

    expect(checked(host, "关卡类型")).toEqual(["活动"]);
    expect(src(host)).toBe(`${RESULT}/CN/stage/act18d0_01?lang=zh`);

    await pick(host, "关卡类型", "常驻");
    expect(src(host)).toBe(`${RESULT}/CN/stage/act18d0_01_perm?lang=zh`);

    await pick(host, "服务器", "美服(US)");
    expect(checked(host, "关卡类型")).toEqual(["常驻"]);
    expect(src(host)).toBe(`${RESULT}/US/stage/act18d0_01_perm?lang=zh`);

    await pick(host, "关卡类型", "复刻");
    expect(src(host)).toBe(`${RESULT}/US/stage/act18d0_01_rep?lang=zh`);
  });

  it("方向键可以切换服务器，焦点跟着走", async () => {
    const host = mount({ type: "item", id: "30012", language: "zh" });
    const [cn, jp] = radios(host, "服务器");

    cn.focus();
    cn.dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }),
    );
    await nextTick();

    expect(document.activeElement).toBe(jp);
    expect(src(host)).toBe(`${RESULT}/JP/item/30012?lang=zh`);
  });

  /** happy-dom 不排版，ResizeObserver 也不回调（宽度停在挂载前的 +∞）；要看窄排布就得自己报一个宽度 */
  function stubWidth(width: number) {
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(private callback: ResizeObserverCallback) {}
        observe(target: Element) {
          const size = [{ inlineSize: width, blockSize: 100 }];
          const entry = {
            target,
            borderBoxSize: size,
            contentBoxSize: size,
            contentRect: { width, height: 100 },
          } as unknown as ResizeObserverEntry;
          queueMicrotask(() =>
            this.callback([entry], this as unknown as ResizeObserver),
          );
        }
        unobserve() {}
        disconnect() {}
      },
    );
  }

  it.each([
    [288, true],
    [639, true],
    [640, false],
    [966, false],
  ])("自己的宽度是 %ipx 时，手机排布：%s", async (width, narrow) => {
    stubWidth(width);
    const host = mount({ type: "item", id: "30012", language: "zh" });
    await new Promise((resolve) => setTimeout(resolve));

    expect(host.querySelector(".pw--narrow") !== null).toBe(narrow);
  });

  it("iframe 保留 DisplayController 用来隐藏它的类名", () => {
    const host = mount({ type: "item", id: "30012", language: "zh" });
    expect(host.querySelector("iframe")?.matches(".penguin-widget")).toBe(true);
  });
});

describe("企鹅数据小组件入口", () => {
  type StyleQueue = [modules: string[], ready: () => void][];

  /** 按 模板:关卡材料掉落 输出的占位跑一遍入口，返回等待皮肤样式的队列 */
  async function runEntry(userAgent: string, ok = true) {
    const queue: StyleQueue = [];
    vi.resetModules();
    vi.stubGlobal("RLQ", queue);
    vi.stubGlobal("navigator", { userAgent, language: "zh-CN" });
    const fetchConfig = vi.fn(async () => ({
      ok,
      json: async () => ({ userAgent: "SKLand" }),
    }));
    vi.stubGlobal("fetch", fetchConfig);
    document.body.innerHTML =
      '<div id="penguin-widget" data-type="stage" data-id="main_01-07" data-is-act="0"></div>';

    await import("@/entries/widgets/PenguinWidget");
    // 等取配置和后面的几个 then 跑完
    await new Promise((resolve) => setTimeout(resolve));
    expect(fetchConfig).toHaveBeenCalledTimes(1);
    return { queue, root: document.querySelector("#penguin-widget")! };
  }

  it("等皮肤的组件样式就位后再挂载", async () => {
    const { queue, root } = await runEntry("Mozilla/5.0");

    expect(queue).toHaveLength(1);
    const [modules, ready] = queue[0];
    expect(modules).toEqual(["skins.arknights.components"]);
    expect(root.childElementCount).toBe(0);

    ready();
    expect(src(root)).toBe(`${RESULT}/CN/stage/main_01-07?lang=zh`);
    expect(group(root, "关卡类型")).toBeNull();
  });

  it("森空岛里不加载样式，也不挂载", async () => {
    const { queue, root } = await runEntry("Mozilla/5.0 SKLand/1.0");

    expect(queue).toHaveLength(0);
    expect(root.childElementCount).toBe(0);
  });

  it("读不到显示配置时不挂载，只在控制台报错", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const { queue, root } = await runEntry("Mozilla/5.0", false);

    expect(error).toHaveBeenCalledExactlyOnceWith(
      new Error("[PenguinWidget] Received non-200 response"),
    );
    expect(queue).toHaveLength(0);
    expect(root.childElementCount).toBe(0);
  });
});
