import {
  CanvasTextMetrics,
  Container,
  Mesh,
  NineSliceSprite,
  Rectangle,
  type Sprite,
  Text,
  Texture,
} from "pixi.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type {
  CharacterArt,
  CharacterArtLoad,
} from "@/widgets/StoryPlayer/engine/rendering/characters/CharacterArt";
import type { TextureLoad } from "@/widgets/StoryPlayer/engine/rendering/core/TextureAsset";
import type { TweenRunner } from "@/widgets/StoryPlayer/engine/rendering/core/TweenRunner";
import { InterludePanel } from "@/widgets/StoryPlayer/engine/rendering/panels/InterludePanel";
import {
  CLIP_SECONDS,
  buildTemplate,
  loadInterludeTextures,
} from "@/widgets/StoryPlayer/engine/rendering/panels/interludeTemplates";
import type { InterludeInput } from "@/widgets/StoryPlayer/engine/types";

import {
  createInstantTweenRunner,
  PlaybackTestFrames,
} from "./helpers/playbackFrames";

// 模板贴图走随包静态资源(Assets.load),测试里替换为空纹理保持离线。
vi.mock(
  "@/widgets/StoryPlayer/engine/rendering/panels/interludeTemplates",
  async (importOriginal) => {
    const mod =
      await importOriginal<
        typeof import("@/widgets/StoryPlayer/engine/rendering/panels/interludeTemplates")
      >();
    // Texture.EMPTY 的 orig 为 null,模板构建里设置 width 会炸;用 WHITE(1x1)。
    const white = () => Texture.WHITE;
    const tex = {
      iconBack: white(),
      unknownVertical: white(),
      unknownSquare: white(),
      commonFrame: white(),
      waveBase: white(),
      waveDissolve: new Texture(),
      waveShadow: white(),
      dialogGrad: white(),
      dialogFrame: white(),
      maskSoftEdge: white(),
    };
    return { ...mod, loadInterludeTextures: vi.fn(() => tex) };
  },
);

const VERTICAL = "group_interclude_vertical_common";
const SQUARE = "group_interclude_square_common";
const DIALOG = "interlude_dialog_left";
const SQUARE_SHOW_MS = CLIP_SECONDS.squareShow * 1000;

function input(overrides: Partial<InterludeInput> = {}): InterludeInput {
  return {
    alphaDurationMs: 0,
    alphaFrom: -1,
    alphaTo: -1,
    block: true,
    channel: 3,
    charName: "",
    clear: false,
    direction: "",
    durationMs: 0,
    // Unregistered mask ID exercises the native channel without a template.
    maskId: "square",
    name: "",
    offset: { x: 0, y: 0 },
    scaleDurationMs: 0,
    size: { x: 300, y: 300 },
    slot: "",
    style: 0,
    switchOn: false,
    templateSizeDurationMs: 0,
    templateSizeFrom: { x: 0, y: 0 },
    templateSizeTo: { x: 0, y: 0 },
    type: 0,
    ...overrides,
  };
}

/** Records every tween duration and completes it at once. */
function recordingTweens(durations: number[]): TweenRunner {
  const runner = createInstantTweenRunner();
  const start = runner.start.bind(runner);
  vi.spyOn(runner, "start").mockImplementation((...args) => {
    durations.push(args[0]);
    return start(...args);
  });
  return runner;
}

function createPanel(
  layer: Container,
  loadTexture: (input: InterludeInput) => TextureLoad,
  tweens: TweenRunner,
  onWarning?: (detail: string) => void,
  loadAvatar = (input: InterludeInput): CharacterArtLoad => {
    const texture = loadTexture(input);
    const describe = (resolved: Texture | null): CharacterArt | null =>
      resolved && {
        acquire: () => ({ texture: resolved }),
        height: resolved.height,
        pos: { x: 0, y: 0 },
        width: resolved.width,
      };
    return texture instanceof Promise
      ? texture.then(describe)
      : describe(texture);
  },
): InterludePanel {
  return new InterludePanel(
    layer,
    loadTexture,
    (_key, texture) => [texture.width, texture.height],
    loadAvatar,
    tweens,
    onWarning,
  );
}

function channel(panel: InterludePanel, id = 3): any {
  return (panel as any).channels.get(id)?.state;
}

function activeImageSlots(state: {
  elements: Map<string, { node: Container }>;
}): string[] {
  return [...state.elements]
    .filter(([, { node }]) => node.visible && node.renderable)
    .map(([key]) => key);
}

beforeEach(() => {
  vi.spyOn(CanvasTextMetrics, "measureText").mockImplementation(
    (text, style) => {
      const width = text.length * 18;
      return new CanvasTextMetrics(
        text,
        style,
        width,
        18,
        [text],
        [width],
        18,
        width,
        { ascent: 18, descent: 0, fontSize: 18 },
      );
    },
  );
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("InterludePanel", () => {
  it("loads a template through the case-folded bundle key and its serialized decoration", () => {
    const panel = createPanel(
      new Container(),
      () => Texture.WHITE,
      createInstantTweenRunner(),
    );
    panel.run(
      input({ maskId: "GROUP_INTERCLUDE_SQUARE_COMMON.prefab", block: false }),
    );
    const state = channel(panel);
    expect(state.template.autoClip).toBe("square_show");
    expect(state.deco.root.parent).toBe(state.decoContainer);
  });

  it("keeps a reused NONE reader visible while the new square's stencil is closed", () => {
    const frames = new PlaybackTestFrames();
    frames.manual = true;
    const panel = createPanel(
      new Container(),
      () => Texture.WHITE,
      frames.createTweenRunner(),
    );
    panel.run(input({ channel: 0, block: false }));
    panel.run(input({ channel: 0, block: false, name: "old", type: 1 }));
    panel.run(input({ channel: 0, clear: true, block: false }));
    panel.run(input({ channel: 1, maskId: SQUARE, style: 1, block: false }));
    panel.run(input({ channel: 1, type: 2, name: "new", block: false }));
    const state = channel(panel, 1);
    expect(state.content.visible).toBe(true);
    expect(activeImageSlots(state)).toEqual(["m"]);
    frames.step(200);
    expect(activeImageSlots(state)).toEqual(["\u0000bg", "m"]);
  });

  it("does not let an older dialog background fetch undo a later clear", async () => {
    const slow = Promise.withResolvers<Texture>();
    const panel = createPanel(
      new Container(),
      () => slow.promise,
      createInstantTweenRunner(),
    );
    panel.run(input({ maskId: DIALOG, block: false }));
    const first = panel.run(input({ type: 2, name: "slow", block: false }));
    panel.run(input({ type: 2, name: "char_empty", block: false }));
    slow.resolve(Texture.WHITE);
    await first?.completion;
    expect(channel(panel).template.dialog.bgImage.visible).toBe(false);
    expect(channel(panel).template.dialog.bgImage.texture).toBe(Texture.EMPTY);
  });

  it("holds the first dialog sample for a negative intro speed and completes on the next update", () => {
    const frames = new PlaybackTestFrames();
    frames.manual = true;
    const panel = createPanel(
      new Container(),
      () => Texture.WHITE,
      frames.createTweenRunner(),
    );
    const begin = panel.run(
      input({ maskId: DIALOG, style: 3, durationMs: -500 }),
    );
    const group = channel(panel).template.dialog.group;
    const startX = group.x;
    expect(startX).not.toBe(10);
    expect(begin?.endReason).toBeUndefined();
    frames.step(16);
    expect(begin?.endReason).toBe("complete");
    expect(group.x).toBe(startX);
  });

  it("waits for the square back_shadow CanvasGroup before its stencil can reveal content", () => {
    const frames = new PlaybackTestFrames();
    frames.manual = true;
    const panel = createPanel(
      new Container(),
      () => Texture.WHITE,
      frames.createTweenRunner(),
    );
    panel.run(input({ block: false, maskId: SQUARE, style: 1 }));
    panel.run(input({ block: false, type: 2, name: "bg_test" }));
    const state = channel(panel);
    frames.step(83);
    expect(state.template.maskNode.alpha).toBeGreaterThan(0);
    expect(state.template.backShadowGroup.alpha).toBe(0);
    expect(state.content.visible).toBe(false);
    frames.step(70);
    expect(state.content.visible).toBe(true);
  });

  it.each([0, 9])(
    "renders a named image and dialog portrait without a stencil on channel %i",
    (id) => {
      const panel = createPanel(
        new Container(),
        () => Texture.WHITE,
        createInstantTweenRunner(),
      );
      panel.run(input({ block: false, channel: id, maskId: DIALOG }));
      panel.run(
        input({ block: false, channel: id, name: "cutin_char_21", type: 1 }),
      );
      const state = channel(panel, id);
      const element = state.elements.get("m");
      expect(element.node.visible && element.node.renderable).toBe(true);
      expect(state.content.mask).toBeUndefined();
      expect(element.node.mask).toBeUndefined();
      expect(state.template.dialog.charImage.parent.mask).toBeUndefined();
    },
  );

  it.each(["#1", "@variant"])(
    "loads the dialog portrait independently of the ordinary image for suffix %s",
    (suffix) => {
      const loader = vi.fn(({ name }: InterludeInput) =>
        name === "cutin_char_21" ? Texture.WHITE : null,
      );
      const panel = createPanel(
        new Container(),
        loader,
        createInstantTweenRunner(),
      );
      panel.run(input({ block: false, maskId: DIALOG }));
      panel.run(
        input({ block: false, type: 1, name: `cutin_char_21${suffix}` }),
      );
      expect(loader.mock.calls.map(([arg]) => arg.name)).toEqual([
        `cutin_char_21${suffix}`,
        "cutin_char_21",
      ]);
      expect(channel(panel).template.dialog.charImage.visible).toBe(true);
    },
  );

  it("leaves an unknown template without a stencil writer or name plate", () => {
    const panel = createPanel(
      new Container(),
      () => Texture.WHITE,
      createInstantTweenRunner(),
    );
    panel.run(input({ block: false, maskId: "missing", charName: "真理" }));
    panel.run(input({ block: false, type: 2, name: "bg_test" }));
    const state = channel(panel);
    expect(state.maskContainer.children).toHaveLength(0);
    expect(state.decoContainer.children).toHaveLength(0);
    expect(state.content.visible).toBe(false);
  });

  it("keeps the prefab scale when both tsto components are within MathUtil.GT tolerance", () => {
    const panel = createPanel(
      new Container(),
      () => Texture.WHITE,
      createInstantTweenRunner(),
    );
    panel.run(
      input({
        block: false,
        maskId: "ui_cutin_mask_horizon",
        templateSizeTo: { x: 0.000001, y: 0 },
      }),
    );
    expect(channel(panel).template.scaleNode.scale.x).toBe(1);
  });

  it("keeps the three-second bg_battlefield fade blocked across a four-second frame", () => {
    const frames = new PlaybackTestFrames();
    frames.manual = true;
    const panel = createPanel(
      new Container(),
      () => Texture.WHITE,
      frames.createTweenRunner(),
    );
    // level_main_13-13_end, channel 2.
    panel.run(
      input({
        channel: 2,
        maskId: "ui_cutin_mask_vertical",
        style: 1,
        block: false,
      }),
    );
    const fade = panel.run(
      input({
        channel: 2,
        type: 2,
        name: "bg_battlefield",
        alphaFrom: 0,
        alphaTo: 1,
        alphaDurationMs: 3000,
      }),
    );
    const { node } = channel(panel, 2).elements.get("\u0000bg");
    frames.step(4000);
    expect(node.alpha).toBeCloseTo(1 - (1 - 1 / 9) ** 2, 6);
    expect(fade?.endReason).toBeUndefined();
    frames.elapse(2600);
    expect(fade?.endReason).toBeUndefined();
    frames.step(67);
    expect(node.alpha).toBe(1);
    expect(fade?.endReason).toBe("complete");
  });

  it("finishes the outgoing avatar fade on wall time while the front image keeps fading", () => {
    const frames = new PlaybackTestFrames();
    frames.manual = true;
    const panel = createPanel(
      new Container(),
      () => Texture.WHITE,
      frames.createTweenRunner(),
    );
    panel.run(input({ block: false }));
    panel.run(input({ type: 3, name: "first", block: false }));
    frames.step(16);
    const { offset } = channel(panel).avatar;
    const outgoing = offset.children.find((image: Container) => image.visible);
    const fade = panel.run(
      input({ type: 3, name: "second", alphaDurationMs: 1000 }),
    );
    frames.step(4000);
    expect(outgoing.visible).toBe(false);
    const front = offset.children.find((image: Container) => image.visible);
    expect(front.alpha).toBeCloseTo(1 / 3, 6);
    expect(fade?.endReason).toBeUndefined();
    frames.elapse(667);
    expect(front.alpha).toBe(1);
    expect(fade?.endReason).toBe("complete");
  });

  it.each([VERTICAL, SQUARE])(
    "keeps the 20px sliced backplate borders in %s when resized",
    async (maskId) => {
      const template = buildTemplate(maskId, await loadInterludeTextures())!;
      const group = template.backShadowGroup ?? template.scaleNode;
      const backplate = group.children[0] as NineSliceSprite;
      const resize = template.setBackShadowSize ?? template.resize;

      expect(backplate).toBeInstanceOf(NineSliceSprite);
      resize(290, 760);
      expect([backplate.width, backplate.height]).toEqual([290, 760]);
      expect(backplate.scale).toMatchObject({ x: 1, y: 1 });
      expect([
        backplate.leftWidth,
        backplate.topHeight,
        backplate.rightWidth,
        backplate.bottomHeight,
      ]).toEqual([20, 20, 20, 20]);

      template.root.destroy({ children: true });
    },
  );

  it("starts with the prefab's active white background on stencil channel 1", () => {
    const panel = createPanel(
      new Container(),
      () => null,
      createInstantTweenRunner(),
    );
    const show = {
      block: false,
      maskId: "ui_cutin_mask_vertical",
      style: 1,
    };
    panel.run(input({ ...show, channel: 1 }));
    const state = channel(panel, 1);
    const { sprite } = state.elements.get("\u0000bg");
    expect(activeImageSlots(state)).toEqual(["\u0000bg"]);
    expect(sprite.texture).toBe(Texture.WHITE);
    expect([sprite.width, sprite.height]).toEqual([1280, 720]);

    panel.run(input({ ...show, channel: 3 }));
    expect(activeImageSlots(channel(panel, 3))).toEqual([]);
  });

  it("reuses a channel, adds an element, and clears the channel", async () => {
    const layer = new Container();
    const loadTexture = vi.fn().mockResolvedValue(Texture.EMPTY);
    const panel = createPanel(layer, loadTexture, createInstantTweenRunner());

    await panel.run(input())?.completion;
    expect(layer.children).toHaveLength(1);

    await panel.run(input({ name: "avg_test", slot: "m", type: 2 }))
      ?.completion;
    expect(layer.children).toHaveLength(1);
    expect(loadTexture).toHaveBeenCalledExactlyOnceWith(
      input({ name: "avg_test", slot: "m", type: 2 }),
    );
    // type 2 恒挂通道 _imgBackground(native 不看 slot)。
    const bg = channel(panel).elements.get("\u0000bg");
    expect(bg.node.visible).toBe(true);
    expect(bg.node.alpha).toBe(1);

    await panel.run(input({ clear: true }))?.completion;
    expect(layer.children).toMatchObject([{ visible: false }]);
  });

  it("reuses the first channel below a later sibling", () => {
    const layer = new Container();
    const panel = createPanel(
      layer,
      () => Texture.WHITE,
      createInstantTweenRunner(),
    );
    for (const id of [1, 2]) panel.run(input({ channel: id, maskId: "" }));
    const first = channel(panel, 1).root;
    const second = channel(panel, 2).root;
    panel.run(input({ channel: 1, clear: true }));
    expect(first.visible).toBe(false);
    expect(second.visible).toBe(true);
    panel.run(input({ channel: 3, maskId: "" }));
    expect(channel(panel, 3).root).toBe(first);
    expect(first.visible).toBe(true);
    expect(layer.children).toEqual([first, second]);
    panel.clearAll();
    expect(layer.children).toHaveLength(0);
  });

  it("reuses the background scale across channel IDs until the panel resets", () => {
    const frames = new PlaybackTestFrames();
    frames.manual = true;
    const panel = createPanel(
      new Container(),
      () => Texture.WHITE,
      frames.createTweenRunner(),
    );
    const show = { block: false, maskId: "ui_cutin_mask_vertical", style: 1 };
    const clear = { block: false, clear: true };

    // act33side_01_end: channel 2 scales the background, then channel 3
    // reuses the pooled channel with no sfrom or sto.
    panel.run(input({ ...show, channel: 2 }));
    panel.run(
      input({
        block: false,
        channel: 2,
        name: "27_g4_giantwall",
        scaleFrom: { x: 1.3, y: 1.3 },
        scaleTo: { x: 1.3, y: 1.3 },
        type: 2,
      }),
    );
    frames.step(16);
    panel.run(input({ ...clear, channel: 2 }));
    frames.step(16);

    const background = {
      block: false,
      name: "44_g3_ludwigsuniv_outside",
      type: 2,
    } as const;
    panel.run(input({ ...show, channel: 3 }));
    panel.run(input({ ...background, channel: 3 }));
    const inherited = channel(panel, 3).elements.get("\u0000bg").node.scale;
    expect([inherited.x, inherited.y]).toEqual([1.3, 1.3]);

    panel.run(input({ ...clear, channel: 3 }));
    frames.step(16);
    panel.clearAll();
    panel.run(input({ ...show, channel: 3 }));
    panel.run(input({ ...background, channel: 3 }));
    const reset = channel(panel, 3).elements.get("\u0000bg").node.scale;
    expect([reset.x, reset.y]).toEqual([1, 1]);
  });

  it.each([1, 2] as const)(
    "keeps the active type %s image rect and alpha after clearing its sprite",
    async (type) => {
      const frames = new PlaybackTestFrames();
      frames.manual = true;
      const layer = new Container();
      const texture = new Texture({ frame: new Rectangle(0, 0, 128, 64) });
      const panel = createPanel(
        layer,
        () => texture,
        frames.createTweenRunner(),
      );
      const show = { block: false, maskId: VERTICAL, style: 1 };
      panel.run(input(show));
      const [root] = layer.children;
      const [, content] = root.children;
      panel.run(
        input({
          alphaTo: 0.4,
          block: false,
          name: "image",
          positionFrom: { x: 36, y: 7 },
          positionTo: { x: 36, y: 7 },
          type,
        }),
      );
      const { node, sprite } = channel(panel).elements.get(
        type === 2 ? "\u0000bg" : "m",
      );
      panel.run(input({ block: false, clear: true }));
      frames.step(16);

      const textures = await loadInterludeTextures();
      const mask = Promise.withResolvers<typeof textures>();
      vi.mocked(loadInterludeTextures).mockReturnValueOnce(mask.promise);
      const reopened = panel.run(input(show));
      expect(layer.children).toEqual([root]);
      expect(content.visible).toBe(false);

      mask.resolve(textures);
      await reopened?.completion;
      expect(content.visible).toBe(false);
      frames.step(16);
      expect(content.visible).toBe(true);
      expect(node.visible && node.renderable).toBe(true);
      expect(node.alpha).toBe(0.4);
      expect([node.x, node.y]).toEqual([0, 0]);
      expect(sprite.texture).toBe(Texture.WHITE);
      expect([sprite.width, sprite.height]).toEqual([128, 64]);

      panel.run(input({ block: false, clear: true }));
      frames.step(16);
      panel.run(input({ ...show, channel: 4 }));
      expect(layer.children).toEqual([root]);
      expect(node.visible).toBe(true);
      expect(node.renderable).toBe(false);
      panel.run(input({ block: false, channel: 4, name: "image", type }));
      expect(node.renderable).toBe(false);
      frames.step(16);
      expect(node.renderable).toBe(true);
      expect(sprite.texture).toBe(texture);
    },
  );

  it.each([100, 2100])(
    "keeps the sampled direction pose when the channel is recycled at %sms",
    (elapsedMs) => {
      const frames = new PlaybackTestFrames();
      frames.manual = true;
      const panel = createPanel(
        new Container(),
        () => Texture.WHITE,
        frames.createTweenRunner(),
      );
      const show = { block: false, maskId: "ui_cutin_mask_horizon", style: 3 };
      panel.run(input(show));
      panel.run(
        input({ block: false, direction: "rin", name: "avg_test", type: 3 }),
      );
      frames.elapse(elapsedMs);

      const original = channel(panel);
      panel.run(input({ block: false, clear: true }));
      frames.step(16);
      const bkgX = original.bkgPoz.x;
      const charX = original.charPoz.x;
      const charScale = original.charScale.scale.x;
      expect([bkgX, charX, charScale]).not.toEqual([0, 0, 1]);
      expect(original.avatar.root.destroyed).toBe(true);

      panel.run(input({ ...show, channel: 4 }));
      frames.step(250);
      const reused = channel(panel, 4);
      expect(reused.root.alpha).toBe(1);
      expect(reused.bkgPoz.x).toBe(bkgX);
      expect(reused.charPoz.x).toBe(charX);
      expect(reused.charScale.scale.x).toBe(charScale);
    },
  );

  it("uses the recycled offset on first use of the right image slot", () => {
    const frames = new PlaybackTestFrames();
    frames.manual = true;
    const panel = createPanel(
      new Container(),
      () => Texture.WHITE,
      frames.createTweenRunner(),
    );
    const show = { block: false, maskId: VERTICAL };
    const right = {
      block: false,
      name: "cutin_char_9",
      slot: "r",
      type: 1,
    } as const;

    panel.run(input(show));
    panel.run(input({ block: false, clear: true }));
    frames.step(16);
    expect(channel(panel)).toBeUndefined();

    panel.run(input({ ...show, channel: 4 }));
    panel.run(input({ ...right, channel: 4 }));
    const reusedPosition = channel(panel, 4).elements.get("r").node.position;
    expect([reusedPosition.x, reusedPosition.y]).toEqual([0, 0]);

    panel.clearAll();
    panel.run(input(show));
    panel.run(input(right));
    const freshPosition = channel(panel).elements.get("r").node.position;
    expect([freshPosition.x, freshPosition.y]).toEqual([-140, -63]);
  });

  it.each([false, true])(
    "keeps older background tweens on the reused image when the last sequence has a move (%s)",
    (moves) => {
      const frames = new PlaybackTestFrames();
      frames.manual = true;
      const panel = createPanel(
        new Container(),
        () => Texture.WHITE,
        frames.createTweenRunner(),
      );
      const show = { block: false, maskId: VERTICAL };
      const bg = { block: false, name: "bg_light", type: 2 } as const;
      panel.run(input(show));
      panel.run(
        input({
          ...bg,
          scaleDurationMs: 1000,
          scaleFrom: { x: 1, y: 1 },
          scaleTo: { x: 3, y: 3 },
        }),
      );
      frames.step(100);
      panel.run(
        input({
          block: false,
          durationMs: 1000,
          positionFrom: moves ? { x: 0, y: 0 } : undefined,
          positionTo: moves ? { x: 200, y: 0 } : undefined,
          type: 2,
        }),
      );
      panel.run(input({ block: false, clear: true }));
      frames.step(100);
      expect(channel(panel)).toBeUndefined();

      panel.run(input({ ...show, channel: 4 }));
      panel.run(input({ ...bg, channel: 4 }));
      const { node } = channel(panel, 4).elements.get("\u0000bg");
      expect(node.scale.x).toBeCloseTo(1.72);
      frames.elapse(800);
      expect(node.scale.x).toBe(3);
      expect(node.position.x).toBe(0);
    },
  );

  it("drives only the deco wave toggle with switch, never content visibility", async () => {
    const panel = createPanel(
      new Container(),
      async () => Texture.EMPTY,
      createInstantTweenRunner(),
    );

    // level_main_16-04_end shape: switch flips between speaking and silent.
    await panel.run(input({ block: false, maskId: VERTICAL, switchOn: true }))
      ?.completion;
    const state = channel(panel);
    const [, waveActive, waveStop] = state.deco.root.children;
    expect(waveActive).toBeInstanceOf(Mesh);
    expect(waveActive.visible).toBe(true);
    expect(waveStop.visible).toBe(false);

    await panel.run(
      input({ maskId: VERTICAL, name: "avg_npc_1#1", switchOn: true, type: 3 }),
    )?.completion;
    const avatar = state.avatar;
    expect(
      avatar.offset.children.some((sprite: Container) => sprite.visible),
    ).toBe(true);

    await panel.run(input({ maskId: VERTICAL, switchOn: false, type: 3 }))
      ?.completion;
    expect(waveActive.visible).toBe(false);
    expect(waveStop.visible).toBe(true);
    expect(
      avatar.offset.children.some((sprite: Container) => sprite.visible),
    ).toBe(true);
    expect(state.root.visible).toBe(true);

    // The key defaults to false and is re-rendered on every update.
    await panel.run(input({ block: false, maskId: VERTICAL, switchOn: true }))
      ?.completion;
    await panel.run(input({ block: false, maskId: VERTICAL }))?.completion;
    expect(waveActive.visible).toBe(false);
    expect(waveStop.visible).toBe(true);
  });

  it("moves only the template and deco by offset, never the elements", async () => {
    const panel = createPanel(
      new Container(),
      async () => Texture.EMPTY,
      createInstantTweenRunner(),
    );

    // story_bobb_1_1 shape: the corpus bakes the offset into pfrom/pto.
    await panel.run(
      input({
        maskId: VERTICAL,
        offset: { x: -250, y: 0 },
        size: { x: 290, y: 760 },
      }),
    )?.completion;
    const state = channel(panel);
    expect(state.root.position.x).toBe(640);
    expect(state.root.position.y).toBe(360);
    expect(state.template.root.position.x).toBe(-250);
    expect(state.deco.root.position.x).toBe(-250);

    await panel.run(
      input({
        maskId: VERTICAL,
        name: "avg_npc_222",
        positionFrom: { x: -250, y: 0 },
        positionTo: { x: -250, y: 0 },
        type: 3,
      }),
    )?.completion;
    const avatar = state.avatar;
    expect(avatar.offset.position.x).toBe(-250);
    expect(state.charPoz.position.x).toBe(0);
  });

  it("shares scaled scene time across silent, speaking and recreated waves", () => {
    const panel = createPanel(
      new Container(),
      () => Texture.WHITE,
      createInstantTweenRunner(),
    );
    const show = { maskId: VERTICAL, block: false };
    panel.advanceTime(250);
    panel.run(input(show));
    const silent = channel(panel).deco.root.children[1];
    const clock = silent.shader.resources.waveUniforms;
    expect(silent.visible).toBe(false);
    expect(clock.uniforms.uTime).toBe(0.25);
    panel.advanceTime(1000);
    panel.run(input({ ...show, channel: 4, switchOn: true }));
    const speaking = channel(panel, 4).deco.root.children[1];
    expect(speaking.shader.resources.waveUniforms).toBe(clock);
    expect(clock.uniforms.uTime).toBeCloseTo(0.25 + 1 / 3, 7);
    panel.clearAll();
    for (let i = 0; i < 40; i++) panel.advanceTime(250);
    panel.advanceTime(125);
    panel.run(input({ ...show, switchOn: true }));
    const next = channel(panel).deco.root.children[1];
    expect(next.shader.resources.waveUniforms.uniforms.uTime).toBeCloseTo(
      0.375 + 1 / 3,
      7,
    );
  });

  it.each([
    { durationMs: 0, startX: -460, halfwayX: -460 },
    { durationMs: 0.01, startX: -460, halfwayX: -460 },
    { durationMs: 0.2, startX: -450, halfwayX: -458.75 },
  ])(
    "moves the avatar using SlotMoveChar with a $durationMs ms duration",
    ({ durationMs, startX, halfwayX }) => {
      const frames = new PlaybackTestFrames();
      frames.manual = true;
      const runner = frames.createTweenRunner();
      const panel = createPanel(new Container(), () => Texture.WHITE, runner);
      panel.run(input({ block: false, maskId: SQUARE }));
      const wait = panel.run(
        input({
          durationMs,
          name: "avg_1041_angel2_1#9$1",
          positionFrom: { x: -450, y: 0 },
          positionTo: { x: -460, y: 0 },
          type: 3,
        }),
      );
      const { offset: node } = channel(panel).avatar;
      expect(node.x).toBe(startX);
      expect(wait?.endReason).toBeUndefined();
      frames.step(durationMs / 2);
      expect(node.x).toBe(halfwayX);
      frames.step(durationMs / 2);
      expect(node.x).toBe(-460);
      expect(wait?.endReason).toBe("complete");
    },
  );

  it("runs OutQuad alpha, position and scale tracks with their own durations", () => {
    const frames = new PlaybackTestFrames();
    frames.manual = true;
    const runner = frames.createTweenRunner();
    const start = vi.spyOn(runner, "start");
    const panel = createPanel(new Container(), () => Texture.EMPTY, runner);

    // Channel must pre-exist: native OnCutinBegin never reaches
    // _ProcessElement, so element params ride an update command.
    panel.run(input({ block: false }));
    const animation = panel.run(
      input({
        alphaDurationMs: 300,
        durationMs: 1000,
        name: "bg_test",
        positionFrom: { x: 0, y: 0 },
        positionTo: { x: 10, y: 0 },
        scaleDurationMs: 500,
        scaleFrom: { x: 1, y: 1 },
        scaleTo: { x: 2, y: 2 },
        type: 2,
      }),
    );
    expect(start.mock.calls.map(([duration]) => duration)).toEqual([1000]);

    const { node } = channel(panel).elements.get("\u0000bg");
    frames.step(250);
    expect(node.alpha).toBeCloseTo(1 - (1 - 250 / 300) ** 2);
    expect(node.position.x).toBe(4.375);
    expect(node.scale.x).toBe(1.75);
    frames.elapse(500);
    expect(node.alpha).toBe(1);
    expect(node.position.x).toBe(9.375);
    expect(node.scale.x).toBe(2);
    expect(animation?.endReason).toBeUndefined();
    frames.step(250);
    expect(animation?.endReason).toBe("complete");
    expect(node.alpha).toBe(1);
    expect(node.position.x).toBe(10);
    expect(node.scale.x).toBe(2);
  });

  it("keeps a running fade when the next command on the same element only moves it", async () => {
    const frames = new PlaybackTestFrames();
    frames.manual = true;
    const panel = createPanel(
      new Container(),
      async () => Texture.EMPTY,
      frames.createTweenRunner(),
    );

    // level_main_13-05_beg lines 13-14: a non-blocking 2s fade-in, then a
    // position-only command on the same uichar slot. Natively the first
    // sequence keeps running (DOKill cannot reach nested tweens).
    await panel.run(input({ block: false }))?.completion;
    await panel.run(
      input({
        alphaDurationMs: 2000,
        block: false,
        name: "cutin_char_9",
        slot: "m",
        type: 1,
      }),
    )?.completion;
    await panel.run(
      input({
        block: false,
        durationMs: 40_000,
        positionFrom: { x: 20, y: 50 },
        positionTo: { x: 60, y: 50 },
        slot: "m",
        type: 1,
      }),
    )?.completion;
    const { node } = channel(panel).elements.get("m");
    expect(node.alpha).toBe(0);

    frames.elapse(2000);
    expect(node.alpha).toBe(1);
    frames.elapse(18_000);
    expect(node.position.x).toBe(50);
    frames.elapse(20_000);
    expect(node.position.x).toBe(60);
  });

  it.each([
    { type: 1, key: "m" },
    { type: 2, key: "\u0000bg" },
  ] as const)(
    "uses a white rect of the same size when a type $type image fails to load",
    ({ type, key }) => {
      const frames = new PlaybackTestFrames();
      frames.manual = true;
      const runner = frames.createTweenRunner();
      const warn = vi.fn();
      const image = new Texture({ frame: new Rectangle(0, 0, 128, 64) });
      const panel = createPanel(
        new Container(),
        ({ name }) => (name === "missing" ? null : image),
        runner,
        warn,
      );
      panel.run(input({ block: false, maskId: VERTICAL }));
      panel.run(input({ block: false, name: "old", type }));
      const { node, sprite } = channel(panel).elements.get(key);
      expect(sprite.texture).toBe(image);

      const wait = panel.run(
        input({ alphaDurationMs: 100, name: "missing", type }),
      );
      expect(sprite.texture).toBe(Texture.WHITE);
      expect([sprite.width, sprite.height]).toEqual([128, 64]);
      expect(warn).toHaveBeenCalledWith(
        "interlude element asset is missing: missing",
      );
      frames.step(25);
      expect(node.alpha).toBeCloseTo(0.4375);
      expect(wait?.endReason).toBeUndefined();
      frames.step(75);
      expect(wait?.endReason).toBe("complete");
    },
  );

  it("keeps an older element sequence writing after a shorter one completes", () => {
    const frames = new PlaybackTestFrames();
    frames.manual = true;
    const runner = frames.createTweenRunner();
    const panel = createPanel(new Container(), () => Texture.WHITE, runner);

    panel.run(input({ block: false }));
    panel.run(
      input({
        alphaDurationMs: 2000,
        alphaFrom: 0,
        alphaTo: 1,
        block: false,
        durationMs: 2000,
        name: "bg_a",
        positionFrom: { x: 0, y: 0 },
        positionTo: { x: 16, y: 0 },
        scaleDurationMs: 2000,
        scaleFrom: { x: 1, y: 1 },
        scaleTo: { x: 2, y: 2 },
        type: 2,
      }),
    );
    frames.elapse(500);
    panel.run(
      input({
        alphaDurationMs: 500,
        alphaFrom: 1,
        alphaTo: 0.5,
        block: false,
        durationMs: 500,
        name: "bg_b",
        positionFrom: { x: 10, y: 0 },
        positionTo: { x: 20, y: 0 },
        scaleDurationMs: 500,
        scaleFrom: { x: 2, y: 2 },
        scaleTo: { x: 3, y: 3 },
        type: 2,
      }),
    );
    const { node } = channel(panel).elements.get("\u0000bg");
    frames.elapse(500);
    expect(node.alpha).toBe(0.5);
    expect(node.position.x).toBe(20);
    expect(node.scale.x).toBe(3);

    frames.elapse(500);
    expect(node.alpha).toBe(0.9375);
    expect(node.position.x).toBe(15);
    expect(node.scale.x).toBe(1.9375);
  });

  it("resets the offset and fades both avatar images on a named update", () => {
    const frames = new PlaybackTestFrames();
    frames.manual = true;
    const runner = frames.createTweenRunner();
    const panel = createPanel(new Container(), () => Texture.WHITE, runner);

    panel.run(input({ block: false }));
    const name = "avg_4213_skybx_1#1$1";
    const first = panel.run(input({ name, type: 3 }));
    const { offset: node } = channel(panel).avatar;
    const visibleAlphas = () =>
      node.children
        .filter((image: Container) => image.visible)
        .map((image: Container) => image.alpha);
    expect(visibleAlphas()).toEqual([0]);
    frames.step(16);
    expect(first?.endReason).toBe("complete");
    expect(visibleAlphas()).toEqual([1]);

    // level_act47side_07_beg lines 282–285 move the avatar, then fade it
    // with the same name while SlotMoveChar is still running.
    panel.run(
      input({
        block: false,
        durationMs: 5000,
        positionFrom: { x: -15, y: 0 },
        positionTo: { x: 15, y: 0 },
        type: 3,
      }),
    );
    frames.elapse(1500);
    expect(node.x).toBeCloseTo(4.71);
    const wait = panel.run(
      input({ alphaDurationMs: 1000, alphaFrom: 1, alphaTo: 0, name, type: 3 }),
    );
    expect(node.x).toBe(0);
    expect(visibleAlphas()).toEqual([1, 1]);
    frames.elapse(500);
    expect(node.x).toBeCloseTo(8.52);
    expect(visibleAlphas()).toEqual([0.5, 0.5]);
    expect(wait?.endReason).toBeUndefined();
    frames.elapse(500);
    expect(visibleAlphas()).toEqual([0]);
    expect(wait?.endReason).toBe("complete");
  });

  it("preserves the avatar's offset when replacing char_empty", async () => {
    const panel = createPanel(
      new Container(),
      () => Texture.WHITE,
      createInstantTweenRunner(),
    );
    panel.run(input({ block: false }));
    await panel.run(
      input({
        name: "CHAR_EMPTY",
        positionFrom: { x: 0, y: 0 },
        positionTo: { x: 15, y: 10 },
        type: 3,
      }),
    )?.completion;
    await panel.run(input({ name: "avg_npc_1", type: 3 }))?.completion;
    expect(channel(panel).avatar.offset.position).toMatchObject({
      x: 15,
      y: -10,
    });
  });

  it("keeps the reused front avatar visible after an interrupted back fade", () => {
    const frames = new PlaybackTestFrames();
    frames.manual = true;
    const runner = frames.createTweenRunner();
    const panel = createPanel(new Container(), () => Texture.WHITE, runner);

    panel.run(input({ block: false }));
    panel.run(input({ block: false, name: "first", type: 3 }));
    const { offset: node } = channel(panel).avatar;
    const firstFront = node.children[1];
    frames.step(16);
    panel.run(
      input({ alphaDurationMs: 1000, block: false, name: "second", type: 3 }),
    );
    frames.elapse(500);
    panel.run(input({ block: false, name: "third", type: 3 }));
    frames.elapse(500);

    expect(node.children[1]).toBe(firstFront);
    expect(firstFront.visible).toBe(true);
    expect(firstFront.alpha).toBe(1);
    expect(node.children[0].visible).toBe(false);
  });

  it("keeps a background tween running across a char command on the same channel", async () => {
    const frames = new PlaybackTestFrames();
    frames.manual = true;
    const panel = createPanel(
      new Container(),
      async () => Texture.EMPTY,
      frames.createTweenRunner(),
    );

    await panel.run(input({ block: false }))?.completion;
    await panel.run(
      input({
        alphaDurationMs: 2000,
        alphaFrom: 0,
        alphaTo: 1,
        block: false,
        name: "bg_light",
        type: 2,
      }),
    )?.completion;
    const state = channel(panel);
    const bg = state.elements.get("\u0000bg");
    expect(bg.node.alpha).toBe(0);

    await panel.run(
      input({ block: false, name: "cutin_char_4", slot: "m", type: 1 }),
    )?.completion;
    frames.elapse(2000);
    expect(bg.node.alpha).toBe(1);
    expect(state.elements.get("m")).not.toBe(bg);
  });

  it("gates the blocking show on the native floors per template", async () => {
    const cases: Array<[string, number, number[]]> = [
      [VERTICAL, 0, [1000]],
      [VERTICAL, 1, [3000]],
      [VERTICAL, 2, [3000]],
      // No _animWrapper on the vertical template: ANIMATOR keeps the 1s floor.
      [VERTICAL, 3, [1000]],
      ["ui_cutin_mask_angle", 0, [1000]],
      // Horizon has an animWrapper: the clip plays, completion is immediate.
      ["ui_cutin_mask_horizon", 3, [CLIP_SECONDS.horiMaskOpen * 1000]],
      // Unknown maskid: the native template load fails and completes at once.
      ["square", 0, []],
    ];
    for (const [maskId, style, expected] of cases) {
      const durations: number[] = [];
      const panel = createPanel(
        new Container(),
        async () => Texture.EMPTY,
        recordingTweens(durations),
      );
      await panel.run(input({ maskId, style }))?.completion;
      expect(durations).toEqual(expected);
    }
  });

  it.each([
    "group_interclude_vertical_common",
    "group_interclude_square_common",
    "ui_cutin_mask_vertical",
    "ui_cutin_mask_horizon",
    "ui_cutin_mask_angle",
    "interlude_dialog_left",
    "interlude_dialog_right",
  ])("keeps the shared %s mask unbatched across its readers", (maskId) => {
    const panel = createPanel(
      new Container(),
      () => Texture.WHITE,
      createInstantTweenRunner(),
    );
    panel.run(input({ block: false, maskId, style: 3 }));
    panel.run(input({ block: false, name: "cutin_char_21", type: 1 }));
    panel.run(input({ block: false, name: "64_g16_jindadike_l", type: 2 }));

    const { elements, template } = channel(panel);
    const primaryReader = template.dialog
      ? template.dialog.bgImage.parent
      : elements.get("\u0000bg").node;
    expect(primaryReader.mask).toBe(template.maskGraphics);
    expect(elements.get("m").node.mask).toBe(template.maskGraphics);
    expect(template.maskGraphics.context.batchMode).toBe("no-batch");
  });

  it.each([1, 2])(
    "starts the nonblocking style %i mask fade before rendering its readers",
    (style) => {
      const frames = new PlaybackTestFrames();
      frames.manual = true;
      const panel = createPanel(
        new Container(),
        () => Texture.WHITE,
        frames.createTweenRunner(),
      );

      // act16mini_st02:679–680 assigns an opaque background on the same frame.
      expect(
        panel.run(
          input({ block: false, maskId: "ui_cutin_mask_horizon", style }),
        ),
      ).toBeUndefined();
      panel.run(input({ block: false, name: "bg_black", type: 2 }));
      const state = channel(panel);
      const { node } = state.elements.get("\u0000bg");
      expect(node.alpha).toBe(1);
      expect(state.content.visible).toBe(false);
      frames.step(1);
      expect(state.content.visible).toBe(false);
      frames.step(15);
      expect(state.content.visible).toBe(true);
      expect(node.alpha).toBe(1);
    },
  );

  it("culls the stencil reader before the fade-out callback releases the channel", () => {
    const frames = new PlaybackTestFrames();
    frames.manual = true;
    const panel = createPanel(
      new Container(),
      () => Texture.WHITE,
      frames.createTweenRunner(),
    );
    panel.run(input({ block: false, maskId: VERTICAL }));
    const state = channel(panel);
    const fade = panel.run(
      input({ alphaDurationMs: 1000, clear: true, style: 1 }),
    );
    frames.elapse(950);
    expect(state.content.visible).toBe(true);
    expect(state.template.emptyImage.renderable).toBe(true);
    frames.step(10);
    expect(state.content.visible).toBe(false);
    expect(state.template.emptyImage.renderable).toBe(false);
    expect(fade?.endReason).toBeUndefined();
    frames.step(40);
    expect(fade?.endReason).toBe("complete");
    expect(channel(panel)).toBeUndefined();
  });

  it("applies size/offset only when the channel is created, not on updates", async () => {
    const panel = createPanel(
      new Container(),
      async () => Texture.EMPTY,
      createInstantTweenRunner(),
    );

    await panel.run(
      input({
        maskId: "ui_cutin_mask_horizon",
        offset: { x: 10, y: 20 },
        size: { x: 1280, y: 100 },
      }),
    )?.completion;
    const state = channel(panel);
    expect(state.template.root.position.x).toBe(10);
    expect(state.template.root.position.y).toBe(-20);
    expect(state.template.maskGraphics.width).toBeCloseTo(1280, 0);

    await panel.run(
      input({
        maskId: "ui_cutin_mask_horizon",
        name: "bg_test",
        offset: { x: 999, y: 999 },
        size: { x: 5, y: 5 },
        type: 2,
      }),
    )?.completion;
    expect(state.template.root.position.x).toBe(10);
    expect(state.template.root.position.y).toBe(-20);
    expect(state.template.maskGraphics.width).toBeCloseTo(1280, 0);
  });

  it("starts the ts scale entry on _scaleTrans once at creation, never on updates", async () => {
    const durations: number[] = [];
    const panel = createPanel(
      new Container(),
      async () => Texture.EMPTY,
      recordingTweens(durations),
    );

    await panel.run(
      input({
        maskId: VERTICAL,
        size: { x: 290, y: 760 },
        templateSizeDurationMs: 500,
        templateSizeFrom: { x: 0, y: 1 },
        templateSizeTo: { x: 1, y: 1 },
      }),
    )?.completion;
    // ts entry (500) + show floor (1000).
    expect(durations).toEqual([500, 1000]);
    const state = channel(panel);
    // vertical `_scaleTrans` is back_shadow; img_unknown is not scaled.
    expect(state.template.scaleNode).not.toBe(state.template.root);
    expect(state.template.scaleNode.scale.x).toBe(1);

    await panel.run(
      input({
        maskId: VERTICAL,
        name: "bg_test",
        templateSizeDurationMs: 500,
        templateSizeFrom: { x: 0, y: 1 },
        templateSizeTo: { x: 1, y: 1 },
        type: 2,
      }),
    )?.completion;
    expect(durations).toEqual([500, 1000, 0]);
  });

  it.each([0, 2])("reads live scale on style %i clear", (style) => {
    const frames = new PlaybackTestFrames();
    frames.manual = true;
    const runner = frames.createTweenRunner();
    const panel = createPanel(new Container(), () => Texture.EMPTY, runner);

    panel.run(
      input({
        block: false,
        maskId: VERTICAL,
        templateSizeDurationMs: 500,
        templateSizeFrom: { x: 0.2, y: 1 },
        templateSizeTo: { x: 1, y: 1 },
      }),
    );
    frames.step(250);
    const state = channel(panel);
    const scale = state.template.scaleNode.scale;
    expect(scale.x).toBeCloseTo(0.8);
    expect(scale.y).toBe(1);

    panel.run(
      input({
        alphaDurationMs: 400,
        block: false,
        clear: true,
        style,
        templateSizeDurationMs: 400,
        templateSizeFrom: { x: 9, y: 9 },
        templateSizeTo: { x: 0, y: 1 },
      }),
    );
    frames.step(200);
    // Entry reaches 0.992 on this update. Hide first reads that scale and
    // then applies its own halfway OutQuad (0.75) toward 0.
    expect(scale.x).toBeCloseTo(0.248);
    // deco.Hide fades the deco out over 0.5s.
    expect(state.deco.root.alpha).toBeCloseTo(0.36);
  });

  it("maps uichar slots like _GetImgElementByParam without warnings", async () => {
    const warnings: string[] = [];
    const panel = createPanel(
      new Container(),
      async () => Texture.EMPTY,
      createInstantTweenRunner(),
      (detail) => warnings.push(detail),
    );

    await panel.run(input({ maskId: "ui_cutin_mask_horizon" }))?.completion;
    await panel.run(input({ name: "cutin_char_1", slot: "right", type: 1 }))
      ?.completion;
    await panel.run(input({ name: "cutin_char_2", slot: "r", type: 1 }))
      ?.completion;
    await panel.run(input({ name: "cutin_char_3", slot: "", type: 1 }))
      ?.completion;
    await panel.run(input({ name: "cutin_char_4", slot: "middle", type: 1 }))
      ?.completion;
    await panel.run(input({ name: "cutin_char_5", slot: "x", type: 1 }))
      ?.completion;
    const state = channel(panel);
    expect(activeImageSlots(state)).toEqual(["m", "r"]);
    expect(warnings).toEqual([]);
  });

  it("keeps the prefab's avatar, middle, right and left order regardless of activation", () => {
    const panel = createPanel(
      new Container(),
      () => Texture.WHITE,
      createInstantTweenRunner(),
    );
    panel.run(input({ block: false, maskId: "ui_cutin_mask_horizon" }));
    for (const slot of ["l", "r", "m"])
      panel.run(input({ block: false, name: "cutin", slot, type: 1 }));
    panel.run(input({ block: false, name: "avg_npc_1", type: 3 }));

    const state = channel(panel);
    expect(state.charPoz.children).toEqual([
      state.avatar.root.parent,
      state.elements.get("m").node,
      state.elements.get("r").node,
      state.elements.get("l").node,
    ]);
    expect(activeImageSlots(state)).toEqual(["m", "r", "l"]);
  });

  it.each([true, false])(
    "hides without recycling on clear-all with block=%s",
    (block) => {
      const layer = new Container();
      const frames = new PlaybackTestFrames();
      frames.manual = true;
      const warn = vi.fn();
      const panel = createPanel(
        layer,
        () => Texture.EMPTY,
        frames.createTweenRunner(),
        warn,
      );
      panel.run(input({ block: false, channel: 3, maskId: SQUARE }));
      panel.run(input({ block: false, channel: 4, maskId: DIALOG }));
      const square = channel(panel, 3);
      const dialog = channel(panel, 4);
      const deco = square.deco.root;
      const finish = vi.fn();
      const clear = panel.run(
        input({
          block,
          channel: -1,
          clear: true,
          templateSizeDurationMs: 250,
          templateSizeTo: { x: 0, y: 1 },
        }),
        block ? finish : undefined,
      );

      expect(Boolean(clear)).toBe(block);
      expect(clear?.endReason).toBeUndefined();
      frames.step(250);
      expect(square.template.scaleNode.scale).toMatchObject({ x: 0, y: 1 });
      expect(deco.destroyed).toBe(true);
      expect(warn).toHaveBeenCalledTimes(1);
      frames.step(250);
      expect(dialog.template.dialog.group.alpha).toBe(0);
      expect(warn).toHaveBeenCalledTimes(2);
      expect(channel(panel, 3)).toBe(square);
      expect(channel(panel, 4)).toBe(dialog);
      expect(layer.children).toEqual([square.root, dialog.root]);
      expect(clear?.endReason).toBeUndefined();
      expect(finish).not.toHaveBeenCalled();

      panel.clearAll();
      expect(clear?.endReason).toBe(block ? "reset" : undefined);
      expect(layer.children).toHaveLength(0);
    },
  );

  it("keeps an empty blocking clear-all pending until reset", () => {
    const panel = createPanel(
      new Container(),
      () => Texture.EMPTY,
      createInstantTweenRunner(),
    );
    const finish = vi.fn();

    const emptyClear = panel.run(input({ channel: -1, clear: true }), finish);
    expect(emptyClear).toMatchObject({ blocking: true, endReason: undefined });
    panel.clearAll();
    expect(emptyClear?.endReason).toBe("reset");
    expect(finish).not.toHaveBeenCalled();
  });

  it.each([
    { maskId: VERTICAL, recycleAtMs: 100 },
    { maskId: DIALOG, recycleAtMs: 1000 },
  ])(
    "recycles $maskId at $recycleAtMs ms when two clears overlap",
    ({ maskId, recycleAtMs }) => {
      const frames = new PlaybackTestFrames();
      frames.manual = true;
      const layer = new Container();
      const panel = createPanel(
        layer,
        () => Texture.WHITE,
        frames.createTweenRunner(),
      );
      const show = input({ block: false, maskId });
      panel.run(show);
      const [original] = layer.children;

      for (const duration of [100, 1000]) {
        panel.run(
          input({
            alphaDurationMs: duration,
            block: false,
            clear: true,
            templateSizeDurationMs: duration,
          }),
        );
      }

      frames.elapse(recycleAtMs - 1);
      expect(original.visible).toBe(true);
      frames.step(1);
      expect(original.visible).toBe(false);

      panel.run(show);
      expect(layer.children).toHaveLength(1);
      const [replacement] = layer.children;
      frames.elapse(1000);
      expect(layer.children).toEqual([replacement]);
    },
  );

  it("recycles a maskless channel before releasing a blocking clear", () => {
    const frames = new PlaybackTestFrames();
    frames.manual = true;
    const layer = new Container();
    const panel = createPanel(
      layer,
      () => Texture.WHITE,
      frames.createTweenRunner(),
    );
    panel.run(input({ block: false, maskId: "" }));
    const finish = vi.fn(() =>
      expect(layer.children).toMatchObject([{ visible: false }]),
    );
    const result = panel.run(
      input({ clear: true, templateSizeDurationMs: 1000 }),
      finish,
    );
    expect(result).toBeUndefined();
    expect(finish).toHaveBeenCalledExactlyOnceWith();

    panel.run(input({ block: false, maskId: VERTICAL }));
    const replacement = channel(panel);
    expect(replacement.template).not.toBeNull();
    frames.elapse(1000);
    expect(layer.children).toEqual([replacement.root]);
  });

  it.each([
    { style: 0, tween: "scale" },
    { style: 1, tween: "mask fade" },
  ])(
    "cancels a longer $tween clear after the first update destroys the template",
    ({ style }) => {
      const frames = new PlaybackTestFrames();
      frames.manual = true;
      const layer = new Container();
      const panel = createPanel(
        layer,
        () => Texture.WHITE,
        frames.createTweenRunner(),
      );
      panel.run(input({ block: false, maskId: VERTICAL }));
      const [root] = layer.children;
      const [template] = root.children[0].children;
      const clear = { clear: true, style };
      panel.run(
        input({
          ...clear,
          alphaDurationMs: 100,
          block: false,
          templateSizeDurationMs: 100,
        }),
      );
      const finish = vi.fn();
      const wait = panel.run(
        input({
          ...clear,
          alphaDurationMs: 1000,
          templateSizeDurationMs: 1000,
        }),
        finish,
      );

      frames.step(100);
      expect(root.visible).toBe(false);
      expect(template.destroyed).toBe(true);
      expect(root.destroyed).toBe(false);
      frames.elapse(900);
      expect(finish).not.toHaveBeenCalled();
      // The cancelled tween supplies no command completion. A reset settles
      // the remaining wait.
      expect(wait?.endReason).toBeUndefined();
      panel.clearAll();
      expect(wait?.endReason).toBe("reset");
      expect(root.destroyed).toBe(true);
    },
  );

  it.each([0, 1])(
    "recycles the reopened physical channel on the second same-frame style %i clear",
    (style) => {
      const frames = new PlaybackTestFrames();
      frames.manual = true;
      const layer = new Container();
      const panel = createPanel(
        layer,
        () => Texture.WHITE,
        frames.createTweenRunner(),
      );
      const show = { block: false, maskId: VERTICAL, style: 1 };
      panel.run(input(show));
      const [root] = layer.children;
      const [maskContainer] = root.children;
      const [oldTemplate] = maskContainer.children;
      const reopen = vi.fn(() => panel.run(input({ ...show, style: 0 })));
      const first = panel.run(
        input({
          alphaDurationMs: 100,
          clear: true,
          style,
          templateSizeDurationMs: 100,
        }),
        reopen,
      );
      const finish = vi.fn();
      const wait = panel.run(
        input({
          alphaDurationMs: 120,
          clear: true,
          style,
          templateSizeDurationMs: 120,
        }),
        finish,
      );

      frames.step(120);
      expect(first?.endReason).toBe("complete");
      expect(wait?.endReason).toBe("complete");
      expect(reopen).toHaveBeenCalledExactlyOnceWith();
      expect(finish).toHaveBeenCalledExactlyOnceWith();
      expect(oldTemplate.destroyed).toBe(true);
      expect(layer.children).toEqual([root]);
      expect(root.children[0]).toBe(maskContainer);
      expect(maskContainer.children).toHaveLength(0);
      expect(root.visible).toBe(false);
      expect(channel(panel)).toBeUndefined();

      panel.run(input({ ...show, channel: 4 }));
      expect(layer.children).toHaveLength(1);
      expect(layer.children[0]).toBe(root);
    },
  );

  it("replaces the previous dialog hide", () => {
    const frames = new PlaybackTestFrames();
    frames.manual = true;
    const layer = new Container();
    const panel = createPanel(
      layer,
      () => Texture.WHITE,
      frames.createTweenRunner(),
    );
    panel.run(input({ block: false, maskId: DIALOG }));
    panel.run(input({ alphaDurationMs: 100, block: false, clear: true }));
    const wait = panel.run(input({ alphaDurationMs: 1000, clear: true }));

    frames.step(100);
    expect(layer.children).toHaveLength(1);
    expect(wait?.endReason).toBeUndefined();
    frames.elapse(900);
    expect(layer.children).toMatchObject([{ visible: false }]);
    expect(wait?.endReason).toBe("complete");
  });

  it("fits the name plate to the text with the prefab's minimum width and padding", async () => {
    const panel = createPanel(
      new Container(),
      async () => Texture.EMPTY,
      createInstantTweenRunner(),
    );

    // sandbox_2_ending_2 shape: char only on the creating command.
    await panel.run(input({ charName: "九", maskId: SQUARE, style: 1 }))
      ?.completion;
    const state = channel(panel);
    const [back, brick, label] = state.deco.nameGroup.children;
    expect(back).toBeInstanceOf(NineSliceSprite);
    expect([back.x, back.width, back.height, back.leftWidth]).toEqual([
      -20, 160, 63, 20,
    ]);
    expect([brick.width, brick.height]).toEqual([14, 14]);
    expect(label).toBeInstanceOf(Text);
    expect([label.text, label.x, label.style.fontWeight]).toEqual([
      "九",
      24,
      "900",
    ]);

    await panel.run(input({ block: false, maskId: SQUARE, switchOn: true }))
      ?.completion;
    expect(label.text).toBe("九");
    expect(back.width).toBe(160);

    const longName = "罗德岛通讯记录";
    await panel.run(input({ block: false, charName: longName, maskId: SQUARE }))
      ?.completion;
    expect(label.text).toBe(longName);
    expect(back.width).toBe(longName.length * 18 + 29 + 40);
  });

  it("re-checks _emptyImg only when a non-empty name changes", async () => {
    const panel = createPanel(
      new Container(),
      async () => Texture.EMPTY,
      createInstantTweenRunner(),
    );

    await panel.run(input({ maskId: SQUARE, style: 1 }))?.completion;
    const unknown = channel(panel).template.emptyImage;
    expect(unknown.visible).toBe(true);

    await panel.run(
      input({ maskId: SQUARE, name: "avg_npc_990_1#10$1", type: 3 }),
    )?.completion;
    expect(unknown.visible).toBe(false);

    // Name-less updates (switch flips, moves) keep the placeholder hidden.
    await panel.run(input({ block: false, maskId: SQUARE, switchOn: true }))
      ?.completion;
    expect(unknown.visible).toBe(false);

    await panel.run(input({ maskId: SQUARE, name: "CHAR_EMPTY", type: 3 }))
      ?.completion;
    expect(unknown.visible).toBe(true);
  });

  it.each([true, false])(
    "fails inline on clear-all without a template with block=%s",
    (block) => {
      const layer = new Container();
      const frames = new PlaybackTestFrames();
      frames.manual = true;
      const panel = createPanel(
        layer,
        () => Texture.EMPTY,
        frames.createTweenRunner(),
      );
      panel.run(input({ block: false, channel: 3 }));
      panel.run(input({ block: false, channel: 4, maskId: DIALOG }));
      const group = channel(panel, 4).template.dialog.group;

      const clear = panel.run(input({ block, channel: -1, clear: true }));
      expect(clear?.endReason).toBe("error");
      expect(clear?.failure?.error).toBeInstanceOf(Error);
      frames.elapse(500);
      expect(group.alpha).toBe(1);
      expect(layer.children).toHaveLength(2);
    },
  );

  it("drops element params on a create command (native begin never reaches _ProcessElement)", async () => {
    const loadTexture = vi.fn().mockResolvedValue(Texture.EMPTY);
    const durations: number[] = [];
    const panel = createPanel(
      new Container(),
      loadTexture,
      recordingTweens(durations),
    );

    await panel.run(
      input({ maskId: VERTICAL, name: "cutin_char_3", slot: "m", type: 1 }),
    )?.completion;
    expect(activeImageSlots(channel(panel))).toEqual([]);
    expect(loadTexture).not.toHaveBeenCalled();
    expect(durations).toEqual([1000]);
  });

  it("lets the latest element tween run through the hide and kills it on recycle", async () => {
    const layer = new Container();
    const frames = new PlaybackTestFrames();
    frames.manual = true;
    const panel = createPanel(
      layer,
      async () => Texture.EMPTY,
      frames.createTweenRunner(),
    );

    await panel.run(input({ block: false, maskId: VERTICAL }))?.completion;
    await panel.run(
      input({
        alphaDurationMs: 2000,
        alphaFrom: 0,
        alphaTo: 1,
        block: false,
        name: "bg_light",
        type: 2,
      }),
    )?.completion;
    const state = channel(panel);
    const { node } = state.elements.get("\u0000bg");

    await panel.run(
      input({ block: false, clear: true, templateSizeDurationMs: 1500 }),
    )?.completion;
    // OnCutinEnd's DOKill cannot reach the nested fade: it keeps running.
    frames.elapse(1000);
    expect(node.alpha).toBe(0.75);

    frames.elapse(500);
    expect(state.root.visible).toBe(false);
    expect(state.bkgScale.parent).toBe(state.content);
    expect(node.parent).toBe(state.bkgPoz);
    const alphaAtRecycle = node.alpha;
    frames.elapse(500);
    expect(node.alpha).toBe(alphaAtRecycle);
    panel.clearAll();
    expect(node.destroyed).toBe(true);
  });
});

describe("InterludePanel mask templates", () => {
  it.each([
    {
      maskId: VERTICAL,
      colors: [174, 173, 173, 255, 88, 88, 88, 255, 180, 180, 180, 255],
    },
    {
      maskId: SQUARE,
      colors: [77, 77, 77, 255, 103, 103, 103, 255, 158, 158, 158, 255],
    },
  ])(
    "draws the three opaque 2791 $maskId color stops from top to bottom",
    async ({ maskId, colors }) => {
      const template = buildTemplate(maskId, await loadInterludeTextures())!;
      const gradient = template.root.children[0]!.children[1] as Sprite;
      expect(
        Array.from(gradient.texture.source.resource as Uint8Array),
      ).toEqual(colors);
      expect(gradient.texture.uvs.y0).toBeCloseTo(1 / 6);
      expect(gradient.texture.uvs.y2).toBeCloseTo(5 / 6);
      template.root.destroy({ children: true });
    },
  );

  it.each([
    { maskId: DIALOG, inside: { x: -250, y: 0 }, outside: { x: 205, y: -166 } },
    {
      maskId: "interlude_dialog_right",
      inside: { x: 295, y: 0 },
      outside: { x: -150, y: -165 },
    },
  ])(
    "clips the portrait and background to the 2791 mesh for $maskId",
    async ({ maskId, inside, outside }) => {
      const template = buildTemplate(maskId, await loadInterludeTextures())!;
      const { maskGraphics, dialog } = template;
      expect(dialog!.bgImage.parent).toBe(dialog!.charImage.parent);
      expect(dialog!.charImage.parent!.mask).toBe(maskGraphics);
      expect(maskGraphics.containsPoint(inside)).toBe(true);
      expect(maskGraphics.containsPoint(outside)).toBe(false);
      template.root.destroy({ children: true });
    },
  );

  it("samples the square frame width from its authored tangents at 125 ms", () => {
    const frames = new PlaybackTestFrames();
    frames.manual = true;
    const panel = createPanel(
      new Container(),
      () => Texture.WHITE,
      frames.createTweenRunner(),
    );
    panel.run(
      input({ maskId: SQUARE, charName: "真理", style: 1, block: false }),
    );
    frames.step(125);
    expect(channel(panel).deco.frameGroup.width).toBeCloseTo(168.32872, 3);
  });

  it.each([
    {
      maskId: DIALOG,
      seconds: CLIP_SECONDS.dialogIntroLeft,
      angle: 0.02565243,
    },
    {
      maskId: "interlude_dialog_right",
      seconds: CLIP_SECONDS.dialogIntroRight,
      angle: -0.02564703,
    },
  ])(
    "samples the scale and rotation of $maskId at 125 ms",
    ({ maskId, seconds, angle }) => {
      const frames = new PlaybackTestFrames();
      frames.manual = true;
      const panel = createPanel(
        new Container(),
        () => Texture.WHITE,
        frames.createTweenRunner(),
      );
      panel.run(
        input({ maskId, style: 3, durationMs: seconds * 1000, block: false }),
      );
      frames.step(125);
      const { group } = channel(panel).template.dialog;
      expect(group.rotation).toBeCloseTo(angle, 7);
      expect(group.scale.x).toBeCloseTo(0.90045254, 7);
      expect(group.scale.y).toBeCloseTo(0.90045254, 7);
    },
  );

  it("releases the blocking dialog callback while its scaled intro is still playing", () => {
    const frames = new PlaybackTestFrames();
    frames.manual = true;
    const panel = createPanel(
      new Container(),
      () => Texture.WHITE,
      frames.createTweenRunner(),
    );
    const intro = panel.run(
      input({ maskId: DIALOG, style: 3, durationMs: 1000 }),
    );
    const { group, restX } = channel(panel).template.dialog;
    const initialX = group.x;
    frames.step(4000);
    expect(intro?.endReason).toBe("complete");
    expect(group.x).toBeGreaterThan(initialX);
    expect(group.x).toBeLessThan(restX);
    frames.elapse(667);
    expect(group.x).toBe(restX);
  });

  it("builds the square template and plays its show clip for every style", async () => {
    const durations: number[] = [];
    const panel = createPanel(
      new Container(),
      async () => Texture.EMPTY,
      recordingTweens(durations),
    );

    // Corpus square channels are all style 1 with an offset.
    await panel.run(
      input({
        charName: "Amiya",
        maskId: SQUARE,
        offset: { x: -450, y: 125 },
        style: 1,
      }),
    )?.completion;
    const state = channel(panel);
    expect(durations).toEqual([SQUARE_SHOW_MS, 3000]);
    // back_shadow ends at 250; content_mask insets 36 → 214.
    expect(state.template.maskGraphics.width).toBeCloseTo(214, 0);
    expect(state.template.backShadowGroup.alpha).toBe(1);
    // Template and deco share the offset (deco prefab position is overridden).
    expect(state.template.root.position.x).toBe(-450);
    expect(state.template.root.position.y).toBe(-125);
    expect(state.deco.root.position.x).toBe(-450);
    expect(state.deco.root.position.y).toBe(-125);
    const frame = state.deco.frameGroup;
    expect(frame).toBeInstanceOf(NineSliceSprite);
    expect(frame.width).toBeCloseTo(236, 0);
    expect([
      frame.leftWidth,
      frame.rightWidth,
      frame.topHeight,
      frame.bottomHeight,
    ]).toEqual([16, 16, 16, 16]);
    expect([frame.scale.x, frame.scale.y]).toEqual([1, 1]);
  });

  it("resizes the template from the command size (native: sizeDelta written only when |size|² > ε)", async () => {
    const panel = createPanel(
      new Container(),
      async () => Texture.EMPTY,
      createInstantTweenRunner(),
    );
    await panel.run(input({ maskId: VERTICAL, size: { x: 290, y: 760 } }))
      ?.completion;
    expect(channel(panel).template.maskGraphics.width).toBeCloseTo(290 - 36, 0);

    await panel.run(
      input({ channel: 4, maskId: VERTICAL, size: { x: 0, y: 0 } }),
    )?.completion;
    expect(channel(panel, 4).template.maskGraphics.width).toBeCloseTo(
      320 - 36,
      0,
    );
  });

  it("keeps ui_cutin_mask_vertical collapsed until style 1 resets its scale", async () => {
    const panel = createPanel(
      new Container(),
      async () => Texture.EMPTY,
      createInstantTweenRunner(),
    );
    await panel.run(input({ maskId: "ui_cutin_mask_vertical", style: 0 }))
      ?.completion;
    expect(channel(panel).template.scaleNode.scale.x).toBe(0);

    await panel.run(
      input({ channel: 4, maskId: "ui_cutin_mask_vertical", style: 1 }),
    )?.completion;
    expect(channel(panel, 4).template.scaleNode.scale.x).toBe(1);
  });

  it("builds the 2791 angled mask with its collapsed pose and stretched edges", async () => {
    const panel = createPanel(
      new Container(),
      () => Texture.WHITE,
      createInstantTweenRunner(),
    );
    const show = { maskId: "ui_cutin_mask_angle", size: { x: 0, y: 0 } };
    await panel.run(input(show))?.completion;
    const collapsed = channel(panel).template;
    expect(collapsed.root.rotation).toBeCloseTo(-Math.PI / 9);
    expect(collapsed.root.scale).toMatchObject({ x: 1, y: 0 });
    expect(collapsed.maskGraphics.width).toBeCloseTo(1689.2, 2);
    expect(collapsed.maskGraphics.height).toBeCloseTo(335.27, 2);

    await panel.run(
      input({ ...show, channel: 4, size: { x: 900, y: 300 }, style: 1 }),
    )?.completion;
    const expanded = channel(panel, 4).template;
    const [, bottom, top] = expanded.root.children;
    expect(expanded.root.scale).toMatchObject({ x: 1, y: 1 });
    expect(expanded.maskGraphics.width).toBeCloseTo(900);
    expect(expanded.maskGraphics.height).toBeCloseTo(300);
    expect(bottom).toMatchObject({ y: 150, rotation: Math.PI });
    expect(bottom.width).toBeCloseTo(900);
    expect(bottom.height).toBeCloseTo(19.47);
    expect(top).toMatchObject({ y: -150, rotation: 0 });
    expect(top.width).toBeCloseTo(900);
    expect(top.height).toBeCloseTo(5);
  });

  it("dialog template consumes avatar/background updates instead of mounting elements", async () => {
    const loadTexture = vi.fn().mockResolvedValue(Texture.WHITE);
    const panel = createPanel(
      new Container(),
      loadTexture,
      createInstantTweenRunner(),
    );

    await panel.run(input({ maskId: DIALOG, offset: { x: 0, y: 150 } }))
      ?.completion;
    const state = channel(panel);
    const dialog = state.template.dialog;
    // anchoredPosition = offset with anchor/pivot at the left middle.
    expect(state.template.root.position.x).toBe(-640);
    expect(state.template.root.position.y).toBe(-150);

    await panel.run(input({ maskId: DIALOG, name: "avg_npc_999_1", type: 3 }))
      ?.completion;
    expect(activeImageSlots(state)).toEqual([]);
    expect(dialog.charImage.texture).toBe(Texture.WHITE);
    expect(dialog.charImage.visible).toBe(true);
    // img_char keeps its 1380 rect.
    expect(dialog.charImage.width).toBeCloseTo(1380, 0);

    await panel.run(input({ maskId: DIALOG, name: "77_g4_classroom", type: 2 }))
      ?.completion;
    expect(dialog.bgImage.texture).toBe(Texture.WHITE);
    expect(dialog.bgImage.width).toBeCloseTo(550, 0);
    expect(activeImageSlots(state)).toEqual([]);
  });

  it.each([0, 0.005, 0.01])(
    "dialog create consumes the avatar and samples the end pose at %s ms",
    async (durationMs) => {
      const loadTexture = vi.fn().mockResolvedValue(Texture.EMPTY);
      const durations: number[] = [];
      const panel = createPanel(
        new Container(),
        loadTexture,
        recordingTweens(durations),
      );

      const command = input({
        dialogCharPos: { x: 0, y: 0 },
        durationMs,
        maskId: DIALOG,
        name: "avg_npc_2380_1#1$1",
        offset: { x: 0, y: 150 },
        style: 3,
        type: 3,
      });
      await panel.run(command)?.completion;
      const state = channel(panel);
      expect(loadTexture).toHaveBeenCalledExactlyOnceWith(command);
      expect(activeImageSlots(state)).toEqual([]);
      expect(state.template.dialog.charImage.position.y).toBe(520);
      // End pose sampled, no intro tween and no 1s/3s floor on the dialog path.
      expect(state.template.dialog.group.position.x).toBe(10);
      expect(durations).toEqual([]);
    },
  );

  it("applies icharpos/icharscale on top of the prefab layout and reloads only on name change", async () => {
    const loadTexture = vi.fn().mockResolvedValue(Texture.WHITE);
    const panel = createPanel(
      new Container(),
      loadTexture,
      createInstantTweenRunner(),
    );

    await panel.run(input({ maskId: DIALOG, name: "avg_npc_1#1", type: 3 }))
      ?.completion;
    const dialog = channel(panel).template.dialog;
    expect(loadTexture).toHaveBeenCalledTimes(1);

    await panel.run(
      input({
        dialogCharPos: { x: 30, y: 40 },
        dialogCharScale: { x: 1.5, y: 2 },
        maskId: DIALOG,
        name: "AVG_NPC_1#1",
        type: 3,
      }),
    )?.completion;
    expect(loadTexture).toHaveBeenCalledTimes(1);
    expect(dialog.charImage.position.x).toBe(30);
    expect(dialog.charImage.position.y).toBe(520 - 40);
    expect(dialog.charImage.width).toBeCloseTo(1380 * 1.5, 0);
    expect(dialog.charImage.height).toBeCloseTo(1380 * 2, 0);
  });

  it("holds the dialog at its first pose until the portrait loads, then plays the requested duration", async () => {
    const durations: number[] = [];
    const portrait = Promise.withResolvers<Texture>();
    const panel = createPanel(
      new Container(),
      () => portrait.promise,
      recordingTweens(durations),
    );

    const intro = panel.run(
      input({
        durationMs: 700,
        maskId: DIALOG,
        name: "avg_npc_1#1",
        style: 3,
        type: 3,
      }),
    );
    const state = channel(panel);
    const { charImage, group } = state.template.dialog;
    expect(group.alpha).toBe(0);
    expect(state.content.visible).toBe(false);
    expect(durations).toEqual([]);

    portrait.resolve(Texture.WHITE);
    await intro?.completion;
    expect(charImage.texture).toBe(Texture.WHITE);
    expect(group.alpha).toBe(1);
    expect(state.content.visible).toBe(true);
    expect(durations).toEqual([700, 700]);
  });

  it("releases the dialog portrait on replacement, char_empty and recycle", () => {
    const releaseFirst = vi.fn();
    const releaseSecond = vi.fn();
    const releaseThird = vi.fn();
    const loadAvatar = vi.fn<(input: InterludeInput) => CharacterArtLoad>();
    for (const release of [releaseFirst, releaseSecond, releaseThird]) {
      loadAvatar.mockReturnValueOnce({
        acquire: () => ({ texture: Texture.WHITE, release }),
        width: 1,
        height: 1,
        pos: { x: 0, y: 0 },
      });
    }
    const panel = createPanel(
      new Container(),
      () => Texture.EMPTY,
      createInstantTweenRunner(),
      undefined,
      loadAvatar,
    );
    const show = input({ maskId: DIALOG, name: "avg_npc_1#1", type: 3 });
    panel.run(show);
    panel.run({ ...show, name: "avg_npc_1#2" });
    expect(releaseFirst).toHaveBeenCalledTimes(1);
    expect(releaseSecond).not.toHaveBeenCalled();
    panel.run({ ...show, name: "char_empty" });
    expect(releaseSecond).toHaveBeenCalledTimes(1);
    panel.run(show);
    expect(loadAvatar).toHaveBeenCalledTimes(3);
    panel.run(input({ clear: true }));
    expect(releaseThird).toHaveBeenCalledTimes(1);
  });

  it("releases a dialog's texture wait on recycle and ignores its late result after reuse", async () => {
    const layer = new Container();
    const frames = new PlaybackTestFrames();
    frames.manual = true;
    const texture = Promise.withResolvers<Texture>();
    const replacement = new Texture({ frame: new Rectangle(0, 0, 128, 64) });
    const load = vi
      .fn()
      .mockReturnValueOnce(texture.promise)
      .mockReturnValue(replacement);
    const panel = createPanel(layer, load, frames.createTweenRunner());
    panel.run(input({ block: false, maskId: DIALOG }));
    const [root] = layer.children;
    panel.run(input({ alphaDurationMs: 16, block: false, clear: true }));
    const wait = panel.run(input({ name: "bg_light", type: 2 }));

    expect(wait?.endReason).toBeUndefined();
    frames.step(16);
    expect(wait?.endReason).toBe("reset");
    expect(root.visible).toBe(false);

    panel.run(input({ block: false, maskId: DIALOG }));
    panel.run(input({ block: false, name: "bg_replacement", type: 2 }));
    expect(layer.children).toEqual([root]);
    const { bgImage } = channel(panel).template.dialog;
    expect(bgImage.texture).toBe(replacement);

    texture.resolve(Texture.WHITE);
    await texture.promise;
    expect(layer.children).toEqual([root]);
    expect(bgImage.texture).toBe(replacement);
  });

  it("applies no show floor when a dialog channel is created without style 3", async () => {
    const durations: number[] = [];
    const panel = createPanel(
      new Container(),
      async () => Texture.EMPTY,
      recordingTweens(durations),
    );
    await panel.run(input({ maskId: DIALOG }))?.completion;
    expect(durations).toEqual([]);
  });

  it("feeds dialog type 1 updates into img_char", async () => {
    const loadTexture = vi.fn().mockResolvedValue(Texture.WHITE);
    const panel = createPanel(
      new Container(),
      loadTexture,
      createInstantTweenRunner(),
    );

    await panel.run(input({ maskId: DIALOG }))?.completion;
    const update = input({ maskId: DIALOG, name: "cutin_char_1", type: 1 });
    await panel.run(update)?.completion;
    const state = channel(panel);
    expect(loadTexture).toHaveBeenCalledExactlyOnceWith(update);
    expect(state.template.dialog.charImage.texture).toBe(Texture.WHITE);
    expect(activeImageSlots(state)).toEqual(["m"]);
    expect(state.content.visible).toBe(true);
    expect(state.elements.get("m").node.mask).toBe(state.template.maskGraphics);
  });

  it.each([DIALOG, "interlude_dialog_right"])(
    "renders type-1 transforms through %s alongside its portrait",
    (maskId) => {
      const frames = new PlaybackTestFrames();
      frames.manual = true;
      const side = maskId === DIALOG ? -1 : 1;
      const texture = new Texture({ frame: new Rectangle(0, 0, 512, 512) });
      const panel = createPanel(
        new Container(),
        () => texture,
        frames.createTweenRunner(),
      );
      panel.run(input({ block: false, maskId }));
      const finish = vi.fn();
      const wait = panel.run(
        input({
          alphaDurationMs: 200,
          alphaFrom: 0,
          alphaTo: 1,
          durationMs: 200,
          maskId,
          name: "cutin_char_1",
          positionFrom: { x: side * 400, y: 150 },
          positionTo: { x: side * 200, y: 50 },
          scaleDurationMs: 200,
          scaleFrom: { x: 0.5, y: 0.5 },
          scaleTo: { x: 1.5, y: 1.5 },
          type: 1,
        }),
        finish,
      );
      const state = channel(panel);
      const { node } = state.elements.get("m");
      expect(state.content.visible).toBe(true);
      expect(state.elements.get("m").node.mask).toBe(
        state.template.maskGraphics,
      );
      expect(state.root.children.indexOf(state.maskContainer)).toBeLessThan(
        state.root.children.indexOf(state.content),
      );

      frames.step(100);
      expect(node.position).toMatchObject({ x: side * 250, y: -75 });
      expect(node.scale).toMatchObject({ x: 1.25, y: 1.25 });
      expect(node.alpha).toBe(0.75);
      expect(state.template.dialog.charImage).toMatchObject({
        alpha: 1,
        visible: true,
      });
      expect(wait?.endReason).toBeUndefined();
      expect(finish).not.toHaveBeenCalled();

      frames.step(100);
      expect(wait?.endReason).toBe("complete");
      expect(finish).toHaveBeenCalledExactlyOnceWith();
      panel.destroy();
    },
  );

  it("culls ordinary readers when the dialog stencil writer fades out", () => {
    const frames = new PlaybackTestFrames();
    frames.manual = true;
    const panel = createPanel(
      new Container(),
      () => Texture.WHITE,
      frames.createTweenRunner(),
    );
    panel.run(input({ block: false, maskId: DIALOG }));
    panel.run(input({ block: false, name: "cutin_char_1", type: 1 }));
    const state = channel(panel);
    const hide = panel.run(input({ alphaDurationMs: 1000, clear: true }));

    frames.elapse(950);
    expect(state.content.visible).toBe(true);
    frames.step(10);
    expect(state.content.visible).toBe(false);
    expect(hide?.endReason).toBeUndefined();
    frames.step(40);
    expect(hide?.endReason).toBe("complete");
    expect(channel(panel)).toBeUndefined();
  });

  it("fades the dialog group out with OutQuad on clear (0.5s default)", () => {
    const frames = new PlaybackTestFrames();
    frames.manual = true;
    const runner = frames.createTweenRunner();
    const layer = new Container();
    const panel = createPanel(layer, () => Texture.EMPTY, runner);
    panel.run(input({ maskId: DIALOG }));
    const group = channel(panel).template.dialog.group;

    const wait = panel.run(input({ clear: true }));
    frames.step(250);
    expect(group.alpha).toBe(0.25);
    expect(wait?.endReason).toBeUndefined();
    frames.step(250);
    expect(wait?.endReason).toBe("complete");
    expect(group.alpha).toBe(0);
    expect(layer.children).toMatchObject([{ visible: false }]);
  });

  it.each([false, true])(
    "runs the element sequence alongside the direction clip with block=%s",
    async (block) => {
      const durations: number[] = [];
      const panel = createPanel(
        new Container(),
        () => Texture.EMPTY,
        recordingTweens(durations),
      );

      // act44side_08_end shape: horizon channel, then a direction uichar.
      await panel.run(
        input({
          maskId: "ui_cutin_mask_horizon",
          offset: { x: 0, y: 180 },
          size: { x: 1300, y: 360 },
          style: 3,
        }),
      )?.completion;
      durations.length = 0;

      const wait = panel.run(
        input({
          block,
          direction: "rin",
          durationMs: 1000,
          maskId: "ui_cutin_mask_horizon",
          name: "cutin_char_21",
          positionFrom: { x: 0, y: 180 },
          positionTo: { x: -200, y: 180 },
          scaleDurationMs: 300,
          scaleFrom: { x: 1.5, y: 1.5 },
          scaleTo: { x: 1, y: 1 },
          slot: "m",
          type: 1,
        }),
      );
      const state = channel(panel);
      const { node } = state.elements.get("m");
      // aDuration 0: SetCutinElement sets alpha straight to aTo (1).
      expect(node.alpha).toBe(1);
      expect(node.position.x).toBe(-200);
      expect(node.position.y).toBe(-180);
      expect(node.scale.x).toBe(1);
      expect(durations).toEqual([CLIP_SECONDS.direction * 1000, 1000]);
      expect(wait?.blocking ?? false).toBe(block);
      expect(wait?.endReason).toBeUndefined();
      panel.clearAll();
      expect(wait?.endReason).toBe(block ? "reset" : undefined);
      // The clip's alpha envelope ends at 0.
      expect(state.root.alpha).toBeCloseTo(0, 3);
    },
  );

  it("direction on a create plays the clip without mounting the element", async () => {
    const durations: number[] = [];
    const loadTexture = vi.fn().mockResolvedValue(Texture.EMPTY);
    const panel = createPanel(
      new Container(),
      loadTexture,
      recordingTweens(durations),
    );

    await panel.run(
      input({
        direction: "lin",
        maskId: VERTICAL,
        name: "cutin_char_22",
        type: 1,
      }),
    )?.completion;
    expect(loadTexture).not.toHaveBeenCalled();
    expect(activeImageSlots(channel(panel))).toEqual([]);
    // OnCutinBegin calls ShowCutinMask before _TryPlayAnimation.
    expect(durations).toEqual([1000, CLIP_SECONDS.direction * 1000]);
  });

  it("samples the entry pose without restarting a playing direction clip", () => {
    const frames = new PlaybackTestFrames();
    frames.manual = true;
    const layer = new Container();
    const panel = createPanel(
      layer,
      () => Texture.WHITE,
      frames.createTweenRunner(),
    );
    const direction = { block: false, direction: "rin" };
    panel.run(input({ ...direction, maskId: VERTICAL }));
    const [root] = layer.children;
    frames.elapse(1000);
    expect(root.alpha).toBeCloseTo(1);

    panel.run(input({ ...direction, type: 1 }));
    expect(root.alpha).toBeCloseTo(0);
    frames.elapse(CLIP_SECONDS.direction * 1000 - 1000 + 1);
    expect(root.alpha).toBeCloseTo(0);
  });
});
