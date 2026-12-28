import { setImmediate } from "node:timers/promises";

import { describe, expect, it, vi } from "vitest";

import { createExecutionHandle } from "@/widgets/StoryPlayer/engine/execution";
import { collectContextAssetUrls } from "@/widgets/StoryPlayer/engine/preload";
import { StoryRuntime } from "@/widgets/StoryPlayer/engine/runtime";
import type { RuntimeWarning } from "@/widgets/StoryPlayer/engine/types";

import {
  createContext,
  FakeAudio,
  FakeRenderer,
} from "../helpers/runtimeFakes";

describe("StoryRuntime", () => {
  it("resolves ImgEffect CGs and numeric AvgDisplay effect styles consistently with preload", async () => {
    const renderer = new FakeRenderer();
    const show = vi.spyOn(renderer, "showBattleEffect");
    const clear = vi.spyOn(renderer, "resetBattleEffects");
    const context = createContext([
      '[ImgEffect(name="avg_distortion",image="$cg",delay=1,flip=1)]',
      "[ImgEffect]",
      '[avgdisplay(id="1",style=3,name="$fx",slot="bgover")]',
      '[avgdisplay(id="2",style=4,name="$bgfx",slot="charover")]',
      '[name="A"]ok',
    ]);
    context.storyVariables = { cg: "66_I09", fx: "avg_battle", bgfx: "avg_bg" };
    const imageUrl = expect.stringContaining("/avg/images/66_i09.png");
    const url = expect.stringContaining(
      "/effects/image/avg_distortion.avgfx.tar",
    );
    expect(collectContextAssetUrls(context)).toEqual(
      expect.arrayContaining([
        imageUrl,
        url,
        expect.stringContaining("/effects/battle/avg_battle.avgfx.tar"),
        expect.stringContaining("/effects/background/avg_bg.avgfx.tar"),
      ]),
    );
    const runtime = new StoryRuntime(context, renderer, new FakeAudio());
    await runtime.start();
    expect(show).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: "image",
        imageUrl,
        url,
        delayMs: 0,
        layer: 1,
        rotationY: 0,
      }),
    );
    expect(clear).toHaveBeenCalledWith("image", 1, 0);
    expect(renderer.avgDisplayCalls).toMatchObject([
      { style: "effect", name: "avg_battle" },
      { style: "bgeffect", name: "avg_bg" },
    ]);
    runtime.destroy();
  });

  it("dispatches interlude begin and clear without resolving an unused avatar", async () => {
    const renderer = new FakeRenderer();
    const context = createContext([
      '[interlude(channel=1,maskid="ui_cutin_mask_horizon",type=3,name="avg_npc_1#2$1")]',
      '[interlude(channel=1,clear=true,type=3,name="avg_npc_1#2$1")]',
      '[charactercutin(widgetID=true,name="avg_npc_1-1$1")]',
      '[charactercutin(widgetID="True")]',
      '[name="A"]ok',
    ]);
    context.linkMap.avg_npc_1!.bodies = [1];
    const runtime = new StoryRuntime(context, renderer, new FakeAudio());
    await runtime.start();
    expect(renderer.interludeCalls.map(({ clear }) => clear)).toEqual([
      false,
      true,
    ]);
    expect(
      renderer.characterCutinCalls.map(({ widgetId }) => widgetId),
    ).toEqual(["True", "True"]);
    expect(renderer.characterCutinCalls[0].characterMissing).toBe(true);
  });
  it("preserves boxed Single values, submillisecond times and unnamed cutin type ordinals", async () => {
    const renderer = new FakeRenderer();
    const runtime = new StoryRuntime(
      createContext([
        '[interlude(channel=3,afrom=true,ato=null,aduration="0,001",duration=-1,type=42)]',
        '[charactercutin(widgetID="1",name="avg_missing",fadetime=0.0006)]',
        '[name="A"]ok',
      ]),
      renderer,
      new FakeAudio(),
    );
    await runtime.start();
    expect(renderer.interludeCalls[0]).toMatchObject({
      alphaFrom: 1,
      alphaTo: 0,
      alphaDurationMs: 1000,
      durationMs: -1000,
      type: 42,
    });
    expect(renderer.characterCutinCalls[0].fadeMs).toBeCloseTo(0.6, 5);
  });

  it("maps avgdisplay lifecycle and feature parameters", async () => {
    const renderer = new FakeRenderer();
    const runtime = new StoryRuntime(
      createContext([
        '[avgdisplay(id="1",name="bg_black",style="bg",slot="bgover",layer=2,afrom=0,ato=0.6,duration=2,isblock=true)]',
        '[avgdisplay(id="2",name="act3mainss_01",style="animekv",slot="cgover",x=-200,y=80,scalex=1.2,scaley=1.2,entryfrom=0,entryto=0.2,duration=5,block=true)]',
        '[avgdisplay(id="1")]',
        '[name="A"]ok',
      ]),
      renderer,
      new FakeAudio(),
    );

    await runtime.start();

    expect(renderer.avgDisplayCalls).toEqual([
      expect.objectContaining({
        alphaFrom: 0,
        alphaTo: 0.6,
        durationMs: 2000,
        id: "1",
        layer: 2,
        name: "bg_black",
        slot: "bgover",
        style: "bg",
      }),
      expect.objectContaining({
        durationMs: 5000,
        entryFrom: 0,
        entryTo: 0.2,
        id: "2",
        name: "act3mainss_01",
        scaleX: 1.2,
        scaleY: 1.2,
        slot: "cgover",
        style: "animekv",
        x: -200,
        y: 80,
      }),
      expect.objectContaining({
        id: "1",
        name: "",
      }),
    ]);
  });

  it("canonicalizes avgdisplay style/slot like GenTypeFromRaw / GenSlotFromRaw", async () => {
    const renderer = new FakeRenderer();
    const runtime = new StoryRuntime(
      createContext([
        '[avgdisplay(id="9",name="bg_black",style=5,slot=1)]',
        '[avgdisplay(id="9",name="bg_black",style=" +05 ",slot="01")]',
        '[avgdisplay(id="9",name="bg_black",style="bg",slot="bgover")]',
        '[avgdisplay(id="9",name="bg_black",style="BG",slot="BgOver")]',
        '[name="A"]ok',
      ]),
      renderer,
      new FakeAudio(),
    );

    await runtime.start();

    // Native parses integers first (Int32.TryParse: surrounding whitespace,
    // sign and leading zeros allowed), so the first three spellings are the
    // same BG / BG_OVERLAY members: identical canonical values reach the
    // panel (no holder rebuild) and pick up the bg fade default 0.1s.
    // Aliases are case-sensitive, so "BG"/"BgOver" stay raw (NONE).
    expect(renderer.avgDisplayCalls).toEqual([
      expect.objectContaining({ durationMs: 100, slot: "bgover", style: "bg" }),
      expect.objectContaining({ durationMs: 100, slot: "bgover", style: "bg" }),
      expect.objectContaining({ durationMs: 100, slot: "bgover", style: "bg" }),
      expect.objectContaining({ durationMs: 0, slot: "BgOver", style: "BG" }),
    ]);
  });

  it.each([
    { durationMs: 50, mode: "default" },
    { durationMs: 0, mode: "quick_play" },
  ] as const)("scales avgdisplay's bg default in $mode", async (expected) => {
    const renderer = new FakeRenderer();
    const runtime = new StoryRuntime(
      createContext([
        '[avgdisplay(id="1",name="bg_black",style=" +05 ",slot=1,block=true)]',
        '[name="A"]next',
      ]),
      renderer,
      new FakeAudio(),
      { animateRatio: 0.5 },
    );

    runtime.setAutoPlayMode(expected.mode);
    await runtime.start();

    expect(renderer.avgDisplayCalls).toEqual([
      expect.objectContaining({
        durationMs: expected.durationMs,
        slot: "bgover",
        style: "bg",
      }),
    ]);
  });

  it.each([
    {
      flags: "block=true",
      waits: true,
    },
    {
      flags: "isblock=true",
      waits: false,
    },
  ])(
    "honors $flags when avgdisplay returns a running tween",
    async ({ flags, waits }) => {
      const renderer = new FakeRenderer();
      const animation = createExecutionHandle(true);
      vi.spyOn(renderer, "setAvgDisplay").mockReturnValueOnce(animation);
      const runtime = new StoryRuntime(
        createContext([
          `[avgdisplay(id="1",name="bg_black",style="bg",slot="bgover",${flags})]`,
          '[name="A"]after',
        ]),
        renderer,
        new FakeAudio(),
      );
      const started = runtime.start();
      try {
        await setImmediate();
        expect(runtime.getState()).toBe(waits ? "running" : "waiting_input");

        animation.end();
        renderer.frames.step();
        await started;
        expect(runtime.getDisplayedLineIndex()).toBe(2);
      } finally {
        runtime.destroy();
        await started;
      }
    },
  );

  it("rejects showitem styles the panel does not register", async () => {
    const renderer = new FakeRenderer();
    const warnings: RuntimeWarning[] = [];
    const runtime = new StoryRuntime(
      createContext(['[ShowItem(image="item_a",style="cg")]', '[name="A"]ok']),
      renderer,
      new FakeAudio(),
      { onWarning: (warning) => warnings.push(warning) },
    );

    await runtime.start();

    // _slotStyles has only photo and cutin, so `cg` misses _FindSlotStyle and
    // the command finishes without rendering anything.
    expect(renderer.showItemCalls).toEqual([]);
    expect(warnings).toEqual([
      expect.objectContaining({
        command: "showitem",
        detail: "showitem style is not registered: cg",
        type: "invalid_parameter",
      }),
    ]);
  });

  it("selects the default photo slot and sends hideitem to it", async () => {
    const renderer = new FakeRenderer();
    const warnings: RuntimeWarning[] = [];
    const runtime = new StoryRuntime(
      createContext([
        '[showitem(image="item_act12side_1")]',
        "[hideitem]",
        '[name="Tips"]ok',
      ]),
      renderer,
      new FakeAudio(),
      {
        onWarning: (warning) => warnings.push(warning),
      },
    );

    await runtime.start();

    // The panel selects the slot and forwards the command's original params.
    expect(renderer.showItemCalls).toEqual([
      {
        args: { image: "item_act12side_1" },
        key: "item_act12side_1",
        style: "photo",
      },
    ]);
    expect(renderer.hideItemCalls).toEqual([{}]);
    expect(renderer.destroyItemCalls).toBe(1);
    expect(warnings).toEqual([]);
    expect(runtime.getState()).toBe("waiting_input");
  });

  it("destroys a lingering show-item slot when playback reaches the story end", async () => {
    const renderer = new FakeRenderer();
    const runtime = new StoryRuntime(
      createContext([
        '[showitem(image="item_act12side_1")]',
        '[name="A"]the end',
      ]),
      renderer,
      new FakeAudio(),
    );

    await runtime.start();

    // The script never runs hideitem; the item stays on screen through the
    // last dialogue line...
    expect(renderer.destroyItemCalls).toBe(0);
    expect(runtime.getState()).toBe("waiting_input");

    const advancing = runtime.advance();
    await renderer.frames.advance(16, 16, 16, 200);
    await advancing;

    // ...and the end-of-story reset (native AVGShowItemPanel.OnReset →
    // _Reset) tears it down without a fade.
    expect(runtime.getState()).toBe("finished");
    expect(renderer.destroyItemCalls).toBe(1);
    expect(renderer.hideItemCalls).toEqual([]);
  });

  it("destroys a lingering show-item slot when a skip ends the story", async () => {
    const renderer = new FakeRenderer();
    const runtime = new StoryRuntime(
      createContext([
        '[skipnode(mode="skip")]',
        '[showitem(image="item_act12side_1")]',
        '[name="A"]skipped',
        '[skipnode(mode="skip")]',
        '[name="B"]unreachable',
      ]),
      renderer,
      new FakeAudio(),
    );

    await runtime.start();

    expect(renderer.destroyItemCalls).toBe(0);

    await runtime.skipNode();

    // Skipping past the last anchor ends the story, and the native reset
    // path destroys a live show-item slot on the way out.
    expect(runtime.getState()).toBe("finished");
    expect(renderer.destroyItemCalls).toBe(1);
    expect(renderer.hideItemCalls).toEqual([]);
  });

  it("warns and still plays the placeholder slot for a showitem without an image", async () => {
    const renderer = new FakeRenderer();
    const warnings: RuntimeWarning[] = [];
    const runtime = new StoryRuntime(
      createContext([
        '[showitem(style="photo")]',
        "[hideitem]",
        '[name="A"]ok',
      ]),
      renderer,
      new FakeAudio(),
      { onWarning: (warning) => warnings.push(warning) },
    );

    await runtime.start();

    // Native `_ShowItem` has no empty-image guard: the slot is instantiated,
    // the sprite load fails and the placeholder fade still plays, so the
    // following hideitem finds a live `_slotInUse` and blocks.
    expect(renderer.showItemCalls).toEqual([
      expect.objectContaining({ key: null }),
    ]);
    expect(renderer.hideItemCalls).toEqual([{}]);
    expect(renderer.destroyItemCalls).toBe(1);
    expect(warnings).toEqual([
      expect.objectContaining({
        command: "showitem",
        detail: "showitem: image is empty",
        type: "invalid_parameter",
      }),
    ]);
  });

  it("fades a live slot out before rejecting an unregistered showitem style", async () => {
    const renderer = new FakeRenderer();
    const warnings: RuntimeWarning[] = [];
    const runtime = new StoryRuntime(
      createContext([
        '[showitem(image="item_a")]',
        '[showitem(image="item_b",style="cg",fadetime=0.2)]',
        "[hideitem]",
        '[name="A"]ok',
      ]),
      renderer,
      new FakeAudio(),
      { onWarning: (warning) => warnings.push(warning) },
    );

    await runtime.start();

    // The replacement branch runs the old slot's Hide (with the new command's
    // fadetime) and `_Reset` before `_ShowItem` misses the style, so the later
    // hideitem has no slot left to block on.
    expect(renderer.showItemCalls.map((call) => call.key)).toEqual(["item_a"]);
    expect(renderer.hideItemCalls).toEqual([
      { fadetime: 0.2, image: "item_b", style: "cg" },
    ]);
    expect(renderer.destroyItemCalls).toBe(1);
    expect(warnings).toEqual([
      expect.objectContaining({
        detail: "showitem style is not registered: cg",
        type: "invalid_parameter",
      }),
    ]);
  });

  it("maps interlude parameters and preserves the native channel default mismatch", async () => {
    const renderer = new FakeRenderer();
    const warnings: RuntimeWarning[] = [];
    const runtime = new StoryRuntime(
      createContext([
        '[interlude(channel=3,type=2,slot="m",name="bg_test",maskid="square",size="290,320",offset="10,-20",pfrom="1,2",pto="3,4",duration=2,sfrom="1,1",sto="2,2",sduration=1,afrom=0.2,ato=0.8,aduration=0.5,switch=true,block=true,icharpos="1,2",icharscale="3,4")]',
        "[interlude(clear=true)]",
        "[interlude(channel=-1,clear=true)]",
        '[interlude(channel=3,type=1,name="cutin_char_1")]',
        '[name="A"]ok',
      ]),
      renderer,
      new FakeAudio(),
      { animateRatio: 0.5, onWarning: (warning) => warnings.push(warning) },
    );

    await runtime.start();

    expect(renderer.interludeCalls).toHaveLength(3);
    expect(renderer.interludeCalls[0]).toMatchObject({
      alphaDurationMs: 250,
      alphaFrom: Math.fround(0.2),
      alphaTo: Math.fround(0.8),
      block: true,
      channel: 3,
      dialogCharPos: { x: 1, y: 2 },
      dialogCharScale: { x: 3, y: 4 },
      durationMs: 1000,
      maskId: "square",
      offset: { x: 10, y: -20 },
      positionFrom: { x: 1, y: 2 },
      positionTo: { x: 3, y: 4 },
      scaleDurationMs: 500,
      scaleFrom: { x: 1, y: 1 },
      scaleTo: { x: 2, y: 2 },
      size: { x: 290, y: 320 },
      slot: "m",
      switchOn: true,
      type: 2,
    });
    expect(renderer.interludeCalls[1]).toMatchObject({
      channel: -1,
      clear: true,
    });
    // `switch` defaults to false (GetOrDefault), and type 1 never resolves
    // an AVG avatar (Cutin/Characters only).
    expect(renderer.interludeCalls[2]).toMatchObject({
      channel: 3,
      switchOn: false,
      type: 1,
    });
    expect(warnings).toEqual([
      expect.objectContaining({
        detail: "interlude channel is invalid: -1",
        type: "invalid_parameter",
      }),
    ]);
  });

  it.each([
    { raw: '"1,"', expected: { x: 0, y: 0 } },
    { raw: '"1,no"', expected: { x: 0, y: 0 } },
    { raw: '" "', expected: { x: 0, y: 0 } },
    { raw: '"2,3,4"', expected: { x: 2, y: 3 } },
    { raw: '""', expected: undefined },
  ])(
    "decodes interlude vectors and their presence flags from $raw",
    async ({ raw, expected }) => {
      const renderer = new FakeRenderer();
      const runtime = new StoryRuntime(
        createContext([
          `[interlude(channel=3,pfrom=${raw},pto="10,20",sfrom="1,1",sto=${raw},icharpos=${raw},icharscale=${raw})]`,
          '[name="A"]ok',
        ]),
        renderer,
        new FakeAudio(),
      );
      await runtime.start();
      expect(renderer.interludeCalls[0]).toMatchObject({
        positionFrom: expected,
        positionTo: expected && { x: 10, y: 20 },
        scaleFrom: expected && { x: 1, y: 1 },
        scaleTo: expected,
        dialogCharPos: expected,
        dialogCharScale: expected,
      });
    },
  );

  it("rounds interlude style with the native Convert.ToInt32 rules", async () => {
    const renderer = new FakeRenderer();
    const runtime = new StoryRuntime(
      createContext([
        "[interlude(channel=3,style=0.9)]",
        "[interlude(channel=3,style=1.5)]",
        "[interlude(channel=3,style=2.5)]",
        '[interlude(channel=3,style="3")]',
        '[name="A"]ok',
      ]),
      renderer,
      new FakeAudio(),
    );

    await runtime.start();

    expect(renderer.interludeCalls.map((input) => input.style)).toEqual([
      1, 2, 2, 3,
    ]);
  });

  it("converts interlude channels before validating and selecting the channel", async () => {
    const renderer = new FakeRenderer();
    const warnings: RuntimeWarning[] = [];
    const runtime = new StoryRuntime(
      createContext([
        "[interlude(channel=1.6)]",
        "[interlude(channel=1.5)]",
        "[interlude(channel=2.5)]",
        '[interlude(channel=" +3 ")]',
        "[interlude(channel=true)]",
        "[interlude(channel=null)]",
        "[interlude(channel=-0.6)]",
        '[name="A"]ok',
      ]),
      renderer,
      new FakeAudio(),
      { onWarning: (warning) => warnings.push(warning) },
    );

    await runtime.start();

    expect(renderer.interludeCalls.map((input) => input.channel)).toEqual([
      2, 2, 2, 3, 1, 0,
    ]);
    expect(warnings).toEqual([
      expect.objectContaining({
        detail: "interlude channel is invalid: -1",
        type: "invalid_parameter",
      }),
    ]);
  });

  it.each([
    { raw: "1", type: 1 },
    { raw: '" +02 "', type: 2 },
    { raw: '"uichar"', type: 1 },
    { raw: '"bg"', type: 2 },
    { raw: '"char"', type: 3 },
    { raw: "2.5", type: 0 },
    { raw: '"1.0"', type: 0 },
    { raw: '"1e0"', type: 0 },
    { raw: '" bg "', type: 0 },
    { raw: '"CHAR"', type: 0 },
    { raw: "2147483649", type: 0 },
  ])(
    "parses interlude type=$raw with Int32.TryParse",
    async ({ raw, type }) => {
      const renderer = new FakeRenderer();
      const runtime = new StoryRuntime(
        createContext([`[interlude(channel=3,type=${raw})]`, '[name="A"]ok']),
        renderer,
        new FakeAudio(),
      );

      await runtime.start();

      expect(renderer.interludeCalls).toEqual([
        expect.objectContaining({ type }),
      ]);
    },
  );

  it.each([
    { raw: "1", expected: true },
    { raw: "-2", expected: true },
    { raw: '" TRUE "', expected: true },
    { raw: "0", expected: false },
    { raw: '"fAlSe"', expected: false },
    { raw: "null", expected: false },
  ])(
    "converts interlude boolean parameters from $raw",
    async ({ raw, expected }) => {
      const renderer = new FakeRenderer();
      const runtime = new StoryRuntime(
        createContext([
          `[interlude(channel=3,block=${raw},clear=${raw},switch=${raw})]`,
          '[name="A"]ok',
        ]),
        renderer,
        new FakeAudio(),
      );

      await runtime.start();

      expect(renderer.interludeCalls).toEqual([
        expect.objectContaining({
          block: expected,
          clear: expected,
          switchOn: expected,
        }),
      ]);
    },
  );

  it("maps cgitem tween parameters and hidecgitem keys with native defaults", async () => {
    const renderer = new FakeRenderer();
    const runtime = new StoryRuntime(
      createContext([
        '[cgitem(image="cgitem_test",id="left",style="cg",pfrom="1,2",pto="3,4",pduration=2,pdelay=-0.5,sfrom=0.8,sto=1.2,sduration=3,sdelay=0.25,afrom=0,ato=1,aduration=1,adelay=0.1,rfrom=-10,rto=20,rduration=4,width=640,height=360,ease="Linear",block=1,layer=9,fadetime=8)]',
        '[hidecgitem(image="cgitem_test",id="left",block=" TRUE ")]',
        '[name="A"]ok',
      ]),
      renderer,
      new FakeAudio(),
    );

    await runtime.start();

    expect(renderer.cgItemCalls).toEqual([
      {
        alphaDelayMs: 100,
        alphaDurationMs: 1000,
        alphaFrom: 0,
        alphaTo: 1,
        assetKey: "cgitem_test",
        block: true,
        colorFrom: undefined,
        colorTo: undefined,
        ease: "Linear",
        height: 360,
        key: "cgitem_test_left",
        layer: 9,
        positionDelayMs: -500,
        positionDurationMs: 2000,
        positionFrom: { x: 1, y: 2 },
        positionTo: { x: 3, y: 4 },
        rotationDurationMs: 4000,
        rotationFrom: -10,
        rotationTo: 20,
        scaleDelayMs: 250,
        scaleDurationMs: 3000,
        scaleFrom: 0.8,
        scaleTo: 1.2,
        width: 640,
      },
    ]);
    expect(renderer.clearCgItemCalls).toEqual([
      {
        block: true,
        ease: "Linear",
        fadeMs: 130,
        key: "cgitem_test_left",
      },
    ]);
  });

  it("defaults cgitem ease to Linear like the native GetEnum call-site default", async () => {
    // `GetEnum<Ease>(param, "ease", (Ease)1, ...)`: DOTween `Ease` 1 is
    // Linear (`Unset` is 0, `InSine` is 2).
    const renderer = new FakeRenderer();
    const runtime = new StoryRuntime(
      createContext(['[cgitem(image="cgitem_test")]', '[name="A"]ok']),
      renderer,
      new FakeAudio(),
    );

    await runtime.start();

    expect(renderer.cgItemCalls).toEqual([
      expect.objectContaining({
        assetKey: "cgitem_test",
        ease: "Linear",
        key: "cgitem_test",
        layer: 0,
      }),
    ]);
  });

  it("keeps raw cgitem slot keys separate from normalized asset keys", async () => {
    const renderer = new FakeRenderer();
    const runtime = new StoryRuntime(
      createContext([
        '[cgitem(image=" CG_Item ",id="Left")]',
        '[hidecgitem(image=" CG_Item ",id="Left")]',
        '[hidecgitem(id="Left")]',
        '[name="A"]ok',
      ]),
      renderer,
      new FakeAudio(),
    );

    await runtime.start();

    expect(renderer.cgItemCalls).toEqual([
      expect.objectContaining({
        assetKey: "cg_item",
        key: " CG_Item _Left",
      }),
    ]);
    expect(renderer.clearCgItemCalls.map(({ key }) => key)).toEqual([
      " CG_Item _Left",
      "_Left",
    ]);
  });

  it("dispatches the built-in CG blocker without an image lookup", async () => {
    const renderer = new FakeRenderer();
    const runtime = new StoryRuntime(
      createContext([
        '[cgitem(style="blocker",id="Cover",block=true,aduration=5)]',
        '[hidecgitem(id="Cover")]',
        '[name="A"]after',
      ]),
      renderer,
      new FakeAudio(),
    );

    await runtime.start();
    expect(renderer.cgItemCalls[0]).toMatchObject({
      alphaDurationMs: 5000,
      assetKey: undefined,
      block: false,
      key: "_Cover",
    });
    expect(renderer.clearCgItemCalls[0]?.key).toBe("_Cover");
    expect(renderer.lastDialogue.text).toBe("after");
  });

  it("dispatches keyed CG shakes with scaled duration and explicit stop targets", async () => {
    const renderer = new FakeRenderer();
    const runtime = new StoryRuntime(
      createContext([
        '[cgitem(image=" CG_Item ",id="Left")]',
        '[cgitemshake(image=" CG_Item ",id="Left",duration=4,stop=0,block=1,xstrength=12,ystrength=8,vibrato=2.5,randomness=45,fadeout=" TrUe ")]',
        '[cgitemshake(image=" CG_Item ",id="Left")]',
        '[cgitemshake(image=" CG_Item ",id="Left",stop=-1,block=true)]',
        '[cgitemshake(stop=" TRUE ")]',
        '[name="A"]after',
      ]),
      renderer,
      new FakeAudio(),
      { animateRatio: 0.5 },
    );

    await runtime.start();
    expect(renderer.cgItemShakeCalls).toEqual([
      {
        block: true,
        durationMs: 2000,
        fadeOut: true,
        infinite: false,
        key: " CG_Item _Left",
        randomness: 45,
        vibrato: 2,
        xStrength: 12,
        yStrength: 8,
      },
      {
        block: false,
        durationMs: 10_000,
        fadeOut: false,
        infinite: true,
        key: " CG_Item _Left",
        randomness: 90,
        vibrato: 10,
        xStrength: 1,
        yStrength: 0,
      },
    ]);
    expect(renderer.cgItemShakeStops).toEqual([" CG_Item _Left", undefined]);
    expect(renderer.lastDialogue.text).toBe("after");
  });

  it("converts explicit null CG floats to zero", async () => {
    const renderer = new FakeRenderer();
    const runtime = new StoryRuntime(
      createContext([
        '[cgitem(image="a",ato=null,sto=null,rfrom=null)]',
        '[cgitemshake(image="a",duration=null,block=true,xstrength=null,randomness=null)]',
        '[name="A"]after',
      ]),
      renderer,
      new FakeAudio(),
    );

    await runtime.start();
    expect(renderer.cgItemCalls[0]).toMatchObject({
      alphaFrom: 1,
      alphaTo: 0,
      rotationFrom: 0,
      scaleFrom: 1,
      scaleTo: 0,
    });
    expect(renderer.cgItemShakeCalls[0]).toMatchObject({
      block: false,
      durationMs: 0,
      infinite: false,
      randomness: 0,
      xStrength: 0,
    });
    expect(renderer.lastDialogue.text).toBe("after");
  });

  it.each([
    { finish: "complete" as const, advances: true },
    { finish: "reset" as const, advances: false },
  ])(
    "handles an earlier CG show ending with $finish during a blocking shake",
    async ({ finish, advances }) => {
      const renderer = new FakeRenderer();
      renderer.frames.manual = true;
      const show = createExecutionHandle(false);
      const shake = createExecutionHandle(true);
      const showCgItem = vi.spyOn(renderer, "showCgItem").mockReturnValue(show);
      const shakeCgItem = vi
        .spyOn(renderer, "shakeCgItem")
        .mockReturnValue(shake);
      const runtime = new StoryRuntime(
        createContext([
          '[cgitem(image="a",afrom=0,ato=1,aduration=0.5)]',
          '[cgitemshake(image="a",duration=2,block=true)]',
          '[name="A"]after',
        ]),
        renderer,
        new FakeAudio(),
      );

      const started = runtime.start();
      try {
        expect(shakeCgItem).toHaveBeenCalledTimes(1);
        expect(runtime.getState()).toBe("running");
        show.end(finish);
        if (finish === "complete") showCgItem.mock.calls[0]![1]?.();
        expect(runtime.getState()).toBe("running");
        renderer.frames.step(16);
        expect(runtime.getState()).toBe(advances ? "waiting_input" : "running");
        shake.end();
        renderer.frames.step(16);
        expect(runtime.getState()).toBe("waiting_input");
        await started;
        expect(runtime.getDisplayedLineIndex()).toBe(3);
        expect(renderer.cgItemShakeStops).toEqual([]);
      } finally {
        runtime.destroy();
        await started;
      }
    },
  );

  it("parses nonempty invalid CG positions and colors with the native fallbacks", async () => {
    const renderer = new FakeRenderer();
    const runtime = new StoryRuntime(
      createContext([
        '[cgitem(image="a",pfrom="20oops,40",pto="invalid",cfrom="bad",cto="1,0.5,bad,1",width=2.5,height=3.5)]',
        '[name="A"]after',
      ]),
      renderer,
      new FakeAudio(),
    );
    await runtime.start();
    expect(renderer.cgItemCalls[0]).toMatchObject({
      colorFrom: { a: 1, b: 1, g: 1, r: 1 },
      colorTo: { a: 1, b: 0, g: 0.5, r: 1 },
      height: 4,
      positionFrom: { x: 0, y: 40 },
      positionTo: { x: 0, y: 0 },
      width: 2,
    });
  });

  it("disposes CG slots at story end without a hide command", async () => {
    const renderer = new FakeRenderer();
    const runtime = new StoryRuntime(
      createContext(['[cgitem(image="a")]', '[name="A"]last']),
      renderer,
      new FakeAudio(),
    );
    await runtime.start();
    expect(renderer.cgItemResets).toBe(0);
    const advancing = runtime.advance();
    await renderer.frames.advance(16, 16, 16, 200);
    await advancing;
    expect(runtime.getState()).toBe("finished");
    expect(renderer.cgItemResets).toBe(1);
    expect(renderer.clearCgItemCalls).toEqual([]);
  });

  it("reads a trailing-dot cgitem alpha as a number, not the fallback", async () => {
    // level_main_15-01_end.txt:742 写的就是 `afrom = 0.`：native 的 Newtonsoft
    // 交给 Double.TryParse(NumberStyles.Float) 读成 0，cg 从透明淡入 3 秒；
    // 回落到缺省 1 会变成直接出现。
    const renderer = new FakeRenderer();
    const runtime = new StoryRuntime(
      createContext([
        '[cgitem(image="cgitem_test", style="cg",afrom = 0., ato = 1, aduration = 3,layer = 1)]',
        '[name="A"]ok',
      ]),
      renderer,
      new FakeAudio(),
    );

    await runtime.start();

    expect(renderer.cgItemCalls[0]).toMatchObject({
      alphaDurationMs: 3000,
      alphaFrom: 0,
      alphaTo: 1,
    });
  });

  it("maps parameterless hidecgitem to clear-all", async () => {
    const renderer = new FakeRenderer();
    const runtime = new StoryRuntime(
      createContext(['[hidecgitem(fadetime=1,ease="Linear")]', '[name="A"]ok']),
      renderer,
      new FakeAudio(),
    );
    await runtime.start();
    expect(renderer.clearCgItemCalls).toEqual([
      { block: false, ease: "Linear", fadeMs: 1000, key: undefined },
    ]);
  });

  it("defaults hidecgitem ease to Linear like the native GetEnum call-site default", async () => {
    // `AVGShowItemCgSlot.Hide` (2.7.81 0x18405da70) reads ease via the same
    // `GetEnum<Ease>(param, "ease", (Ease)1, ...)` call as Show: DOTween
    // `Ease` 1 is Linear (`Unset` = 0, `InSine` = 2).
    const renderer = new FakeRenderer();
    const runtime = new StoryRuntime(
      createContext(['[hidecgitem(image="cgitem_test")]', '[name="A"]ok']),
      renderer,
      new FakeAudio(),
    );
    await runtime.start();
    expect(renderer.clearCgItemCalls).toEqual([
      { block: false, ease: "Linear", fadeMs: 130, key: "cgitem_test" },
    ]);
  });

  it("lets hidecgitem duration replace fadetime like the native CG-slot Hide", async () => {
    // `AVGShowItemCgSlot.Hide` (2.7.81 0x18405da70) reads fadetime first and
    // then overwrites it wholesale with `TryGetParam(out float)` when the
    // script wrote duration. Native `Convert.ToSingle` throws on an
    // unparseable duration; the port keeps fadetime instead. Corpus:
    // act54side/level_act54side_08_beg.txt:540-556 hides cgitem_77_i12_* with
    // duration=3/2 and no fadetime, act52side/level_act52side_08_end.txt:227
    // clears all with duration=2. The override is CG-slot only; photo/cutin
    // Hide (hideitem) read fadetime alone.
    const renderer = new FakeRenderer();
    const runtime = new StoryRuntime(
      createContext([
        '[hidecgitem(image="cgitem_test",fadetime=0.5,duration=2)]',
        '[hidecgitem(image="cgitem_test",fadetime=0.7,duration=abc)]',
        '[hidecgitem(image="cgitem_test",fadetime=0.7,duration=null)]',
        '[hidecgitem(image="cgitem_test",fadetime=null)]',
        "[hidecgitem(duration=2,block=false)]",
        '[name="A"]ok',
      ]),
      renderer,
      new FakeAudio(),
    );
    await runtime.start();
    expect(renderer.clearCgItemCalls).toEqual([
      { block: false, ease: "Linear", fadeMs: 2000, key: "cgitem_test" },
      { block: false, ease: "Linear", fadeMs: 700, key: "cgitem_test" },
      { block: false, ease: "Linear", fadeMs: 0, key: "cgitem_test" },
      { block: false, ease: "Linear", fadeMs: 0, key: "cgitem_test" },
      { block: false, ease: "Linear", fadeMs: 2000, key: undefined },
    ]);
  });

  it("drops non-finite floats and vectors in charactercutin and interlude without overflowing finite Single durations", async () => {
    const renderer = new FakeRenderer();
    const runtime = new StoryRuntime(
      createContext([
        '[charactercutin(widgetID="c1",name="char_002_amiya",fadetime=Infinity,zoom=NaN,offsetx=1e40,block=true)]',
        '[interlude(channel=1,maskid="square",duration=Infinity,aduration=NaN,tsduration=1e36,offset="NaN,10",pfrom="Infinity,0",pto="1,2",block=true)]',
        '[name="A"]ok',
      ]),
      renderer,
      new FakeAudio(),
    );
    await runtime.start();

    expect(renderer.characterCutinCalls).toHaveLength(1);
    expect(renderer.characterCutinCalls[0]).toMatchObject({
      fadeMs: 400,
      offsetX: undefined,
      zoom: undefined,
    });
    expect(renderer.interludeCalls).toHaveLength(1);
    expect(renderer.interludeCalls[0]).toMatchObject({
      alphaDurationMs: 0,
      durationMs: 0,
      offset: { x: 0, y: 0 },
      positionFrom: { x: 0, y: 0 },
      positionTo: { x: 1, y: 2 },
      templateSizeDurationMs: Math.fround(1e36) * 1000,
    });
    expect(runtime.getState()).toBe("waiting_input");

    const overflowRenderer = new FakeRenderer();
    const overflowRuntime = new StoryRuntime(
      createContext([
        '[interlude(channel=1,maskid="square",tsduration=1e38,block=true)]',
        '[name="A"]ok',
      ]),
      overflowRenderer,
      new FakeAudio(),
      { animateRatio: 10 },
    );
    await overflowRuntime.start();

    expect(overflowRenderer.interludeCalls).toHaveLength(1);
    expect(overflowRenderer.interludeCalls[0]).toMatchObject({
      templateSizeDurationMs: 0,
    });
    expect(overflowRuntime.getState()).toBe("waiting_input");
  });
});
