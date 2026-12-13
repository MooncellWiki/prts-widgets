import {
  Application,
  Assets,
  Container,
  type Graphics,
  NineSliceSprite,
  Sprite,
  Texture,
  TextureSource,
  Ticker,
  TickerPlugin,
} from "pixi.js";
import { describe, expect, it, vi } from "vitest";

import { collectContextAssetUrls } from "@/widgets/StoryPlayer/engine/preload";
import type { CharacterArt } from "@/widgets/StoryPlayer/engine/rendering/characters/CharacterArt";
import type { LayerGraph } from "@/widgets/StoryPlayer/engine/rendering/core/LayerGraph";
import type { TweenRunOptions } from "@/widgets/StoryPlayer/engine/rendering/core/TweenRunner";
import { StoryRuntime } from "@/widgets/StoryPlayer/engine/runtime";
import type { StoryShowItemSlot } from "@/widgets/StoryPlayer/engine/types";

import {
  createRenderedPlayback,
  createRenderer,
  focusAmount,
} from "../helpers/rendererFixtures";
import {
  createContext,
  FakeAudio,
  FakeRenderer,
} from "../helpers/runtimeFakes";

interface ManualTween {
  complete: () => void;
  durationMs: number;
  step: (progress: number) => void;
}

function videoOpacity({ domVideoMask, video }: LayerGraph): number {
  if (video.visible) return video.alpha;
  return domVideoMask.visible ? domVideoMask.alpha : 0;
}

function createShowItemRenderer(ticker?: Ticker) {
  const renderer = createRenderer();
  const layer: Container = renderer.layers.showItems;
  const tweens: ManualTween[] = [];
  let playback: FakeRenderer | undefined;
  renderer.showItemFrameTextureFailed = true;
  renderer.dialogFrameTextureFailed = true;
  renderer.textureForImageKey = vi.fn(
    async () => new Texture({ label: "item" }),
  );
  if (ticker) {
    renderer.app = { ticker };
    ticker.lastTime = 0;
  } else {
    renderer.updatePhaseTweenRunner.run = (
      durationMs: number,
      step: (progress: number) => void,
      done?: () => void,
      options?: TweenRunOptions,
    ) =>
      new Promise<void>((resolve) => {
        tweens.push({
          complete: () => {
            if (options?.isAlive?.() !== false) step(1);
            done?.();
            resolve();
            playback?.frames.step();
          },
          durationMs,
          step,
        });
      });
  }

  return {
    createSlot: (style: string): StoryShowItemSlot =>
      renderer.createShowItemSlot(style),
    createRuntime: (lines: string[]) => {
      playback = new FakeRenderer();
      playback.createShowItemSlot = (style) =>
        renderer.createShowItemSlot(style);
      if (ticker)
        playback.onFrameUpdate = renderer.onFrameUpdate.bind(renderer);
      return new StoryRuntime(createContext(lines), playback, new FakeAudio());
    },
    layer,
    renderer,
    tweens,
  };
}

const flushAsync = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

function cutinViews(layer: Container): Container[] {
  return layer.children
    .flatMap((child) =>
      child.label === "Channel_Container" ? child.children : [child],
    )
    .filter((view) => view.visible);
}

describe("Cut-in portrait resolution", () => {
  it("uses the resolved background sprite's PPU when the interlude names a file extension", async () => {
    const { app, runtime, renderer, destroy } = await createRenderedPlayback(
      [
        '[interlude(channel=1,maskid="ui_cutin_mask_horizon")]',
        '[interlude(channel=1,type=2,name="BG_TEST.PNG")]',
        '[name="A"]ok',
      ],
      () => {},
    );
    renderer.context.backgroundPpuMap = { bg_test: 50 };
    try {
      const started = runtime.start();
      app.ticker.update(16);
      await started;
      const { sprite } = renderer.interludePanel.channels
        .get(1)
        .state.elements.get("\u0000bg");
      expect([sprite.width, sprite.height]).toEqual([64, 64]);
    } finally {
      destroy();
    }
  });

  it.each(["charactercutin", "interlude"])(
    "stops at a sprite hub bounds error only when %s consumes the portrait",
    async (command) => {
      const ref = "avg_npc_1#2$1";
      const { app, runtime, renderer, destroy } = await createRenderedPlayback(
        [
          `[interlude(channel=1,maskid="missing",type=3,name="${ref}")]`,
          `[interlude(channel=1,clear=true,type=3,name="${ref}")]`,
          '[interlude(channel=2,maskid="missing")]',
          command === "charactercutin"
            ? `[charactercutin(widgetID="A",name="${ref}")]`
            : `[interlude(channel=2,type=3,name="${ref}")]`,
          '[name="A"]unreachable',
        ],
        () => {},
        { avg_npc_1: { ...createContext([]).linkMap.avg_npc_1!, bodies: [1] } },
      );
      try {
        const started = runtime.start();
        app.ticker.update(16);
        await started;
        expect(runtime.getState()).toBe("error");
        expect(renderer.interludePanel.channels.has(1)).toBe(false);
        expect(renderer.interludePanel.channels.has(2)).toBe(true);
        expect(renderer.cutinPanel.slots.has("A")).toBe(
          command === "charactercutin",
        );
      } finally {
        destroy();
      }
    },
  );
});

describe("Cut-in sibling order", () => {
  it("recreates the empty controller before the new segment's first character slot", async () => {
    const { app, renderer, runtime, destroy } = await createRenderedPlayback(
      [
        '[charactercutin(widgetID="old",name="avg_npc_1",fadestyle="7",block=true)]',
        '[cgitem(image="before_skip")]',
        "[SkipToThis]",
        '[charactercutin(widgetID="new",name="avg_npc_1")]',
        '[interlude(channel=3,maskid="ui_cutin_mask_horizon")]',
        '[name="A"]ok',
      ],
      () => {},
    );
    const started = runtime.start();
    let skipping: Promise<void> | undefined;
    try {
      const layer = renderer.layers.cutins;
      app.ticker.update(4000);
      expect(layer.children).toEqual([
        renderer.interludeLayer,
        renderer.cutinPanel.slots.get("old").root,
      ]);
      expect(renderer.layers.cgItems.children).toHaveLength(0);
      skipping = runtime.skipNode();
      await flushAsync();
      app.ticker.update(4016);
      await skipping;
      const [controller, slot] = layer.children;
      expect(controller.children).toEqual([
        renderer.interludePanel.channels.get(3).state.root,
      ]);
      expect(slot).toBe(renderer.cutinPanel.slots.get("new").root);
    } finally {
      destroy();
      await Promise.all([started, skipping]);
    }
  });

  it.each([
    '[interlude(channel=2,maskid="ui_cutin_mask_horizon")]',
    "[interlude(channel=-1)]",
    "[interlude(clear=true)]",
  ])(
    "keeps the controller below both character slots when the first interlude is %s",
    async (first) => {
      const { renderer, runtime, destroy } = await createRenderedPlayback(
        [
          '[charactercutin(widgetID="back",name="avg_npc_1")]',
          first,
          '[charactercutin(widgetID="front",name="avg_npc_1")]',
          '[interlude(channel=2,maskid="ui_cutin_mask_horizon")]',
          '[interlude(channel=3,maskid="ui_cutin_mask_horizon")]',
          '[name="A"]ok',
        ],
        () => {},
      );
      const started = runtime.start();
      try {
        const layer = renderer.layers.cutins;
        const controller = layer.getChildByLabel("Channel_Container")!;
        expect(layer.children).toEqual([
          controller,
          renderer.cutinPanel.slots.get("back").root,
          renderer.cutinPanel.slots.get("front").root,
        ]);
        expect(controller.children).toEqual(
          [2, 3].map(
            (id) => renderer.interludePanel.channels.get(id).state.root,
          ),
        );
      } finally {
        destroy();
        await started;
      }
    },
  );
});

describe("Interlude background rendering", () => {
  it.each([
    { key: "64_G16_jindadike_l", ppu: 80, width: 1280, height: 720 },
    { key: "33_g4_srctheater", ppu: 100, width: 1024, height: 576 },
    { key: "77_g4_classroom", ppu: undefined, width: 1024, height: 576 },
  ])(
    "sizes $key to $width x $height independently of the interlude scale tween",
    async ({ key, ppu, width, height }) => {
      const { app, destroy, renderer, runtime } = await createRenderedPlayback(
        [
          '[interlude(channel=3,maskid="ui_cutin_mask_horizon",size="1300,360",style=3)]',
          `[interlude(channel=3,type=2,name="${key}",sfrom="1.5,1.25",sto="1.25,1",sduration=0.032,block=true)]`,
          '[name="A"]ok',
        ],
        () => {},
      );
      renderer.context.backgroundPpuMap =
        ppu === undefined ? {} : { [key.toLowerCase()]: ppu };
      renderer.textureForImageKey = () =>
        new Texture({
          source: new TextureSource({ height: 576, width: 1024 }),
        });
      const started = runtime.start();
      try {
        app.ticker.update(16);
        const { node, sprite } = renderer.interludePanel.channels
          .get(3)
          .state.elements.get("\u0000bg");
        expect([sprite.width, sprite.height]).toEqual([width, height]);
        expect(node.scale.x).toBeCloseTo(1.3125);
        expect(node.scale.y).toBeCloseTo(1.0625);

        app.ticker.update(32);
        expect([sprite.width, sprite.height]).toEqual([width, height]);
        expect([node.scale.x, node.scale.y]).toEqual([1.25, 1]);
      } finally {
        destroy();
        await started;
      }
    },
  );
});

describe("Interlude avatar rendering", () => {
  it.each([
    {
      base: "avg_npc_222",
      ref: "avg_npc_222",
      pos: { x: 0, y: 200 },
      size: 1220,
      sheet: 1024,
      move: "-250,0",
      maskId: "group_interclude_vertical_common",
      center: { x: 390, y: 520 },
      faceRect: undefined,
    },
    {
      base: "avg_npc_1983_1",
      ref: "avg_npc_1983_1#1$1",
      pos: { x: -200, y: 175 },
      size: 960,
      sheet: 1255,
      move: "-350,-50",
      maskId: "group_interclude_vertical_common",
      center: { x: 90, y: 595 },
      faceRect: { h: 147, w: 122, x: 848, y: 75 },
    },
    {
      base: "avg_npc_1983_1",
      ref: "avg_npc_1983_1#1$1",
      pos: { x: -200, y: 175 },
      size: 960,
      sheet: 1255,
      move: "-350,-50",
      maskId: "interlude_dialog_left",
      center: { x: 0, y: 520 },
      faceRect: { h: 147, w: 122, x: 848, y: 75 },
    },
  ])(
    "renders $base with 2791 portrait art in $maskId",
    async ({ base, ref, pos, size, sheet, move, center, faceRect, maskId }) => {
      const { app, destroy, renderer, runtime } = await createRenderedPlayback(
        [
          `[interlude(channel=3,maskid="${maskId}",offset="-250,0")]`,
          `[interlude(channel=3,type=3,name="${ref}",pfrom="${move}",pto="${move}",duration=0,block=true)]`,
          '[name="A"]ok',
        ],
        () => {},
        {
          [base]: {
            array: faceRect
              ? [{ alias: "", face: "face", group: 0, name: "1$1" }]
              : [{ alias: "", group: -1, image: "body", name: base }],
            groups: faceRect
              ? [{ base: "body", faceRect, mode: "face_overlay" }]
              : [],
            pos,
            size: { x: size, y: size },
          },
        },
      );
      const createTexture = (width: number, height: number) => {
        const resource = document.createElement("canvas");
        resource.width = width;
        resource.height = height;
        return new Texture({ source: new TextureSource({ resource }) });
      };
      const body = createTexture(sheet, sheet);
      const face = createTexture(122, 147);
      renderer.textureForCharacterKey = (key: string) =>
        key === "body" ? body : face;
      const clearRect = vi.fn();
      const drawImage = vi.fn();
      const context = vi
        .spyOn(
          HTMLCanvasElement.prototype as {
            getContext: (kind: "2d") => CanvasRenderingContext2D | null;
          },
          "getContext",
        )
        .mockReturnValue({
          clearRect,
          drawImage,
        } as unknown as CanvasRenderingContext2D);
      const findSprite = (node: Container): Sprite | undefined => {
        if (node instanceof Sprite) return node.visible ? node : undefined;
        for (const child of node.children) {
          const sprite = findSprite(child);
          if (sprite) return sprite;
        }
      };
      const started = runtime.start();
      try {
        app.ticker.update(16);
        const channel = cutinViews(renderer.layers.cutins)[0]!;
        const charScale = channel.children[1].children[1];
        const dialog =
          renderer.interludePanel.channels.get(3).state.template.dialog;
        const sprite: Sprite | undefined =
          dialog?.charImage ?? findSprite(charScale);
        const position = dialog
          ? sprite?.position
          : sprite?.getGlobalPosition();
        const renderedSize = dialog ? 1380 : size;
        expect(sprite?.visible).toBe(true);
        expect(position).toMatchObject(center);
        expect(sprite?.width).toBeCloseTo(renderedSize);
        expect(sprite?.height).toBeCloseTo(renderedSize);
        const expectedFace = faceRect
          ? [
              [
                face.source.resource,
                0,
                0,
                122,
                147,
                faceRect.x,
                faceRect.y,
                faceRect.w,
                faceRect.h,
              ],
            ]
          : [];
        expect(drawImage.mock.calls.slice(1)).toEqual(expectedFace);
        expect(clearRect.mock.calls).toEqual(
          faceRect ? [[faceRect.x, faceRect.y, faceRect.w, faceRect.h]] : [],
        );
      } finally {
        destroy();
        context.mockRestore();
        body.destroy(true);
        face.destroy(true);
        await started;
      }
    },
  );
});

describe("CG item rendering", () => {
  const showLines = [
    '[cgitem(image="first",afrom=0,ato=1,aduration=0.032,block=true)]',
  ];
  const showDraws = [
    [["first", 0.5]],
    [
      ["first", 1],
      ["second", 0.25],
    ],
    [
      ["first", 1],
      ["second", 0.625],
    ],
  ];
  const hideLines = [
    '[cgitem(image="first")]',
    '[hidecgitem(image="first",duration=0.032,block=true)]',
  ];
  const hideDraws = [[["first", 0.5]], [["second", 0.25]], [["second", 0.625]]];

  it.each([
    {
      command: "cgitem",
      lines: showLines,
      expectedDraws: showDraws,
    },
    {
      command: "cgitem then two instant blockers",
      lines: [
        ...showLines,
        "[blocker(a=1,fadetime=0)]",
        '[blocker(a=0,fadetime=0,image="first")]',
      ],
      expectedDraws: showDraws,
    },
    {
      command: "hidecgitem",
      lines: hideLines,
      expectedDraws: hideDraws,
    },
    {
      command: "blocking focusout",
      lines: ['[focusout(type="bg",from=0,to=1,duration=0.032,block=true)]'],
      expectedDraws: [[], [["second", 0.25]], [["second", 0.625]]],
    },
    {
      command: "hidecgitem then focusout",
      lines: [
        ...hideLines,
        '[focusout(type="cgitem",id=" SECOND ",to=0.5,duration=0,block=false)]',
      ],
      expectedDraws: hideDraws,
    },
    {
      command: "cgitemshake",
      lines: [
        '[cgitem(image="first")]',
        // Let the static CG finish before the shake takes the panel's callback.
        "[delay(time=0)]",
        '[cgitemshake(image="first",duration=0.032,block=true)]',
      ],
      expectedDraws: [
        [["first", 1]],
        [["first", 1]],
        [
          ["first", 1],
          ["second", 0.25],
        ],
        [
          ["first", 1],
          ["second", 0.625],
        ],
      ],
    },
  ])(
    "draws the next cached CG in the completion frame ($command)",
    async ({ lines, expectedDraws }) => {
      const context = createContext([
        ...lines,
        '[cgitem(image=" SECOND ",afrom=0.25,ato=1,aduration=0.032)]',
        '[name="A"]after',
      ]);
      const urls = collectContextAssetUrls(context);
      for (const url of urls) {
        const source = new TextureSource({ height: 32, width: 32 });
        const label = url.endsWith("/first.png") ? "first" : "second";
        Assets.cache.set(url, new Texture({ label, source }));
      }

      const renderer = createRenderer(context);
      const cgLayer: Container = renderer.layers.cgItems;
      const drawn: Array<Array<[string | undefined, number]>> = [];
      const blockerAlphas: number[] = [];
      const app = new Application();
      app.render = () => {
        blockerAlphas.push(renderer.blockerSprite?.alpha ?? 0);
        drawn.push(
          cgLayer.children.flatMap((root) => {
            const sprite = root.children[0]?.children[0] as Sprite | undefined;
            return sprite
              ? [[sprite.texture.label, sprite.alpha * root.alpha]]
              : [];
          }),
        );
      };
      TickerPlugin.init.call(app, { autoStart: false });
      renderer.app = app;
      renderer.layers.attach(app.stage);
      app.ticker.lastTime = 0;

      const runtime = new StoryRuntime(context, renderer, new FakeAudio());
      const started = runtime.start();
      try {
        for (const [index, expected] of expectedDraws.entries()) {
          app.ticker.update((index + 1) * 16);
          expect(blockerAlphas[index]).toBe(0);
          expect(drawn[index]).toEqual(expected);
        }
      } finally {
        runtime.destroy();
        renderer.resetCgItems();
        app.ticker.destroy();
        app.stage.destroy({ children: true });
        for (const url of urls) Assets.cache.remove(url);
        await started;
      }
    },
  );
});

describe("ShowItemSlot rendering", () => {
  it("draws cached replacement art on the hide's last frame and advances the new fade on the next update", async () => {
    const draws: unknown[] = [];
    const { app, destroy, runtime } = await createRenderedPlayback(
      [
        "[showitem(image=123,fadetime=0)]",
        '[showitem(image=" SECOND ",fadetime=0.032)]',
        '[cgitem(image="after")]',
        '[name="A"]ok',
      ],
      ({ showItems, cgItems }) => {
        const item = showItems.children[0];
        const [frame, art] = (item?.children[1]?.children ?? []) as Sprite[];
        draws.push([
          art?.texture.label,
          frame?.texture.label,
          item?.alpha,
          cgItems.children.length,
        ]);
      },
    );
    const started = runtime.start();
    try {
      for (const now of [16, 32, 48, 64, 80]) app.ticker.update(now);
      expect(draws).toEqual([
        ["123", "sprite_avg_showItem_photo", 1, 0],
        ["123", "sprite_avg_showItem_photo", 0.25, 0],
        ["second", "sprite_avg_showItem_photo", 0, 0],
        ["second", "sprite_avg_showItem_photo", 0.75, 0],
        ["second", "sprite_avg_showItem_photo", 1, 1],
      ]);
    } finally {
      destroy();
      await started;
    }
  });

  it("replaces the slot by fading it out with the new command's fadetime", async () => {
    const { createRuntime, layer, tweens } = createShowItemRenderer();
    const runtime = createRuntime([
      '[showitem(image="item_a")]',
      '[showitem(image="item_b",fadetime=0.3)]',
      '[name="A"]ok',
    ]);
    const started = runtime.start();
    await flushAsync();
    expect(tweens.map((entry) => entry.durationMs)).toEqual([500]);
    const firstRoot = layer.children[0]!;
    tweens[0]!.complete();
    await flushAsync();

    expect(tweens.map((entry) => entry.durationMs)).toEqual([500, 300]);
    tweens[1]!.step(0.5);
    expect(firstRoot.alpha).toBeCloseTo(0.5);
    tweens[1]!.complete();
    await flushAsync();
    expect(firstRoot.parent).toBeNull();
    expect(tweens.map((entry) => entry.durationMs)).toEqual([500, 300, 300]);
    expect(runtime.getState()).toBe("running");
    tweens[2]!.complete();
    await started;
    expect(layer.children).toHaveLength(1);
    expect(layer.children[0]).not.toBe(firstRoot);
    expect(runtime.getState()).toBe("waiting_input");
  });

  it("finishes zero-duration Show and Hide on separate tween updates", async () => {
    const ticker = new Ticker();
    const { createRuntime, layer } = createShowItemRenderer(ticker);
    const runtime = createRuntime([
      '[showitem(image="item_a",fadetime=0)]',
      "[hideitem(fadetime=0)]",
      '[showitem(image="item_b",fadetime=0.3)]',
      '[name="A"]ok',
    ]);
    try {
      const started = runtime.start();
      await flushAsync();
      const first = layer.children[0]!;
      expect(first.alpha).toBe(0);
      expect(runtime.getState()).toBe("running");

      ticker.update(16);
      await flushAsync();
      expect(layer.children).toEqual([first]);
      expect(first.alpha).toBe(1);

      ticker.update(32);
      await flushAsync();
      const second = layer.children[0]!;
      expect(first.destroyed).toBe(true);
      expect(second.alpha).toBe(0);
      expect(runtime.getState()).toBe("running");

      ticker.update(332);
      await started;
      expect(layer.children).toEqual([second]);
      expect(second.alpha).toBe(1);
      expect(runtime.getState()).toBe("waiting_input");
    } finally {
      runtime.destroy();
      ticker.destroy();
    }
  });

  it("finishes the old show before a same-frame skip starts its destination hide", async () => {
    const ticker = new Ticker();
    const { createRuntime, layer } = createShowItemRenderer(ticker);
    const runtime = createRuntime([
      '[showitem(image="item_a",fadetime=0)]',
      "[SkipToThis]",
      "[hideitem(fadetime=1)]",
      '[name="A"]ok',
    ]);

    try {
      const started = runtime.start();
      await flushAsync();
      const root = layer.children[0]!;
      expect(root.alpha).toBe(0);
      const skipped = runtime.skipNode();
      await flushAsync();

      // FinishCommand for the old Show can arrive on the same update as the
      // destination Hide. It must not settle the Hide's own wait.
      ticker.update(16);
      await flushAsync();
      expect(layer.children).toEqual([root]);
      expect(runtime.getState()).toBe("running");
      expect(root.alpha).toBe(1);

      ticker.update(516);
      expect(root.alpha).toBeCloseTo(0.25);
      ticker.update(1016);
      await Promise.all([started, skipped]);
      expect(root.destroyed).toBe(true);
      expect(runtime.getState()).toBe("waiting_input");
    } finally {
      runtime.destroy();
      ticker.destroy();
    }
  });

  it("renders item slots in the 2791 scene order and keeps animtext independent", async () => {
    const { createRuntime, layer, renderer, tweens } = createShowItemRenderer();
    const layers = renderer.layers;
    layers.attach(new Container());
    const { animTexts, scene, world } = layers;
    expect(scene.getChildIndex(layer)).toBeGreaterThan(
      scene.getChildIndex(layers.characters),
    );
    expect(scene.getChildIndex(layer)).toBeLessThan(
      scene.getChildIndex(layers.avgDisplayCg),
    );
    expect(scene.getChildIndex(layer)).toBeLessThan(
      scene.getChildIndex(layers.cutins),
    );

    expect(world.getChildIndex(animTexts)).toBeGreaterThan(
      world.getChildIndex(layers.blocker),
    );
    expect(world.getChildIndex(animTexts)).toBeLessThan(
      world.getChildIndex(layers.curtains),
    );
    const animTextRoot = animTexts.addChild(new Container());
    const runtime = createRuntime([
      '[showitem(image="item_a",fadetime=0)]',
      '[showitem(image="item_b",fadetime=0)]',
      '[name="A"]before hide',
      "[hideitem(fadetime=0)]",
      '[name="A"]after hide',
    ]);

    const started = runtime.start();
    for (let i = 0; i < 3; i += 1) {
      await flushAsync();
      tweens[i]!.complete();
    }
    await started;
    expect(layer.children).toHaveLength(1);

    const advanced = runtime.advance();
    await flushAsync();
    tweens[3]!.complete();
    await advanced;
    expect(layer.children).toHaveLength(0);
    expect(animTexts.children).toEqual([animTextRoot]);
  });

  it("does not start a tween when hideitem has no slot", async () => {
    const { createRuntime, layer, tweens } = createShowItemRenderer();
    await createRuntime(["[hideitem]", '[name="A"]ok']).start();

    expect(layer.children).toHaveLength(0);
    expect(tweens).toHaveLength(0);
  });

  it("plays the placeholder fade when the item texture fails to load", async () => {
    const { createSlot, layer, renderer, tweens } = createShowItemRenderer();
    renderer.textureForImageKey = vi.fn(async () => null);
    const finished = vi.fn();
    await createSlot("photo").show({}, "item_a", finished);

    const root = layer.children[0]!;
    const placeholder = root.children[1]!.children[0] as Sprite;
    expect(placeholder.texture).toBe(Texture.WHITE);
    expect(placeholder.width).toBe(100);
    expect(placeholder.height).toBe(100);
    expect(tweens.map((entry) => entry.durationMs)).toEqual([500]);
    expect(finished).not.toHaveBeenCalled();
    tweens[0]!.complete();
    expect(root.alpha).toBe(1);
    expect(finished).toHaveBeenCalledTimes(1);
  });

  it("fits the nine-slice photo frame to the image's native size and offset", async () => {
    const { createSlot, layer, renderer } = createShowItemRenderer();
    renderer.showItemFrameTexture = new Texture({ label: "frame" });
    renderer.textureForImageKey = vi.fn(
      async () =>
        new Texture({ source: new TextureSource({ height: 529, width: 941 }) }),
    );
    await createSlot("photo").show(
      { fadetime: 0, offsetx: 30, offsety: 20 },
      "item_a",
      vi.fn(),
    );

    const content = layer.children[0]!.children[1]!;
    const frame = content.children[0] as NineSliceSprite;
    expect(frame).toBeInstanceOf(NineSliceSprite);
    expect(frame.leftWidth).toBe(32);
    expect(frame.topHeight).toBe(32);
    expect(frame.rightWidth).toBe(32);
    expect(frame.bottomHeight).toBe(32);
    expect(frame.width).toBe(941 + 32 * 2);
    expect(frame.height).toBe(529 + 32 * 2);
    const sprite = content.children[1] as Sprite;
    expect(sprite.scale.x).toBe(1);
    expect(sprite.scale.y).toBe(1);
    expect(content.position.x).toBe(1280 / 2 + 30);
    expect(content.position.y).toBe(720 / 2 - 20);
  });

  it("snaps photo alpha to 1 and lets the first tween finish the current hide", async () => {
    const { createSlot, layer, tweens } = createShowItemRenderer();
    const slot = createSlot("photo");
    const shown = vi.fn();
    const hidden = vi.fn(() => slot.destroy());
    await slot.show({}, "item_a", shown);
    const root = layer.children[0]!;
    expect(root.alpha).toBe(0);

    slot.hide({ fadetime: 0.3 }, hidden);
    expect(root.alpha).toBe(1);
    tweens[1]!.step(0.5);
    expect(root.alpha).toBeCloseTo(0.5);
    tweens[0]!.complete();
    expect(root.parent).toBeNull();
    tweens[1]!.complete();

    expect(shown).not.toHaveBeenCalled();
    expect(hidden).toHaveBeenCalledTimes(1);
  });

  it.each([
    {
      style: "photo",
      fadestyle: 0,
      initialAlpha: 1,
      alpha: 0.4131,
      black: 0.4,
      width: 200,
    },
    {
      style: "cutin",
      fadestyle: 0,
      initialAlpha: 0.36,
      alpha: 0.4131,
      black: 0.4,
      width: 200,
    },
    {
      style: "cutin",
      fadestyle: 2,
      initialAlpha: 1,
      alpha: 1,
      black: 0.16524,
      width: 82.62,
    },
  ])(
    "samples the $style/$fadestyle Hide start on the first overlapping frame",
    async ({ style, fadestyle, initialAlpha, alpha, black, width }) => {
      const ticker = new Ticker();
      const { createRuntime, layer, renderer } = createShowItemRenderer(ticker);
      renderer.textureForImageKey = vi.fn(
        async () =>
          new Texture({
            source: new TextureSource({ height: 100, width: 200 }),
          }),
      );
      const runtime = createRuntime([
        `[showitem(image="item_a",style="${style}",fadestyle=${fadestyle},width=200,fadetime=1)]`,
        "[SkipToThis]",
        "[hideitem(fadetime=1)]",
        '[name="A"]ok',
      ]);
      const started = runtime.start();
      let skipped: Promise<void> | undefined;
      try {
        await flushAsync();
        const root = layer.children[0]!;
        ticker.update(100);

        skipped = runtime.skipNode();
        await flushAsync();
        ticker.update(200);
        expect(root.alpha).toBeCloseTo(initialAlpha);

        // The jump starts Hide after Show's 20% update. On the next frame
        // Show writes 0.51 first and Hide samples it before applying OutQuad.
        ticker.update(300);
        expect(root.alpha).toBeCloseTo(alpha);
        expect(root.children[0]!.alpha).toBeCloseTo(black);
        expect(root.children[1]!.width).toBeCloseTo(width);
        expect(runtime.getState()).toBe("running");
      } finally {
        runtime.destroy();
        ticker.destroy();
        await Promise.all([started, skipped]);
      }
    },
  );

  it("plays cutin fade over the full-width mask and hides from current alpha", async () => {
    const { createSlot, layer, renderer, tweens } = createShowItemRenderer();
    renderer.textureForImageKey = vi.fn(
      async () =>
        new Texture({ source: new TextureSource({ height: 529, width: 941 }) }),
    );
    const slot = createSlot("cutin");
    await slot.show({ fadetime: 0.4 }, "item_a", vi.fn());

    const root = layer.children[0]!;
    const [backdrop, mask] = root.children as Graphics[];
    expect(mask!.width).toBe(941);
    expect(mask!.height).toBe(720);
    expect(backdrop!.alpha).toBeCloseTo(0.4);
    expect(root.alpha).toBe(0);
    tweens[0]!.complete();
    expect(root.alpha).toBe(1);

    root.alpha = 0.4;
    slot.hide({ fadetime: 0.3 }, () => slot.destroy());
    tweens[1]!.step(0.5);
    expect(root.alpha).toBeCloseTo(0.2);
    tweens[1]!.complete();
    expect(root.parent).toBeNull();
  });

  it.each([
    2,
    "2",
    " horiz_expand_left2right ",
    "fade, horiz_expand_left2right",
  ])(
    "expands and collapses the cutin window for fadestyle %s",
    async (fadestyle) => {
      const { createSlot, layer, tweens } = createShowItemRenderer();
      const slot = createSlot("cutin");
      await slot.show({ fadestyle, width: 200.5 }, "item_a", vi.fn());

      const root = layer.children[0]!;
      const [backdrop, mask] = root.children as Graphics[];
      expect(root.alpha).toBe(1);
      expect(mask!.width).toBe(0);
      expect(mask!.height).toBe(720);
      expect(backdrop!.alpha).toBe(0);
      tweens[0]!.step(0.5);
      // GetInt rounds 200.5 to the even integer 200.
      expect(mask!.width).toBeCloseTo(100);
      expect(mask!.getLocalBounds().minX).toBeCloseTo(1280 / 2 - 100);
      tweens[1]!.step(0.5);
      expect(backdrop!.alpha).toBeCloseTo(0.2);
      tweens[0]!.complete();
      tweens[1]!.complete();
      expect(mask!.width).toBe(200);

      slot.hide({ fadetime: 0.3 }, () => slot.destroy());
      tweens[2]!.step(0.5);
      expect(mask!.width).toBeCloseTo(100);
      tweens[3]!.step(0.5);
      expect(backdrop!.alpha).toBeCloseTo(0.2);
      expect(root.alpha).toBe(1);
      tweens[2]!.complete();
      expect(root.parent).toBeNull();
    },
  );

  it.each([7, -1])(
    "expands vertically for unnamed fadestyle %s",
    async (fadestyle) => {
      const { createSlot, layer, tweens } = createShowItemRenderer();
      await createSlot("cutin").show(
        { fadestyle, width: 200 },
        "item_a",
        vi.fn(),
      );
      const root = layer.children[0]!;
      const mask = root.children[1]!;
      expect(root.alpha).toBe(1);
      expect(mask.width).toBe(200);
      expect(mask.height).toBe(0);
      tweens[0]!.step(0.5);
      expect(mask.height).toBeCloseTo(360);
      expect(mask.getLocalBounds().minY).toBeCloseTo(180);
    },
  );

  it("clamps the cutin backdrop after interpolating its alpha", async () => {
    const { createSlot, layer, tweens } = createShowItemRenderer();
    const slot = createSlot("cutin");
    await slot.show({ black: 2, fadestyle: 2, width: 200 }, "item_a", vi.fn());
    const backdrop = layer.children[0]!.children[0]!;

    tweens[1]!.step(0.25);
    expect(backdrop.alpha).toBeCloseTo(0.5);
    tweens[0]!.complete();
    tweens[1]!.complete();
    expect(backdrop.alpha).toBe(1);

    slot.hide({}, () => slot.destroy());
    tweens[3]!.step(0.25);
    expect(backdrop.alpha).toBe(1);
    tweens[3]!.step(0.75);
    expect(backdrop.alpha).toBeCloseTo(0.5);
    tweens[2]!.complete();
  });

  it("uses capped frame time for cutin black fades and completes on the mask", async () => {
    const ticker = new Ticker();
    const { createSlot, layer } = createShowItemRenderer(ticker);
    const slot = createSlot("cutin");
    const shown = vi.fn();
    const hidden = vi.fn();

    try {
      await slot.show(
        { fadestyle: 2, fadetime: 1, width: 200 },
        "item_a",
        shown,
      );
      const [backdrop, mask] = layer.children[0]!.children as Graphics[];
      ticker.update(1000);
      expect(mask!.width).toBe(200);
      expect(backdrop!.alpha).toBeCloseTo(0.4 * (1 - (2 / 3) ** 2));
      expect(shown).toHaveBeenCalledTimes(1);

      ticker.update(1500);
      ticker.update(2000);
      expect(backdrop!.alpha).toBeCloseTo(0.4);
      slot.hide({ fadetime: 1 }, hidden);
      ticker.update(2500);
      expect(mask!.width).toBeCloseTo(50);
      expect(backdrop!.alpha).toBeCloseTo(0.4 * (2 / 3) ** 2);
      expect(hidden).not.toHaveBeenCalled();

      ticker.update(3000);
      expect(mask!.width).toBe(0);
      expect(backdrop!.alpha).toBeCloseTo(0.4 * (1 / 3) ** 2);
      expect(hidden).toHaveBeenCalledTimes(1);
    } finally {
      slot.destroy();
      ticker.destroy();
    }
  });

  it.each([
    { raw: "200.5", width: 200 },
    { raw: '" +201 "', width: 201 },
    { raw: "2e2", width: 200 },
    { raw: "0xC8", width: 200 },
    { raw: "0310", width: 200 },
    { raw: "null", width: 0 },
    { raw: "true", width: 1 },
  ])("uses the native Int32 width for $raw", async ({ raw, width }) => {
    const { createRuntime, layer, tweens } = createShowItemRenderer();
    const started = createRuntime([
      `[showitem(image="item_a",style="cutin",width=${raw},fadetime=0)]`,
      '[name="A"]ok',
    ]).start();
    await flushAsync();
    tweens[0]!.complete();
    await started;
    expect(layer.children[0]!.children[1]!.width).toBe(width);
  });

  it("culls a cutin window with negative width and keeps its backdrop", async () => {
    const { createRuntime, layer, tweens } = createShowItemRenderer();
    const started = createRuntime([
      '[showitem(image="item_a",style="cutin",width=0xFFFFFFFFFFFFFF38,fadetime=0)]',
      '[name="A"]ok',
    ]).start();
    await flushAsync();
    tweens[0]!.complete();
    await started;

    const [backdrop, , content] = layer.children[0]!.children;
    expect(content!.renderable).toBe(false);
    expect(backdrop!.alpha).toBeCloseTo(0.4);
  });

  it.each(['"200.5"', '"2e2"', '"null"', "2147483648"])(
    "fails the cutin command when width %s cannot convert to Int32",
    async (raw) => {
      const { createRuntime, layer } = createShowItemRenderer();
      const runtime = createRuntime([
        `[showitem(image="item_a",style="cutin",width=${raw},fadetime=0)]`,
        '[name="A"]ok',
      ]);
      await runtime.start();
      expect(runtime.getState()).toBe("error");
      expect(layer.children).toHaveLength(0);
    },
  );

  it("clears a fading slot and discards its pending replacement on destroy", async () => {
    const { createRuntime, layer, renderer, tweens } = createShowItemRenderer();
    const runtime = createRuntime([
      '[showitem(image="item_a",fadetime=0)]',
      '[showitem(image="item_b",fadetime=0.3)]',
    ]);
    const started = runtime.start();
    await flushAsync();
    tweens[0]!.complete();
    await flushAsync();
    expect(tweens.map((entry) => entry.durationMs)).toEqual([0, 300]);

    runtime.destroy();
    await started;
    tweens[1]!.complete();
    expect(renderer.textureForImageKey).toHaveBeenCalledTimes(1);
    expect(layer.children).toHaveLength(0);
  });

  it("does not mount a slot after destroy during the texture load", async () => {
    const { createRuntime, layer, renderer } = createShowItemRenderer();
    const texture = Promise.withResolvers<Texture>();
    renderer.textureForImageKey = vi.fn(() => texture.promise);
    const runtime = createRuntime(['[showitem(image="item_a",fadetime=0)]']);
    const started = runtime.start();
    expect(layer.children).toHaveLength(1);
    expect(renderer.textureForImageKey).toHaveBeenCalledExactlyOnceWith(
      "item_a",
      "image",
    );

    runtime.destroy();
    await started;
    texture.resolve(new Texture({ label: "item" }));
    await flushAsync();
    expect(layer.children).toHaveLength(0);
  });

  const textureOutcomes = {
    resolves: () => new Texture({ label: "late texture" }),
    rejects: () => {
      throw new Error("late texture load failure");
    },
  };
  it.each([
    { style: "photo", outcome: "resolves" },
    { style: "cutin", outcome: "resolves" },
    { style: "photo", outcome: "rejects" },
  ] as const)(
    "fades out a pending $style slot after a skip when its load $outcome",
    async ({ style, outcome }) => {
      const { createRuntime, layer, renderer, tweens } =
        createShowItemRenderer();
      const texture = Promise.withResolvers<Texture>();
      renderer.textureForImageKey = vi.fn(() => texture.promise);
      const runtime = createRuntime([
        `[showitem(image="item_a",style="${style}",fadestyle=2,width=200)]`,
        "[SkipToThis]",
        "[hideitem(fadetime=0.25)]",
        '[name="A"]ok',
      ]);
      const started = runtime.start();
      const root = layer.children[0]!;
      const image = root.children.at(-1)!.children.at(-1) as Sprite;
      expect(image.texture).toBe(Texture.WHITE);
      const skipped = runtime.skipNode();
      await flushAsync();
      const durations = style === "cutin" ? [250, 250] : [250];
      expect(tweens.map((entry) => entry.durationMs)).toEqual(durations);
      expect(runtime.getState()).toBe("running");

      texture.resolve(Promise.resolve().then(textureOutcomes[outcome]));
      await flushAsync();
      expect(image.texture).toBe(Texture.WHITE);
      expect(tweens).toHaveLength(durations.length);
      expect(root.parent).toBe(layer);
      tweens[0]!.complete();
      await Promise.all([started, skipped]);
      expect(root.parent).toBeNull();
      expect(runtime.getState()).toBe("waiting_input");
    },
  );

  it("keeps a framed placeholder without looking up an empty image", async () => {
    const { createSlot, layer, renderer } = createShowItemRenderer();
    renderer.showItemFrameTexture = new Texture({ label: "frame" });
    await createSlot("photo").show({ fadetime: 0 }, null, vi.fn());

    expect(renderer.textureForImageKey).not.toHaveBeenCalled();
    const content = layer.children[0]!.children[1]!;
    const [frame, image] = content.children as [NineSliceSprite, Sprite];
    expect(frame.width).toBe(100 + 32 * 2);
    expect(frame.height).toBe(100 + 32 * 2);
    expect(image.texture).toBe(Texture.WHITE);
  });

  it("hangs the cutin header 150px into the window top, rotated 180 degrees", async () => {
    const { createSlot, layer, renderer } = createShowItemRenderer();
    renderer.dialogFrameTexture = new Texture({
      label: "header",
      source: new TextureSource({ height: 310, width: 4 }),
    });
    await createSlot("cutin").show(
      { fadetime: 0, width: 200 },
      "item_a",
      vi.fn(),
    );

    const header = layer.children[0]!.children[2]!.children[1] as Sprite;
    expect(header.rotation).toBeCloseTo(Math.PI);
    expect(header.anchor.x).toBe(0.5);
    expect(header.anchor.y).toBe(1);
    expect(header.width).toBeCloseTo(200);
    expect(header.height).toBeCloseTo(200);
    expect(header.position.x).toBeCloseTo(0);
    expect(header.position.y).toBeCloseTo(-360 - 50);
    const bounds = header.getBounds();
    expect(bounds.minY).toBeCloseTo(-50);
    expect(bounds.maxY).toBeCloseTo(150);
  });
});

describe("Displayable and focus frame order", () => {
  it("draws the cached avgdisplay on the stamp's last frame and the next CG on the holder's last frame", async () => {
    const draws: unknown[] = [];
    const { app, destroy, runtime } = await createRenderedPlayback(
      [
        '[animtext(name="group_location_stamp",block=true)]<p=1>stamp</>',
        '[avgdisplay(id="a",name=" BG_TEST ",slot="bgover",style="bg",duration=0.032,afrom=0.25,ato=1,block=true)]',
        '[cgitem(image="after")]',
        '[name="A"]ok',
      ],
      ({ animTexts, avgDisplayBackground, cgItems }) => {
        const holder = avgDisplayBackground.children[0];
        const sprite = holder?.children[0] as Sprite | undefined;
        draws.push([
          animTexts.children[0]?.alpha,
          sprite?.texture.label,
          holder?.alpha,
          cgItems.children.length,
        ]);
      },
    );
    const started = runtime.start();
    try {
      for (const now of [4000, 5000, 5016, 5032]) app.ticker.update(now);
      expect(draws).toEqual([
        [1, undefined, undefined, 0],
        [0, "bg_test", 0.25, 0],
        [0, "bg_test", 0.625, 0],
        [0, "bg_test", 1, 1],
      ]);
    } finally {
      destroy();
      await started;
    }
  });

  it("draws the following CG in the frame blocking focusout finishes", async () => {
    const draws: unknown[] = [];
    const { app, destroy, renderer, runtime } = await createRenderedPlayback(
      [
        '[cgitem(image="first")]',
        '[focusout(type="cgitem",id="first",from=0,to=1,duration=0.032,block=true)]',
        '[cgitem(image="after")]',
        '[name="A"]ok',
      ],
      ({ cgItems }) => {
        draws.push([
          focusAmount(renderer.sceneEffects, cgItems.children[0]),
          cgItems.children.length,
        ]);
      },
    );
    const started = runtime.start();
    try {
      app.ticker.update(16);
      app.ticker.update(32);
      expect(draws).toEqual([
        [0.5, 1],
        [1, 2],
      ]);
    } finally {
      destroy();
      await started;
    }
  });

  it.each([
    [
      "blocking character cut-in",
      [
        '[charactercutin(widgetID="1",name="avg_npc_1",fadetime=0.032,block=true)]',
      ],
      [0, 1],
    ],
    [
      "zero-duration character cut-in",
      ['[charactercutin(widgetID="1",name="avg_npc_1",fadetime=0,block=true)]'],
      [1, 1],
    ],
    [
      "character cut-in with a numeric block flag",
      [
        '[charactercutin(widgetID="1",name="avg_npc_1",fadetime=0.032,block=1)]',
      ],
      [0, 1],
    ],
    ...["fade", "horiz_expand_center", "horiz_expand_left2right"].map<
      [string, string[], number[]]
    >((style) => [
      `overlapping ${style} hides after the slot is recycled`,
      [
        `[charactercutin(widgetID="1",name="avg_npc_1",fadestyle="${style}",fadetime=0)]`,
        '[charactercutin(widgetID="1",fadetime=0.016)]',
        '[charactercutin(widgetID="1",fadetime=0.032,block=true)]',
      ],
      [0, 1],
    ]),
    [
      "parallel interlude position and alpha tweens",
      [
        '[interlude(channel=3,maskid="group_interclude_square_common")]',
        '[interlude(channel=3,type=2,name="bg_test",pfrom="0,0",pto="10,0",duration=0.032,aduration=0.016,block=true)]',
      ],
      [0, 1],
    ],
    [
      "interlude movement from a malformed nonempty vector",
      [
        '[interlude(channel=3,maskid="group_interclude_square_common")]',
        '[interlude(channel=3,type=2,pfrom="bad",pto="10,0",duration=0.032,block=true)]',
      ],
      [0, 1],
    ],
    [
      "interlude with a numeric block flag",
      [
        '[interlude(channel=3,maskid="group_interclude_square_common")]',
        '[interlude(channel=3,type=2,name="bg_test",pfrom="0,0",pto="10,0",duration=0.032,block=1)]',
      ],
      [0, 1],
    ],
  ])(
    "draws the next command in the completion frame of %s",
    async (_, commands, expected) => {
      const draws: number[] = [];
      const { app, destroy, runtime } = await createRenderedPlayback(
        [...commands, '[cgitem(image="after")]', '[name="A"]ok'],
        ({ cgItems }) => draws.push(cgItems.children.length),
      );
      const started = runtime.start();
      try {
        expect(runtime.getDisplayedLineIndex()).toBeNull();
        app.ticker.update(16);
        app.ticker.update(32);
        expect(draws).toEqual(expected);
      } finally {
        destroy();
        await started;
      }
    },
  );

  it.each(["cached", "uncached"] as const)(
    "keeps a blocking interlude sequence waiting after recycle with %s art",
    async (cache) => {
      const draws: Array<[number, number]> = [];
      const { app, destroy, renderer, runtime } = await createRenderedPlayback(
        [
          '[interlude(channel=3,maskid="group_interclude_vertical_common")]',
          "[interlude(channel=3,clear=true,tsduration=0.016)]",
          '[interlude(channel=3,type=2,name="bg_test",aduration=0.064,block=true)]',
          '[cgitem(image="before_skip")]',
          "[SkipToThis]",
          '[cgitem(image="after_skip")]',
          '[name="A"]ok',
        ],
        ({ cutins, cgItems }) =>
          draws.push([cutinViews(cutins).length, cgItems.children.length]),
      );
      const pending = Promise.withResolvers<Texture>();
      const textureLoad =
        cache === "cached"
          ? renderer.textureForInterlude.bind(renderer)
          : () => pending.promise;
      const load = vi
        .spyOn(renderer, "textureForInterlude")
        .mockImplementationOnce(textureLoad);
      const started = runtime.start();
      let skipping: Promise<void> | undefined;
      try {
        expect(load).toHaveBeenCalledTimes(1);
        app.ticker.update(16);
        expect(draws).toEqual([[0, 0]]);

        pending.resolve(Texture.WHITE);
        await flushAsync();
        app.ticker.update(32);
        app.ticker.update(96);
        expect(draws).toEqual([
          [0, 0],
          [0, 0],
          [0, 0],
        ]);

        skipping = runtime.skipNode();
        await flushAsync();
        app.ticker.update(112);
        await skipping;
        expect(draws.at(-1)).toEqual([0, 1]);
      } finally {
        pending.resolve(Texture.WHITE);
        load.mockRestore();
        destroy();
        await Promise.all([started, skipping]);
      }
    },
  );

  it.each([
    { key: "tsduration", style: 0, secondDuration: 0.016, cgCount: 1 },
    { key: "aduration", style: 1, secondDuration: 0.016, cgCount: 1 },
    { key: "tsduration", style: 0, secondDuration: 0.032, cgCount: 0 },
    { key: "aduration", style: 1, secondDuration: 0.032, cgCount: 0 },
  ])(
    "draws $cgCount CGs after overlapping clears with $key=$secondDuration",
    async ({ key, style, secondDuration, cgCount }) => {
      const draws: Array<[number, number]> = [];
      const clear = `interlude(channel=3,clear=true,style=${style}`;
      const { app, destroy, runtime } = await createRenderedPlayback(
        [
          '[interlude(channel=3,maskid="group_interclude_vertical_common")]',
          `[${clear},${key}=0.016)]`,
          `[${clear},${key}=${secondDuration},block=true)]`,
          '[cgitem(image="after")]',
          '[name="A"]ok',
        ],
        ({ cutins, cgItems }) =>
          draws.push([cutinViews(cutins).length, cgItems.children.length]),
      );
      const started = runtime.start();
      try {
        app.ticker.update(16);
        app.ticker.update(32);
        // Both fades can complete in the recycling update. On the next frame
        // the template is destroyed and any remaining mask tween is cancelled.
        expect(draws).toEqual([
          [0, cgCount],
          [0, cgCount],
        ]);
      } finally {
        destroy();
        await started;
      }
    },
  );

  it("keeps an interlude clear-all blocked until a segment jump", async () => {
    const draws: Array<[number, number]> = [];
    const { app, destroy, runtime } = await createRenderedPlayback(
      [
        '[interlude(channel=3,maskid="group_interclude_vertical_common")]',
        '[interlude(channel=4,maskid="interlude_dialog_left")]',
        "[interlude(clear=true,block=true,tsduration=0.016,aduration=0.032)]",
        '[cgitem(image="before_skip")]',
        "[SkipToThis]",
        '[cgitem(image="after_skip")]',
        '[name="A"]ok',
      ],
      ({ cutins, cgItems }) =>
        draws.push([cutinViews(cutins).length, cgItems.children.length]),
    );
    const started = runtime.start();
    let skipping: Promise<void> | undefined;
    try {
      app.ticker.update(16);
      app.ticker.update(32);
      expect(draws).toEqual([
        [2, 0],
        [2, 0],
      ]);

      skipping = runtime.skipNode();
      await flushAsync();
      app.ticker.update(48);
      await skipping;
      expect(draws.at(-1)).toEqual([0, 1]);
    } finally {
      destroy();
      await Promise.all([started, skipping]);
    }
  });

  it.each([
    {
      command: "charactercutin",
      old: '[charactercutin(widgetID="1",name="avg_npc_1",fadetime=1,block=true)]',
      replacement:
        '[charactercutin(widgetID="1",name="avg_npc_1",fadetime=0,block=false)]',
    },
    {
      command: "interlude",
      old: '[interlude(channel=3,type=3,name="avg_npc_1",maskid="interlude_dialog_left",block=true)]',
      replacement:
        '[interlude(channel=3,type=3,name="avg_npc_1",maskid="interlude_dialog_left",block=false)]',
    },
  ])(
    "can skip an uncached $command and reuse the same slot after the jump",
    async ({ old, replacement }) => {
      const draws: Array<[number, number]> = [];
      const { app, destroy, renderer, runtime } = await createRenderedPlayback(
        [
          old,
          "[SkipToThis]",
          replacement,
          '[cgitem(image="after")]',
          '[name="A"]ok',
        ],
        ({ cutins, cgItems }) =>
          draws.push([cutinViews(cutins).length, cgItems.children.length]),
      );
      const pending = Promise.withResolvers<CharacterArt>();
      const texture = new Texture({ label: "late art" });
      const hasLateArt = (node: Container): boolean =>
        (node instanceof Sprite && node.texture === texture) ||
        node.children.some(hasLateArt);
      const lateArt = {
        acquire: vi.fn(() => ({ texture })),
        height: texture.height,
        pos: { x: 0, y: 0 },
        width: texture.width,
      };
      const load = vi
        .spyOn(renderer.characterView, "loadArt")
        .mockReturnValueOnce(pending.promise);
      const started = runtime.start();
      const [oldRoot] = cutinViews(renderer.layers.cutins);
      let skipping: Promise<void> | undefined;
      try {
        expect(oldRoot.destroyed).toBe(false);
        skipping = runtime.skipNode();
        expect(oldRoot.destroyed).toBe(true);
        await flushAsync();
        app.ticker.update(16);
        await skipping;
        expect(load).toHaveBeenCalledTimes(2);
        expect(draws).toEqual([[1, 1]]);
        const [replacementRoot] = cutinViews(renderer.layers.cutins);

        pending.resolve(lateArt);
        await flushAsync();
        app.ticker.update(32);
        expect(cutinViews(renderer.layers.cutins)).toEqual([replacementRoot]);
        expect(hasLateArt(replacementRoot)).toBe(false);
        expect(lateArt.acquire).not.toHaveBeenCalled();
        expect(draws).toEqual([
          [1, 1],
          [1, 1],
        ]);
      } finally {
        pending.resolve(lateArt);
        load.mockRestore();
        destroy();
        await Promise.all([started, skipping]);
      }
    },
  );

  it("applies video volume before play, during playback and to replacement media", () => {
    const renderer = createRenderer();
    const host = document.createElement("div");
    const play = vi
      .spyOn(HTMLMediaElement.prototype, "play")
      .mockResolvedValue(undefined);
    try {
      renderer.videoPanel.mount(host);
      renderer.setVideoVolume(0);
      renderer.playVideo("first.mp4", vi.fn());
      const video = host.querySelector("video")!;
      expect(video.muted).toBe(true);
      expect(video.volume).toBe(0);
      video.dispatchEvent(new Event("playing"));
      renderer.setVideoVolume(0.4);
      expect(video.muted).toBe(false);
      expect(video.volume).toBe(0.4);
      expect(play).toHaveBeenCalledTimes(1);
      renderer.playVideo("second.mp4", vi.fn());
      const next = host.querySelector("video")!;
      expect(next).not.toBe(video);
      expect(next.volume).toBe(0.4);
    } finally {
      renderer.destroy();
      play.mockRestore();
    }
  });

  it.each([
    { delayMs: 100, event: "ended" },
    { delayMs: 0, event: "error" },
  ])(
    "continues from media $event on the update after frame end while the video fades",
    async ({ delayMs, event }) => {
      const draws: number[] = [];
      const { app, destroy, renderer, runtime } = await createRenderedPlayback(
        [
          delayMs
            ? '[video(res="video/entry",fadeoutdelay="0.1")]'
            : '[video(res="video/entry")]',
          '[cgitem(image="after")]',
          '[name="A"]ok',
        ],
        ({ cgItems }) => draws.push(cgItems.children.length),
      );
      const playMock = vi
        .spyOn(HTMLMediaElement.prototype, "play")
        .mockResolvedValueOnce(undefined);
      const host = document.createElement("div");
      renderer.videoPanel.mount(host);
      const started = runtime.start();
      try {
        const video = host.querySelector("video")!;
        const layers: LayerGraph = renderer.layers;
        expect(runtime.getState()).toBe("waiting_video");
        expect(video).toBeInstanceOf(HTMLVideoElement);
        app.ticker.update(16);
        expect(videoOpacity(layers)).toBe(0);

        video.dispatchEvent(new Event("playing"));
        app.ticker.update(131);
        expect(videoOpacity(layers)).toBeCloseTo(0.5);
        app.ticker.update(246);
        expect(videoOpacity(layers)).toBe(1);
        expect(layers.ui.visible).toBe(true);
        draws.length = 0;

        video.dispatchEvent(new Event(event));
        expect(host.querySelector("video")).toBe(video);
        expect(runtime.getState()).toBe("waiting_video");
        app.ticker.update(262);
        expect(runtime.getState()).toBe("running");
        expect(videoOpacity(layers)).toBe(1);
        app.ticker.update(278);
        expect(draws).toEqual([0, 1]);
        await started;

        const fadeStart = 262 + delayMs;
        app.ticker.update(Math.max(278, fadeStart));
        expect(videoOpacity(layers)).toBeCloseTo(delayMs ? 1 : 214 / 230);
        app.ticker.update(fadeStart + 115);
        expect(videoOpacity(layers)).toBeCloseTo(0.5);
        expect(host.querySelector("video")).toBe(video);
        app.ticker.update(fadeStart + 229);
        expect(host.querySelector("video")).toBe(video);
        app.ticker.update(fadeStart + 230);
        expect(host.querySelector("video")).toBeNull();
      } finally {
        playMock.mockRestore();
        destroy();
        await started;
      }
    },
  );

  it("draws the next blocker and dialog above video during its fade-out delay", async () => {
    // 2791 draws VideoCanvas on camera 1708 before UICanvas on camera 1709.
    const { app, destroy, renderer, runtime } = await createRenderedPlayback(
      [
        '[video(res="video/entry",fadeoutdelay=1)]',
        "[blocker(a=0.5,fadetime=0)]",
        '[name="A"]after',
      ],
      () => {},
    );
    const play = vi
      .spyOn(HTMLMediaElement.prototype, "play")
      .mockResolvedValueOnce(undefined);
    const host = document.createElement("div");
    renderer.videoPanel.mount(host);
    const started = runtime.start();
    try {
      const video = host.querySelector("video")!;
      const layers: LayerGraph = renderer.layers;
      // Model the playing event after a cross-origin fallback.
      video.removeAttribute("crossorigin");
      Object.defineProperties(video, {
        videoWidth: { value: 320 },
        videoHeight: { value: 240 },
      });
      video.dispatchEvent(new Event("playing"));
      app.ticker.update(230);
      video.dispatchEvent(new Event("ended"));
      app.ticker.update(246);
      app.ticker.update(262);
      await started;

      expect(videoOpacity(layers)).toBe(1);
      expect(host.querySelector("video")).toBe(video);
      expect(layers.domVideoMask.getSize()).toEqual({
        width: 320,
        height: 240,
      });
      expect(video.style.width).toBe("25%");
      expect(layers.blocker.renderable).toBe(true);
      expect(layers.blocker.children[0]?.alpha).toBeCloseTo(0.5);
      expect(layers.ui.visible).toBe(true);
      expect(runtime.getDisplayedLineIndex()).toBe(3);
    } finally {
      play.mockRestore();
      destroy();
      await started;
    }
  });

  it("releases the last video when the story ends before its fade starts", async () => {
    const { app, destroy, renderer, runtime } = await createRenderedPlayback(
      ['[video(res="video/entry",fadeoutdelay=5)]'],
      () => {},
    );
    const play = vi
      .spyOn(HTMLMediaElement.prototype, "play")
      .mockResolvedValueOnce(undefined);
    const host = document.createElement("div");
    renderer.videoPanel.mount(host);
    const started = runtime.start();
    try {
      const video = host.querySelector("video")!;
      video.dispatchEvent(new Event("playing"));
      app.ticker.update(230);
      video.dispatchEvent(new Event("ended"));
      app.ticker.update(246);
      app.ticker.update(262);
      app.ticker.update(278);
      app.ticker.update(477);
      expect(runtime.getState()).toBe("waiting_timer");
      expect(host.querySelector("video")).toBe(video);
      expect(videoOpacity(renderer.layers)).toBe(1);

      app.ticker.update(478);
      await started;
      expect(runtime.getState()).toBe("finished");
      expect(host.querySelector("video")).toBeNull();
      expect(videoOpacity(renderer.layers)).toBe(0);
      app.ticker.update(5500);
      expect(videoOpacity(renderer.layers)).toBe(0);
    } finally {
      play.mockRestore();
      destroy();
      await started;
    }
  });

  it.each(["error", "play rejection"])(
    "keeps the overlay transparent after %s before playback starts",
    async (failure) => {
      const { app, destroy, renderer, runtime } = await createRenderedPlayback(
        ['[video(res="video/entry",fadeoutdelay=1)]', '[name="A"]after'],
        () => {},
      );
      const play = vi
        .spyOn(HTMLMediaElement.prototype, "play")
        .mockImplementationOnce(() =>
          failure === "error"
            ? Promise.resolve()
            : Promise.reject(new Error("play refused")),
        );
      const host = document.createElement("div");
      renderer.videoPanel.mount(host);
      const started = runtime.start();
      try {
        const video = host.querySelector("video")!;
        if (failure === "error") video.dispatchEvent(new Event("error"));
        await flushAsync();
        video.dispatchEvent(new Event("playing"));
        expect(runtime.getState()).toBe("waiting_video");
        expect(videoOpacity(renderer.layers)).toBe(0);
        app.ticker.update(16);
        app.ticker.update(32);
        await started;
        expect(runtime.getDisplayedLineIndex()).toBe(2);
        expect(renderer.layers.ui.visible).toBe(true);
        expect(videoOpacity(renderer.layers)).toBe(0);
        app.ticker.update(1245);
        expect(host.querySelector("video")).toBe(video);
        expect(videoOpacity(renderer.layers)).toBe(0);
        app.ticker.update(1246);
        expect(host.querySelector("video")).toBeNull();
      } finally {
        play.mockRestore();
        destroy();
        await started;
      }
    },
  );

  it("hides the previous video in-frame when the next video resource is missing", async () => {
    const { app, destroy, renderer, runtime } = await createRenderedPlayback(
      {
        ...createContext([
          '[video(res="video/first",fadeoutdelay=1)]',
          '[video(res="video/missing")]',
          '[name="A"]after',
        ]),
        missingVideoUrls: new Set([
          "https://torappu.prts.wiki/assets/video/missing",
        ]),
      },
      () => {},
    );
    const play = vi
      .spyOn(HTMLMediaElement.prototype, "play")
      .mockResolvedValue(undefined);
    const host = document.createElement("div");
    renderer.videoPanel.mount(host);
    const started = runtime.start();
    try {
      const video = host.querySelector("video")!;
      video.dispatchEvent(new Event("playing"));
      app.ticker.update(230);
      video.dispatchEvent(new Event("ended"));
      app.ticker.update(246);
      expect(videoOpacity(renderer.layers)).toBe(1);
      app.ticker.update(262);
      await started;
      expect(runtime.getDisplayedLineIndex()).toBe(3);
      expect(play).toHaveBeenCalledTimes(1);
      expect(videoOpacity(renderer.layers)).toBe(0);
      app.ticker.update(491);
      expect(host.querySelector("video")).toBe(video);
      app.ticker.update(492);
      expect(host.querySelector("video")).toBeNull();
    } finally {
      play.mockRestore();
      destroy();
      await started;
    }
  });

  it.each([
    { delay: -0.1, releaseMs: 130 },
    { delay: -0.24, releaseMs: 0 },
  ])(
    "reveals the scene when fadeoutdelay=$delay stops media during the fade",
    async ({ delay, releaseMs }) => {
      const { app, destroy, renderer, runtime } = await createRenderedPlayback(
        [`[video(res="video/entry",fadeoutdelay=${delay})]`, '[name="A"]after'],
        () => {},
      );
      const play = vi
        .spyOn(HTMLMediaElement.prototype, "play")
        .mockResolvedValueOnce(undefined);
      const host = document.createElement("div");
      renderer.videoPanel.mount(host);
      const started = runtime.start();
      try {
        const video = host.querySelector("video")!;
        const overlay = video.parentElement!;
        video.dispatchEvent(new Event("playing"));
        app.ticker.update(230);
        video.dispatchEvent(new Event("ended"));
        const finishTime = 246;
        app.ticker.update(finishTime);
        app.ticker.update(finishTime + Math.max(0, releaseMs - 1));
        expect(host.querySelector("video")).toBe(releaseMs > 0 ? video : null);
        app.ticker.update(finishTime + releaseMs);
        expect(host.querySelector("video")).toBeNull();
        expect(overlay.style.display).toBe("none");
        expect(videoOpacity(renderer.layers)).toBe(0);
        app.ticker.update(finishTime + 230);
        expect(videoOpacity(renderer.layers)).toBe(0);
        expect(overlay.style.display).toBe("none");
      } finally {
        play.mockRestore();
        destroy();
        await started;
      }
    },
  );

  it.each([
    {
      title: "before a terminal event",
      ended: false,
      finishBeforeSkip: false,
      skipAt: 115,
      fadeStart: 115,
      opacityAfterSkip: 214 / 230,
      releaseAt: 345,
    },
    {
      title: "while its completion is queued",
      ended: true,
      finishBeforeSkip: false,
      skipAt: 115,
      fadeStart: 115,
      opacityAfterSkip: 0,
      releaseAt: 1361,
    },
    {
      title: "after its completion ran at frame end",
      ended: true,
      finishBeforeSkip: true,
      skipAt: 131,
      fadeStart: 1131,
      opacityAfterSkip: 1,
      releaseAt: 1361,
    },
  ])(
    "uses the correct fade timing when skipping $title",
    async ({
      ended,
      finishBeforeSkip,
      skipAt,
      fadeStart,
      opacityAfterSkip,
      releaseAt,
    }) => {
      const { app, destroy, renderer, runtime } = await createRenderedPlayback(
        [
          '[video(res="video/entry",fadeoutdelay=1)]',
          "[SkipToThis]",
          '[name="A"]after',
        ],
        () => {},
      );
      const play = vi
        .spyOn(HTMLMediaElement.prototype, "play")
        .mockResolvedValueOnce(undefined);
      const host = document.createElement("div");
      renderer.videoPanel.mount(host);
      const started = runtime.start();
      let skipping: Promise<void> | undefined;
      try {
        const video = host.querySelector("video")!;
        const layers: LayerGraph = renderer.layers;
        video.dispatchEvent(new Event("playing"));
        app.ticker.update(115);
        if (ended) video.dispatchEvent(new Event("ended"));
        if (finishBeforeSkip) app.ticker.update(skipAt);
        const startOpacity = videoOpacity(layers);
        skipping = runtime.skipNode();
        expect(host.querySelector("video")).toBe(video);

        await flushAsync();
        app.ticker.update(skipAt + 16);
        await skipping;
        expect(runtime.getState()).toBe("waiting_input");
        // A queued OnFinish sets the same-state alpha at frame end.
        expect(videoOpacity(layers)).toBeCloseTo(
          startOpacity * opacityAfterSkip,
        );
        app.ticker.update(fadeStart + 115);
        expect(videoOpacity(layers)).toBeCloseTo(startOpacity / 2);
        app.ticker.update(releaseAt - 1);
        expect(host.querySelector("video")).toBe(video);
        app.ticker.update(releaseAt);
        expect(host.querySelector("video")).toBeNull();
      } finally {
        play.mockRestore();
        destroy();
        await Promise.all([started, skipping]);
      }
    },
  );

  it("keeps the panel fade through media replacement until the next video plays", async () => {
    const { app, destroy, renderer, runtime } = await createRenderedPlayback(
      [
        '[video(res="video/first",fadeoutdelay=0.1)]',
        '[video(res="video/next")]',
        '[name="A"]after',
      ],
      () => {},
    );
    const play = vi
      .spyOn(HTMLMediaElement.prototype, "play")
      .mockResolvedValue(undefined);
    const host = document.createElement("div");
    renderer.videoPanel.mount(host);
    const started = runtime.start();
    try {
      const old = host.querySelector("video")!;
      old.dispatchEvent(new Event("playing"));
      app.ticker.update(230);
      old.dispatchEvent(new Event("ended"));
      app.ticker.update(246);
      expect(host.querySelector("video")).toBe(old);
      app.ticker.update(262);
      const next = host.querySelector("video")!;
      expect(next.src).toContain("/video/next");
      expect(next).not.toBe(old);
      expect(videoOpacity(renderer.layers)).toBe(0);

      // The outgoing alpha keeps changing with no drawable media.
      app.ticker.update(461);
      expect(videoOpacity(renderer.layers)).toBe(0);
      old.dispatchEvent(new Event("error"));
      next.dispatchEvent(new Event("playing"));
      expect(videoOpacity(renderer.layers)).toBeCloseTo(0.5);
      app.ticker.update(576);
      expect(host.querySelector("video")).toBe(next);
      expect(videoOpacity(renderer.layers)).toBeCloseTo(0.75);
      app.ticker.update(691);
      expect(videoOpacity(renderer.layers)).toBe(1);
      expect(runtime.getState()).toBe("waiting_video");
    } finally {
      play.mockRestore();
      destroy();
      await started;
    }
    expect(host.querySelector("video")).toBeNull();
  });

  it("force-ends a blocking focus wait while its channel continues after the skip", async () => {
    const draws: unknown[] = [];
    const { app, destroy, renderer, runtime } = await createRenderedPlayback(
      [
        '[cgitem(image="first")]',
        '[focusout(type="cgitem",id="first",from=0,to=1,duration=0.032,block=true)]',
        '[name="A"]skip',
        "[SkipToThis]",
        '[cgitem(image="after")]',
        '[name="A"]ok',
      ],
      ({ cgItems }) => {
        draws.push([
          focusAmount(renderer.sceneEffects, cgItems.children[0]),
          cgItems.children.length,
        ]);
      },
    );
    const started = runtime.start();
    const skipped = runtime.skipNode();
    try {
      await flushAsync();
      app.ticker.update(16);
      app.ticker.update(32);
      expect(draws).toEqual([
        [0.5, 2],
        [1, 2],
      ]);
      await Promise.all([started, skipped]);
    } finally {
      destroy();
      await Promise.all([started, skipped]);
    }
  });
});
