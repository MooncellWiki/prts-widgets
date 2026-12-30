import { effectScope, ref } from "vue";

import { afterEach, describe, expect, it, vi } from "vitest";

import {
  useWidgetLayout,
  WIDGET_LAYOUT,
} from "@/shared/composables/useWidgetLayout";

interface ObservedEntry {
  target: Element;
  options?: ResizeObserverOptions;
  callback: ResizeObserverCallback;
}

function stubResizeObserver() {
  const observed: ObservedEntry[] = [];

  class MockResizeObserver implements ResizeObserver {
    private readonly callback: ResizeObserverCallback;

    constructor(callback: ResizeObserverCallback) {
      this.callback = callback;
    }

    observe(target: Element, options?: ResizeObserverOptions) {
      observed.push({ target, options, callback: this.callback });
    }

    unobserve() {}

    disconnect() {}
  }

  vi.stubGlobal("ResizeObserver", MockResizeObserver);

  return {
    observed,
    resize(width: number, height = 100) {
      const last = observed.at(-1);
      if (!last) throw new Error("No observed element");
      last.callback(
        [
          {
            target: last.target,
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
    },
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("useWidgetLayout", () => {
  it("挂载前默认按最宽排布（width = +Infinity，narrow/cards 均为 false）", () => {
    const scope = effectScope();
    const layout = scope.run(() =>
      useWidgetLayout(ref<HTMLElement | null>(null)),
    )!;

    expect(layout.width.value).toBe(Number.POSITIVE_INFINITY);
    expect(layout.narrow.value).toBe(false);
    expect(layout.cards.value).toBe(false);

    scope.stop();
  });

  it("按 border-box 测宽并在 1000 / 640 边界切换 cards 与 narrow", () => {
    const { observed, resize } = stubResizeObserver();
    const el = document.createElement("div");
    const root = ref<HTMLElement | null>(el);

    const scope = effectScope();
    const layout = scope.run(() => useWidgetLayout(root))!;

    expect(observed).toHaveLength(1);
    expect(observed[0].target).toBe(el);
    expect(observed[0].options).toEqual({ box: "border-box" });

    resize(WIDGET_LAYOUT.CARDS);
    expect(layout.width.value).toBe(1000);
    expect(layout.cards.value).toBe(false);
    expect(layout.narrow.value).toBe(false);

    resize(WIDGET_LAYOUT.CARDS - 1);
    expect(layout.width.value).toBe(999);
    expect(layout.cards.value).toBe(true);
    expect(layout.narrow.value).toBe(false);

    resize(WIDGET_LAYOUT.NARROW);
    expect(layout.width.value).toBe(640);
    expect(layout.cards.value).toBe(true);
    expect(layout.narrow.value).toBe(false);

    resize(WIDGET_LAYOUT.NARROW - 1);
    expect(layout.width.value).toBe(639);
    expect(layout.cards.value).toBe(true);
    expect(layout.narrow.value).toBe(true);

    scope.stop();
  });
});
