import { createApp } from "vue";

import { afterEach, expect, it, vi } from "vitest";

import XbMapViewer from "@/widgets/XbMapViewer/XbMapViewer.vue";
import * as mapConsts from "@/widgets/XbMapViewer/consts";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.documentElement.classList.remove("skin-theme-clientpref-night");
});

it("普通地图和放大地图共用主题，不给每个格子注册配色监听器", async () => {
  const observe = vi.spyOn(MutationObserver.prototype, "observe");
  const media = window.matchMedia("(prefers-color-scheme: dark)");
  const listen = vi.spyOn(media, "addEventListener");
  vi.spyOn(window, "matchMedia").mockReturnValue(media);
  const tippy = vi.fn();
  vi.stubGlobal("tippy6", tippy);
  vi.spyOn(mapConsts, "getConstData").mockResolvedValue({
    blockmap: { grass: { desc: "草地" } },
  });

  // 宽度达到 25 格才有「放大查看」入口。
  const map = {
    options: {},
    predefines: {},
    mapData: {
      map: [Array(25).fill(0)],
      tiles: [{ tileKey: "tile_grass", heightType: 0 }],
    },
  };
  const root = document.createElement("div");
  const app = createApp(XbMapViewer, { map });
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
    expect(listen.mock.calls.length).toBeLessThanOrEqual(1);
    const themeObservers = observe.mock.calls.filter(
      ([target, options]) =>
        target === document.documentElement &&
        options?.attributeFilter?.includes("class"),
    );
    expect(themeObservers).toHaveLength(1);
  } finally {
    app.unmount();
  }
});
