import { describe, expect, it, vi } from "vitest";

import { resolveStoryAssetByKey } from "@/engines/story-player/asset";
import { createExecutionHandle } from "@/engines/story-player/execution";
import { buildLogAll, collectAllEntries } from "@/engines/story-player/log";
import { parseStory } from "@/engines/story-player/parser";
import { collectContextAssetUrls } from "@/engines/story-player/preload";
import { StoryRuntime } from "@/engines/story-player/runtime";

import {
  createContext,
  FakeAudio,
  FakeRenderer,
} from "../helpers/runtimeFakes";

function setup(script: string[], variables: Record<string, unknown> = {}) {
  const context = createContext(script);
  const { lines, metadata } = parseStory(script);
  context.storyMetadata = metadata;
  context.storyVariables = variables;
  const renderer = new FakeRenderer();
  const show = vi.spyOn(renderer, "showBattleEffect");
  const clear = vi.spyOn(renderer, "resetBattleEffects");
  const onWarning = vi.fn();
  const runtime = new StoryRuntime(context, renderer, new FakeAudio(), {
    onWarning,
  });
  const log = () =>
    collectAllEntries(buildLogAll(lines, variables)).map(
      ({ speaker, spans }) => [speaker, spans.map((s) => s.text).join("")],
    );
  return { context, renderer, runtime, show, clear, log, onWarning };
}

describe("command parameter interpretation across consumers", () => {
  it("rejects a null root before changing an active shake or showing a blocker", async () => {
    const { runtime, renderer, onWarning } = setup([
      "[CameraShake()]",
      '[Blocker($ref="missing")]',
      '[CameraShake($ref="missing")]',
      "after",
      "[Blocker()]",
      "last",
    ]);
    const stop = vi.spyOn(renderer, "stopCameraShake");
    await runtime.start();
    expect(renderer.blockerCalls).toEqual([]);
    expect(renderer.shakeCalls).toEqual([
      expect.objectContaining({ infinite: true, stop: false }),
    ]);
    expect(stop).not.toHaveBeenCalled();
    expect(
      onWarning.mock.calls.map(([w]) => [w.type, w.lineNumber, w.command]),
    ).toEqual([
      ["invalid_parameter", 2, "blocker"],
      ["invalid_parameter", 3, "camerashake"],
    ]);
    await runtime.advance();
    expect(renderer.blockerCalls).toHaveLength(1);
    expect(onWarning).toHaveBeenCalledTimes(2);
    runtime.destroy();
  });

  it("guards other direct dictionary reads on a null root while preserving TryGetParam clears", async () => {
    const commands = [
      "cameraeffect",
      "focusout",
      "focusparam",
      "curtain",
      "charactercutin",
      "interlude",
      "cgitem",
      "cgitemshake",
      "hidecgitem",
      "showitem",
      "imagetween",
      "backgroundtween",
      "largebgtween",
      "gotopage",
      "gotostage",
    ];
    const { runtime, renderer, onWarning } = setup([
      ...commands.map((command) => `[${command}($ref="missing")]`),
      '[Image($ref="missing")]',
      '[Background($ref="missing")]',
      "after",
    ]);
    const clear = vi.spyOn(renderer, "clearImage");
    const background = vi.spyOn(renderer, "clearBackground");
    const recycle = vi.spyOn(renderer, "recycleCurtains");
    await runtime.start();
    expect(
      onWarning.mock.calls.map(([w]) => [w.type, w.lineNumber, w.command]),
    ).toEqual(
      commands.map((command, index) => [
        "invalid_parameter",
        index + 1,
        command,
      ]),
    );
    expect(clear).toHaveBeenCalledExactlyOnceWith(
      0,
      false,
      expect.any(Function),
    );
    expect(background).toHaveBeenCalledExactlyOnceWith(0, false);
    expect(recycle).not.toHaveBeenCalled();
    expect(renderer.imageTweenCalls).toEqual([]);
    expect(runtime.getDisplayedLineIndex()).toBe(commands.length + 3);
    runtime.destroy();
  });

  it("checks HideItem only when a live slot would read the null root", async () => {
    const { runtime, renderer, onWarning } = setup([
      '[HideItem($ref="missing")]',
      '[ShowItem(image="prop")]',
      '[HideItem($ref="missing")]',
      '[ShowItem($ref="missing")]',
      "after",
    ]);
    await runtime.start();
    expect(renderer.showItemCalls).toHaveLength(1);
    expect(renderer.hideItemCalls).toEqual([]);
    expect(onWarning.mock.calls.map(([w]) => [w.type, w.lineNumber])).toEqual([
      ["invalid_parameter", 3],
      ["invalid_parameter", 4],
    ]);
    expect(runtime.getDisplayedLineIndex()).toBe(5);
    runtime.destroy();
  });

  it("preloads the same boxed Double image key that Blocker displays", async () => {
    const { context, runtime, renderer } = setup([
      "[Blocker(image=1e15)]",
      "after",
    ]);
    await runtime.start();
    const image = renderer.blockerCalls[0]!.image!;
    expect(image).toBe("1E+15");
    expect(collectContextAssetUrls(context)).toContain(
      resolveStoryAssetByKey(image, "image"),
    );
    runtime.destroy();
  });

  it.each([
    ['[SkipNode(mode={$values:"nofirstskip"})]', true, false],
    ['[SkipNode(mode={$values:"nofirstskip"})]', false, true],
    ['[SkipNode(mode="$Mode")]', true, false],
    ['[SkipNode(mode="$Alias")]', true, true],
    ['[SkipNode(mode={$values:"$Mode"})]', true, true],
    ['[SkipNode(mode="NoFirstSkip")]', true, true],
    ['[SkipNode(mode="nofirstskip ")]', true, true],
    ["[SkipNode]", true, true],
  ] as const)(
    "applies %s to actual skipping on firstRead=%s",
    async (label, firstRead, allowed) => {
      const context = createContext([label, "protected", "tail"]);
      context.storyVariables = { Mode: "nofirstskip", Alias: "$Mode" };
      const renderer = new FakeRenderer();
      const runtime = new StoryRuntime(context, renderer, new FakeAudio(), {
        firstRead,
      });
      await runtime.start();
      expect(runtime.getDisplayedLineIndex()).toBe(2);
      expect(runtime.canSkipNode()).toBe(allowed);
      await runtime.skipNode();
      expect(runtime.getState()).toBe(allowed ? "finished" : "waiting_input");
      expect(renderer.dialogueTexts).not.toContain("tail");
      expect(runtime.getDisplayedLineIndex()).toBe(2);
      await runtime.advance();
      expect(runtime.getDisplayedLineIndex()).toBe(allowed ? 2 : 3);
      runtime.destroy();
    },
  );

  it("rejects a null skip mode without consuming the next protected label", async () => {
    const { runtime, onWarning } = setup([
      "[SkipNode(mode=null)]",
      "before",
      '[SkipNode(mode={$values:"nofirstskip"})]',
      "protected",
    ]);
    await runtime.start();
    expect(onWarning).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "invalid_parameter",
        lineNumber: 1,
        command: "skipnode",
        detail: expect.stringContaining("mode=null"),
      }),
    );
    expect(runtime.canSkipNode()).toBe(true);
    await runtime.skipNode();
    expect(runtime.getDisplayedLineIndex()).toBe(4);
    expect(runtime.canSkipNode()).toBe(false);
    runtime.destroy();
  });

  it("reports the first malformed HEADER field in native read order", () => {
    const fields = [
      "key",
      "is_tutorial",
      "is_skippable",
      "is_video_only",
      "is_autoable",
      "deny_auto_switch_scene",
      "dont_clear_gameobjectpool_onstart",
    ];
    for (const [index, key] of fields.entries()) {
      const args = fields
        .slice(index)
        .reverse()
        .map((field) => (field === "key" ? "key=null" : `${field}="0"`));
      const { lines, metadata } = parseStory(`[HEADER(${args.join(",")})]bad`);
      expect(lines[0]).toMatchObject({
        argsInvalid: true,
        argsError: expect.stringContaining(` ${key}=`),
      });
      expect(metadata.title).toBe("");
    }
  });

  it("clears only Effect on a null root and converts a present null layer to zero", async () => {
    const { runtime, show, clear, onWarning } = setup([
      '[Effect(name="spark")]',
      '[Effect("$ref":"missing")]',
      '[BgEffect(name="rain")]',
      '[BgEffect("$ref":"missing")]',
      '[BgEffect(layer={"$ref":"missing"})]',
      '[BgEffect("$ref":null,layer=2)]',
      '[Effect("$ref":"missing",layer=1)]',
      "after",
    ]);
    await runtime.start();
    expect(show).toHaveBeenCalledTimes(2);
    expect(clear.mock.calls).toEqual([
      ["battle", 0, 0],
      ["background", 0, 0],
      ["background", 2, 0],
    ]);
    expect(onWarning.mock.calls.map(([w]) => [w.type, w.lineNumber])).toEqual([
      ["invalid_parameter", 4],
      ["invalid_parameter", 7],
    ]);
    runtime.destroy();
  });

  it.each([
    '[Dialog(name={$ref:"missing"})]hi',
    '[name="$missing"]hi',
    '[Sticker(id="s",text={$ref:"missing"})]',
    '[Subtitle(text={$ref:"missing"})]',
  ])(
    "does not treat a present null string in %s as a missing key",
    async (line) => {
      const { runtime, renderer, onWarning } = setup([line, "after"], {
        missing: null,
      });
      await runtime.start();
      expect(runtime.getState()).toBe("error");
      expect(onWarning).toHaveBeenCalledWith(
        expect.objectContaining({
          detail: expect.stringContaining("Expected String"),
        }),
      );
      expect(renderer.subtitleClearCalls).toEqual([]);
      expect(renderer.stickerCalls).toEqual([]);
      expect(renderer.lastDialogue.text).toBe("");
      runtime.destroy();
    },
  );

  it("keeps scalar and array $values tokens on the System.Object path", async () => {
    const { runtime, context, renderer, show, log } = setup([
      '[BgEffect(name="rain",meta={"$values":1})]',
      '[BgEffect(name="snow",meta={"$values":[1]})]',
      '[Dialog(name={"$values":"hero"})]hi',
    ]);
    expect(collectContextAssetUrls(context)).toHaveLength(2);
    await runtime.start();
    expect(show).toHaveBeenCalledTimes(2);
    expect(renderer.lastDialogue.speaker).toBe("hero");
    expect(log()).toEqual([["hero", "hi"]]);
    runtime.destroy();
  });

  it("keeps non-ECMA whitespace in command names and content", async () => {
    const { runtime, renderer, clear } = setup([
      '[　BgEffect("layer":1)]',
      '[　Warp("name":"x")]',
      '[name="A"]　miss',
      '[Label(name="x")]',
      "hit",
    ]);
    await runtime.start();
    expect(clear).not.toHaveBeenCalled();
    expect(renderer.lastDialogue.text).toBe("　miss");
    runtime.destroy();
  });

  it("uses the converted HEADER flag to disable segment skipping", async () => {
    const { runtime } = setup([
      '[HEADER("is_skippable":0)]Title',
      "before",
      "[SkipNode]",
      "after",
    ]);
    await runtime.start();
    expect(runtime.canSkipNode()).toBe(false);
    runtime.destroy();
  });

  it("distinguishes Double and Int64 sticker ids and defaults to blocking on a new slot", async () => {
    const { runtime, renderer } = setup([
      '[Sticker("id":1e15,text="A",block=0,delay=0)]',
      '[Sticker(id=1000000000000000,text="B",delay=0)]',
      "after",
    ]);
    await runtime.start();
    expect(renderer.stickerCalls.map((s) => s.id)).toEqual([
      "1E+15",
      "1000000000000000",
    ]);
    expect(renderer.stickerClearCalls).toEqual([]);
    expect(renderer.lastDialogue.text).toBe("");
    runtime.destroy();
  });

  it("shares boxed ids and boolean conversions with Tween and Log All", async () => {
    const { runtime, renderer, log } = setup([
      '[Sticker(id=true,text=" A ",multi=1,block=0,delay=0)]',
      '[Sticker(id="True",text="B",multi=" TRUE ",delay=0)]',
      "[StickerTween(id=true,ato=1,isend=1,join=1,block=1)]",
      "after",
    ]);
    await runtime.start();
    expect(renderer.stickerCalls).toMatchObject([
      { id: "True", text: " A " },
      { id: "True", text: "B", append: true },
    ]);
    expect(renderer.stickerTweenCalls).toMatchObject([
      { id: "True", isend: true, join: true },
    ]);
    expect(renderer.lastDialogue.text).toBe("");
    expect(log()).toEqual([
      ["", "AB"],
      ["", "after"],
    ]);
    runtime.destroy();
  });

  it("trims Sticker text only for the reader and rounds font sizes but not widths", async () => {
    const { runtime, renderer, log } = setup([
      '[Sticker(id="s",text="   ",size=24.5,width=100.5,block=false,delay=0)]',
      '[Subtitle(text=" T ",size=25.5,width=101.5)]',
    ]);
    await runtime.start();
    expect(renderer.stickerCalls[0]).toMatchObject({
      text: "   ",
      sizePx: 24,
      widthPx: 100.5,
    });
    expect(renderer.subtitleCalls[0]).toMatchObject({
      sizePx: 26,
      widthPx: 101.5,
    });
    expect(log()).toEqual([["", " T "]]);
    runtime.destroy();
  });

  it.each(["Sticker", "Subtitle"])(
    "rejects an invalid Int32 %s size instead of silently using a float",
    async (command) => {
      const { runtime, renderer, onWarning } = setup([
        `[${command}(id="s",text="A",size="24.5")]`,
      ]);
      await runtime.start();
      expect(runtime.getState()).toBe("error");
      expect(onWarning).toHaveBeenCalledWith(
        expect.objectContaining({
          detail: expect.stringContaining("Int32"),
        }),
      );
      expect(renderer.stickerCalls).toEqual([]);
      expect(renderer.subtitleCalls).toEqual([]);
      runtime.destroy();
    },
  );

  it("resolves exact top-level variables once for playback, preload and reader mode", async () => {
    const { runtime, renderer, context, log } = setup(
      [
        '[Background(image="$Bg")]',
        '[Effect(name="$fx")]',
        '[Sticker(id="$actor",text="$next",block="$off",delay=0)]',
        '[Dialog("name":"$actor")]hi',
        '[name="$next"]bye',
        '[Subtitle(text="$actor")]',
        '[Dialog(name="$ACTOR")]end',
      ],
      {
        actor: "Alice",
        next: "$actor",
        Bg: "forest",
        fx: "$other",
        other: "wrong",
        off: 0,
      },
    );
    const urls = collectContextAssetUrls(context).join("\n");
    expect(urls).toContain("forest.png");
    expect(urls).not.toContain("wrong");
    await runtime.start();
    expect(renderer.stickerCalls[0]).toMatchObject({
      id: "Alice",
      text: "$actor",
    });
    expect(renderer.lastDialogue.speaker).toBe("Alice");
    await runtime.advance();
    expect(renderer.lastDialogue.speaker).toBe("$actor");
    await runtime.advance();
    expect(renderer.subtitleText).toBe("Alice");
    expect(log()).toEqual([
      ["", "$actor"],
      ["Alice", "hi"],
      ["$actor", "bye"],
      ["", "Alice"],
      ["$ACTOR", "end"],
    ]);
    runtime.destroy();
  });

  it("ignores inherited image and multi properties in preload and the log", () => {
    const keys = ["image", "multi"];
    const previous = keys.map((key) =>
      Object.getOwnPropertyDescriptor(Object.prototype, key),
    );
    try {
      for (const key of keys)
        Object.defineProperty(Object.prototype, key, {
          configurable: true,
          writable: true,
          value: key === "image" ? "inherited" : true,
        });
      const script = [
        "[Background(x=1)]",
        '[Sticker(text="A")]',
        '[Sticker(text="B")]',
      ];
      expect(collectContextAssetUrls(createContext(script))).toEqual([]);
      expect(
        collectAllEntries(buildLogAll(parseStory(script).lines)),
      ).toHaveLength(2);
    } finally {
      keys.forEach((key, i) => {
        if (previous[i])
          Object.defineProperty(Object.prototype, key, previous[i]);
        else Reflect.deleteProperty(Object.prototype, key);
      });
    }
  });

  it("yields to a cancellable frame even if assets always finish in a microtask", async () => {
    const { runtime, renderer } = setup([
      '[Label(name="a")]',
      '[Image(image="foo")]',
      "[Dialog(bad)]missing wait",
      '[Warp(name="a")]',
    ]);
    renderer.frames.manual = true;
    let passes = 0;
    renderer.setImage = () => {
      if (++passes === 40) throw new Error("probe limit");
      const animation = createExecutionHandle(true);
      return Object.assign(animation, {
        assetsReady: Promise.resolve().then(() => animation.end()),
      });
    };
    const started = runtime.start();
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    const firstBatch = passes;
    expect(firstBatch).toBeGreaterThan(0);
    expect(firstBatch).toBeLessThan(40);
    await renderer.frames.advance(16);
    expect(passes).toBeGreaterThan(firstBatch);
    expect(passes).toBeLessThan(40);
    runtime.destroy();
    await started;
  });
});

describe("PC 2801 parameter conversion and dispatch", () => {
  it("checks boxed values before clearing the background", async () => {
    const { runtime, clear, show, onWarning } = setup(
      [
        '[BgEffect(name="rain",fade=NaN)]',
        '[BgEffect(name="rain",fade={$values:NaN})]',
        "[BgEffect(layer={$values:undefined})]",
        "[BgEffect(layer={$values:,})]",
        "[BgEffect(fade={$values:undefined})]",
        "[BgEffect(fadetime={$values:undefined})]",
        '[BgEffect(fadetime={$values:"\u00a01"})]',
        '[BgEffect(fadetime="\u00a01")]',
        '[BgEffect(layer={$values:null},fadetime={$values:" 1 \\u0000"})]',
        "[BgEffect(layer=1,fade=NaN)]",
        "[BgEffect(layer=2,fade={$values:NaN})]",
        '[BgEffect(name="rain",fade="$negative")]',
        "after",
      ],
      { negative: -Infinity },
    );
    await runtime.start();
    expect(show).toHaveBeenCalledTimes(3);
    for (let i = 1; i <= 3; i++)
      expect(show).toHaveBeenNthCalledWith(
        i,
        expect.objectContaining({ fade: true }),
      );
    expect(clear.mock.calls).toEqual([
      ["background", 0, 1000],
      ["background", 1, 0],
      ["background", 2, 0],
    ]);
    expect(onWarning.mock.calls.map(([w]) => w.lineNumber)).toEqual([
      3, 4, 5, 6, 7, 8,
    ]);
    runtime.destroy();
  });

  const loop = [
    '[Label(name="again")]',
    '[Decision(options="Repeat;Leave",values="1;2")]',
    '[Predicate(references="1")]',
    '[Warp(name="again")]',
    '[Predicate(references="2")]',
    '[name="A"]done',
  ];

  it("starts a fresh no-progress count when replacing the decision policy", async () => {
    const { runtime, renderer, onWarning } = setup(loop);
    renderer.frames.manual = true;
    let first = 0,
      other = 0;
    runtime.setDecisionPolicy(() => {
      first++;
      return 0;
    });
    const started = runtime.start();
    expect(first).toBe(16);
    for (let frame = 0; frame < 63; frame++) renderer.frames.step();
    expect(first).toBe(1024);
    runtime.setDecisionPolicy(() => (++other === 1 ? 0 : 1));
    renderer.frames.step();
    expect(other).toBe(2);
    renderer.frames.step();
    expect(renderer.lastDialogue.text).toBe("done");
    expect(onWarning).not.toHaveBeenCalled();
    runtime.destroy();
    await started;
  });

  it("resets the long-term count on seek installation, replacement and cancellation", async () => {
    const { runtime, renderer, onWarning } = setup(loop);
    renderer.frames.manual = true;
    let exits = 0;
    runtime.setDecisionPolicy(() => 0);
    const started = runtime.start();
    const yieldUntilLimit = () => {
      for (let frame = 0; frame < 63; frame++) renderer.frames.step();
      expect(runtime.getState()).toBe("waiting_timer");
    };
    yieldUntilLimit();
    const obsolete = runtime.seekToLine(6, new Map([[2, 0]]), vi.fn());
    renderer.frames.step();
    yieldUntilLimit();
    const cancel = runtime.seekToLine(6, new Map([[2, 0]]), vi.fn());
    obsolete();
    runtime.setDecisionPolicy(() => (++exits === 1 ? 0 : 1));
    renderer.frames.step();
    yieldUntilLimit();
    expect(exits).toBe(0);
    cancel();
    renderer.frames.step();
    expect(exits).toBe(2);
    expect(runtime.getDisplayedLineIndex()).toBe(6);
    expect(onWarning).not.toHaveBeenCalled();
    runtime.destroy();
    await started;
  });

  it("keeps the no-progress guard when reinstalling the same policy", async () => {
    const { runtime, renderer, onWarning } = setup(loop);
    renderer.frames.manual = true;
    const repeat = () => 0;
    runtime.setDecisionPolicy(repeat);
    const started = runtime.start();
    for (let frame = 0; frame < 64; frame++) {
      runtime.setDecisionPolicy(repeat);
      renderer.frames.step();
    }
    expect(runtime.getState()).toBe("error");
    expect(onWarning).toHaveBeenCalledWith(
      expect.objectContaining({
        detail: expect.stringContaining("Repeated warp"),
      }),
    );
    runtime.destroy();
    await started;
  });

  it.each([
    'Sticker(id="s",text="b",multi="1")',
    'Sticker(id="s",text="b",block="no")',
    'StickerTween(id="s",ato=1,join="1")',
    'StickerTween(id="s",ato=1,block="no")',
    'StickerTween(id="s",ato=1,isend="no")',
    'StickerClear(block="no")',
  ])("rejects invalid booleans before changing slots in %s", async (cmd) => {
    const { runtime, renderer, onWarning } = setup([
      '[Sticker(id="s",text="a",block=0,delay=0)]',
      `[${cmd}]`,
      "after",
    ]);
    const recycle = vi.spyOn(renderer, "clearStickers");
    await runtime.start();
    expect(runtime.getState()).toBe("error");
    expect(onWarning).toHaveBeenCalledWith(
      expect.objectContaining({
        detail: expect.stringContaining("Expected Boolean"),
      }),
    );
    expect(renderer.stickerCalls).toHaveLength(1);
    expect(renderer.stickerClearCalls).toHaveLength(0);
    expect(renderer.stickerTweenCalls).toHaveLength(0);
    expect(recycle).not.toHaveBeenCalled();
    runtime.destroy();
  });
  it.each([
    'ato="bad"',
    'rto=90,rfrom="bad"',
    'sto=1,sduration="bad"',
    "pto=null",
    'pto="1,2",pfrom=null',
    'pto="1,2",pduration="oops"',
  ])("aborts the entire tween when %s fails", async (params) => {
    const { runtime, renderer, onWarning } = setup([
      '[Sticker(id="s",text="a",block=0,delay=0)]',
      `[StickerTween(id="s",${params})]`,
      "after",
    ]);
    await runtime.start();
    expect(runtime.getState()).toBe("error");
    expect(renderer.stickerTweenCalls).toHaveLength(0);
    expect(onWarning).toHaveBeenCalledWith(
      expect.objectContaining({
        detail: expect.stringContaining("Invalid stickertween"),
      }),
    );
    runtime.destroy();
  });

  it("reads only active tween groups and keeps the native vector fallback", async () => {
    const { runtime, renderer, onWarning } = setup([
      '[Sticker(id="s",text="a",block=0,delay=0)]',
      '[StickerTween(id="s",pto="1,2,3",rfrom="bad",sduration="bad")]',
      "after",
    ]);
    await runtime.start();
    expect(renderer.stickerTweenCalls[0]?.position?.to).toEqual({ x: 0, y: 0 });
    expect(onWarning).not.toHaveBeenCalled();
    runtime.destroy();
  });

  it.each(['is_skippable="0"', 'is_autoable="1"', "key=null"])(
    "rejects invalid HEADER field %s as a unit",
    async (p) => {
      const script = [`[HEADER(is_tutorial=true,${p})]bad`, "after"];
      expect(parseStory(script).metadata).toEqual(parseStory("after").metadata);
      const { runtime, onWarning } = setup(script);
      await runtime.start();
      expect(onWarning).toHaveBeenCalledWith(
        expect.objectContaining({
          type: "invalid_parameter",
          detail: expect.stringContaining(p),
        }),
      );
      runtime.destroy();
    },
  );

  it.each(["1", '"$v"'])(
    "holds StickerClear(block=%s) for one click",
    async (block) => {
      const { runtime, renderer } = setup(
        [`[StickerClear(block=${block})]`, "after"],
        { v: 1 },
      );
      await runtime.start();
      expect(runtime.getDisplayedLineIndex()).toBeNull();
      expect(renderer.lastDialogue.text).toBe("");
      await runtime.advance();
      expect(runtime.getDisplayedLineIndex()).toBe(2);
      expect(renderer.lastDialogue.text).toBe("after");
      runtime.destroy();
    },
  );
  it.each(["NaN", "Infinity", "-Infinity"])(
    "reports a non-finite size as %s",
    async (value) => {
      const { runtime, onWarning } = setup([
        `[Subtitle(text="x",size=${value})]`,
      ]);
      await runtime.start();
      expect(onWarning).toHaveBeenCalledWith(
        expect.objectContaining({
          detail: expect.stringContaining(`size=${value}`),
        }),
      );
      runtime.destroy();
    },
  );

  it.each(["Sticker", "Subtitle"])(
    "validates %s before a seek reaches its target",
    async (cmd) => {
      for (const arg of [
        'x=-1,size="bad"',
        'size="24.5"',
        "alignment=null",
        'width="bad"',
        "size=NaN",
        "size={$values:undefined}",
      ]) {
        const { runtime, renderer, onWarning } = setup([
          `[${cmd}(id="s",text="x",${arg})]`,
          "after",
        ]);
        const updates: string[] = [];
        runtime.seekToLine(1, new Map(), (u) => updates.push(u.phase));
        await runtime.start();
        expect(runtime.getState(), arg).toBe("error");
        expect(updates).toEqual(["seeking", "missed"]);
        expect(runtime.getDisplayedLineIndex()).toBeNull();
        expect(renderer.stickerCalls).toEqual([]);
        expect(renderer.subtitleCalls).toEqual([]);
        expect(onWarning).toHaveBeenCalledWith(
          expect.objectContaining({
            detail: expect.stringContaining("Invalid"),
          }),
        );
        runtime.destroy();
      }
    },
  );
  it.each([
    ["null", 0],
    ['"1,024"', 1024],
  ] as const)("uses Single conversion for width=%s", async (arg, width) => {
    const { runtime, renderer } = setup([
      `[Sticker(id="s",text="x",block=0,delay=0,width=${arg})]`,
      `[Subtitle(text="y",width=${arg})]`,
    ]);
    await runtime.start();
    expect(renderer.stickerCalls[0]?.widthPx).toBe(width);
    expect(renderer.subtitleCalls[0]?.widthPx).toBe(width);
    runtime.destroy();
  });
  it.each(["\u2028", "\u2029"])(
    "preserves separators in parameters and trailing text",
    async (sep) => {
      const { runtime, renderer, log } = setup([
        `[Dialog(name="A${sep}B")]a${sep}b`,
      ]);
      await runtime.start();
      expect(renderer.lastDialogue).toMatchObject({
        speaker: `A${sep}B`,
        text: `a${sep}b`,
      });
      expect(log()).toEqual([[`A${sep}B`, `a${sep}b`]]);
      runtime.destroy();
    },
  );
});

describe("display parameter validation", () => {
  it.each([
    ['[Multiline(name=null,delay="bad",end="0")]X', "name"],
    ['[Multiline(delay="bad",end="0")]X', "delay"],
    ['[Multiline(end="0")]X', "end"],
    ["[Dialog(name=null)]X", "name"],
  ])(
    "rejects %s before rendering or announcing arrival",
    async (line, field) => {
      const { runtime, renderer, onWarning, log } = setup([line, "after"]);
      const update = vi.fn();
      runtime.seekToLine(1, new Map(), update);
      await runtime.start();
      expect(update.mock.calls.map(([event]) => event)).toEqual([
        { phase: "seeking", target: 1 },
        { phase: "missed", target: 1, reason: "error" },
      ]);
      expect(runtime.getState()).toBe("error");
      expect(runtime.getDisplayedLineIndex()).toBeNull();
      expect(renderer.dialogueTexts).toEqual([]);
      expect(onWarning).toHaveBeenCalledWith(
        expect.objectContaining({
          detail: expect.stringContaining(`${field}=`),
        }),
      );
      expect(log()).toEqual([["", "after"]]);
      runtime.destroy();
    },
  );

  it("checks even a later speaker before appending to a multiline run", async () => {
    const { runtime, renderer, log } = setup([
      '[Multiline(name="A")]one',
      "[Multiline(name=null,end=true)]invalid",
      "[Multiline(end=true)]two",
    ]);
    await runtime.start();
    await runtime.advance();
    expect(runtime.getState()).toBe("error");
    expect(renderer.lastDialogue.text).toBe("one");
    expect(runtime.getDisplayedLineIndex()).toBe(1);
    expect(log()).toEqual([["A", "onetwo"]]);
    runtime.destroy();
  });

  it("ignores bad subtitle multi but requires valid hidelog only in the reader", async () => {
    const { runtime, renderer, log } = setup([
      '[Subtitle(text="visible",multi="bad")]',
      '[Subtitle(text="screen",hidelog="bad")]',
      '[Sticker(id="s",text="sticker",hidelog="0")]',
    ]);
    const update = vi.fn();
    runtime.seekToLine(1, new Map(), update);
    await runtime.start();
    expect(update).toHaveBeenLastCalledWith({ phase: "reached", target: 1 });
    await runtime.advance();
    await runtime.advance();
    expect(renderer.subtitleCalls.map((x) => x.text)).toEqual([
      "visible",
      "screen",
    ]);
    expect(renderer.stickerCalls[0]?.text).toBe("sticker");
    expect(log()).toEqual([["", "visible"]]);
    runtime.destroy();
  });

  it.each([
    'x="bad"',
    'y="bad"',
    'width="bad"',
    'size="bad"',
    "alignment=null",
    'duration="bad"',
    'delay="bad"',
  ])("validates %s even for an empty translated sticker", async (field) => {
    const { runtime, renderer, onWarning } = setup([
      `[Sticker(id="s",text="{@missing}",${field})]`,
      "after",
    ]);
    await runtime.start();
    expect(runtime.getState()).toBe("error");
    expect(renderer.stickerCalls).toHaveLength(0);
    expect(onWarning).toHaveBeenCalledWith(
      expect.objectContaining({ detail: expect.stringContaining(field) }),
    );
    runtime.destroy();
  });

  it("preserves the empty subtitle, append and hide paths without reading layout", async () => {
    const { runtime, renderer, onWarning } = setup([
      '[Subtitle(text="",width="bad")]',
      '[Sticker(id="s",text="one",block=false)]',
      '[Sticker(id="s",text="two",multi=true,width="bad")]',
      '[Sticker(id="s",x="bad")]',
      "after",
    ]);
    await runtime.start();
    expect(renderer.subtitleClearCalls).toEqual([150]);
    expect(renderer.stickerCalls).toHaveLength(2);
    expect(renderer.stickerClearCalls).toHaveLength(1);
    expect(renderer.lastDialogue.text).toBe("after");
    expect(onWarning).not.toHaveBeenCalled();
    runtime.destroy();
  });

  it.each([
    ["RIGHT", "left"],
    ["Center", "left"],
    ["right", "right"],
    ["center", "center"],
  ])(
    "compares sticker and subtitle alignment %s ordinally",
    async (raw, expected) => {
      const { runtime, renderer } = setup([
        `[Sticker(id="s",text="one",alignment="${raw}",block=0)]`,
        `[Subtitle(text="two",alignment="${raw}")]`,
      ]);
      await runtime.start();
      expect(renderer.stickerCalls[0]?.alignment).toBe(expected);
      expect(renderer.subtitleCalls[0]?.alignment).toBe(expected);
      runtime.destroy();
    },
  );
});

describe("null decision parameters", () => {
  it.each([
    'options={$ref:"missing"},values="1;2"',
    'options=null,values="1;2"',
  ])("does not invent a branch for %s", async (params) => {
    const script = [`[Decision(${params})]`, "after"];
    const { runtime, renderer, onWarning } = setup(script);
    renderer.holdDecisions = true;
    await runtime.start();
    expect(renderer.decisionCalls).toHaveLength(0);
    expect(onWarning).toHaveBeenCalledWith(
      expect.objectContaining({
        detail: expect.stringContaining("Expected String"),
      }),
    );
    expect(renderer.lastDialogue.text).toBe("after");
    expect(buildLogAll(parseStory(script).lines).decisions.size).toBe(0);
    runtime.destroy();
  });
  const nullValues = [
    '[Decision(options="A;B",values=null)]',
    "[Predicate(references=1)]",
    "first",
    "[Predicate]",
    "end",
  ];
  it("shows choices before rejecting null values on selection", async () => {
    const { runtime, renderer, onWarning } = setup(nullValues);
    renderer.holdDecisions = true;
    const close = vi.spyOn(renderer, "settleDecision");
    const started = runtime.start();
    expect(runtime.getState()).toBe("waiting_decision");
    expect(renderer.decisionCalls).toEqual([
      { options: ["A", "B"], disabled: [false, false], values: [] },
    ]);
    expect(onWarning).not.toHaveBeenCalled();
    renderer.pickDecision({ optionIndex: 1, value: 0 });
    renderer.frames.step();
    await started;
    expect(close).toHaveBeenCalledTimes(1);
    expect(runtime.getState()).toBe("error");
    expect(runtime.getLogPosition().selections).toEqual([]);
    expect(renderer.dialogueTexts).toEqual([]);
    expect(onWarning).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "error",
        detail: "Invalid decision values=null. Expected String.",
      }),
    );
    runtime.destroy();
  });

  it("rejects null values on a policy pick before recording the choice", async () => {
    const { runtime, renderer, onWarning } = setup(nullValues);
    runtime.setDecisionPolicy(() => 1);
    await runtime.start();
    expect(runtime.getState()).toBe("error");
    expect(runtime.getLogPosition().selections).toEqual([]);
    expect(renderer.decisionCalls).toEqual([]);
    expect(renderer.dialogueTexts).toEqual([]);
    expect(onWarning).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "error",
        detail: "Invalid decision values=null. Expected String.",
      }),
    );
    runtime.destroy();
  });

  it("keeps the prior gate on an invalid predicate and distinguishes an empty string", async () => {
    const script = [
      '[Decision(options="A",values=1)]',
      "[Predicate(references=1)]",
      "[Predicate(references=null)]",
      "kept",
      '[Predicate(references="")]',
      "hidden",
      "[Predicate]",
      "after",
    ];
    const { runtime, renderer, log, onWarning } = setup(script);
    runtime.setDecisionPolicy(() => 0);
    await runtime.start();
    expect(renderer.lastDialogue.text).toBe("kept");
    expect(onWarning).toHaveBeenCalledWith(
      expect.objectContaining({
        detail: expect.stringContaining("references=null"),
      }),
    );
    expect(log()).toEqual([
      ["", "kept"],
      ["", "after"],
    ]);
    runtime.destroy();
  });
});

describe("one variable conversion before audio dispatch", () => {
  it("rejects the null dictionary and bad audio parameters before calling the backend", async () => {
    const invalid = [
      '[StopMusic($ref="missing")]',
      '[StopMusic(fadetime="bad")]',
      '[PlayMusic(key="m",crossfade="bad")]',
      '[PlayMusic(key="m",volume="bad")]',
      '[PlaySound(key="s",volume="$Missing")]',
      '[PlaySound(key="s",delay="bad")]',
      '[PlaySound(key="s",loop={$values:undefined})]',
      '[StopSound(key="s",fadetime="bad")]',
      '[MusicVolume(fadetime="bad",volume="bad")]',
      '[SoundVolume(channel="s",volume="bad")]',
    ];
    const audio = new FakeAudio();
    const onWarning = vi.fn();
    const runtime = new StoryRuntime(
      createContext([...invalid, "after"]),
      new FakeRenderer(),
      audio,
      { onWarning },
    );
    await runtime.start();
    expect(onWarning.mock.calls.map(([w]) => [w.type, w.lineNumber])).toEqual(
      invalid.map((_, i) => ["invalid_parameter", i + 1]),
    );
    expect(onWarning.mock.calls[8]?.[0].detail).toContain("fadetime=");
    expect(audio).toMatchObject({
      playMusicCalls: [],
      stopMusicCalls: [],
      playSoundCalls: [],
      stopSoundCalls: [],
      soundVolumeCalls: [],
      musicVolumeCalls: [],
    });
    expect(runtime.getDisplayedLineIndex()).toBe(invalid.length + 1);
    runtime.destroy();
  });

  it("uses exact values for channels and volume, folding only unresolved resource aliases", async () => {
    const context = createContext([
      '[PlaySound(key="$A",volume="$F")]',
      '[PlaySound(key={$values:"$A"})]',
      '[PlaySound(key="$X",channel={$values:"$A"})]',
      '[PlayMusic(key="$ALIAS",intro="$A")]',
      "after",
    ]);
    context.storyVariables = {
      A: "sound/upper",
      a: "sound/lower",
      F: 0.25,
      f: 0.75,
      X: "$A",
    };
    context.audioVariables = {
      a: "sound/lower",
      f: 0.75,
      x: "$A",
      alias: "sound/alias",
    };
    const audio = new FakeAudio();
    const renderer = new FakeRenderer();
    const runtime = new StoryRuntime(context, renderer, audio);
    expect(collectContextAssetUrls(context)).toEqual([
      "sound/upper.mp3",
      "sound/alias.mp3",
    ]);
    await runtime.start();
    expect(audio.playSoundCalls).toMatchObject([
      { key: "sound/upper", channel: "sound/upper", volume: 0.25 },
      { key: "$A", channel: "$A" },
      { key: "$A", channel: "$A" },
    ]);
    expect(audio.playMusicCalls).toMatchObject([
      { key: "sound/alias", intro: "sound/upper" },
    ]);
    expect(renderer.lastDialogue.text).toBe("after");
    runtime.destroy();
  });
});
