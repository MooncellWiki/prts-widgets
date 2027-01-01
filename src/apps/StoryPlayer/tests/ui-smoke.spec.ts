import { createApp, nextTick } from "vue";

import { describe, expect, it, vi } from "vitest";

import StoryPlayerWidget from "@/apps/StoryPlayer/App.vue";
import AssetListModal from "@/apps/StoryPlayer/ui/AssetListModal.vue";
import LogAllList from "@/apps/StoryPlayer/ui/LogAllList.vue";
import LogAllPanel from "@/apps/StoryPlayer/ui/LogAllPanel.vue";
import { createStoryPlayer } from "@/engines/story-player/createStoryPlayer";
import {
  analyzeStoryFlow,
  buildLogAll,
  buildLogDocument,
  planChoicesForLine,
} from "@/engines/story-player/log/index";
import { parseScript } from "@/engines/story-player/parser";
import { StoryRuntime } from "@/engines/story-player/runtime";
import {
  FakeAudio,
  FakeRenderer,
} from "@/engines/story-player/tests/helpers/runtimeFakes";

// A text-only reader never bootstraps the canvas or the Pixi sound backend.
vi.mock("@/engines/story-player/createStoryPlayer", () => ({
  createStoryPlayer: vi.fn(),
}));
vi.mock("@/engines/story-player/preload", async (original) => ({
  ...(await original()),
  preloadContextAssets: vi.fn(async () => {}),
}));
vi.mock("@/engines/story-player/font", async (original) => ({
  ...(await original()),
  preloadDialogFont: vi.fn(async () => {}),
}));

function mountLogAll(props: InstanceType<typeof LogAllList>["$props"]) {
  const host = document.createElement("div");
  const app = createApp(LogAllList, { ...props });
  app.mount(host);
  return { app, host };
}

describe("LogAllList UI smoke", () => {
  it.each([
    ['[TimerSticker(text="$Unused")]', false],
    ['[TimerClear(id="$Unused")]', false],
    ['[Theater(other="$Unused")]', false],
    ['[StickerTween(id="s",afrom="$Unused")]', false],
    ['[StickerTween(id="s",pto=null,pduration="$Unused")]', false],
    ['[StickerTween(id="s",ato=null,aduration="$Read")]', true],
    ['[TimerSticker(time="$Read")]', true],
    ["[TimerSticker(time=)]", false],
  ])(
    "loads only the metadata needed for %s in text mode",
    async (line, needed) => {
      const fetch = vi.fn(async () =>
        Response.json({ storyVariables: { Read: 1 } }),
      );
      vi.stubGlobal("fetch", fetch);
      const host = document.createElement("div");
      const app = createApp(StoryPlayerWidget, {
        script: `[Sticker(id="s",text="live",hidelog=true)]\n${line}\nafter`,
      });
      try {
        app.mount(host);
        Array.from(host.querySelectorAll("button"))
          .find((b) => b.textContent.includes("只加载文本"))!
          .click();
        await vi.waitFor(() =>
          expect(host.querySelector(".log-row")?.textContent).toContain(
            "after",
          ),
        );
        const metadata = [expect.stringMatching(/metadata\.json$/)];
        expect(fetch.mock.calls).toEqual(needed ? [metadata] : []);
      } finally {
        app.unmount();
        vi.unstubAllGlobals();
      }
    },
  );

  it.each([
    "[Dialog(name=null)]X",
    "[StickerTween(id=null)]",
    '[TimerSticker(time="bad")]',
    '[TimerClear(duration="bad")]',
    '[Theater(mode="bad")]',
  ])(
    "keeps text after %s readable without loading playback on a failed jump",
    async (line) => {
      const fetch = vi.fn();
      vi.stubGlobal("fetch", fetch);
      const host = document.createElement("div");
      const app = createApp(StoryPlayerWidget, {
        script: `${line}\nafter`,
      });
      try {
        app.mount(host);
        Array.from(host.querySelectorAll("button"))
          .find((b) => b.textContent.includes("只加载文本"))!
          .click();
        await nextTick();
        host.querySelector<HTMLButtonElement>(".log-jump")!.click();
        await nextTick();
        expect(host.querySelector(".log-row")?.textContent).toContain("after");
        expect(host.textContent).toContain("无法快进到第 2 行");
        expect(fetch).not.toHaveBeenCalled();
        expect(createStoryPlayer).not.toHaveBeenCalled();
      } finally {
        app.unmount();
        vi.unstubAllGlobals();
      }
    },
  );

  it("discards a pending lobby transcript after switching to full playback", async () => {
    let finish!: (response: Response) => void;
    const pending = new Promise<Response>((resolve) => {
      finish = resolve;
    });
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockReturnValueOnce(pending)
        .mockImplementation(async () => new Response(null, { status: 503 })),
    );
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const host = document.createElement("div");
    const app = createApp(StoryPlayerWidget, { script: "hello {@Actor}" });
    try {
      app.mount(host);
      const buttons = Array.from(host.querySelectorAll("button"));
      buttons.find((b) => b.textContent.includes("只加载文本"))!.click();
      buttons.find((b) => b.textContent.includes("完整加载"))!.click();
      await vi.waitFor(() =>
        expect(host.textContent).toContain("资源加载失败"),
      );
      finish(Response.json({ storyVariables: { Actor: "Ada" } }));
      await new Promise((resolve) => setTimeout(resolve, 0));
      await nextTick();
      expect(host.querySelector(".story-transcript-overlay")).toBeNull();
      expect(host.textContent).toContain("资源加载失败");
    } finally {
      app.unmount();
      error.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  it("opens the player transcript after a failed full load and caches an empty variable table", async () => {
    let online = false;
    const fetch = vi.fn(async () =>
      online
        ? Response.json({ storyVariables: {} })
        : new Response(null, { status: 503 }),
    );
    vi.stubGlobal("fetch", fetch);
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const host = document.createElement("div");
    const app = createApp(StoryPlayerWidget, { script: "hello {@Actor}" });
    try {
      app.mount(host);
      const click = (label: string) =>
        Array.from(host.querySelectorAll("button"))
          .find((b) => b.textContent.trim() === label)!
          .click();
      click("完整加载");
      await vi.waitFor(() =>
        expect(host.textContent).toContain("资源加载失败"),
      );
      online = true;
      fetch.mockClear();
      for (let attempt = 0; attempt < 2; attempt++) {
        click("文本");
        await vi.waitFor(() =>
          expect(host.querySelector(".log-row")?.textContent).toContain(
            "hello",
          ),
        );
        host
          .querySelector<HTMLButtonElement>('[aria-label="关闭剧情全文"]')!
          .click();
        await nextTick();
      }
      expect(fetch.mock.calls).toEqual([
        [expect.stringMatching(/metadata\.json$/)],
      ]);
    } finally {
      app.unmount();
      error.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  it("retries missing player variables for the transcript without replacing live choices", async () => {
    let online = false;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url.endsWith("character.json") || url.endsWith("background.json"))
          return Response.json({});
        return online
          ? Response.json({ storyVariables: { Opts: "A;B" } })
          : new Response(null, { status: 503 });
      }),
    );
    vi.mocked(createStoryPlayer).mockImplementationOnce((context) =>
      Object.assign(
        new StoryRuntime(context, new FakeRenderer(), new FakeAudio()),
        {
          mount: async () => {},
          closeAfterStory: async () => {},
          setVolumes: vi.fn(),
          setCanvasResolutionLocked: vi.fn(),
        },
      ),
    );
    const script =
      '[Decision(options="$Opts",values="1;2")]\n[Predicate(references=2)]\nreachable\n[Predicate]\ntail';
    const host = document.createElement("div");
    const app = createApp(StoryPlayerWidget, { script });
    try {
      const widget = app.mount(host) as InstanceType<typeof StoryPlayerWidget>;
      const click = (label: string) =>
        Array.from(host.querySelectorAll("button"))
          .find((b) => b.textContent.trim() === label)!
          .click();
      click("完整加载");
      await vi.waitFor(() =>
        expect(widget.getPlayer()?.getState()).toBe("idle"),
      );
      const original = widget.getContext();
      click("文本");
      await vi.waitFor(() => expect(host.textContent).toContain("tail"));
      expect(host.textContent).not.toContain("reachable");
      host
        .querySelector<HTMLButtonElement>('[aria-label="关闭剧情全文"]')!
        .click();
      await nextTick();
      online = true;
      click("文本");
      await vi.waitFor(() => expect(host.textContent).toContain("reachable"));
      expect(widget.getContext()).toBe(original);
      expect(original?.storyVariablesUnavailable).toBe(true);
      expect(original?.storyVariables).not.toHaveProperty("Opts");
    } finally {
      app.unmount();
      vi.unstubAllGlobals();
      vi.mocked(createStoryPlayer).mockReset();
    }
  });

  it("expands a body-only placeholder without loading media", async () => {
    const fetch = vi.fn(async () =>
      Response.json({ storyVariables: { Actor: "Alice" } }),
    );
    vi.stubGlobal("fetch", fetch);
    const app = createApp(StoryPlayerWidget, {
      script: '[name="A"]a{@actor}z',
    });
    const host = document.createElement("div");
    try {
      app.mount(host);
      Array.from(host.querySelectorAll("button"))
        .find((b) => b.textContent.includes("只加载文本"))!
        .click();
      await vi.waitFor(() => expect(host.textContent).toContain("aAlicez"));
      expect(fetch.mock.calls).toEqual([
        [expect.stringMatching(/metadata\.json$/)],
      ]);
    } finally {
      app.unmount();
      vi.unstubAllGlobals();
    }
  });

  it.each([
    {
      name: "recovered table",
      before: null,
      after: "1;2",
      target: 3,
      text: "target",
      index: 1,
      body: ["[Predicate(references=2)]", "target", "[Predicate]", "fallback"],
    },
    {
      name: "swapped branches sharing a line",
      before: "1;2",
      after: "2;1",
      target: 7,
      text: "乙结尾",
      index: 0,
      body: [
        "[Predicate(references=1)]",
        "[Multiline]甲",
        "[Predicate(references=2)]",
        "[Multiline]乙",
        "[Predicate]",
        "[Multiline(end=true)]结尾",
      ],
    },
  ])(
    "replans a clicked log row with the playback snapshot ($name)",
    async ({ before, after, body, text, target, index }) => {
      let playing = false;
      vi.stubGlobal(
        "fetch",
        vi.fn(async (url: string) => {
          const values = playing ? after : before;
          if (!values) return new Response(null, { status: 503 });
          return Response.json(
            url.endsWith("metadata.json")
              ? { storyVariables: { Vals: values }, backgroundPpuMap: {} }
              : {},
          );
        }),
      );
      const renderer = new FakeRenderer();
      let runtime: StoryRuntime;
      vi.mocked(createStoryPlayer).mockImplementationOnce((context) => {
        runtime = new StoryRuntime(context, renderer, new FakeAudio());
        return Object.assign(runtime, {
          mount: async () => {},
          closeAfterStory: async () => {},
          setVolumes: vi.fn(),
          setCanvasResolutionLocked: vi.fn(),
        });
      });
      const script = ['[Decision(options="A;B",values="$Vals")]', ...body].join(
        "\n",
      );
      const host = document.createElement("div");
      const app = createApp(StoryPlayerWidget, { script });
      try {
        app.mount(host);
        Array.from(host.querySelectorAll("button"))
          .find((b) => b.textContent.includes("只加载文本"))!
          .click();
        const row = () =>
          Array.from(host.querySelectorAll(".log-row")).find((r) =>
            r.textContent.includes(text),
          );
        await vi.waitFor(() => expect(row()?.textContent).toContain(text));
        playing = true;
        row()!.querySelector("button")!.click();
        await vi.waitFor(() => {
          renderer.frames.elapse(500);
          expect(runtime?.getDisplayedLineIndex()).toBe(target);
        });
        expect(renderer.lastDialogue.text).toBe(text);
        expect(runtime!.getLogPosition().selections).toEqual([
          { decisionId: 1, optionIndex: index, value: 2 },
        ]);
      } finally {
        app.unmount();
        vi.unstubAllGlobals();
        vi.mocked(createStoryPlayer).mockReset();
      }
    },
  );

  it("loads the case-sensitive variable table for text-only mode without loading media", async () => {
    const fetch = vi.fn(async () =>
      Response.json({ storyVariables: { Actor: "Alice", Next: "$Actor" } }),
    );
    vi.stubGlobal("fetch", fetch);
    const app = createApp(StoryPlayerWidget, {
      script:
        '[name="$Actor"]one\n[Dialog(name="$actor")]two\n[Sticker(text="$Next")]',
    });
    const host = document.createElement("div");
    try {
      app.mount(host);
      Array.from(host.querySelectorAll("button"))
        .find((b) => b.textContent.includes("只加载文本"))!
        .click();
      await vi.waitFor(() => expect(host.textContent).toContain("Alice"));
      expect(host.textContent).toContain("$actor");
      expect(host.textContent).toContain("$Actor");
      expect(fetch.mock.calls).toEqual([
        [expect.stringMatching(/\/avg\/metadata\.json$/)],
      ]);
    } finally {
      app.unmount();
      vi.unstubAllGlobals();
    }
  });

  it("retries a temporary failure on reopening the text-only reader", async () => {
    let ready = false;
    const fetch = vi.fn(async () =>
      ready
        ? Response.json({ storyVariables: { Actor: "Alice" } })
        : new Response(null, { status: 503 }),
    );
    vi.stubGlobal("fetch", fetch);
    const app = createApp(StoryPlayerWidget, { script: '[name="$Actor"]one' });
    const host = document.createElement("div");
    const open = () =>
      Array.from(host.querySelectorAll("button"))
        .find((b) => b.textContent.includes("只加载文本"))!
        .click();
    try {
      app.mount(host);
      open();
      await vi.waitFor(() => expect(host.textContent).toContain("$Actor"));
      host
        .querySelector<HTMLButtonElement>('[aria-label="关闭剧情全文"]')!
        .click();
      await nextTick();
      ready = true;
      open();
      await vi.waitFor(() => expect(host.textContent).toContain("Alice"));
    } finally {
      app.unmount();
      vi.unstubAllGlobals();
    }
  });

  it("renders blocks with labels and highlights current path", () => {
    const logDocument = buildLogAll(
      parseScript([
        '[decision(options="选A;选B", values="1;2")]',
        '[name="公共"]共享文本',
        '[predicate(references="1")]',
        '[name="A"]甲分支',
        '[predicate(references="2")]',
        '[name="B"]乙分支',
        "[predicate]",
        '[name="后"]收尾',
      ]),
    );
    const { app, host } = mountLogAll({
      activeLineIndex: 4,
      document: logDocument,
      selections: [{ decisionId: 1, optionIndex: 0, value: 1 }],
    });

    expect(
      Array.from(host.querySelectorAll(".log-all-list--root > li"), (block) =>
        block.textContent?.replace(/\s+/g, ""),
      ),
    ).toEqual([
      "剧情选择选A选B",
      "公共共享文本",
      "选择「选A」▶A甲分支",
      "选择「选B」B乙分支",
      "后收尾",
    ]);
    expect(
      host.querySelector(".log-choice-option--selected")?.textContent,
    ).toBe("选A");
    const active = host.querySelector<HTMLElement>("[data-active-line]");
    expect(active?.dataset.activeLine).toBe("exact");
    expect(active?.textContent).toBe("▶A甲分支");
    app.unmount();
  });

  it("keeps text-only rows readable and seeks only from their jump buttons", () => {
    const onSeek = vi.fn();
    const host = document.createElement("div");
    const app = createApp(LogAllPanel, {
      document: buildLogAll(parseScript(['[name="A"]对白', "旁白"])),
      onSeek,
      seekMode: "button",
    });
    app.mount(host);

    expect(host.querySelector(".log-all-seek-hint")?.textContent).toContain(
      "行首箭头",
    );
    const rows = host.querySelectorAll<HTMLElement>(".log-row");
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect(row.hasAttribute("role")).toBe(false);
      expect(row.hasAttribute("tabindex")).toBe(false);
      expect(row.firstElementChild?.tagName).toBe("BUTTON");
      row.click();
      row.querySelector<HTMLElement>(".log-content")!.click();
    }
    expect(onSeek).not.toHaveBeenCalled();
    const buttons = host.querySelectorAll<HTMLButtonElement>(".log-row button");
    expect(buttons).toHaveLength(2);
    expect(buttons[1]!.getAttribute("aria-label")).toBe("跳转到第 2 行");
    expect(buttons[1]!.title).toBe("跳转到第 2 行");
    const space = new KeyboardEvent("keydown", {
      key: " ",
      bubbles: true,
      cancelable: true,
    });
    buttons[1]!.dispatchEvent(space);
    expect(space.defaultPrevented).toBe(false);
    expect(onSeek).not.toHaveBeenCalled();
    buttons[1]!.click();
    expect(onSeek).toHaveBeenCalledTimes(1);
    expect(onSeek.mock.calls[0]![0]).toBe(2);
    app.unmount();
  });

  it("keeps row clicks and keyboard seeking in the playback overlay", () => {
    const onSeek = vi.fn();
    const { app, host } = mountLogAll({
      activeLineIndex: null,
      document: buildLogAll(parseScript(["旁白"])),
      onSeek,
      seekMode: "row",
    });
    const row = host.querySelector<HTMLElement>('.log-row[role="button"]')!;
    expect(row.tabIndex).toBe(0);
    expect(row.querySelector("button")).toBeNull();
    row.click();
    for (const key of ["Enter", " "])
      row.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
    expect(onSeek).toHaveBeenCalledTimes(3);
    app.unmount();
  });

  it("plans the selected branch for multiline rows sharing a source line", () => {
    const flow = analyzeStoryFlow(
      parseScript([
        '[decision(options="选A;选B",values="1;2")]',
        '[predicate(references="1")]',
        '[multiline(name="A")]甲',
        '[predicate(references="2")]',
        '[multiline(name="B")]乙',
        '[predicate(references="1;2")]',
        "[multiline(end=true)]共同结尾",
      ]),
    );
    const onSeek = vi.fn((line: number, audience: number) =>
      planChoicesForLine(flow, line, audience),
    );
    const host = document.createElement("div");
    const app = createApp(LogAllPanel, {
      document: buildLogDocument(flow),
      onSeek,
      seekMode: "button",
    });
    app.mount(host);

    const buttons = host.querySelectorAll<HTMLButtonElement>(
      ".log-branch .log-row button",
    );
    expect(
      Array.from(buttons, (button) => button.closest(".log-row")?.textContent),
    ).toEqual(["A甲共同结尾", "B乙共同结尾"]);
    buttons[0]!.click();
    buttons[1]!.click();
    expect(onSeek.mock.calls.map(([line]) => line)).toEqual([7, 7]);
    expect(onSeek.mock.results.map(({ value }) => value)).toEqual([
      { ok: true, plan: { choices: new Map(), degraded: false } },
      { ok: true, plan: { choices: new Map([[1, 1]]), degraded: false } },
    ]);
    app.unmount();
  });

  it("drops the marker and speaker columns when nothing would fill them", () => {
    const mountList = (lines: string[], activeLineIndex?: number | null) => {
      const { app, host } = mountLogAll({
        activeLineIndex,
        document: buildLogAll(parseScript(lines)),
      });
      const root = host.querySelector("ul")!;
      return { app, root };
    };

    // 只加载文本（不传 activeLineIndex）+ 全旁白（EG-11 NBT 形状）：两列都不留
    const narration = mountList(["旁白一", "旁白二"]);
    expect(narration.root.classList.contains("log-all-list--no-marker")).toBe(
      true,
    );
    expect(narration.root.classList.contains("log-all-list--no-speaker")).toBe(
      true,
    );
    narration.app.unmount();

    // 播放中（activeLineIndex 为 null 也算在播）且有说话人：两列都保留
    const dialog = mountList(['[name="阿米娅"]你好', "旁白"], null);
    expect(dialog.root.classList.contains("log-all-list--no-marker")).toBe(
      false,
    );
    expect(dialog.root.classList.contains("log-all-list--no-speaker")).toBe(
      false,
    );
    dialog.app.unmount();

    // 没有说话人但有「剧情选择」行：说话人列要留给它
    const choice = mountList([
      '[decision(options="选A;选B", values="1;2")]',
      "旁白",
    ]);
    expect(choice.root.classList.contains("log-all-list--no-speaker")).toBe(
      false,
    );
    choice.app.unmount();
  });

  it("dims a route-conditional choice box with its branch block like ordinary text", () => {
    // 07-03 形状：内层单选项 decision 只在外层选项 3 的分支里执行；
    // 选了选项 1/2 的玩家被 refs=3 挡住，看不到这个选择框，
    // 但 refs=1 重新放行后的汇合文本（阿米娅）照常可见。
    // 选择行不做单独标注：跟普通文本一样，由所在条件分栏统一淡化。
    const logDocument = buildLogAll(
      parseScript([
        '[decision(options="阿米娅;沉默;凯尔希", values="1;2;3")]', // line 1
        '[predicate(references="1")]',
        '[name="A"]外层一',
        '[predicate(references="2")]',
        '[name="B"]外层二',
        '[predicate(references="3")]',
        '[name="C"]外层三',
        '[decision(options="我们有什么计划？", values="1")]', // line 8
        '[predicate(references="1")]',
        '[name="阿米娅"]询问哪方面', // line 10
      ]),
    );

    const { app, host } = mountLogAll({
      document: logDocument,
      selections: [{ decisionId: 1, optionIndex: 0, value: 1 }],
    });

    // 「我们有什么计划？」与同分支的普通文本（外层三）在同一分栏，
    // 整栏一起淡化
    const choiceBlock = [...host.querySelectorAll(".log-branch")].find((el) =>
      el.textContent?.includes("我们有什么计划？"),
    );
    expect(choiceBlock?.querySelector(".log-branch-label")?.textContent).toBe(
      "选择「凯尔希」",
    );
    expect(choiceBlock?.textContent).toContain("C外层三");
    expect(choiceBlock?.textContent).toContain("我们有什么计划？");
    expect(choiceBlock?.textContent).toContain("无分支");
    expect(choiceBlock?.classList.contains("log-branch--off")).toBe(true);
    // 汇合后的阿米娅文本保持正常显示（未被淡化）
    const convergeBlock = [...host.querySelectorAll(".log-branch")].find((el) =>
      el.textContent?.includes("询问哪方面"),
    );
    expect(convergeBlock?.querySelector(".log-branch-label")?.textContent).toBe(
      "选择「阿米娅 / 凯尔希」",
    );
    expect(convergeBlock?.classList.contains("log-branch--off")).toBe(false);
    app.unmount();
  });

  it("closes AssetListModal on Escape when AkDialog runs in fallback mode without showModal", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    const updateShow = vi.fn();
    const originalShowModal = HTMLDialogElement.prototype.showModal;
    Object.defineProperty(HTMLDialogElement.prototype, "showModal", {
      configurable: true,
      value: undefined,
    });
    const app = createApp(AssetListModal, {
      faceAssets: [],
      "onUpdate:show": updateShow,
      show: true,
      urls: [],
    });
    try {
      app.mount(host);
      await nextTick();
      const dialog = host.querySelector("dialog")!;
      dialog.dispatchEvent(
        new KeyboardEvent("keydown", { bubbles: true, key: "Escape" }),
      );
      await nextTick();
      expect(updateShow).toHaveBeenCalledWith(false);
    } finally {
      app.unmount();
      host.remove();
      Object.defineProperty(HTMLDialogElement.prototype, "showModal", {
        configurable: true,
        value: originalShowModal,
      });
    }
  });
});
