import { createApp, nextTick, reactive, ref } from "vue";

import { afterEach, describe, expect, it, vi } from "vitest";

import XbMapViewer from "@/apps/XbMapViewer/App.vue";
import MapView from "@/apps/XbMapViewer/Map.vue";
import * as mapConsts from "@/apps/XbMapViewer/data";
import { getMapColumnCount, type LevelData } from "@/apps/XbMapViewer/model";

function makeMap(cols: number, rows = 1) {
  return {
    options: {},
    predefines: {},
    mapData: {
      map: Array.from({ length: rows }, () => Array(cols).fill(0)),
      tiles: [{ tileKey: "tile_grass", heightType: 0 }],
    },
  } as unknown as LevelData;
}

// 宽度达到 25 格才有「放大查看」入口。
const wideMap = makeMap(25);

interface ObservedEntry {
  target: Element;
  callback: ResizeObserverCallback;
  disconnected: boolean;
}

function stubResizeObserver() {
  const entries: ObservedEntry[] = [];

  class MockResizeObserver implements ResizeObserver {
    private readonly callback: ResizeObserverCallback;
    private readonly owned: ObservedEntry[] = [];

    constructor(callback: ResizeObserverCallback) {
      this.callback = callback;
    }

    observe(target: Element) {
      const entry: ObservedEntry = {
        target,
        callback: this.callback,
        disconnected: false,
      };
      this.owned.push(entry);
      entries.push(entry);
    }

    unobserve(target: Element) {
      for (const entry of this.owned) {
        if (entry.target === target) entry.disconnected = true;
      }
    }

    disconnect() {
      for (const entry of this.owned) entry.disconnected = true;
    }
  }

  vi.stubGlobal("ResizeObserver", MockResizeObserver);

  const emitResize = (target: Element, width: number, height = 200) => {
    const active = entries.filter(
      (entry) => entry.target === target && !entry.disconnected,
    );
    expect(active.length).toBeGreaterThan(0);
    for (const entry of active) {
      entry.callback(
        [
          {
            target,
            borderBoxSize: [{ inlineSize: width, blockSize: height }],
            contentBoxSize: [{ inlineSize: width, blockSize: height }],
            contentRect: {
              width,
              height,
              x: 0,
              y: 0,
              top: 0,
              left: 0,
              bottom: height,
              right: width,
              toJSON: () => ({}),
            },
            devicePixelContentBoxSize: [],
          } as unknown as ResizeObserverEntry,
        ],
        {} as ResizeObserver,
      );
    }
  };

  return { entries, emitResize };
}

function getFontsizeVar(el: HTMLElement): string {
  return el.style.getPropertyValue("--xb-fontsize").trim();
}

function mockSystemTheme(dark: boolean) {
  const media = new EventTarget() as MediaQueryList;
  Object.defineProperty(media, "matches", { value: dark, writable: true });
  const addEventListener = vi.spyOn(media, "addEventListener");
  const removeEventListener = vi.spyOn(media, "removeEventListener");
  vi.spyOn(window, "matchMedia").mockReturnValue(media);
  const setDark = (matches: boolean) => {
    Object.defineProperty(media, "matches", { value: matches });
    media.dispatchEvent(Object.assign(new Event("change"), { matches }));
  };
  return { addEventListener, removeEventListener, setDark };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.documentElement.classList.remove(
    "skin-theme-clientpref-night",
    "skin-theme-clientpref-os",
  );
});

it("普通地图和放大地图共用主题，不给每个格子注册配色监听器", async () => {
  const observe = vi.spyOn(MutationObserver.prototype, "observe");
  const { addEventListener, removeEventListener } = mockSystemTheme(false);
  const tippy = vi.fn();
  vi.stubGlobal("tippy6", tippy);
  vi.spyOn(mapConsts, "getConstData").mockResolvedValue({
    blockmap: { grass: { desc: "草地" } },
  });

  const root = document.createElement("div");
  const app = createApp(XbMapViewer, { map: wideMap });
  try {
    app.mount(root);
    await vi.waitFor(() => expect(tippy).toHaveBeenCalledTimes(25));
    expect(tippy.mock.calls[0][1].theme).toBe("light-border");

    document.documentElement.classList.add("skin-theme-clientpref-night");
    await vi.waitFor(() =>
      expect(root.querySelectorAll(".prts-widget-dark")).toHaveLength(1),
    );
    root.querySelector("button")!.click();
    await vi.waitFor(() => expect(tippy).toHaveBeenCalledTimes(50));
    expect(tippy.mock.calls[25][1].theme).toBe("dark-border");
    expect(addEventListener).toHaveBeenCalledTimes(1);
    const themeObservers = observe.mock.calls.filter(
      ([target, options]) =>
        target === document.documentElement &&
        options?.attributeFilter?.includes("class"),
    );
    expect(themeObservers).toHaveLength(1);
  } finally {
    app.unmount();
  }
  expect(removeEventListener).toHaveBeenCalledTimes(1);
});

describe("XbMapViewer 放大查看与动态尺寸", () => {
  it("getMapColumnCount 正确处理合法列数与异常边界", () => {
    expect(getMapColumnCount({ map: [Array(25).fill(0)] })).toBe(25);
    expect(getMapColumnCount({ width: 30, map: [Array(10).fill(0)] })).toBe(30);
    expect(getMapColumnCount({ map: [] })).toBe(0);
    expect(getMapColumnCount({ width: 0, map: [Array(10).fill(0)] })).toBe(0);
    expect(getMapColumnCount(undefined)).toBe(0);
  });

  it("24 列不显示放大按钮", async () => {
    stubResizeObserver();
    vi.spyOn(mapConsts, "getConstData").mockResolvedValue({
      blockmap: { grass: { desc: "草地" } },
    });

    const root = document.createElement("div");
    document.body.append(root);
    const app = createApp(XbMapViewer, { map: makeMap(24) });
    try {
      app.mount(root);
      await vi.waitFor(() => expect(root.querySelector("#map")).not.toBeNull());
      expect(root.querySelector("button")).toBeNull();
    } finally {
      app.unmount();
      root.remove();
    }
  });

  it.each([25, 26])(
    "%i 列在移动端也不隐藏放大按钮且可打开弹窗",
    async (cols) => {
      stubResizeObserver();
      vi.spyOn(mapConsts, "getConstData").mockResolvedValue({
        blockmap: { grass: { desc: "草地" } },
      });

      const root = document.createElement("div");
      document.body.append(root);
      const app = createApp(XbMapViewer, { map: makeMap(cols) });
      try {
        app.mount(root);
        await vi.waitFor(() =>
          expect(root.querySelector("#map")).not.toBeNull(),
        );
        const btn = root.querySelector("button");
        expect(btn).not.toBeNull();
        expect(btn!.className).not.toContain("lt-sm:hidden");
        expect(btn!.className).not.toContain("float-right");
        btn!.click();
        await vi.waitFor(() =>
          expect(document.querySelector("#mapmodal")).not.toBeNull(),
        );
        expect(document.querySelector(".n-modal.xb-map-modal")).not.toBeNull();
      } finally {
        app.unmount();
        root.remove();
      }
    },
  );

  it("Map 随容器宽度与列数变更实时重算字号与紧凑边框，且弹窗与原图互不干扰", async () => {
    const { entries, emitResize } = stubResizeObserver();
    const state = reactive({ map: makeMap(25) });
    const constData = { blockmap: { grass: { desc: "草地" } } };

    const host = document.createElement("div");
    document.body.append(host);
    const app = createApp({
      components: { MapView },
      setup: () => ({ state, constData }),
      template:
        '<MapView :map="state.map" :xb-map-const="constData" /><MapView :map="state.map" embed :xb-map-const="constData" />',
    });
    const isDark = ref(false);
    const { mapDarkKey } = await import("@/apps/XbMapViewer/state");
    app.provide(mapDarkKey, isDark);

    try {
      app.mount(host);
      await nextTick();

      const inlineMap = host.querySelector<HTMLElement>("#map")!;
      const modalMap = host.querySelector<HTMLElement>("#mapmodal")!;
      expect(inlineMap.classList.contains("xbmap")).toBe(true);
      expect(modalMap.classList.contains("xbmap")).toBe(true);
      expect(inlineMap.querySelectorAll(".block.grass")).toHaveLength(25);

      // 25 列：格宽 32px（800px）用原边框，31.9px（797.5px）切紧凑边框
      emitResize(inlineMap, 800);
      await nextTick();
      expect(inlineMap.classList.contains("xbmap--compact-border")).toBe(false);
      expect(getFontsizeVar(inlineMap)).toBe(`${(32 / 9) * 5}px`);

      emitResize(inlineMap, 25 * 31.9);
      await nextTick();
      expect(inlineMap.classList.contains("xbmap--compact-border")).toBe(true);
      expect(getFontsizeVar(inlineMap)).toBe(`${(31.9 / 9) * 5}px`);

      // 弹窗独立尺寸，且与原图使用同一套 (cellSize / 9) * 5 字号比例
      emitResize(modalMap, 25 * 28);
      await nextTick();
      expect(modalMap.classList.contains("xbmap--compact-border")).toBe(true);
      expect(getFontsizeVar(modalMap)).toBe(`${(28 / 9) * 5}px`);
      expect(getFontsizeVar(inlineMap)).toBe(`${(31.9 / 9) * 5}px`);

      // 列数变为 26 列（即使格宽 >= 32px 仍保持紧凑边框）
      state.map = makeMap(26);
      emitResize(inlineMap, 26 * 40);
      await nextTick();
      expect(inlineMap.classList.contains("xbmap--compact-border")).toBe(true);
      expect(getFontsizeVar(inlineMap)).toBe(`${(40 / 9) * 5}px`);
      expect(inlineMap.style.getPropertyValue("--xb-cols").trim()).toBe("26");

      // 0 列边界不报错且不渲染行
      state.map = makeMap(0, 0);
      await nextTick();
      expect(inlineMap.querySelectorAll(".row")).toHaveLength(0);
    } finally {
      app.unmount();
      host.remove();
    }

    expect(entries.every((entry) => entry.disconnected)).toBe(true);
  });

  it("卸载地图或关闭放大弹窗时销毁每个格子创建的 tippy 实例", async () => {
    stubResizeObserver();
    const destroys: ReturnType<typeof vi.fn>[] = [];
    const tippy = vi.fn(() => {
      const destroy = vi.fn();
      destroys.push(destroy);
      return { destroy };
    });
    vi.stubGlobal("tippy6", tippy);
    vi.spyOn(mapConsts, "getConstData").mockResolvedValue({
      blockmap: { grass: { desc: "草地" } },
    });

    const root = document.createElement("div");
    document.body.append(root);
    const app = createApp(XbMapViewer, { map: wideMap });
    try {
      app.mount(root);
      await vi.waitFor(() => expect(tippy).toHaveBeenCalledTimes(25));

      // 打开放大弹窗，新增 25 个格子 tippy 实例
      root.querySelector("button")!.click();
      await vi.waitFor(() => expect(tippy).toHaveBeenCalledTimes(50));

      // 关闭弹窗后，弹窗内 25 个实例应全部销毁，原图 25 个保持存活
      document
        .querySelector<HTMLButtonElement>(".n-card-header__close")!
        .click();
      await vi.waitFor(() =>
        expect(
          destroys
            .slice(25)
            .every((destroy) => destroy.mock.calls.length === 1),
        ).toBe(true),
      );
      expect(
        destroys
          .slice(0, 25)
          .every((destroy) => destroy.mock.calls.length === 0),
      ).toBe(true);
    } finally {
      app.unmount();
      root.remove();
    }

    // 组件卸载后原图 25 个实例也应销毁
    expect(destroys.every((destroy) => destroy.mock.calls.length === 1)).toBe(
      true,
    );
  });
});

it.each([
  {
    initialDark: false,
    nextDark: true,
    initialTheme: "light-border",
    nextTheme: "dark-border",
  },
  {
    initialDark: true,
    nextDark: false,
    initialTheme: "dark-border",
    nextTheme: "light-border",
  },
])(
  "跟随系统配色仅触发媒体查询 change 时，放大地图使用最新主题（$initialTheme -> $nextTheme）",
  async ({ initialDark, nextDark, initialTheme, nextTheme }) => {
    document.documentElement.classList.add("skin-theme-clientpref-os");
    const observe = vi.spyOn(MutationObserver.prototype, "observe");
    const { addEventListener, removeEventListener, setDark } =
      mockSystemTheme(initialDark);
    const tippy = vi.fn();
    vi.stubGlobal("tippy6", tippy);
    vi.spyOn(mapConsts, "getConstData").mockResolvedValue({
      blockmap: { grass: { desc: "草地" } },
    });

    const root = document.createElement("div");
    const app = createApp(XbMapViewer, { map: wideMap });
    try {
      app.mount(root);
      await vi.waitFor(() => expect(tippy).toHaveBeenCalledTimes(25));
      expect(tippy.mock.calls[0][1].theme).toBe(initialTheme);
      expect(root.querySelectorAll(".prts-widget-dark")).toHaveLength(
        initialDark ? 1 : 0,
      );

      setDark(nextDark);
      await vi.waitFor(() =>
        expect(root.querySelectorAll(".prts-widget-dark")).toHaveLength(
          nextDark ? 1 : 0,
        ),
      );
      root.querySelector("button")!.click();
      await vi.waitFor(() => expect(tippy).toHaveBeenCalledTimes(50));
      expect(tippy.mock.calls[25][1].theme).toBe(nextTheme);
      expect(addEventListener).toHaveBeenCalledTimes(1);
      const themeObservers = observe.mock.calls.filter(
        ([target, options]) =>
          target === document.documentElement &&
          options?.attributeFilter?.includes("class"),
      );
      expect(themeObservers).toHaveLength(1);
    } finally {
      app.unmount();
    }
    expect(removeEventListener).toHaveBeenCalledTimes(1);
  },
);
