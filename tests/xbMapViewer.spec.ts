import { createApp } from "vue";

import { afterEach, expect, it, vi } from "vitest";

import XbMapViewer from "@/widgets/XbMapViewer/XbMapViewer.vue";
import * as mapConsts from "@/widgets/XbMapViewer/consts";

// 宽度达到 25 格才有「放大查看」入口。
const wideMap = {
  options: {},
  predefines: {},
  mapData: {
    map: [Array(25).fill(0)],
    tiles: [{ tileKey: "tile_grass", heightType: 0 }],
  },
};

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
