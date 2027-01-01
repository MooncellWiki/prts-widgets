import { describe, expect, it, vi } from "vitest";

import { loadContextByScript } from "@/engines/story-player/context";
import { parseStory } from "@/engines/story-player/parser";
import { collectContextAssetUrls } from "@/engines/story-player/preload";
import { StoryRuntime } from "@/engines/story-player/runtime";
import type {
  RuntimeWarning,
  StoryRenderer,
} from "@/engines/story-player/types";

import {
  createContext,
  FakeAudio,
  FakeRenderer,
} from "../helpers/runtimeFakes";

describe("StoryRuntime", () => {
  it("enters waiting_input on first dialogue", async () => {
    const renderer = new FakeRenderer();
    const runtime = new StoryRuntime(
      createContext(["[dialog]", '[name="A"]hello']),
      renderer,
      new FakeAudio(),
    );

    await runtime.start();

    expect(runtime.getState()).toBe("waiting_input");
    expect(renderer.lastDialogue).toEqual({ speaker: "A", text: "hello" });
  });

  it("starts the delay deadline on its first frame poll", async () => {
    const renderer = new FakeRenderer();
    renderer.frames.manual = true;
    const runtime = new StoryRuntime(
      createContext(["[Delay(time=1)]", '[name="A"]done']),
      renderer,
      new FakeAudio(),
    );

    const started = runtime.start();
    await renderer.frames.advance(16, 999);
    expect(runtime.getState()).toBe("waiting_timer");
    await renderer.frames.advance(1);
    await started;
    expect(runtime.getState()).toBe("waiting_input");
  });

  it("uses real time to start and release a delay when frame callbacks run late", async () => {
    const renderer = new FakeRenderer();
    renderer.frames.manual = true;
    const audio = new FakeAudio();
    const runtime = new StoryRuntime(
      createContext([
        "[delay(time=0.0625)]",
        '[playsound(key="cue")]',
        '[name="A"]done',
      ]),
      renderer,
      audio,
    );

    const started = runtime.start();
    // First poll runs at 80ms, so the deadline is 142.5ms.
    renderer.frames.step(48, 80);
    renderer.frames.step(72, 120);
    expect(runtime.getState()).toBe("waiting_timer");
    expect(audio.playSoundCalls).toHaveLength(0);

    renderer.frames.step(16, 144);
    expect(runtime.getState()).toBe("waiting_input");
    expect(audio.playSoundCalls).toHaveLength(1);
    await started;
    runtime.destroy();
  });

  it("releases a delay when real time crosses the deadline during its first poll", async () => {
    const renderer = new FakeRenderer();
    renderer.frames.manual = true;
    const runtime = new StoryRuntime(
      createContext(["[delay(time=0.0125)]", '[name="A"]done']),
      renderer,
      new FakeAudio(),
    );

    const started = runtime.start();
    const readRealtimeMs = vi.fn().mockReturnValueOnce(80).mockReturnValue(93);
    renderer.frames.step(48, readRealtimeMs);
    expect(runtime.getState()).toBe("waiting_input");
    expect(renderer.lastDialogue?.speaker).toBe("A");
    await started;
    runtime.destroy();
  });

  it("scales delay once by animateRatio and yields a frame for zero", async () => {
    const renderer = new FakeRenderer();
    renderer.frames.manual = true;
    const audio = new FakeAudio();
    const stopMusic = vi.spyOn(audio, "stopMusic");
    const runtime = new StoryRuntime(
      createContext([
        "[delay(time=2)]",
        "[stopmusic]",
        "[delay(time=0)]",
        '[name="A"]done',
      ]),
      renderer,
      audio,
      { animateRatio: 0.25 },
    );

    const started = runtime.start();
    await renderer.frames.advance(16, 499);
    expect(stopMusic).not.toHaveBeenCalled();
    await renderer.frames.advance(1);
    expect(stopMusic).toHaveBeenCalledExactlyOnceWith(0);
    expect(runtime.getState()).toBe("waiting_timer");
    await renderer.frames.advance(16);
    await started;
    expect(runtime.getState()).toBe("waiting_input");
  });

  it.each([
    { time: "true", beforeDeadline: [16, 999] },
    { time: '"1e1"', beforeDeadline: [16, 9999] },
    { time: '"1,000"', beforeDeadline: [16, 999_999] },
    { time: '"$half"', beforeDeadline: [16, 499] },
    { time: ".5", beforeDeadline: [16, 499] },
    { time: "2.", beforeDeadline: [16, 1999] },
    { time: '"abc"', beforeDeadline: [] },
  ])("converts delay(time=$time)", async ({ time, beforeDeadline }) => {
    const renderer = new FakeRenderer();
    renderer.frames.manual = true;
    const context = createContext([`[delay(time=${time})]`, '[name="A"]done']);
    context.audioVariables = { half: 0.5 };
    const runtime = new StoryRuntime(context, renderer, new FakeAudio());

    const started = runtime.start();
    await renderer.frames.advance(...beforeDeadline);
    expect(runtime.getState()).toBe("waiting_timer");
    await renderer.frames.advance(1);
    await started;
    expect(runtime.getState()).toBe("waiting_input");
  });

  it("resets auto play mode when clicked while a delay blocks, without interrupting it", async () => {
    const renderer = new FakeRenderer();
    renderer.frames.manual = true;
    const runtime = new StoryRuntime(
      createContext(["[delay(time=2)]", "[delay(time=3)]", '[name="A"]done']),
      renderer,
      new FakeAudio(),
    );

    runtime.setAutoPlayMode("quick_play");
    const startPromise = runtime.start();

    // quick_play 的 animateRatio=0 把第一条 delay 折叠成 0ms。
    expect(runtime.getState()).toBe("waiting_timer");

    await runtime.advance();

    // 点击不能打断等待（native OnClickPress 不触碰阻塞执行器），但必须
    // 把模式重置为 default，让之后入队的 delay 恢复真实时长。
    expect(runtime.getState()).toBe("waiting_timer");
    expect(runtime.getAutoPlayState().mode).toBe("default");

    await renderer.frames.advance(16);
    await renderer.frames.advance(16, 2999);
    expect(runtime.getState()).toBe("waiting_timer");
    await renderer.frames.advance(1);
    await startPromise;

    expect(runtime.getState()).toBe("waiting_input");
  });

  it("keeps theater presses inert while a delay blocks", async () => {
    const renderer = new FakeRenderer();
    renderer.frames.manual = true;
    const runtime = new StoryRuntime(
      createContext(["[theater]", "[delay(time=2)]"]),
      renderer,
      new FakeAudio(),
    );

    const startPromise = runtime.start();

    expect(runtime.getState()).toBe("waiting_timer");
    expect(runtime.getAutoPlayState().mode).toBe("button_auto");

    await runtime.advance();

    // theater 模式下 native OnClickPress 整体早退，连模式重置都不做。
    expect(runtime.getState()).toBe("waiting_timer");
    expect(runtime.getAutoPlayState().mode).toBe("button_auto");

    await renderer.frames.advance(16, 2000);
    await startPromise;

    // 脚本尾部的隐式 endtip 在 button_auto 下阻塞，与点击无关。
    expect(runtime.getState()).toBe("waiting_input");
  });

  it("uses native defaults for bare theater and restores manual input on exit", async () => {
    const renderer = new FakeRenderer();
    const runtime = new StoryRuntime(
      createContext([
        "[theater]",
        '[name="A"]auto',
        "[theater(mode=false)]",
        '[name="B"]manual',
      ]),
      renderer,
      new FakeAudio(),
    );

    await runtime.start();
    await renderer.frames.advance(161, 16, 1619);
    expect(renderer.lastDialogue).toEqual({ speaker: "A", text: "auto" });
    await renderer.frames.advance(1, 16, 16);

    expect(runtime.getState()).toBe("waiting_input");
    expect(renderer.lastDialogue).toEqual({ speaker: "B", text: "manual" });

    // Theater mode swallows clicks; once it exits a click advances again.
    const advancing = runtime.advance();
    await renderer.frames.advance(16, 16, 16, 200);
    await advancing;
    expect(runtime.getState()).toBe("finished");
  });

  it.each([
    ",",
    "0",
    "\u00850\u0085",
    "\u00000\u0000",
    "/* before, including = */ false",
    "null",
    "undefined",
    '" FALSE "',
    '"$manual"',
    '"\\u0066alse"',
  ])(
    "restores manual input after converting theater(mode=%s)",
    async (mode) => {
      const context = createContext([
        "[theater]",
        `[theater(mode=${mode})]`,
        '[name="A"]manual',
      ]);
      context.audioVariables = { manual: false };
      const runtime = new StoryRuntime(
        context,
        new FakeRenderer(),
        new FakeAudio(),
      );

      await runtime.start();

      expect(runtime.isTheaterMode()).toBe(false);
      expect(runtime.getAutoPlayState().mode).toBe("default");
      expect(runtime.getState()).toBe("waiting_input");
      runtime.destroy();
    },
  );

  it.each([
    "true/* after, including () */",
    "NaN",
    "\u0085NaN\u0085",
    "Infinity",
    "-Infinity",
    '"\\u0074rue"',
    '"\\fTrue\\f"',
    '"\\u0000True\\u0000"',
  ])("enables theater after converting mode %s", async (mode) => {
    const renderer = new FakeRenderer();
    const runtime = new StoryRuntime(
      createContext([`[theater(mode=${mode})]`, '[name="A"]auto']),
      renderer,
      new FakeAudio(),
    );

    await runtime.start();

    expect(runtime.isTheaterMode()).toBe(true);
    expect(runtime.getAutoPlayState().mode).toBe("button_auto");
    expect(runtime.getState()).toBe("waiting_input");
    runtime.destroy();
  });

  it("skips a syntactically missing theater mode before boolean conversion", async () => {
    const renderer = new FakeRenderer();
    const onWarning = vi.fn();
    const runtime = new StoryRuntime(
      createContext(["[theater(mode=)]", '[name="A"]after']),
      renderer,
      new FakeAudio(),
      { onWarning },
    );
    await runtime.start();
    expect(runtime.isTheaterMode()).toBe(false);
    expect(renderer.lastDialogue.text).toBe("after");
    expect(onWarning).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "invalid_parameter",
        command: "theater",
      }),
    );
    runtime.destroy();
  });

  it.each(['""', '"0"', '"$missing"', '"NaN"', '"Infinity"', '"undefined"'])(
    "fails playback before enabling theater for invalid mode %s",
    async (mode) => {
      const renderer = new FakeRenderer();
      const onWarning = vi.fn();
      const runtime = new StoryRuntime(
        createContext([`[theater(mode=${mode})]`, '[name="A"]never shown']),
        renderer,
        new FakeAudio(),
        { onWarning },
      );

      await runtime.start();

      expect(runtime.getState()).toBe("error");
      expect(runtime.isTheaterMode()).toBe(false);
      expect(runtime.getAutoPlayState().mode).toBe("default");
      expect(renderer.dialogueTexts).toEqual([]);
      expect(onWarning).toHaveBeenCalledWith(
        expect.objectContaining({
          detail: "theater: invalid mode",
          type: "error",
        }),
      );
      runtime.destroy();
    },
  );

  it("resets a running auto play on an unpaired theater exit", async () => {
    // Native SetTheaterMode(false) executes unconditionally: without a saved
    // auto status (_SetTheaterModeStatus !m_needResumeAutoStatus branch) it
    // does _StopAutoClick() + set_autoPlayMode(DEFAULT), so a lone
    // [theater(mode=false)] drops the player out of auto play instead of
    // being a no-op (corpus: act25side/level_act25side_02_beg.txt:616).
    const renderer = new FakeRenderer();
    const runtime = new StoryRuntime(
      createContext([
        '[name="A"]hi',
        "[theater(mode=false)]",
        '[name="B"]next',
      ]),
      renderer,
      new FakeAudio(),
    );

    await runtime.start();
    runtime.setAutoPlayMode("button_auto");

    // Auto-advance past "hi" (1.5s + 2 chars * 0.03s), through the unpaired
    // theater exit, onto "next".
    await renderer.frames.advance(16, 16, 1560, 16, 16);

    expect(runtime.getAutoPlayState().mode).toBe("default");
    expect(renderer.lastDialogue).toEqual({ speaker: "B", text: "next" });
    expect(runtime.getState()).toBe("waiting_input");

    // Auto was reset to manual: "next" no longer auto-advances.
    await renderer.frames.advance(1620, 16, 16);
    expect(renderer.lastDialogue).toEqual({ speaker: "B", text: "next" });
    expect(runtime.getState()).toBe("waiting_input");
  });

  it("resets a running quick play on an unpaired theater exit", async () => {
    // Same branch as the button_auto case above: with no saved status the
    // exit lands on set_autoPlayMode(DEFAULT) regardless of which auto mode
    // was running when the lone [theater(mode=false)] fired.
    const renderer = new FakeRenderer();
    const runtime = new StoryRuntime(
      createContext([
        '[name="A"]hi',
        "[theater(mode=false)]",
        '[name="B"]next',
      ]),
      renderer,
      new FakeAudio(),
    );

    await runtime.start();
    runtime.setAutoPlayMode("quick_play");

    // Entering quick play clicks past the finished "hi" immediately.
    await renderer.frames.advance(16, 16);

    expect(runtime.getAutoPlayState().mode).toBe("default");
    expect(renderer.lastDialogue).toEqual({ speaker: "B", text: "next" });
    expect(runtime.getState()).toBe("waiting_input");

    // Quick play did not survive the unpaired exit: no further advancing.
    await renderer.frames.advance(2000, 16, 16);
    expect(renderer.lastDialogue).toEqual({ speaker: "B", text: "next" });
    expect(runtime.getState()).toBe("waiting_input");
  });

  it("cancels the preceding line's auto click when theater exits", async () => {
    const renderer = new FakeRenderer();
    renderer.frames.manual = true;
    const runtime = new StoryRuntime(
      createContext(['[name="A"]a', "[theater(mode=false)]", '[name="B"]next']),
      renderer,
      new FakeAudio(),
    );

    runtime.setAutoPlayMode("button_auto");
    await runtime.start();
    // Finish typing and arm A's 1530ms auto-click timer.
    await renderer.frames.advance(41, 16);
    expect(renderer.lastDialogue).toEqual({ speaker: "A", text: "a" });

    const advancing = runtime.advance();
    await renderer.frames.advance(1530, 16);
    await advancing;
    expect(runtime.getDisplayedLineIndex()).toBe(3);

    // Re-enabling auto cannot fire the old timer while B is still typing.
    runtime.setAutoPlayMode("button_auto");
    await renderer.frames.advance(16);
    expect(renderer.lastDialogue).toEqual({ speaker: "B", text: "" });
  });

  it("starts and releases theater's auto click using real time during frame polls", async () => {
    const renderer = new FakeRenderer();
    renderer.frames.manual = true;
    const runtime = new StoryRuntime(
      createContext([
        "[theater]",
        '[name="A"]a',
        "[theater(mode=false)]",
        '[name="B"]next',
      ]),
      renderer,
      new FakeAudio(),
    );

    await runtime.start();
    renderer.frames.step(41, 50);
    // The frame starts at 57ms, but the first delay poll runs at 100ms.
    renderer.frames.step(16, 100);
    renderer.frames.step(1543, 1600);
    renderer.frames.step(16, 1629);
    expect(runtime.getState()).toBe("waiting_input");

    // Real time reaches the deadline while the frame timestamp is still 1629ms.
    renderer.frames.step(13, 1630);
    expect(runtime.getState()).toBe("waiting_input");
    renderer.frames.step(1, 1631);
    expect(runtime.getState()).toBe("running");
    expect(runtime.getDisplayedLineIndex()).toBe(2);

    renderer.frames.step(1, 1632);
    expect(runtime.getDisplayedLineIndex()).toBe(4);
    expect(runtime.getAutoPlayState().mode).toBe("default");
    runtime.destroy();
  });

  it("observes an auto click deadline crossed within the first delay poll", async () => {
    const renderer = new FakeRenderer();
    renderer.frames.manual = true;
    const runtime = new StoryRuntime(
      createContext(['[name="A"]a', '[name="B"]next']),
      renderer,
      new FakeAudio(),
    );

    runtime.setAutoPlayMode("quick_play");
    runtime.setAutoPlaySpeedLevel(3);
    await runtime.start();
    renderer.frames.step(2);
    // Quick play level 3 waits 25ms. The two reads straddle that deadline.
    const readRealtimeMs = vi.fn().mockReturnValueOnce(20).mockReturnValue(45);
    renderer.frames.step(16, readRealtimeMs);
    expect(runtime.getState()).toBe("waiting_input");

    renderer.frames.step(16, 46);
    expect(runtime.getState()).toBe("running");
    expect(readRealtimeMs).toHaveBeenCalledTimes(2);
    runtime.destroy();
  });

  it("restores the saved mode and both speed levels on a paired theater exit", async () => {
    // _SetTheaterModeStatus enter saves autoPlayModeCache + btnAutoModeCache
    // and zeroes the button level; the exit puts both back, mapping a cached
    // QUICK_PLAY to DEFAULT.
    const runtime = new StoryRuntime(
      createContext(["[theater]", "[theater(mode=false)]", '[name="B"]manual']),
      new FakeRenderer(),
      new FakeAudio(),
    );
    runtime.setAutoPlayMode("button_auto");
    runtime.setAutoPlaySpeedLevel(2);
    runtime.setAutoPlayMode("quick_play");
    runtime.setAutoPlaySpeedLevel(1);

    await runtime.start();

    expect(runtime.getAutoPlayState()).toEqual({
      buttonSpeedLevel: 2,
      mode: "default",
      quickSpeedLevel: 1,
    });
  });

  it("re-saves the theater's own button auto on a nested theater enter", async () => {
    // _SaveAutoStatus runs on every SetTheaterMode(true): the second enter
    // caches BUTTON_AUTO at level 0, so the exit leaves the story in auto
    // even though it started in manual.
    const runtime = new StoryRuntime(
      createContext([
        "[theater]",
        "[theater]",
        "[theater(mode=false)]",
        '[name="B"]next',
      ]),
      new FakeRenderer(),
      new FakeAudio(),
    );

    await runtime.start();

    expect(runtime.isTheaterMode()).toBe(false);
    expect(runtime.getAutoPlayState()).toMatchObject({
      buttonSpeedLevel: 0,
      mode: "button_auto",
    });
  });

  it("pins public mode changes to button auto inside theater", async () => {
    // Native hides the HUD during theater. Web still exposes the mode picker
    // and Log All's switch to manual; landing in manual would strand the
    // story, since theater swallows every click.
    const renderer = new FakeRenderer();
    const runtime = new StoryRuntime(
      createContext([
        "[theater]",
        '[name="A"]一',
        '[name="A"]二',
        "[theater(mode=false)]",
        '[name="B"]三',
      ]),
      renderer,
      new FakeAudio(),
    );

    await runtime.start();
    expect(runtime.isTheaterMode()).toBe(true);

    runtime.setAutoPlayMode("default");
    expect(runtime.getAutoPlayState().mode).toBe("button_auto");
    runtime.setAutoPlayMode("quick_play");
    expect(runtime.getAutoPlayState().mode).toBe("button_auto");

    // Still auto-advancing: "一" (1.5s + 0.03s) hands over to "二".
    await renderer.frames.advance(41, 16, 1530, 16, 16, 41);
    expect(renderer.lastDialogue).toEqual({ speaker: "A", text: "二" });
  });

  it("auto-advances after the native button-auto delay and stops at endtip", async () => {
    const renderer = new FakeRenderer();
    const runtime = new StoryRuntime(
      createContext(['[name="A"]hi', '[name="B"]next']),
      renderer,
      new FakeAudio(),
    );

    await runtime.start();
    runtime.setAutoPlayMode("button_auto");
    expect(runtime.getAutoPlayState().mode).toBe("button_auto");

    await renderer.frames.advance(16, 16, 1559);
    expect(renderer.lastDialogue).toEqual({ speaker: "A", text: "hi" });
    await renderer.frames.advance(1, 16, 16, 161);
    expect(renderer.lastDialogue).toEqual({ speaker: "B", text: "next" });

    await renderer.frames.advance(16, 1620, 16, 16);
    expect(runtime.getAutoPlayState().mode).toBe("default");
    expect(runtime.getState()).toBe("waiting_input");
  });

  it("bills rich-text tag characters in the auto-play wait", async () => {
    const renderer = new FakeRenderer();
    const runtime = new StoryRuntime(
      createContext(['[name="A"]<color=#ff0000>hi</color>', '[name="B"]next']),
      renderer,
      new FakeAudio(),
    );

    await runtime.start();
    runtime.setAutoPlayMode("button_auto");

    // RaiseAutoClick(typeWriter.messageLength) takes the raw, still
    // marked-up string: 1.5s + 25 chars * 0.03s, not 2 visible chars.
    await renderer.frames.advance(16, 16, 2249);
    expect(renderer.lastDialogue.speaker).toBe("A");
    await renderer.frames.advance(1, 16, 16);
    expect(renderer.lastDialogue.speaker).toBe("B");
  });

  it.each(["[Dialog]<b></b>", '[sticker(id="a",text="instant",delay=0)]'])(
    "delivers the auto click after %s enters its wait",
    async (line) => {
      const renderer = new FakeRenderer();
      const runtime = new StoryRuntime(
        createContext([line, '[name="B"]next']),
        renderer,
        new FakeAudio(),
      );

      runtime.setAutoPlayMode("button_auto");
      await runtime.start();

      expect(runtime.getState()).toBe("waiting_input");
      await renderer.frames.advance(16, 16, 1710, 16, 16);
      expect(runtime.getDisplayedLineIndex()).toBe(2);
      runtime.destroy();
    },
  );

  it("lets the first click finish a zero-delay multiline before its update", async () => {
    const renderer = new FakeRenderer();
    renderer.frames.manual = true;
    const runtime = new StoryRuntime(
      createContext(["[multiline(delay=0)]instant", '[name="B"]next']),
      renderer,
      new FakeAudio(),
      { typingIntervalMs: 40 },
    );

    await runtime.start();
    expect(renderer.lastDialogue.text).toBe("");
    await runtime.advance();
    expect(renderer.lastDialogue.text).toBe("instant");
    expect(runtime.getDisplayedLineIndex()).toBe(1);
    const advance = runtime.advance();
    await renderer.frames.advance(16, 16);
    await advance;
    expect(runtime.getDisplayedLineIndex()).toBe(2);
    runtime.destroy();
  });

  it("schedules the auto wait when the last character appears", async () => {
    const renderer = new FakeRenderer();
    renderer.frames.manual = true;
    const runtime = new StoryRuntime(
      createContext(['[name="A"]ab', '[name="B"]next']),
      renderer,
      new FakeAudio(),
    );
    runtime.setAutoPlayMode("button_auto");
    await runtime.start();

    renderer.frames.step(80);
    expect(renderer.lastDialogue.text).toBe("a");
    renderer.frames.step(1); // last glyph and the first WaitUntil
    await renderer.frames.advance(16, 1559);
    expect(renderer.lastDialogue).toEqual({ speaker: "A", text: "ab" });
    await renderer.frames.advance(1, 16, 16);
    expect(renderer.lastDialogue.speaker).toBe("B");
    runtime.destroy();
  });

  it("lays out an endtip without the overflow widening", async () => {
    const renderer = new FakeRenderer();
    const runtime = new StoryRuntime(
      createContext(['[name="A"]hi', "[endtip]完"]),
      renderer,
      new FakeAudio(),
    );

    await runtime.start();
    runtime.setAutoPlayMode("button_auto");
    await renderer.frames.advance(16, 16, 1560, 16, 16, 16);

    // _ExecuteEndtip never calls _TryExpandMessageWidthOnOverflow.
    expect(renderer.lastDialogue).toEqual({ speaker: "", text: "完" });
    expect(renderer.dialogueLayouts.at(-1)).toEqual({
      executor: "endtip",
      text: "完",
    });
  });

  it("uses the selected auto speed and manual input disables auto mode", async () => {
    const renderer = new FakeRenderer();
    renderer.frames.manual = true;
    const runtime = new StoryRuntime(
      createContext(['[name="A"]abcd', '[name="B"]next']),
      renderer,
      new FakeAudio(),
    );

    runtime.setAutoPlayMode("button_auto");
    runtime.setAutoPlaySpeedLevel(1);
    await runtime.start();
    expect(runtime.getAutoPlayState().buttonSpeedLevel).toBe(1);

    // Four glyphs at 10ms, then 500ms + 4 * 15ms at the selected speed.
    await renderer.frames.advance(41, 16, 559);
    expect(renderer.lastDialogue).toEqual({ speaker: "A", text: "abcd" });
    await renderer.frames.advance(1, 16, 16, 41);
    expect(renderer.lastDialogue).toEqual({ speaker: "B", text: "next" });

    const advance = runtime.advance();
    await renderer.frames.advance(16, 16, 16, 200);
    await advance;
    expect(runtime.getAutoPlayState().mode).toBe("default");
  });

  it("quick mode emits an immediate click and keeps the pending wait on a gear change", async () => {
    const renderer = new FakeRenderer();
    const runtime = new StoryRuntime(
      createContext(['[name="A"]first', '[name="B"]second']),
      renderer,
      new FakeAudio(),
    );

    await runtime.start();
    runtime.setAutoPlayMode("quick_play");
    await renderer.frames.advance(16, 16, 61, 16);
    expect(renderer.lastDialogue).toEqual({ speaker: "B", text: "second" });

    runtime.setAutoPlaySpeedLevel(3);
    expect(runtime.getAutoPlayState()).toMatchObject({
      mode: "quick_play",
      quickSpeedLevel: 3,
    });
    // "second" queued a 200ms wait on quick level 0.
    await renderer.frames.advance(199);
    expect(runtime.getAutoPlayState().mode).toBe("quick_play");
    await renderer.frames.advance(1, 16, 16);
    expect(runtime.getAutoPlayState().mode).toBe("default");
  });

  it("plays the EP10 video-only story and finishes when the movie ends", async () => {
    const renderer = new FakeRenderer();
    renderer.frames.manual = true;
    const context = createContext([
      '[HEADER(key="title_test", is_skippable=true, fit_mode="BLACK_MASK",is_video_only=true)]',
      "[stopmusic]",
      '[Background(image="bg_black",screenadapt="coverall")]',
      '[playMusic(intro="$empty",key="$empty")]',
      '[Video(res="video/main_10/main_10_enter.mp4")]',
    ]);
    context.storyMetadata = parseStory(context.script).metadata;
    const runtime = new StoryRuntime(context, renderer, new FakeAudio());

    const started = runtime.start();
    await renderer.frames.advance(16);
    expect(runtime.getState()).toBe("waiting_video");
    expect(renderer.videoCalls).toEqual([
      "https://torappu.prts.wiki/assets/video/main_10/main_10_enter.mp4",
    ]);

    renderer.finishVideo();
    await renderer.frames.advance(16, 16, 16, 200);
    await started;
    expect(runtime.getState()).toBe("finished");
    expect(renderer.videoStopped).toBe(true);
  });

  it("treats a bracketed key=value tag as an empty dialog line", async () => {
    const renderer = new FakeRenderer();
    const warnings: RuntimeWarning[] = [];
    const runtime = new StoryRuntime(
      createContext(["[Delay=2]", '[name="A"]ok']),
      renderer,
      new FakeAudio(),
      { onWarning: (warning) => warnings.push(warning) },
    );

    await runtime.start();

    // `[Delay=2]` matches the parser's group-4 fallback, so it becomes a dialog
    // command with param {Delay: 2} and no content -- which hides the box and
    // returns false. It is not the delay command and it does not pause.
    expect(warnings).toEqual([]);
    expect(renderer.lastDialogue).toEqual({ speaker: "A", text: "ok" });
    expect(runtime.getState()).toBe("waiting_input");
  });

  it("finishes auto play without an empty endtip after GotoPage", async () => {
    const renderer = new FakeRenderer();
    renderer.frames.manual = true;
    const onWarning = vi.fn();
    const runtime = new StoryRuntime(
      createContext([
        '[GotoPage(dest="mission",waitForSignal="mission_routed")]',
      ]),
      renderer,
      new FakeAudio(),
      { onWarning },
    );
    runtime.setAutoPlayMode("button_auto");
    const started = runtime.start();
    await renderer.frames.advance(16, 200);
    await started;
    expect(runtime.getState()).toBe("finished");
    expect(renderer.dialogueLayouts).toEqual([]);
    expect(onWarning).not.toHaveBeenCalled();
    runtime.destroy();
  });

  it("skips endtip entirely in manual mode", async () => {
    const renderer = new FakeRenderer();
    const runtime = new StoryRuntime(
      createContext(['[name="A"]ok', "[endtip]tip"]),
      renderer,
      new FakeAudio(),
    );

    await runtime.start();
    const advancing = runtime.advance();
    await renderer.frames.advance(16, 16, 16, 200);
    await advancing;

    // shouldProcessEndtip is false unless button-auto or quick-play is running,
    // and a click drops back to manual mode anyway, so the executor returns
    // without touching the dialog box and the story ends.
    expect(runtime.getState()).toBe("finished");
    expect(renderer.lastDialogue).toEqual({ speaker: "A", text: "ok" });
  });

  it.each(["click", "update"] as const)(
    "finishes the empty endtip's typewriter on the first %s",
    async (action) => {
      const renderer = new FakeRenderer();
      renderer.frames.manual = true;
      const runtime = new StoryRuntime(
        createContext([""]),
        renderer,
        new FakeAudio(),
        { typingIntervalMs: 40 },
      );

      runtime.setAutoPlayMode("button_auto");
      await runtime.start();

      expect(runtime.getState()).toBe("waiting_input");
      expect(runtime.getAutoPlayState().mode).toBe("default");
      expect(renderer.lastDialogue).toEqual({ speaker: "", text: "" });
      expect(renderer.dialogueLayouts.at(-1)).toEqual({
        executor: "endtip",
        text: "",
      });
      const finishTyping = {
        click: () => runtime.advance(),
        update: () => renderer.frames.step(16),
      };
      await finishTyping[action]();
      expect(runtime.getState()).toBe("waiting_input");

      const advance = runtime.advance();
      await renderer.frames.advance(16, 16, 16, 200);
      await advance;
      expect(runtime.getState()).toBe("finished");
      runtime.destroy();
    },
  );

  it("plays a video whose res carries no .mp4 extension", async () => {
    const renderer = new FakeRenderer();
    const warnings: RuntimeWarning[] = [];
    const runtime = new StoryRuntime(
      createContext(['[video(res="video/act15side/IW01")]', '[name="A"]after']),
      renderer,
      new FakeAudio(),
      { onWarning: (warning) => warnings.push(warning) },
    );

    const startPromise = runtime.start();
    await Promise.resolve();

    // IsMp4VideoPath has no call sites; the extension gates nothing.
    expect(renderer.videoCalls).toEqual([
      "https://torappu.prts.wiki/assets/video/act15side/iw01",
    ]);
    expect(warnings).toEqual([]);

    renderer.finishVideo();
    await startPromise;
  });

  it("warns and plays nothing when video has neither url nor res", async () => {
    const renderer = new FakeRenderer();
    const warnings: RuntimeWarning[] = [];
    const runtime = new StoryRuntime(
      createContext(["[video]", '[name="A"]after']),
      renderer,
      new FakeAudio(),
      { onWarning: (warning) => warnings.push(warning) },
    );

    await runtime.start();

    expect(renderer.videoCalls).toEqual([]);
    expect(warnings).toEqual([
      expect.objectContaining({
        detail: "video: no url or res",
        type: "invalid_parameter",
      }),
    ]);
  });

  it.each(['{"x":1,"name":"","y":2}', "[new Date(0)]"])(
    "shows and preloads the outer effect with meta=%s",
    async (meta) => {
      const context = createContext([
        `[BgEffect(name="rain",meta=${meta})]`,
        '[name="A"]after',
      ]);
      const renderer = new FakeRenderer();
      const show = vi.spyOn(renderer, "showBattleEffect");
      const clear = vi.spyOn(renderer, "resetBattleEffects");
      const runtime = new StoryRuntime(context, renderer, new FakeAudio());
      await runtime.start();
      const url = expect.stringContaining("/background/rain.avgfx.tar");
      expect(collectContextAssetUrls(context)).toContainEqual(url);
      expect(show).toHaveBeenCalledWith(expect.objectContaining({ url }));
      expect(clear).not.toHaveBeenCalled();
      runtime.destroy();
    },
  );

  it.each([
    ['[BgEffect(layer="bad")]', "layer"],
    ["[BgEffect(layer=2147483648)]", "layer"],
    ['[BgEffect(name="rain",layer="-2147483649")]', "layer"],
    ['[Effect(name="spark",layer="invalid")]', "layer"],
    ['[BgEffect(layer="$invalidLayer")]', "layer"],
    ["[BgEffect(name=null)]", "name"],
    ['[BgEffect(name="$invalid",layer=1)]', "name"],
    ["[Effect(name=Infinity)]", "name"],
    ['[BgEffect(fade="NaN")]', "fade"],
    ['[BgEffect(fade="$badScale")]', "fade"],
    ['[BgEffect(fade="1",fadetime="bad")]', "fade"],
    ['[BgEffect(layer=1,fadetime="1e40")]', "fadetime"],
    ['[BgEffect(name="rain",delay="bad")]', "delay"],
    ['[BgEffect(name="rain",x=" ")]', "x"],
    ['[BgEffect(name="rain",x="\\u00a02\\u00a0")]', "x"],
    ['[BgEffect(name="rain",y="$invalidLayer")]', "y"],
    ['[BgEffect(name="rain",flip="1.0")]', "flip"],
    ['[BgEffect(name="rain",xto=2147483648)]', "xto"],
    ['[BgEffect(name="rain",yto="2.5")]', "yto"],
    ['[BgEffect(name="rain",movedelay="bad")]', "movedelay"],
    ['[BgEffect(name="rain",movetime="bad")]', "movetime"],
    ['[Effect(name="spark",delay=1e40)]', "delay"],
    ['[Effect(name="spark",rox="bad",roy="bad")]', "rox"],
    ['[Effect(name="spark",roy="bad")]', "roy"],
    ['[Effect(name="spark",roz="bad")]', "roz"],
    ['[Effect(name="spark",duration="Infinity")]', "duration"],
    ['[Effect(name="spark",xto=1,yto=2,movedelay=NaN)]', "movedelay"],
    ['[Effect(name="spark",movetime="bad")]', "movetime"],
    ['[Effect(xto="bad")]', "xto"],
    ['[BgEffect("layer"="bad")]', "layer"],
    ['[BgEffect(name="rain","movetime"="bad",layer=1)]', "movetime"],
    ["[BgEffect(bogus)]", "arguments"],
    ['[BgEffect("layer=1)]', "arguments"],
    ["[BgEffect(,)]", "arguments"],
    ["[BgEffect(name=)]", "arguments"],
    ['[BgEffect(name="rain" "layer"=1)]', "arguments"],
    ['[BgEffect(x:1 "name":"rain")]', "arguments"],
    ['[Effect("name":spark)]', "arguments"],
    ['[BgEffect("name":"rain","fade":True)]', "arguments"],
    ['[BgEffect("lay\\qer"=1)]', "arguments"],
    ['[BgEffect(name="rain",meta={"name":"","x":bad})]', "arguments"],
    ['[BgEffect(name="rain","name":"","x":1e309)]', "arguments"],
    ['[BgEffect("name":"snow",meta=9223372036854775808)]', "arguments"],
    ["[BgEffect(meta={n:-9223372036854775809})]", "arguments"],
    ['[BgEffect("$ref":1)]', "arguments"],
    ['[BgEffect(meta={$ref:"2026-01-01T00:00:00Z"})]', "arguments"],
    ["[BgEffect($values=[])]", "arguments"],
  ])(
    "warns and skips an invalid effect parameter in %s",
    async (command, key) => {
      const context = createContext([command, '[name="A"]after']);
      context.storyVariables = {
        invalid: null,
        invalidLayer: "bad",
        badScale: "-Infinity",
      };
      const renderer = new FakeRenderer();
      const clear = vi.spyOn(renderer, "resetBattleEffects");
      const show = vi.spyOn(renderer, "showBattleEffect");
      const warnings: RuntimeWarning[] = [];
      const runtime = new StoryRuntime(context, renderer, new FakeAudio(), {
        onWarning: (warning) => warnings.push(warning),
      });
      await runtime.start();
      expect(warnings).toEqual([
        expect.objectContaining({
          type: "invalid_parameter",
          lineNumber: 1,
          detail: expect.stringContaining(key),
        }),
      ]);
      expect(clear).not.toHaveBeenCalled();
      expect(show).not.toHaveBeenCalled();
      expect(
        collectContextAssetUrls(context).filter((url) =>
          url.endsWith(".avgfx.tar"),
        ),
      ).toEqual([]);
      runtime.destroy();
    },
  );

  it("reads only the parameters used by the selected effect branch", async () => {
    const context = createContext([
      '[BgEffect(layer=1,fade=null,fadetime=".5",x="bad",flip="bad",movetime="bad")]',
      '[BgEffect(name="rain",fade=" tRuE ",fadetime="$time",duration="bad",rox="bad",layer="$half",flip=true)]',
      '[Effect(name="spark",fade="bad",fadetime="bad",x="\\t1,234 \\u0000",y=true,xto=null,yto="$nil",movedelay="2e-1",movetime=null)]',
      '[name="A"]after',
    ]);
    context.storyVariables = { time: "1.5", half: 2.5, nil: null };
    const renderer: StoryRenderer = new FakeRenderer();
    const clear = vi.spyOn(renderer, "resetBattleEffects");
    const show = vi.spyOn(renderer, "showBattleEffect");
    const onWarning = vi.fn();
    const runtime = new StoryRuntime(context, renderer, new FakeAudio(), {
      onWarning,
    });
    await runtime.start();
    expect(clear.mock.calls).toEqual([["background", 1, 500]]);
    expect(show.mock.calls.map(([effect]) => effect)).toMatchObject([
      {
        kind: "background",
        layer: 2,
        fadeMs: 1500,
        rotationX: 0,
        rotationY: 180,
        durationMs: 0,
      },
      {
        kind: "battle",
        x: 1234,
        y: 1,
        move: { x: 0, y: 0, delay: Math.fround(0.2), duration: 0 },
      },
    ]);
    expect(onWarning).not.toHaveBeenCalled();
    expect(
      collectContextAssetUrls(context)
        .filter((url) => url.endsWith(".avgfx.tar"))
        .sort(),
    ).toEqual(show.mock.calls.map(([effect]) => effect.url).sort());
    runtime.destroy();
  });

  it("formats boxed effect names before stripping extensions and preloading", async () => {
    const context = createContext([
      '[BgEffect(name="$tiny")]',
      "[Effect(name=-2e-6)]",
      '[BgEffect(name="0.00001")]',
      "[Effect(name=true)]",
      "[Effect(name=1.25e15)]",
      "[Effect(name=1250000000000000)]",
      "[BgEffect(name=9007199254740993,fade=9007199254740993,fadetime=1)]",
      '[name="A"]after',
    ]);
    context.storyVariables = { tiny: 0.00001 };
    const renderer: StoryRenderer = new FakeRenderer();
    const show = vi.spyOn(renderer, "showBattleEffect");
    const runtime = new StoryRuntime(context, renderer, new FakeAudio());
    await runtime.start();
    const urls = show.mock.calls.map(([effect]) => effect.url);
    expect(urls.map((url) => url.split("/").at(-1))).toEqual([
      "1e-05.avgfx.tar",
      "-2e-06.avgfx.tar",
      "0.avgfx.tar",
      "true.avgfx.tar",
      "1.avgfx.tar", // nativeBundleKey strips the suffix of 1.25E+15.
      "1250000000000000.avgfx.tar",
      "9007199254740993.avgfx.tar",
    ]);
    expect(show.mock.calls.at(-1)?.[0].fadeMs).toBe(1000);
    expect(
      collectContextAssetUrls(context).filter((url) =>
        url.endsWith(".avgfx.tar"),
      ),
    ).toEqual(urls);
    runtime.destroy();
  });

  it("distinguishes missing and negative layers from an explicit null layer", async () => {
    const renderer = new FakeRenderer();
    const clear = vi.spyOn(renderer, "resetBattleEffects");
    const runtime = new StoryRuntime(
      createContext([
        "[BgEffect]",
        '[BgEffect(name="")]',
        "[BgEffect(layer=-1)]",
        '[BgEffect(layer="-2")]',
        "[BgEffect(layer=null)]",
        '[BgEffect(name="",layer=3)]',
        '[name="A"]after',
      ]),
      renderer,
      new FakeAudio(),
    );
    await runtime.start();
    expect(clear.mock.calls).toEqual([
      ["background", -1, 0],
      ["background", -1, 0],
      ["background", -1, 0],
      ["background", -2, 0],
      ["background", 0, 0],
      ["background", 3, 0],
    ]);
    runtime.destroy();
  });

  it("spawns and clears background effects without waiting", async () => {
    const renderer = new FakeRenderer();
    const show = vi.spyOn(renderer, "showBattleEffect");
    const clear = vi.spyOn(renderer, "resetBattleEffects");
    const runtime = new StoryRuntime(
      createContext([
        '[BgEffect(name="avg_rain_02",layer=5)]',
        "[BgEffect(layer=5)]",
        '[name="A"]ok',
      ]),
      renderer,
      new FakeAudio(),
    );
    await runtime.start();
    expect(runtime.getState()).toBe("waiting_input");
    expect(show).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: "background",
        layer: 5,
        url: expect.stringContaining("/background/avg_rain_02.avgfx.tar"),
      }),
    );
    expect(clear).toHaveBeenCalledWith("background", 5, 0);
  });

  // _ExcuteBgEffect (0x184245440) checks the resolved name for
  // emptiness before the asset loader strips the extension.
  it.each([
    '[BgEffect(name=".prefab",layer=1)]',
    '[BgEffect(name=".prefab")]',
    "[BgEffect(name=1e15)]", // "+" in 1E+15 is outside the Web asset alphabet.
  ])(
    "does not clear existing effects for a missing asset in %s",
    async (line) => {
      const renderer = new FakeRenderer();
      const clear = vi.spyOn(renderer, "resetBattleEffects");
      const show = vi.spyOn(renderer, "showBattleEffect");
      const warnings: RuntimeWarning[] = [];
      const context = createContext([line, '[name="A"]ok']);
      const runtime = new StoryRuntime(context, renderer, new FakeAudio(), {
        onWarning: (warning) => warnings.push(warning),
      });
      await runtime.start();
      expect(clear).not.toHaveBeenCalledWith(
        "background",
        expect.anything(),
        expect.anything(),
      );
      expect(show).not.toHaveBeenCalled();
      expect(collectContextAssetUrls(context)).toEqual([]);
      expect(warnings).toContainEqual(
        expect.objectContaining({ type: "unsupported_visual" }),
      );
      runtime.destroy();
    },
  );

  it("keeps bundle key normalization separate from an explicit empty name", async () => {
    const renderer = new FakeRenderer();
    const show = vi.spyOn(renderer, "showBattleEffect");
    const clear = vi.spyOn(renderer, "resetBattleEffects");
    const context = createContext([
      '[BgEffect(name="Avg_Rain_02.prefab",layer=1)]',
      '[BgEffect(name="",layer=1)]',
      '[name="A"]ok',
    ]);
    const url = expect.stringContaining("/background/avg_rain_02.avgfx.tar");
    expect(collectContextAssetUrls(context)).toContainEqual(url);
    const runtime = new StoryRuntime(context, renderer, new FakeAudio());
    await runtime.start();
    expect(show).toHaveBeenCalledWith(expect.objectContaining({ url }));
    expect(clear).toHaveBeenCalledWith("background", 1, 0);
    runtime.destroy();
  });

  // PC 2801 level_main_16-16_beg.txt, lines 824 and 833.
  it("preloads and dispatches the background key for $eb_transition", async () => {
    const renderer = new FakeRenderer();
    const show = vi.spyOn(renderer, "showBattleEffect");
    const context = createContext([
      '[BgEffect(name="$eb_transition",layer=1)]',
      '[name="A"]ok',
    ]);
    context.storyVariables = { eb_transition: "avg_066_fool's_transition" };
    const url = expect.stringContaining(
      "/background/avg_066_fool's_transition.avgfx.tar",
    );
    expect.soft(collectContextAssetUrls(context)).toContainEqual(url);
    const runtime = new StoryRuntime(context, renderer, new FakeAudio());
    await runtime.start();
    expect(show).toHaveBeenCalledWith(
      expect.objectContaining({ kind: "background", layer: 1, url }),
    );
  });

  it("reads Effect and BgEffect movement targets as Int32 before testing the sentinel", async () => {
    const renderer: StoryRenderer = new FakeRenderer();
    const show = vi.spyOn(renderer, "showBattleEffect");
    const runtime = new StoryRuntime(
      createContext([
        '[BgEffect(name="sunlight",layer=1,xto=-1.2,yto=10,movetime=1)]',
        '[Effect(name="spark",xto=2.25,yto=3.25,movetime=1)]',
        '[name="A"]ok',
      ]),
      renderer,
      new FakeAudio(),
    );
    await runtime.start();
    expect(show.mock.calls.map(([input]) => input.move)).toEqual([
      undefined,
      { x: 2, y: 3, delay: 0, duration: 1 },
    ]);
  });

  it("uses BgEffect flip only and requires both coordinates for DOLocalMove", async () => {
    const renderer: StoryRenderer = new FakeRenderer();
    const show = vi.spyOn(renderer, "showBattleEffect");
    const clear = vi.spyOn(renderer, "resetBattleEffects");
    const runtime = new StoryRuntime(
      createContext([
        '[BgEffect(name="sunlight",layer=1,x=-600,y=250,xto=-400,yto=0,movedelay=1,movetime=5,rox=2,roy=3,roz=4,flip=1,fade=1,fadetime=1)]',
        '[BgEffect(name="sunlight",layer=1,xto=2)]',
        "[BgEffect(fadetime=1.5)]",
        '[Effect(name="spark",rox=2,roy=3,roz=4,flip=1,xto=-1,yto=0)]',
        '[name="A"]ok',
      ]),
      renderer,
      new FakeAudio(),
    );
    await runtime.start();
    expect(show.mock.calls[0][0]).toMatchObject({
      move: { x: -400, y: 0, delay: 1, duration: 5 },
      rotationX: 0,
      rotationY: 180,
      rotationZ: 0,
      fadeMs: 1000,
    });
    expect(show.mock.calls[1][0].move).toBeUndefined();
    expect(clear).toHaveBeenCalledWith("background", -1, 0);
    expect(show.mock.calls[2][0]).toMatchObject({
      rotationX: 2,
      rotationY: 183,
      rotationZ: 4,
    });
    expect(show.mock.calls[2][0].move).toBeUndefined();
  });

  it("blocks on video command until playback completes", async () => {
    const renderer = new FakeRenderer();
    const runtime = new StoryRuntime(
      createContext([
        '[video(res="video/act15side/IW01.mp4")]',
        '[name="A"]after',
      ]),
      renderer,
      new FakeAudio(),
    );

    const startPromise = runtime.start();

    await Promise.resolve();

    expect(runtime.getState()).toBe("waiting_video");
    expect(renderer.videoCalls).toEqual([
      "https://torappu.prts.wiki/assets/video/act15side/iw01.mp4",
    ]);

    renderer.finishVideo();
    await startPromise;

    expect(runtime.getState()).toBe("waiting_input");
    expect(renderer.lastDialogue).toEqual({ speaker: "A", text: "after" });
  });

  it("stops the video if starting playback throws after mounting it", async () => {
    const renderer = new FakeRenderer();
    const startVideo = renderer.playVideo.bind(renderer);
    vi.spyOn(renderer, "playVideo").mockImplementation((url, onEnd) => {
      startVideo(url, onEnd);
      throw new Error("video startup failed");
    });
    const onWarning = vi.fn();
    const runtime = new StoryRuntime(
      createContext(['[video(res="video/entry")]', '[name="A"]after']),
      renderer,
      new FakeAudio(),
      { onWarning },
    );

    await runtime.start();

    expect(runtime.getState()).toBe("error");
    expect(renderer.videoStopped).toBe(true);
    expect(renderer.dialogueTexts).toEqual([]);
    expect(onWarning).toHaveBeenCalledExactlyOnceWith({
      cursor: 1,
      detail: "video startup failed",
      type: "error",
    });
  });

  it("reports a video close failure from the frame-end completion", async () => {
    const renderer = new FakeRenderer();
    vi.spyOn(renderer, "stopVideo").mockImplementationOnce(() => {
      throw new Error("video close failed");
    });
    const onWarning = vi.fn();
    const runtime = new StoryRuntime(
      createContext(['[video(res="video/entry")]', '[name="A"]after']),
      renderer,
      new FakeAudio(),
      { onWarning },
    );

    const started = runtime.start();
    renderer.finishVideo();
    await started;

    expect(runtime.getState()).toBe("error");
    expect(renderer.videoStopped).toBe(true);
    expect(renderer.dialogueTexts).toEqual([]);
    expect(onWarning).toHaveBeenCalledExactlyOnceWith({
      cursor: 1,
      detail: "video close failed",
      type: "error",
    });
  });

  it("ends the video command in-frame when the res asset is known missing", async () => {
    // Native: CheckVideoExist == false -> Toast(NO_VIDEO_MESSAGE) +
    // _PlayVideo returns false -> same-frame FinishCommand; the queue keeps
    // running without ever entering the blocking video state.
    const renderer = new FakeRenderer();
    const warnings: RuntimeWarning[] = [];
    const runtime = new StoryRuntime(
      {
        ...createContext(['[video(res="video/Gone.mp4")]', '[name="A"]after']),
        missingVideoUrls: new Set([
          "https://torappu.prts.wiki/assets/video/gone.mp4",
        ]),
      },
      renderer,
      new FakeAudio(),
      { onWarning: (warning) => warnings.push(warning) },
    );

    await runtime.start();

    expect(renderer.videoCalls).toEqual([]);
    expect(warnings).toEqual([
      expect.objectContaining({
        detail: "video: video/Gone.mp4",
        type: "missing_asset",
      }),
    ]);
    expect(runtime.getState()).toBe("waiting_input");
    expect(renderer.lastDialogue).toEqual({ speaker: "A", text: "after" });
  });

  it("does not gate the url branch on the existence check, like native", async () => {
    const renderer = new FakeRenderer();
    const runtime = new StoryRuntime(
      {
        ...createContext([
          '[video(url="video/Custom.MP4",res="video/fallback.mp4")]',
          '[name="A"]after',
        ]),
        missingVideoUrls: new Set([
          "https://torappu.prts.wiki/assets/video/custom.mp4",
        ]),
      },
      renderer,
      new FakeAudio(),
    );

    const startPromise = runtime.start();
    await Promise.resolve();

    expect(runtime.getState()).toBe("waiting_video");
    expect(renderer.videoCalls).toEqual([
      "https://torappu.prts.wiki/assets/video/custom.mp4",
    ]);

    renderer.finishVideo();
    await startPromise;
  });

  it("keeps the url branch when the url value is empty", async () => {
    const renderer = new FakeRenderer();
    const onWarning = vi.fn();
    const runtime = new StoryRuntime(
      createContext([
        '[Video(url="",res="video/fallback.mp4")]',
        '[name="A"]after',
      ]),
      renderer,
      new FakeAudio(),
      { onWarning },
    );

    const started = runtime.start();
    try {
      expect(renderer.videoCalls).toEqual([]);
      await started;
      expect(onWarning).toHaveBeenCalledExactlyOnceWith({
        cursor: 1,
        detail: "video: empty url",
        type: "invalid_parameter",
      });
      expect(renderer.lastDialogue).toEqual({ speaker: "A", text: "after" });
    } finally {
      runtime.destroy();
      await started;
    }
  });

  it("supports multiline command as dialogue wait", async () => {
    const renderer = new FakeRenderer();
    const runtime = new StoryRuntime(
      createContext(['[multiline(name="A")]line1']),
      renderer,
      new FakeAudio(),
    );

    await runtime.start();

    expect(runtime.getState()).toBe("waiting_input");
    expect(renderer.lastDialogue).toEqual({ speaker: "A", text: "line1" });
  });

  it("pushes displayed line index changes to the registered listener", async () => {
    const renderer = new FakeRenderer();
    renderer.decisionValue = 2;
    renderer.decisionIndex = 1;
    const runtime = new StoryRuntime(
      createContext([
        '[name="A"]第一句', // line 1 → 显示中
        '[name=""]', // line 2 空对白，不更新显示行
        '[decision(options="A;B", values="1;2")]', // line 3
        '[predicate(references="1")]', // line 4
        '[name="A路"]', // line 5 (被 decisionSelectValue=2 过滤掉)
        '[predicate(references="2")]', // line 6
        '[multiline(name="B")]合并', // line 7 → 显示中
      ]),
      renderer,
      new FakeAudio(),
    );
    const pushed: Array<number | null> = [];
    // 订阅即补发当前值：此时还没 start，补发的是 null
    runtime.onDisplayedLineChange((lineIndex) => pushed.push(lineIndex));
    expect(pushed).toEqual([null]);

    await runtime.start();
    // 空对白/decision/predicate 过滤行都不触发推送，只有真正显示的文本行推
    expect(pushed).toEqual([null, 1]);

    await runtime.advance();
    expect(pushed).toEqual([null, 1, 7]);
    expect(runtime.getDisplayedLineIndex()).toBe(7);
  });

  it("supports multiple displayed line listeners with independent disposal", async () => {
    const runtime = new StoryRuntime(
      createContext(['[name="A"]第一句', '[name="B"]第二句']),
      new FakeRenderer(),
      new FakeAudio(),
    );
    const first: Array<number | null> = [];
    const second: Array<number | null> = [];
    // App.vue 的 Log All 高亮与调试页行跟随各自订阅，互不顶替
    const disposeFirst = runtime.onDisplayedLineChange((lineIndex) =>
      first.push(lineIndex),
    );
    runtime.onDisplayedLineChange((lineIndex) => second.push(lineIndex));

    await runtime.start();
    expect(first).toEqual([null, 1]);
    expect(second).toEqual([null, 1]);

    disposeFirst();
    await runtime.advance();
    expect(first).toEqual([null, 1]);
    expect(second).toEqual([null, 1, 2]);
  });

  it("isolates a throwing displayed line listener from playback", async () => {
    const warnings: RuntimeWarning[] = [];
    const runtime = new StoryRuntime(
      createContext(['[name="A"]第一句', '[name="B"]第二句']),
      new FakeRenderer(),
      new FakeAudio(),
      { onWarning: (warning) => warnings.push(warning) },
    );
    const healthy: Array<number | null> = [];
    // 推送是在 processLoop 的 try 里同步跑的：监听器直接抛会被那里的 catch
    // 收成 state="error"，一个 UI 侧的坏订阅者就能把整场播放打死
    runtime.onDisplayedLineChange(() => {
      throw new Error("UI blew up");
    });
    runtime.onDisplayedLineChange((lineIndex) => healthy.push(lineIndex));
    // 订阅即补发也走同一条守卫路径：补发时抛出同样只记 warning，不会甩给订阅方
    expect(warnings.map((warning) => warning.detail)).toEqual(["UI blew up"]);

    await runtime.start();
    expect(runtime.getState()).toBe("waiting_input");
    expect(healthy).toEqual([null, 1]);
    expect(warnings.map((warning) => warning.detail)).toEqual([
      "UI blew up",
      "UI blew up",
    ]);

    await runtime.advance();
    expect(runtime.getState()).toBe("waiting_input");
    expect(healthy).toEqual([null, 1, 2]);
  });

  it("click skips typewriter first, then advances", async () => {
    const renderer = new FakeRenderer();
    const runtime = new StoryRuntime(
      createContext(['[name="A"]hello']),
      renderer,
      new FakeAudio(),
      {
        typingIntervalMs: 30,
      },
    );

    await runtime.start();

    expect(runtime.getState()).toBe("waiting_input");
    expect(renderer.lastDialogue).toEqual({ speaker: "A", text: "" });

    await runtime.advance();
    expect(runtime.getState()).toBe("waiting_input");
    expect(renderer.lastDialogue).toEqual({ speaker: "A", text: "hello" });

    // The auto-appended endtip is a no-op in manual mode (shouldProcessEndtip is
    // false unless button-auto or quick-play is running), so the story ends here.
    const advancing = runtime.advance();
    await renderer.frames.advance(16, 16, 16, 200);
    await advancing;
    expect(runtime.getState()).toBe("finished");
  });

  it("does not start typewriter ticks when a displayed line listener destroys the player", async () => {
    const renderer = new FakeRenderer();
    const runtime = new StoryRuntime(
      createContext(['[name="A"]hello']),
      renderer,
      new FakeAudio(),
      { typingIntervalMs: 30 },
    );
    runtime.onDisplayedLineChange((lineIndex) => {
      if (lineIndex !== null) runtime.destroy();
    });

    await runtime.start();

    renderer.frames.step(60);
    expect(renderer.dialogueTexts).toEqual([]);
  });

  it("hides an empty name line without blocking", async () => {
    const renderer = new FakeRenderer();
    const runtime = new StoryRuntime(
      createContext(['[name="A"]', '[name="B"]next']),
      renderer,
      new FakeAudio(),
    );

    await runtime.start();

    expect(renderer.lastDialogue).toEqual({ speaker: "B", text: "next" });
    expect(runtime.getState()).toBe("waiting_input");
  });

  it("appends multiline content until an end line is advanced", async () => {
    const renderer = new FakeRenderer();
    const runtime = new StoryRuntime(
      createContext([
        '[multiline(name="A")]one',
        '[multiline(name="A",end=true)]two',
        '[multiline(name="A")]three',
      ]),
      renderer,
      new FakeAudio(),
    );

    await runtime.start();
    expect(renderer.lastDialogue.text).toBe("one");
    await runtime.advance();
    expect(renderer.lastDialogue.text).toBe("onetwo");
    await runtime.advance();
    expect(renderer.lastDialogue.text).toBe("three");
  });

  it("shows an aside as a speakerless line that ends the multiline run", async () => {
    const warnings: RuntimeWarning[] = [];
    const renderer = new FakeRenderer();
    const runtime = new StoryRuntime(
      createContext([
        '[multiline(name="A")]ab',
        "[aside]<color=#ff0000>旁</color>白",
        '[multiline(name="A")]cd',
      ]),
      renderer,
      new FakeAudio(),
      { onWarning: (warning) => warnings.push(warning) },
    );

    await runtime.start();
    await runtime.advance();

    // _ExecuteAside: empty name, _ResetMultiline, message at x = -86.
    expect(runtime.getState()).toBe("waiting_input");
    expect(renderer.lastDialogue.speaker).toBe("");
    expect(renderer.dialogueLayouts.at(-1)).toEqual({
      executor: "aside",
      text: "旁白",
    });
    expect(warnings).toEqual([]);

    await runtime.advance();
    expect(renderer.lastDialogue).toEqual({ speaker: "A", text: "cd" });
  });

  it("hides the box for an empty aside and keeps the multiline run", async () => {
    const renderer = new FakeRenderer();
    const hideDialogue = vi.spyOn(renderer, "hideDialogue");
    const runtime = new StoryRuntime(
      createContext([
        '[multiline(name="A")]ab',
        "[aside]",
        '[multiline(name="A")]cd',
      ]),
      renderer,
      new FakeAudio(),
    );

    await runtime.start();
    await runtime.advance();

    expect(hideDialogue).toHaveBeenCalledExactlyOnceWith();
    expect(renderer.lastDialogue).toEqual({ speaker: "A", text: "abcd" });
  });

  it("keeps the multiline run through an empty-content dialogue line", async () => {
    const renderer = new FakeRenderer();
    const hideDialogue = vi.spyOn(renderer, "hideDialogue");
    const runtime = new StoryRuntime(
      createContext([
        '[multiline(name="A")]ab',
        '[name="A"]',
        '[multiline(name="A")]cd',
      ]),
      renderer,
      new FakeAudio(),
    );

    await runtime.start();
    await runtime.advance();

    // _ExecuteDialog's empty-content branch only hides the box; the
    // _ResetMultiline call sits in the content branch.
    expect(hideDialogue).toHaveBeenCalledExactlyOnceWith();
    expect(renderer.lastDialogue).toEqual({ speaker: "A", text: "abcd" });
  });

  it("restores the DialogPanel width at frame end on the advancing click", async () => {
    const renderer = new FakeRenderer();
    renderer.frames.manual = true;
    const runtime = new StoryRuntime(
      createContext(['[name="A"]one', '[name="B"]two']),
      renderer,
      new FakeAudio(),
      { typingIntervalMs: 20 },
    );

    await runtime.start();
    // The click that finishes typing is TryFinish only; OnFinish (and its
    // _RestoreMessageWidth) comes with FinishCommand on the next click.
    await runtime.advance();
    expect(renderer.finishDialogueCommandCalls).toBe(0);
    const advance = runtime.advance();
    expect(renderer.finishDialogueCommandCalls).toBe(0);
    renderer.frames.step(16);
    expect(renderer.finishDialogueCommandCalls).toBe(1);
    expect(renderer.lastDialogue.speaker).toBe("A");
    renderer.frames.step(16);
    await advance;
    expect(renderer.lastDialogue.speaker).toBe("B");
  });

  it("lays out each multiline fragment on its own, once per command", async () => {
    const renderer = new FakeRenderer();
    const runtime = new StoryRuntime(
      createContext([
        '[multiline(name="A")]ab',
        '[multiline(name="A",end=true)]<color=#ff0000>cd</color>',
      ]),
      renderer,
      new FakeAudio(),
      { typingIntervalMs: 20 },
    );

    await runtime.start();
    renderer.frames.step(200);
    await runtime.advance();
    renderer.frames.step(200);

    // _ExecuteMultiline measures `command.content` alone (tags take no
    // space), and typing a character never re-places the message.
    expect(renderer.dialogueLayouts).toEqual([
      { executor: "multiline", text: "ab" },
      { executor: "multiline", text: "cd" },
    ]);
    expect(renderer.dialogueTexts.length).toBeGreaterThan(2);
  });

  it("resumes multiline typing from the characters already on screen", async () => {
    const renderer = new FakeRenderer();
    const runtime = new StoryRuntime(
      createContext([
        '[multiline(name="A")]ab',
        '[multiline(name="A",end=true)]cd',
      ]),
      renderer,
      new FakeAudio(),
      { typingIntervalMs: 20 },
    );

    await runtime.start();
    renderer.frames.step(200);
    expect(renderer.lastDialogue.text).toBe("ab");

    renderer.dialogueTexts.length = 0;
    await runtime.advance();
    renderer.frames.step(10);
    renderer.frames.step(10);

    // Native AppendText keeps the earlier fragment on screen, so the box is
    // never blanked and "ab" is never retyped character by character.
    expect(renderer.dialogueTexts).toEqual(["ab", "abc", "abcd"]);
    expect(renderer.lastDialogue.text).toBe("abcd");
  });

  it.each([
    {
      // `GetOrDefault<float>("delay", typeWriterDelay)` makes the ratio
      // 20ms / 40ms = 0.5, so characters land every 10ms rather than every 20.
      name: "omitted (current typewriter delay)",
      line: '[multiline(name="A")]ab',
      charMs: 10,
    },
    {
      name: "0.08 (ratio of the 40ms origin)",
      line: '[multiline(name="A",delay=0.08)]ab',
      charMs: 40,
    },
  ])(
    "types multiline characters every $charMs ms when delay is $name",
    async ({ line, charMs }) => {
      const renderer = new FakeRenderer();
      renderer.frames.manual = true;
      const runtime = new StoryRuntime(
        createContext([line]),
        renderer,
        new FakeAudio(),
        { typingIntervalMs: 20 },
      );

      await runtime.start();
      expect(renderer.lastDialogue.text).toBe("");
      renderer.frames.step(charMs);
      expect(renderer.lastDialogue.text).toBe("");
      renderer.frames.step(1);
      expect(renderer.lastDialogue.text).toBe("a");
      renderer.frames.step(charMs);
      expect(renderer.lastDialogue.text).toBe("ab");
    },
  );

  it("replaces the active multiline interval when the auto speed changes", async () => {
    const renderer = new FakeRenderer();
    renderer.frames.manual = true;
    const runtime = new StoryRuntime(
      createContext(['[multiline(name="A",delay=0.08)]abcdef']),
      renderer,
      new FakeAudio(),
    );
    runtime.setAutoPlayMode("button_auto");
    await runtime.start();

    // Starts at 40 * (0.08 / 0.04) = 80ms. ON_SPEED_SET writes 10ms and
    // preserves the 15ms already accumulated by the typewriter.
    renderer.frames.step(15);
    expect(renderer.lastDialogue.text).toBe("");
    runtime.setAutoPlaySpeedLevel(1);
    renderer.frames.step(5);
    expect(renderer.lastDialogue.text).toBe("a");
    renderer.frames.step(1);
    expect(renderer.lastDialogue.text).toBe("ab");
    runtime.destroy();
  });

  it("rewrites the active dialogue interval when the quick speed changes", async () => {
    const renderer = new FakeRenderer();
    renderer.frames.manual = true;
    const runtime = new StoryRuntime(
      createContext(['[name="A"]abcdef']),
      renderer,
      new FakeAudio(),
    );
    runtime.setAutoPlayMode("quick_play");
    await runtime.start();

    // Quick level 0 types at 10ms. AVGQuickPlay._SetSpeedBtn emits
    // ON_SPEED_SET, so level 3 (1.25ms) applies to the current line and
    // keeps the 5ms left over after the first character.
    renderer.frames.step(15);
    expect(renderer.lastDialogue.text).toBe("a");
    runtime.setAutoPlaySpeedLevel(3);
    expect(renderer.lastDialogue.text).toBe("a");
    renderer.frames.step(0.5);
    expect(renderer.lastDialogue.text).toBe("abcde");
    runtime.destroy();
  });

  it("rewrites the active dialogue interval when the auto mode changes", async () => {
    const renderer = new FakeRenderer();
    renderer.frames.manual = true;
    const runtime = new StoryRuntime(
      createContext(['[name="A"]abcdef']),
      renderer,
      new FakeAudio(),
      { typingIntervalMs: 40 },
    );
    runtime.setAutoPlaySpeedLevel(1);
    await runtime.start();

    // Manual mode types at 40ms. Switching to button auto broadcasts the
    // story cache, and the UI emits ON_SPEED_SET with level 1's 10ms.
    renderer.frames.step(15);
    expect(renderer.lastDialogue.text).toBe("");
    runtime.setAutoPlayMode("button_auto");
    expect(renderer.lastDialogue.text).toBe("");
    renderer.frames.step(1);
    expect(renderer.lastDialogue.text).toBe("a");
    renderer.frames.step(5);
    expect(renderer.lastDialogue.text).toBe("ab");
    runtime.destroy();
  });

  it("skips malformed commands during dispatch, preloading and label preprocessing", async () => {
    const context = createContext([
      '[Background("image":"bg_bad",broken)]',
      '[warp("name":"end",bad)]',
      '[warp(name="missing")]',
      '[name="A"]first',
      '[label(name="missing",bad)]',
      "[skiptothis(bad)]",
      "[skipnode(bad)]",
      '[label(name="end")]',
      '[name="B"]second',
    ]);
    const renderer = new FakeRenderer();
    const warnings: RuntimeWarning[] = [];
    const runtime = new StoryRuntime(context, renderer, new FakeAudio(), {
      onWarning: (warning) => warnings.push(warning),
    });
    await runtime.start();
    expect(renderer.lastDialogue.text).toBe("first");
    expect(runtime.canSkipNode()).toBe(false);
    expect(renderer.backgroundCalls).toEqual([]);
    expect(collectContextAssetUrls(context)).toEqual([]);
    expect(warnings).toMatchObject([
      { type: "invalid_parameter", command: "background", lineNumber: 1 },
      { type: "invalid_parameter", command: "warp", lineNumber: 2 },
    ]);
    runtime.destroy();
  });

  it("lets a warp hide and reopen a sticker before waiting for the next click", async () => {
    const renderer = new FakeRenderer();
    const onWarning = vi.fn();
    const runtime = new StoryRuntime(
      createContext([
        '[Label(name="again")]',
        '[Sticker(id="s",text="x",delay=0)]',
        '[Warp(name="again")]',
      ]),
      renderer,
      new FakeAudio(),
      { onWarning },
    );
    await runtime.start();
    expect(runtime.getState()).toBe("waiting_input");
    // Twenty warps exceed the synchronous limit, with a click every two.
    for (let i = 0; i < 10; i++) await runtime.advance();
    expect(renderer.stickerClearCalls).toHaveLength(10);
    expect(renderer.stickerCalls).toHaveLength(11);
    expect(runtime.getState()).toBe("waiting_input");
    expect(onWarning).not.toHaveBeenCalled();
    runtime.destroy();
  });

  it.each([
    { mode: "manual", policy: null },
    { mode: "automated", policy: () => 0 },
  ])(
    "stops a warp cycle when a rejected dialogue removes the only wait in $mode playback",
    async ({ policy }) => {
      const warnings: RuntimeWarning[] = [];
      const renderer = new FakeRenderer();
      renderer.frames.manual = true;
      const runtime = new StoryRuntime(
        createContext([
          '[Label(name="start")]',
          "[name=A]test",
          '[Warp(name="start")]',
        ]),
        renderer,
        new FakeAudio(),
        {
          onWarning(warning) {
            warnings.push(warning);
            // Bound the test even if the synchronous loop guard regresses.
            if (warnings.length === 2000) runtime.destroy();
          },
        },
      );
      runtime.setDecisionPolicy(policy);
      const started = runtime.start();
      for (let i = 0; i < 100 && runtime.getState() === "waiting_timer"; ++i)
        renderer.frames.step();
      expect(runtime.getState()).toBe("error");
      await started;
      expect(warnings[0]).toMatchObject({
        type: "invalid_parameter",
        lineNumber: 2,
      });
      expect(warnings.at(-1)).toMatchObject({
        type: "error",
        detail: expect.stringMatching(/warp.*line 3/i),
      });
      runtime.destroy();
    },
  );

  it("lets an injected decision policy leave a loop after repeated choices", async () => {
    const renderer = new FakeRenderer();
    renderer.frames.manual = true;
    const runtime = new StoryRuntime(
      createContext([
        '[label(name="again")]',
        '[decision(options="Repeat;Leave",values="1;2")]',
        '[predicate(references="1")]',
        '[warp(name="again")]',
        '[predicate(references="2")]',
        '[name="A"]done',
      ]),
      renderer,
      new FakeAudio(),
    );
    let visits = 0;
    runtime.setDecisionPolicy(() => (++visits < 18 ? 0 : 1));
    const started = runtime.start();
    expect(runtime.getState()).toBe("waiting_timer");
    renderer.frames.step();
    await started;
    expect(visits).toBe(18);
    expect(runtime.getState()).toBe("waiting_input");
    renderer.frames.step();
    expect(renderer.lastDialogue.text).toBe("done");
    runtime.destroy();
  });

  it("keeps a space before the opening parenthesis in the command name", async () => {
    const renderer = new FakeRenderer();
    const warnings: RuntimeWarning[] = [];
    const runtime = new StoryRuntime(
      createContext([
        '[Warp ("name":"end")]',
        '[name="A"]no jump',
        '[label(name="end")]',
        '[name="B"]wrong',
      ]),
      renderer,
      new FakeAudio(),
      { onWarning: (warning) => warnings.push(warning) },
    );
    await runtime.start();
    expect(renderer.lastDialogue.text).toBe("no jump");
    expect(warnings).toMatchObject([
      { type: "unknown_command", detail: "warp " },
    ]);
    runtime.destroy();
  });

  it.each([
    ["9007199254740993", '"9007199254740993"'],
    ["0x20000000000001", '"9007199254740993"'],
    ["0400000000000000001", '"9007199254740993"'],
    ['"9007199254740993"', "9007199254740993"],
  ])(
    "matches Int64 warp %s to label %s without rounding",
    async (warp, label) => {
      const renderer = new FakeRenderer();
      const runtime = new StoryRuntime(
        createContext([
          `[Warp("name":${warp})]`,
          '[name="A"]no jump',
          '[Label(name="9007199254740992")]',
          '[name="B"]wrong',
          `[Label(name=${label})]`,
          '[name="C"]right',
        ]),
        renderer,
        new FakeAudio(),
      );
      await runtime.start();
      expect(renderer.lastDialogue.text).toBe("right");
      runtime.destroy();
    },
  );

  it.each([
    ['"1000000000000000"', "integer"],
    ['"1E+15"', "double"],
    ["1000000000000000.0", "double"],
    ["1e-5", "tiny"],
  ])(
    "matches boxed warp %s without merging Int64 and Double labels",
    async (warp, expected) => {
      const renderer = new FakeRenderer();
      const runtime = new StoryRuntime(
        createContext([
          `[Warp(name=${warp})]`,
          "no jump",
          "[Label(name=1000000000000000)]",
          "integer",
          '[Label("name":1e15)]',
          "double",
          '[Label(name="1E-05")]',
          "tiny",
        ]),
        renderer,
        new FakeAudio(),
      );
      await runtime.start();
      expect(renderer.lastDialogue.text).toBe(expected);
      runtime.destroy();
    },
  );

  it("normalizes equals in single-quoted warp targets before matching labels", async () => {
    const renderer = new FakeRenderer();
    const runtime = new StoryRuntime(
      createContext([
        "[warp('name'='x=y')]",
        '[name="A"]no jump',
        '[label(name="x=y")]',
        '[name="A"]wrong label',
        '[label(name="x:y")]',
        '[name="A"]right label',
      ]),
      renderer,
      new FakeAudio(),
    );
    await runtime.start();
    expect(renderer.lastDialogue.text).toBe("right label");
    runtime.destroy();
  });

  it("registers labels in preprocess and lets warp jump to the line after the label", async () => {
    const renderer = new FakeRenderer();
    const warnings: RuntimeWarning[] = [];
    const runtime = new StoryRuntime(
      createContext([
        '[warp(name="jump")]',
        '[name="A"]skipped',
        '[label(name="jump")]',
        '[name="B"]landed',
      ]),
      renderer,
      new FakeAudio(),
      { onWarning: (warning) => warnings.push(warning) },
    );

    await runtime.start();

    expect(runtime.getState()).toBe("waiting_input");
    expect(renderer.dialogueTexts.filter(Boolean)).toEqual(["landed"]);
    expect(warnings).toEqual([]);
  });

  it.each([
    { label: '"$target"', warp: '"True"' },
    { label: '"True"', warp: '"$target"' },
  ])(
    "resolves and stringifies label $label and warp $warp",
    async ({ label, warp }) => {
      const renderer = new FakeRenderer();
      const context = createContext([
        `[warp(name=${warp})]`,
        '[name="A"]skipped',
        `[label(name=${label})]`,
        '[name="B"]landed',
      ]);
      context.audioVariables = { target: true };
      const runtime = new StoryRuntime(context, renderer, new FakeAudio());

      await runtime.start();

      expect(renderer.dialogueTexts.filter(Boolean)).toEqual(["landed"]);
      runtime.destroy();
    },
  );

  it.each([
    { label: '"$target"', warp: '""' },
    { label: '""', warp: '"$target"' },
  ])(
    "keeps a null name distinct from an empty label ($label, $warp)",
    async ({ label, warp }) => {
      const renderer = new FakeRenderer();
      const context = createContext([
        `[warp(name=${warp})]`,
        '[name="A"]inline',
        `[label(name=${label})]`,
        '[name="B"]landed',
      ]);
      context.storyVariables = { target: null };
      const runtime = new StoryRuntime(context, renderer, new FakeAudio());

      await runtime.start();

      expect(renderer.dialogueTexts.filter(Boolean)).toEqual(["inline"]);
      runtime.destroy();
    },
  );

  it("matches label variables by their original keys from the story config", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) =>
        Response.json(
          url.endsWith("/avg/metadata.json")
            ? {
                backgroundPpuMap: {},
                imagePpuMap: {},
                storyVariables: { Target: true },
              }
            : {},
        ),
      ),
    );
    try {
      for (const [key, expected] of [
        ["Target", "landed"],
        ["TARGET", "inline"],
      ]) {
        const context = await loadContextByScript(
          [
            `[warp(name="$${key}")]`,
            '[name="A"]inline',
            '[label(name="True")]',
            '[name="B"]landed',
          ].join("\n"),
        );
        const renderer = new FakeRenderer();
        const runtime = new StoryRuntime(context, renderer, new FakeAudio());
        try {
          await runtime.start();

          expect(renderer.dialogueTexts.filter(Boolean)).toEqual([expected]);
          expect(context.audioVariables).toEqual({ target: true });
        } finally {
          runtime.destroy();
        }
      }
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("lets warp jump backward to an earlier label", async () => {
    const renderer = new FakeRenderer();
    const runtime = new StoryRuntime(
      createContext([
        '[label(name="back")]',
        '[name="A"]first',
        '[warp(name="back")]',
        '[name="B"]never',
      ]),
      renderer,
      new FakeAudio(),
    );

    await runtime.start();
    expect(renderer.lastDialogue).toEqual({ speaker: "A", text: "first" });

    await runtime.advance();
    await runtime.advance();
    expect(runtime.getState()).toBe("waiting_input");
    expect(renderer.dialogueTexts.filter(Boolean)).toEqual([
      "first",
      "first",
      "first",
    ]);
    runtime.destroy();
  });

  it("consumes the one-shot warp cursor so consecutive warps each jump", async () => {
    const renderer = new FakeRenderer();
    const runtime = new StoryRuntime(
      createContext([
        '[warp(name="a")]',
        '[name="A"]skipped1',
        '[label(name="a")]',
        '[warp(name="b")]',
        '[name="B"]skipped2',
        '[label(name="b")]',
        '[name="C"]landed2',
      ]),
      renderer,
      new FakeAudio(),
    );

    await runtime.start();

    expect(runtime.getState()).toBe("waiting_input");
    expect(renderer.dialogueTexts.filter(Boolean)).toEqual(["landed2"]);
  });

  it("lands a warp onto the trailing implicit endtip and finishes", async () => {
    // The parser appends an implicit endtip after a final label (native
    // AVGParser._AppendEndTip), so the furthest a warp can land is that
    // endtip line: gotoIndex = labelIndex + 1 === the endtip's index. Manual
    // mode skips the endtip as a no-op, so the story finishes with no
    // dialogue shown -- native MoveNext takes the same consume-then-fetch
    // path for this in-range target.
    const renderer = new FakeRenderer();
    const warnings: RuntimeWarning[] = [];
    const runtime = new StoryRuntime(
      createContext([
        '[warp(name="tail")]',
        '[name="A"]skipped',
        '[label(name="tail")]',
      ]),
      renderer,
      new FakeAudio(),
      { onWarning: (warning) => warnings.push(warning) },
    );

    const started = runtime.start();
    await renderer.frames.advance(16, 200);
    await started;

    expect(runtime.getState()).toBe("finished");
    expect(renderer.dialogueTexts).toEqual([]);
    expect(warnings).toEqual([]);
  });

  it("overwrites duplicate label names with the later registration", async () => {
    const renderer = new FakeRenderer();
    const runtime = new StoryRuntime(
      createContext([
        '[warp(name="d")]',
        '[label(name="d")]',
        '[name="A"]first',
        '[label(name="d")]',
        '[name="B"]second',
      ]),
      renderer,
      new FakeAudio(),
    );

    await runtime.start();

    expect(renderer.dialogueTexts.filter(Boolean)).toEqual(["second"]);
  });

  it("keeps the decision gate untouched when a warp jumps over a predicate", async () => {
    // Native MoveNext consumes the flow cursor and then asks the predicator
    // about the landing command; the predicator's references only change when
    // a predicate command runs, so the jumped-over predicate never applies.
    const renderer = new FakeRenderer();
    renderer.decisionValue = 2;
    renderer.decisionIndex = 1;
    const runtime = new StoryRuntime(
      createContext([
        '[decision(options="left;right",values="1;2")]',
        '[predicate(references="2")]',
        '[warp(name="g")]',
        '[predicate(references="1")]',
        '[label(name="g")]',
        '[name="B"]right',
      ]),
      renderer,
      new FakeAudio(),
    );

    await runtime.start();

    expect(renderer.lastDialogue).toEqual({ speaker: "B", text: "right" });
  });

  it("treats a warp miss and a missing name as silent no-ops without warnings", async () => {
    const renderer = new FakeRenderer();
    const warnings: RuntimeWarning[] = [];
    const runtime = new StoryRuntime(
      createContext([
        "[label]",
        '[warp(name="nowhere")]',
        "[warp]",
        '[name="A"]after',
      ]),
      renderer,
      new FakeAudio(),
      { onWarning: (warning) => warnings.push(warning) },
    );

    await runtime.start();

    expect(renderer.lastDialogue).toEqual({ speaker: "A", text: "after" });
    expect(warnings).toEqual([]);
  });

  it("keeps label lines silent no-ops that do not interrupt playback", async () => {
    const renderer = new FakeRenderer();
    const warnings: RuntimeWarning[] = [];
    const runtime = new StoryRuntime(
      createContext([
        '[name="A"]before',
        '[label(name="x")]',
        '[name="B"]after',
      ]),
      renderer,
      new FakeAudio(),
      { onWarning: (warning) => warnings.push(warning) },
    );

    await runtime.start();
    expect(renderer.lastDialogue).toEqual({ speaker: "A", text: "before" });

    await runtime.advance();
    expect(renderer.lastDialogue).toEqual({ speaker: "B", text: "after" });
    expect(warnings).toEqual([]);
  });

  it.each(['[Gotostage(target="main_15-02")]', '[GotoPage(dest="home")]'])(
    "continues silently after the game UI route %s",
    async (command) => {
      const renderer = new FakeRenderer();
      const warnings: RuntimeWarning[] = [];
      const runtime = new StoryRuntime(
        createContext([command, '[name="A"]after']),
        renderer,
        new FakeAudio(),
        { onWarning: (warning) => warnings.push(warning) },
      );

      await runtime.start();

      expect(runtime.getState()).toBe("waiting_input");
      expect(renderer.lastDialogue).toEqual({ speaker: "A", text: "after" });
      expect(warnings).toEqual([]);
    },
  );
});
