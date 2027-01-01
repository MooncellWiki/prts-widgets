import { describe, expect, it, vi } from "vitest";

import { StoryRuntime } from "@/engines/story-player/runtime";
import type { RuntimeWarning } from "@/engines/story-player/types";

import {
  createContext,
  FakeAudio,
  FakeRenderer,
} from "../helpers/runtimeFakes";

describe("StoryRuntime", () => {
  it.each([
    "[Effect(layer=2)]",
    '[Effect(name="")]',
    "[Effect(name=null)]",
    "[Effect(__proto__=1)]",
    '[Effect("__proto__"=null)]',
  ])("warns and preserves pending battle effects for %s", async (command) => {
    const renderer = new FakeRenderer();
    const show = vi.spyOn(renderer, "showBattleEffect");
    const reset = vi.spyOn(renderer, "resetBattleEffects");
    const onWarning = vi.fn();
    const runtime = new StoryRuntime(
      createContext([
        '[Effect(name="spark",delay=0.2)]',
        command,
        '[name="A"]next',
      ]),
      renderer,
      new FakeAudio(),
      { onWarning },
    );

    await runtime.start();

    expect(show).toHaveBeenCalledTimes(1);
    expect(reset).not.toHaveBeenCalled();
    expect(onWarning).toHaveBeenCalledWith(
      expect.objectContaining({ type: "unsupported_visual" }),
    );
    expect(runtime.getState()).toBe("waiting_input");
  });

  it.each([
    "[Effect(bogus)]",
    '[Effect("unterminated=1)]',
    '[Effect($id="/Date(253402300800000)/")]',
  ])(
    "warns invalid_parameter and preserves pending battle effects for %s",
    async (command) => {
      const renderer = new FakeRenderer();
      const show = vi.spyOn(renderer, "showBattleEffect");
      const reset = vi.spyOn(renderer, "resetBattleEffects");
      const onWarning = vi.fn();
      const runtime = new StoryRuntime(
        createContext([
          '[Effect(name="spark",delay=0.2)]',
          command,
          '[name="A"]next',
        ]),
        renderer,
        new FakeAudio(),
        { onWarning },
      );

      await runtime.start();

      expect(show).toHaveBeenCalledTimes(1);
      expect(reset).not.toHaveBeenCalled();
      expect(onWarning).toHaveBeenCalledWith(
        expect.objectContaining({ type: "invalid_parameter", lineNumber: 2 }),
      );
      expect(runtime.getState()).toBe("waiting_input");
      runtime.destroy();
    },
  );

  it.each(["[Effect]", '[Effect("$id":"1")]', '[Effect($type="ignored")]'])(
    "clears pending battle effects for an empty dictionary in %s",
    async (command) => {
      const renderer = new FakeRenderer();
      const reset = vi.spyOn(renderer, "resetBattleEffects");
      const runtime = new StoryRuntime(
        createContext([
          '[Effect(name="spark",delay=0.2)]',
          command,
          '[name="A"]next',
        ]),
        renderer,
        new FakeAudio(),
      );

      await runtime.start();

      expect(reset.mock.calls).toEqual([["battle", 0, 0]]);
      runtime.destroy();
    },
  );

  it("maps camerashake to native defaults and parameters", async () => {
    const renderer = new FakeRenderer();
    const runtime = new StoryRuntime(
      createContext([
        "[camerashake(xstrength=12,ystrength=8)]",
        "[camerashake(duration=0.5,randomness=40,vibrato=18,block=true,stop=true)]",
        '[name="A"]ok',
      ]),
      renderer,
      new FakeAudio(),
    );

    await runtime.start();

    expect(renderer.shakeCalls).toEqual([
      {
        block: false,
        durationMs: 10_000,
        fadeOut: false,
        infinite: true,
        randomness: 90,
        stop: false,
        vibrato: 10,
        xStrength: 12,
        yStrength: 8,
      },
      {
        block: false,
        durationMs: 500,
        fadeOut: false,
        infinite: false,
        randomness: 40,
        stop: true,
        vibrato: 18,
        xStrength: 1,
        yStrength: 0,
      },
    ]);
    expect(runtime.getState()).toBe("waiting_input");
  });

  it("scales camerashake duration by animateRatio before the infinite sign test", async () => {
    const renderer = new FakeRenderer();
    const runtime = new StoryRuntime(
      createContext(["[camerashake(duration=2,block=true)]", '[name="A"]done']),
      renderer,
      new FakeAudio(),
      { animateRatio: 0.25 },
    );

    await runtime.start();

    // Native computes scaled = animateRatio * duration once (0x183E32E52);
    // loops/durationMs/waypoint count all derive from the scaled value.
    expect(renderer.shakeCalls).toEqual([
      {
        block: true,
        durationMs: 500,
        fadeOut: false,
        infinite: false,
        randomness: 90,
        stop: false,
        vibrato: 10,
        xStrength: 1,
        yStrength: 0,
      },
    ]);
  });

  it("skips camerashake entirely at animateRatio 0 like native IsZero", async () => {
    const renderer = new FakeRenderer();
    const runtime = new StoryRuntime(
      createContext([
        "[camerashake(duration=2,block=true)]",
        "[camerashake(duration=0.5)]",
        '[name="A"]done',
      ]),
      renderer,
      new FakeAudio(),
      { animateRatio: 0 },
    );

    await runtime.start();

    // animateRatio 0 collapses every duration (including the -1 default) to
    // ±0; native MathUtil.IsZero(scaled) returns without shaking or blocking,
    // and the renderer's durationMs <= 0 skip mirrors that.
    expect(renderer.shakeCalls).toEqual([
      {
        block: false,
        durationMs: 0,
        fadeOut: false,
        infinite: false,
        randomness: 90,
        stop: false,
        vibrato: 10,
        xStrength: 1,
        yStrength: 0,
      },
      {
        block: false,
        durationMs: 0,
        fadeOut: false,
        infinite: false,
        randomness: 90,
        stop: false,
        vibrato: 10,
        xStrength: 1,
        yStrength: 0,
      },
    ]);
    expect(runtime.getState()).toBe("waiting_input");
  });

  it("maps blocker RGBA endpoints, styles, and native zero-duration blocking", async () => {
    const renderer = new FakeRenderer();
    const runtime = new StoryRuntime(
      createContext([
        '[blocker(a=1,r=255,g=128,b=0,afrom=0,rfrom=0,gfrom=0,bfrom=0,style="slider",inverse=true,fadetime=0,block=true,image="mask")]',
        '[name="A"]ok',
      ]),
      renderer,
      new FakeAudio(),
    );

    await runtime.start();

    expect(renderer.blockerCalls).toEqual([
      {
        block: false,
        fadeMs: 0,
        from: { a: 0, b: 0, g: 0, r: 0 },
        image: "mask",
        inverse: true,
        style: "slider",
        to: { a: 1, b: 0, g: 128, r: 255 },
      },
    ]);
  });

  it("converts boxed blocker floats and booleans like 2791", async () => {
    const renderer = new FakeRenderer();
    const runtime = new StoryRuntime(
      createContext([
        '[blocker(r="1,024",afrom=null,fadetime=0.25,block=" TRUE ",inverse=1,style="slider")]',
        '[name="A"]ok',
      ]),
      renderer,
      new FakeAudio(),
    );

    await runtime.start();

    expect(renderer.blockerCalls).toEqual([
      expect.objectContaining({
        block: true,
        from: expect.objectContaining({ a: 0 }),
        inverse: true,
        to: expect.objectContaining({ r: 1024 }),
      }),
    ]);
  });

  it.each([
    {
      name: "keeps block",
      animateRatio: 0.5,
      expected: [
        [300, true],
        [1000, true],
      ],
    },
    {
      // quick_play speed family has animateRatio = 0; the constructor option
      // applies the same ratio to the default speed.
      name: "drops block at zero duration",
      animateRatio: 0,
      expected: [
        [0, false],
        [0, false],
      ],
    },
  ])(
    "scales blocker fadetime by animateRatio $animateRatio like native CalculateFadetime and $name",
    async ({ animateRatio, expected }) => {
      const renderer = new FakeRenderer();
      const runtime = new StoryRuntime(
        createContext([
          "[Blocker(a=1, r=0,g=0, b=0, fadetime=0.6, block=true)]",
          '[Blocker(a=0, r=0,g=0, b=0, fadetime=2, style="verticalslider", block=true)]',
          '[name="A"]ok',
        ]),
        renderer,
        new FakeAudio(),
        { animateRatio },
      );

      await runtime.start();

      expect(
        renderer.blockerCalls.map((call) => [call.fadeMs, call.block]),
      ).toEqual(expected);
    },
  );

  it("keeps cameraeffect values case-sensitive and degrades Chaos structurally", async () => {
    const renderer = new FakeRenderer();
    const warnings: RuntimeWarning[] = [];
    const runtime = new StoryRuntime(
      createContext([
        '[cameraeffect(effect="Grayscale",initamount=0.2,amount=0.8,fadetime=0.5,block=true,keep=true)]',
        '[cameraeffect(effect="Colorinverse",keep=true,block=true)]',
        '[cameraeffect(effect="Chaos",keep=true)]',
        '[cameraeffect(effect="grayscale",amount=1)]',
        '[name="A"]ok',
      ]),
      renderer,
      new FakeAudio(),
      { onWarning: (warning) => warnings.push(warning) },
    );

    await runtime.start();

    expect(renderer.cameraEffectCalls).toEqual([
      {
        amount: 0.8,
        block: true,
        durationMs: 500,
        effect: "Grayscale",
        initialAmount: 0.2,
        keep: true,
      },
      {
        amount: 1,
        block: false,
        durationMs: 0,
        effect: "Colorinverse",
        initialAmount: undefined,
        keep: true,
      },
    ]);
    expect(warnings).toEqual([
      expect.objectContaining({
        detail: "cameraeffect:Chaos",
        type: "unsupported_visual",
      }),
    ]);
  });

  it("scales cameraeffect fade time by the current-speed animateRatio", async () => {
    // Native 0x183E327C1: fadetime = raw * AVGController.animateRatio. The
    // default speed keeps ratio 1, so only ratio-bearing speeds change it.
    const scaledRenderer = new FakeRenderer();
    const scaled = new StoryRuntime(
      createContext([
        '[cameraeffect(effect="Grayscale",amount=1,fadetime=2,block=true)]',
        '[name="A"]ok',
      ]),
      scaledRenderer,
      new FakeAudio(),
      { animateRatio: 0.5 },
    );

    await scaled.start();

    expect(scaledRenderer.cameraEffectCalls.at(-1)?.durationMs).toBe(1000);

    const quickRenderer = new FakeRenderer();
    const quick = new StoryRuntime(
      createContext([
        '[cameraeffect(effect="Grayscale",amount=1,fadetime=2,block=true)]',
        '[name="A"]ok',
      ]),
      quickRenderer,
      new FakeAudio(),
    );

    quick.setAutoPlayMode("quick_play");
    await quick.start();

    expect(quickRenderer.cameraEffectCalls.at(-1)?.durationMs).toBe(0);
  });

  it("keeps focusout duration unscaled and ignores fadetime", async () => {
    const renderer = new FakeRenderer();
    const runtime = new StoryRuntime(
      createContext([
        '[focusout(duration=1.5,type="bg",from=0.25,to=1,block=true)]',
        '[focusout(type="cgitem",id="cgitem_61_i02",from=-1,to=0.5,block=true,fadetime=9)]',
        '[name="A"]ok',
      ]),
      renderer,
      new FakeAudio(),
    );

    runtime.setAutoPlayMode("quick_play");
    await runtime.start();

    expect(renderer.focusOutCalls).toEqual([
      { block: true, durationMs: 1500, from: 0.25, id: "", to: 1, type: "bg" },
      {
        block: false,
        durationMs: 0,
        from: undefined,
        id: "cgitem_61_i02",
        to: 0.5,
        type: "cgitem",
      },
    ]);
  });

  it("maps focusparam defaults and keeps effect values case-sensitive", async () => {
    const renderer = new FakeRenderer();
    const runtime = new StoryRuntime(
      createContext([
        '[focusparam(effect="Grayscale",blur=false)]',
        '[focusparam(effect="Colorinverse")]',
        '[focusparam(effect="grayscale",blur=true)]',
        "[focusparam]",
        '[name="A"]ok',
      ]),
      renderer,
      new FakeAudio(),
    );

    await runtime.start();

    expect(renderer.focusParamCalls).toEqual([
      { blur: false, color: "Grayscale" },
      { blur: true, color: "Colorinverse" },
      { blur: true, color: "None" },
      { blur: true, color: "None" },
    ]);
  });

  it("maps curtain commands with native alpha and block args", async () => {
    const renderer = new FakeRenderer();
    const runtime = new StoryRuntime(
      createContext([
        "[curtain(direction=0,fillfrom=0.01,fillto=0.2,fadetime=1.5,isblock=true)]",
        "[curtain(direction=4,fillto=0.08,a=0.5,fadetime=0.25,block=true)]",
        '[name="A"]ok',
      ]),
      renderer,
      new FakeAudio(),
    );

    await runtime.start();

    expect(renderer.curtainCalls).toEqual([
      {
        alphaFrom: undefined,
        alphaTo: undefined,
        block: false,
        delayMs: 0,
        direction: 0,
        fadeMs: 1500,
        fillFrom: 0.01,
        fillTo: 0.2,
        grad: false,
      },
      {
        alphaFrom: undefined,
        alphaTo: 0.5,
        block: true,
        delayMs: 0,
        direction: 4,
        fadeMs: 250,
        fillFrom: 1,
        fillTo: 0.08,
        grad: false,
      },
    ]);
    expect(runtime.getState()).toBe("waiting_input");
  });

  it("rounds boxed curtain directions and converts block and grad like 2791", async () => {
    const renderer = new FakeRenderer();
    const runtime = new StoryRuntime(
      createContext([
        '[curtain(direction="1.6",fillto=0.5)]',
        '[curtain(direction=1.6,fadetime=0.25,block=1,grad=" TRUE ")]',
        "[curtain(direction=4.5,fadetime=0)]",
        '[name="A"]ok',
      ]),
      renderer,
      new FakeAudio(),
    );

    await runtime.start();

    expect(renderer.curtainCalls).toEqual([
      expect.objectContaining({ block: true, direction: 2, grad: true }),
      expect.objectContaining({ block: false, direction: 4, grad: false }),
    ]);
    expect(renderer.curtainClearCalls).toEqual([]);
  });

  it("ignores the non-native curtain ato key", async () => {
    const renderer = new FakeRenderer();
    const runtime = new StoryRuntime(
      createContext([
        "[curtain(direction=4,fillfrom=0.18,fillto=0.18,afrom=0,ato=1,fadetime=0.1,block=true)]",
        '[name="A"]ok',
      ]),
      renderer,
      new FakeAudio(),
    );

    await runtime.start();

    expect(renderer.curtainCalls).toEqual([
      {
        alphaFrom: 0,
        alphaTo: undefined,
        block: true,
        delayMs: 0,
        direction: 4,
        fadeMs: 100,
        fillFrom: 0.18,
        fillTo: 0.18,
        grad: false,
      },
    ]);
  });

  it("clears all curtains when direction is omitted", async () => {
    const renderer = new FakeRenderer();
    const runtime = new StoryRuntime(
      createContext(["[curtain(fadetime=0.3,block=true)]", '[name="A"]ok']),
      renderer,
      new FakeAudio(),
    );

    await runtime.start();

    // _HideAllCurtains returns a literal false from every exit, so the clear path
    // never blocks even when the script asks for it.
    expect(renderer.curtainClearCalls).toEqual([300]);
    expect(renderer.curtainCalls).toEqual([]);
    expect(runtime.getState()).toBe("waiting_input");
  });

  it("scales curtain fadetime by animateRatio", async () => {
    const renderer = new FakeRenderer();
    const runtime = new StoryRuntime(
      createContext([
        "[curtain(direction=2,fillfrom=1,fillto=0,fadetime=1.5,block=true)]",
        '[name="A"]ok',
      ]),
      renderer,
      new FakeAudio(),
      { animateRatio: 0.5 },
    );

    await runtime.start();

    // _ExecuteCurtain inlines scaledFadetime = animateRatio * fadetime.
    expect(renderer.curtainCalls).toEqual([
      {
        alphaFrom: undefined,
        alphaTo: undefined,
        block: true,
        delayMs: 0,
        direction: 2,
        fadeMs: 750,
        fillFrom: 1,
        fillTo: 0,
        grad: false,
      },
    ]);
  });

  it("drops curtain blocking when animateRatio zeroes the fade", async () => {
    const renderer = new FakeRenderer();
    const runtime = new StoryRuntime(
      createContext([
        "[curtain(direction=0,fillfrom=1,fillto=0,fadetime=3,block=true)]",
        "[curtain(fadetime=2,block=true)]",
        '[name="A"]ok',
      ]),
      renderer,
      new FakeAudio(),
      { animateRatio: 0 },
    );

    await runtime.start();

    // quick_play (animateRatio 0) lands in the instant branches: the
    // closure's block field is zeroed for the single-side path, direction<0
    // returns literal false, and a fadetime=3 close can no longer stall the
    // fast-forward.
    expect(renderer.curtainCalls).toEqual([
      {
        alphaFrom: undefined,
        alphaTo: undefined,
        block: false,
        delayMs: 0,
        direction: 0,
        fadeMs: 0,
        fillFrom: 1,
        fillTo: 0,
        grad: false,
      },
    ]);
    expect(renderer.curtainClearCalls).toEqual([0]);
    expect(runtime.getState()).toBe("waiting_input");
  });

  it("tests the scaled fade against the 2791 IsZero tolerance for both panels", async () => {
    const renderer = new FakeRenderer();
    const runtime = new StoryRuntime(
      createContext([
        "[blocker(fadetime=0.00002,block=true)]",
        "[blocker(fadetime=0.00004,block=true)]",
        "[blocker(fadetime=-0.00002,block=true)]",
        "[blocker(fadetime=-0.00004,block=true)]",
        "[curtain(direction=0,fadetime=0.00002,block=true)]",
        "[curtain(direction=0,fadetime=0.00004,block=true)]",
        "[curtain(direction=0,fadetime=-0.00002,block=true)]",
        "[curtain(direction=0,fadetime=-0.00004,block=true)]",
        '[name="A"]next',
      ]),
      renderer,
      new FakeAudio(),
      { animateRatio: 0.5 },
    );

    await runtime.start();

    for (const calls of [renderer.blockerCalls, renderer.curtainCalls]) {
      expect(calls.map(({ block, fadeMs }) => [block, fadeMs])).toEqual([
        [false, 0],
        [true, 0.02],
        [false, 0],
        [true, -0.02],
      ]);
    }
  });
});
