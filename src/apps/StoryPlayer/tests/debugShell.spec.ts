import { createApp, defineComponent, h, nextTick } from "vue";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import StoryPlayerDebugShell from "@/apps/StoryPlayer/debug/StoryPlayerDebugShell.vue";
import type { LineSeekUpdate } from "@/engines/story-player/types";

// App.vue 整链会拉 context/字体并挂 PIXI（happy-dom 跑不动），stub 成
// 触发 ready / loadError 的轻外壳，验证调试页的订阅、武装与异常收尾。
const stub = vi.hoisted(() => {
  const listeners = new Set<(lineIndex: number | null) => void>();
  let emitReady: ((player: unknown) => void) | null = null;
  let emitLoadError: ((message: string) => void) | null = null;
  const cancelSpy = vi.fn();
  const setAutoPlayMode = vi.fn();
  const seekToLine = vi.fn(
    (
      target: number,
      _choices: ReadonlyMap<number, number>,
      onUpdate: (update: LineSeekUpdate) => void,
    ) => {
      onUpdate({ phase: "seeking", target });
      return cancelSpy;
    },
  );
  const player = {
    onDisplayedLineChange(
      listener: (lineIndex: number | null) => void,
    ): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    seekToLine,
    setAutoPlayMode,
    emit(lineIndex: number | null): void {
      for (const listener of listeners) listener(lineIndex);
    },
  };
  return {
    context: null as null | {
      storyVariables: Record<string, unknown>;
      storyVariablesUnavailable?: boolean;
    },
    cancelSpy,
    emitLoadError: (message: string) => emitLoadError?.(message),
    emitReady: () => emitReady?.(player),
    listeners,
    player,
    reset() {
      this.context = null;
      listeners.clear();
      emitReady = null;
      emitLoadError = null;
      cancelSpy.mockClear();
      seekToLine.mockClear();
      setAutoPlayMode.mockClear();
    },
    seekToLine,
    setAutoPlayMode,
    setHandlers(
      onReady: (player: unknown) => void,
      onLoadError: (message: string) => void,
    ) {
      emitReady = onReady;
      emitLoadError = onLoadError;
    },
  };
});

vi.mock("@/apps/StoryPlayer/App.vue", () => ({
  default: defineComponent({
    name: "StoryPlayerStub",
    emits: ["ready", "loadError"],
    setup(_, { emit, expose }) {
      stub.setHandlers(
        (player) => emit("ready", player),
        (message) => emit("loadError", message),
      );
      expose({
        getContext: () => stub.context,
        getPlayer: () => stub.player,
      });
      return () => h("div", { class: "story-player-stub" });
    },
  }),
}));

const SCRIPT = '[name="A"]第一句\n[name="B"]第二句\n[stop]';

describe("StoryPlayerDebugShell UI smoke", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: true, text: async () => SCRIPT })),
    );
    window.location.search = "?path=obt/main/level_main_00-01_beg.txt";
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    stub.reset();
  });

  it.each([true, false])(
    "rebuilds before retry only after a failed table load (failed=%s)",
    async (failed) => {
      window.location.search = "?path=story.txt&line=3";
      const script =
        '[Decision(options="$Opts",values="1;2")]\n[Predicate(references=2)]\ntarget\n[Predicate]\nfallback';
      vi.stubGlobal(
        "fetch",
        vi.fn(async () => new Response(script)),
      );
      const host = document.createElement("div");
      const app = createApp(StoryPlayerDebugShell);
      app.mount(host);
      try {
        await vi.advanceTimersByTimeAsync(0);
        await nextTick();
        stub.context = {
          storyVariables: {},
          storyVariablesUnavailable: failed,
        };
        stub.emitReady();
        await nextTick();
        expect(stub.seekToLine).not.toHaveBeenCalled();
        const old = host.querySelector(".story-player-stub");
        stub.context = { storyVariables: { Opts: "A;B" } };
        Array.from(host.querySelectorAll("button"))
          .find((b) => b.textContent.includes("跳转到该行"))!
          .click();
        await nextTick();
        expect(host.querySelector(".story-player-stub") !== old).toBe(failed);
        stub.emitReady();
        expect(
          stub.seekToLine.mock.calls.map(([target, choices]) => [
            target,
            choices,
          ]),
        ).toEqual(failed ? [[3, new Map([[1, 1]])]] : []);
      } finally {
        app.unmount();
      }
    },
  );

  it("replans the URL target with the ready player's exact variables", async () => {
    window.location.search = "?path=story.txt&line=3";
    const script =
      '[Decision(options="$Opts",values="1;2")]\n[Predicate(references=2)]\ntarget\n[Predicate]\nfallback';
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(script)),
    );
    const host = document.createElement("div");
    const app = createApp(StoryPlayerDebugShell);
    app.mount(host);
    try {
      await vi.advanceTimersByTimeAsync(0);
      await nextTick();
      stub.context = { storyVariables: { Opts: "A;B" } };
      stub.emitReady();
      expect(stub.seekToLine).toHaveBeenCalledWith(
        3,
        new Map([[1, 1]]),
        expect.any(Function),
      );
      expect(window).toMatchObject({
        __storySeekPlan: { target: 3, choices: { 1: 1 } },
      });
    } finally {
      app.unmount();
    }
  });

  it("renders script lines, drives current-line highlight via ready event and unsubscribes on unmount", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    const app = createApp(StoryPlayerDebugShell);
    app.mount(host);

    // onMounted 触发 loadScript（stub 的 fetch 异步返回）→ 挂载 StoryPlayer
    await vi.advanceTimersByTimeAsync(0);
    await nextTick();
    // 播放器发出 ready 后同步挂上当前行订阅，不再依赖轮询
    stub.emitReady();
    await nextTick();

    expect(
      [...host.querySelectorAll(".spd-line-content")].map(
        (el) => el.textContent,
      ),
    ).toEqual(['[name="A"]第一句', '[name="B"]第二句', "[stop]"]);
    expect(stub.listeners.size).toBe(1);

    // 推送第 2 行 → 高亮切到 data-line=2
    stub.player.emit(2);
    await nextTick();
    expect(
      host.querySelector<HTMLElement>(".spd-line-current")?.dataset.line,
    ).toBe("2");

    // 再推第 1 行 → 旧高亮消失，新高亮就位
    stub.player.emit(1);
    await nextTick();
    expect(
      host.querySelector<HTMLElement>(".spd-line-current")?.dataset.line,
    ).toBe("1");

    app.unmount();
    host.remove();
    expect(stub.listeners.size).toBe(0);
  });

  it("commits cleared line input before running onSeek on Enter and cancels an active seek on invalid target", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    const app = createApp(StoryPlayerDebugShell);
    app.mount(host);

    await vi.advanceTimersByTimeAsync(0);
    await nextTick();
    // 先启动一次有效跳转并武装
    const secondLine = host.querySelector<HTMLElement>('[data-line="2"]')!;
    secondLine.click();
    await nextTick();
    stub.emitReady();
    await nextTick();
    expect(stub.seekToLine).toHaveBeenCalledTimes(1);

    const lineInput = host.querySelector<HTMLInputElement>(
      'input[aria-label="目标行号"]',
    )!;
    // 清空输入框后回车，应先由 AkInputNumber 提交 null，同时取消原跳转并提示行号无效
    lineInput.value = "";
    lineInput.dispatchEvent(new Event("input", { bubbles: true }));
    lineInput.dispatchEvent(
      new KeyboardEvent("keydown", { bubbles: true, key: "Enter" }),
    );
    await vi.advanceTimersByTimeAsync(0);
    await nextTick();

    expect(stub.cancelSpy).toHaveBeenCalledTimes(1);
    expect(stub.setAutoPlayMode).toHaveBeenCalledWith("default");
    expect(host.textContent).toContain("请输入有效的行号");
    expect(host.textContent).not.toContain("正在定位第 2 行");
    app.unmount();
    host.remove();
  });

  it("reports arming failure immediately when StoryPlayer emits loadError", async () => {
    window.location.search = "?path=obt/main/level_main_00-01_beg.txt&line=2";
    const host = document.createElement("div");
    document.body.append(host);
    const app = createApp(StoryPlayerDebugShell);
    app.mount(host);

    await vi.advanceTimersByTimeAsync(0);
    await nextTick();
    expect(host.textContent).toContain("等待播放器就绪");

    stub.emitLoadError("网络超时");
    await nextTick();
    expect(host.textContent).toContain(
      "播放器未能就绪（网络超时），跳转已取消",
    );

    app.unmount();
    host.remove();
  });

  it("clears stale debug seek state without resetting mode when another path rebuilds the player", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    const app = createApp(StoryPlayerDebugShell);
    app.mount(host);

    await vi.advanceTimersByTimeAsync(0);
    await nextTick();
    host.querySelector<HTMLElement>('[data-line="2"]')!.click();
    await nextTick();
    stub.emitReady();
    await nextTick();
    expect(host.textContent).toContain("快速播放中");

    // 模拟播放器内部（如全文面板跳转）重建后重新触发 ready：此时没有挂起的
    // 调试页跳转，应清掉过期提示与取消按钮，且不能把新播放器切回 default。
    stub.emitReady();
    await nextTick();
    expect(host.textContent).not.toContain("快速播放中");
    expect(stub.setAutoPlayMode).not.toHaveBeenCalled();

    app.unmount();
    host.remove();
  });

  it("ignores seek triggers while a new script is still loading", async () => {
    let resolveNext!: (response: {
      ok: boolean;
      text: () => Promise<string>;
    }) => void;
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({ ok: true, text: async () => SCRIPT })
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveNext = resolve;
          }),
      );
    vi.stubGlobal("fetch", fetchMock);

    const host = document.createElement("div");
    document.body.append(host);
    const app = createApp(StoryPlayerDebugShell);
    app.mount(host);

    await vi.advanceTimersByTimeAsync(0);
    await nextTick();
    stub.emitReady();
    await nextTick();

    // 触发加载新脚本，在 fetch 未返回前点击旧脚本行和跳转按钮都不应排队跳转
    const loadBtn = [...host.querySelectorAll("button")].find((btn) =>
      btn.textContent?.includes("加载并播放"),
    )!;
    loadBtn.click();
    await nextTick();

    host.querySelector<HTMLElement>('[data-line="2"]')!.click();
    const seekBtn = [...host.querySelectorAll("button")].find((btn) =>
      btn.textContent?.includes("跳转到该行"),
    )!;
    expect(seekBtn.disabled).toBe(true);
    seekBtn.click();
    await nextTick();

    resolveNext({
      ok: true,
      text: async () => '[name="C"]新脚本第一句\n[name="D"]新脚本第二句',
    });
    await vi.advanceTimersByTimeAsync(0);
    await nextTick();
    stub.emitReady();
    await nextTick();

    expect(stub.seekToLine).not.toHaveBeenCalled();
    expect(host.textContent).not.toContain("快速播放中");

    app.unmount();
    host.remove();
  });
});
