import { packTar } from "modern-tar";
import { Assets, Container, type Mesh } from "pixi.js";
import { afterEach, beforeAll, expect, it, vi } from "vitest";

import { LayerGraph } from "@/engines/story-player/rendering/core/LayerGraph";
import type { EffectAsset } from "@/engines/story-player/rendering/effects/effectAsset";
import { instantiateEffect } from "@/engines/story-player/rendering/effects/effectInstance";
import { BattleEffectView } from "@/engines/story-player/rendering/panels/BattleEffectView";
import { StoryRuntime } from "@/engines/story-player/runtime";
import type { StoryRenderer } from "@/engines/story-player/types";

import {
  createContext,
  FakeAudio,
  FakeRenderer,
} from "../helpers/runtimeFakes";

const url = "https://example.org/battle/test.avgfx.tar";
const input = {
  url,
  kind: "battle" as const,
  fadeMs: 0,
  x: 0,
  y: 0,
  rotationX: 0,
  rotationY: 0,
  rotationZ: 0,
  layer: 1,
  delayMs: 0,
  durationMs: 0,
};
const ref = ($ref: number) => ({ $ref });
const zero = { x: 0, y: 0, z: 0 };

// Like the 2801 slashes, a disabled particle renderer precedes the mesh
// renderers in sorting order. Use nonconsecutive orders to test compression.
async function loadEffect(
  colors = [255, 128, 0, 255],
  {
    fadeType = 0,
    rect = false,
  }: { fadeType?: number | null; rect?: boolean } = {},
) {
  const objects: { type: string; data: unknown }[] = [];
  function add(type: string, data: unknown) {
    return ref(objects.push({ type, data }) - 1);
  }
  const texture = add("Texture2D", {
    file: "texture.png",
    m_TextureSettings: { m_WrapU: 1, m_WrapV: 1, m_FilterMode: 1 },
  });
  const material = add("Material", {
    m_Shader: add("Shader", {
      m_Name: "Torappu/Particles/Dissolve/Dissolve AB",
    }),
    m_SavedProperties: {
      m_TexEnvs: ["_MainTex", "_DissolveTex"].map((name) => [
        name,
        { m_Texture: texture, m_Scale: { x: 1, y: 1 }, m_Offset: zero },
      ]),
      m_Colors: [],
      m_Floats: [],
    },
  });
  const mesh = add("Mesh", {
    vertexCount: 3,
    attributes: {
      Vertices: { file: "positions", size: 3 },
      Colors: { file: "colors", size: 4 },
    },
    subMeshes: ["indices"],
  });
  function node(
    name: string,
    components: { $ref: number }[],
    children: { $ref: number }[] = [],
  ) {
    const m_Component = components.map((component) => ({ component }));
    const go = add("GameObject", {
      m_Name: name,
      m_IsActive: true,
      m_Component,
    });
    const anchored = rect && name === "8";
    const transform = add(anchored ? "RectTransform" : "Transform", {
      ...(anchored ? { m_AnchoredPosition: { x: 0, y: -10.5 } } : {}),
      m_GameObject: go,
      m_LocalPosition: zero,
      m_LocalScale: { x: 1, y: 1, z: 1 },
      m_LocalRotation: { ...zero, w: 1 },
      m_Children: children,
    });
    m_Component.push({ component: transform });
    return { go, transform };
  }
  const children = [8, 2, 2].map(
    (order) =>
      node(String(order), [
        add("MeshFilter", { m_Mesh: mesh }),
        add("MeshRenderer", {
          m_Enabled: true,
          m_SortingOrder: order,
          m_Materials: [material],
        }),
      ]).transform,
  );
  const root = node(
    "root",
    [
      ...(fadeType !== null
        ? [
            add("MonoBehaviour", {
              m_Enabled: true,
              _fadeType: fadeType,
              _effectDuration: 1,
              m_Script: add("MonoScript", { m_ClassName: "AVGEffectItem" }),
            }),
          ]
        : []),
      add("ParticleSystemRenderer", { m_Enabled: false, m_SortingOrder: -4 }),
    ],
    children,
  );
  const manifest = {
    schemaVersion: 1,
    key: "battle/test",
    root: root.go.$ref,
    objects,
  };
  const files = {
    "manifest.json": new TextEncoder().encode(JSON.stringify(manifest)),
    "texture.png": new Uint8Array([1]),
    // Bounds center x=1, vertex mean x=0. A rotation around Y changes
    // camera depth even when the two renderers have identical pivots.
    positions: new Uint8Array(
      new Float32Array([-2, 0, 0, 4, 0, 0, -2, 1, 0]).buffer,
    ),
    colors: new Uint8Array(
      new Float32Array([...colors, ...colors, ...colors]).buffer,
    ),
    indices: new Uint8Array(new Uint32Array([0, 1, 2]).buffer),
  };
  const tar = await packTar(
    Object.entries(files).map(([name, body]) => ({
      header: { name, size: body.byteLength },
      body,
    })),
  );
  vi.stubGlobal("fetch", async () => new Response(tar));
  class Bitmap {
    width = 1;
    height = 1;
    close = vi.fn();
  }
  vi.stubGlobal("ImageBitmap", Bitmap);
  vi.stubGlobal(
    "createImageBitmap",
    vi.fn(async () => new Bitmap()),
  );
  return Assets.load<EffectAsset>(url);
}

beforeAll(async () => {
  // Register the avg-effect loader just as the StoryPlayer entry does.
  await import("@/engines/story-player/rendering/effects/effectAsset");
  await Assets.init({ skipDetections: true });
});
afterEach(async () => {
  if (Assets.cache.has(url)) await Assets.unload(url);
  vi.unstubAllGlobals();
});

it("normalizes all channels of Color32 once when loading the mesh", async () => {
  const asset = await loadEffect();
  const [mesh] = asset.meshes.values();
  expect(mesh.colors?.slice(0, 4)).toEqual(
    new Float32Array([1, 128 / 255, 0, 1]),
  );
});

it("preserves colors already in the unit range", async () => {
  const asset = await loadEffect([0.5, 1, 0, 0.25]);
  const [mesh] = asset.meshes.values();
  expect(mesh.colors?.slice(0, 4)).toEqual(new Float32Array([0.5, 1, 0, 0.25]));
});

it("keeps the mask's RGB independent of alpha even when the main texture uses the same file", async () => {
  const asset = await loadEffect();
  const [main] = asset.textures.values();
  const [mask] = asset.masks.values();
  expect(createImageBitmap).toHaveBeenCalledWith(
    expect.any(Blob),
    expect.objectContaining({ premultiplyAlpha: "none" }),
  );
  expect(main.source.alphaMode).toBe("premultiply-alpha-on-upload");
  expect(mask.source.alphaMode).toBe("no-premultiply-alpha");
  expect(mask.source.style.addressModeU).toBe("clamp-to-edge");
  const root = new Container();
  instantiateEffect(input, asset, root);
  const mesh = root.children[0] as Mesh;
  expect(mesh.shader?.resources.uMain).toBe(main.source);
  expect(mesh.shader?.resources.uMask).toBe(mask.source);
  root.destroy({ children: true });
  const bitmap = mask.source.resource;
  await Assets.unload(url);
  expect(bitmap.close).toHaveBeenCalledExactlyOnceWith();
});

it("draws equal-order transparent meshes far to near by transformed bounds center", async () => {
  await loadEffect();
  const layers = new LayerGraph();
  layers.attach(new Container());
  const view = new BattleEffectView(layers);
  view.show({ ...input, rotationY: 90 });
  view.show({ ...input, rotationY: -90 });
  view.advanceTime(100);
  const [near, far] = layers.battleEffects.children;
  layers.sceneDraw.sortRenderLayerChildren();
  expect(
    layers.sceneDraw.renderLayerChildren
      .filter((draw) => draw.parent === near || draw.parent === far)
      .map((draw) => [draw.parent === far ? "far" : "near", draw.zIndex]),
  ).toEqual([
    ["far", 182],
    ["far", 182],
    ["near", 182],
    ["near", 182],
    ["far", 183],
    ["near", 183],
  ]);
  view.clear();
  layers.world.destroy({ children: true });
});

it("interleaves renderers across instances and detaches only the expired instance", async () => {
  await loadEffect();
  const layers = new LayerGraph();
  layers.attach(new Container());
  const initialDraws = new Set(layers.sceneDraw.renderLayerChildren);
  const view = new BattleEffectView(layers);
  view.show(input);
  view.show({ ...input, delayMs: 100 });
  view.advanceTime(50);
  expect(layers.battleEffects.children).toHaveLength(1);
  view.advanceTime(100);
  const [first] = layers.battleEffects.children;
  function order() {
    layers.sceneDraw.sortRenderLayerChildren();
    return layers.sceneDraw.renderLayerChildren
      .filter((draw) => !initialDraws.has(draw))
      .map((draw) => [draw.parent === first ? "A" : "B", draw.zIndex]);
  }
  expect(order()).toEqual([
    ["A", 182],
    ["A", 182],
    ["B", 182],
    ["B", 182],
    ["A", 183],
    ["B", 183],
  ]);
  for (let i = 0; i < 3; i++) view.advanceTime(300);
  expect(order()).toEqual([
    ["B", 182],
    ["B", 182],
    ["B", 183],
  ]);
  view.clear();
  expect(order()).toEqual([]);
  expect(layers.battleEffects.children).toHaveLength(0);
  layers.world.destroy({ children: true });
});

it("replaces a background layer on delayed activation and keeps the other effects", async () => {
  await loadEffect();
  const layers = new LayerGraph();
  layers.attach(new Container());
  const view = new BattleEffectView(layers);
  const weather = { ...input, kind: "background" as const, layer: 5 };
  view.show(input);
  view.show(weather);
  view.show({ ...weather, layer: 2 });
  view.show({ ...weather, delayMs: 100 });
  view.advanceTime(50);
  const [battle, first, other] = layers.battleEffects.children;
  expect(first.destroyed).toBe(false);
  view.advanceTime(50);
  expect(first.destroyed).toBe(true);
  expect(layers.battleEffects.children).toHaveLength(3);
  view.clear("background", 5);
  expect(layers.battleEffects.children).toEqual([battle, other]);
  view.clear("battle");
  expect(layers.battleEffects.children).toEqual([other]);
  view.clear();
  layers.world.destroy({ children: true });
});

it("replaces the old layer at activation even if the new archive has unsupported modules", async () => {
  await loadEffect();
  const next = "https://example.org/background/steam.avgfx.tar";
  Assets.cache.set(next, { unsupported: "CustomDataModule" });
  const layers = new LayerGraph();
  layers.attach(new Container());
  const view = new BattleEffectView(layers);
  const rain = { ...input, kind: "background" as const };
  try {
    view.show(rain);
    view.show({ ...rain, layer: 2 });
    view.advanceTime(16);
    const [first, second] = layers.battleEffects.children;
    view.show({ ...rain, url: next, delayMs: 100 });
    view.advanceTime(50);
    expect(first.destroyed).toBe(false);
    view.advanceTime(50);
    expect(first.destroyed).toBe(true);
    expect(second.destroyed).toBe(false);
  } finally {
    view.clear();
    layers.world.destroy({ children: true });
    Assets.cache.remove(next);
  }
});

it("clears only layers 0 through 4 when no layer is specified", async () => {
  await loadEffect();
  const layers = new LayerGraph();
  layers.attach(new Container());
  const view = new BattleEffectView(layers);
  for (const layer of [0, 4, 5])
    view.show({ ...input, kind: "background", layer });
  view.advanceTime(16);
  const [first, last, extra] = layers.battleEffects.children;
  view.clear("background");
  expect(first.destroyed).toBe(true);
  expect(last.destroyed).toBe(true);
  expect(extra.destroyed).toBe(false);
  view.clear("background", 5);
  expect(extra.destroyed).toBe(true);
  layers.world.destroy({ children: true });
});

it("keeps visible weather when a clear has an invalid name or layer", async () => {
  await loadEffect();
  const layers = new LayerGraph();
  layers.attach(new Container());
  const view = new BattleEffectView(layers);
  const renderer: StoryRenderer = new FakeRenderer();
  renderer.showBattleEffect = view.show.bind(view);
  renderer.resetBattleEffects = view.clear.bind(view);
  const context = createContext([
    '[BgEffect(layer="bad")]',
    "[BgEffect(layer=2147483648)]",
    "[BgEffect(name=null)]",
    '[BgEffect(name="$invalid",layer=1)]',
    '[name="A"]after',
  ]);
  context.storyVariables = { invalid: null };
  const runtime = new StoryRuntime(context, renderer, new FakeAudio());
  try {
    for (const layer of [1, 2])
      view.show({ ...input, kind: "background", layer });
    view.advanceTime(16);
    const visible = [...layers.battleEffects.children];
    expect(visible).toHaveLength(2);
    for (const root of visible) {
      expect(root.visible).toBe(true);
      expect(root.children.some((draw) => draw.visible)).toBe(true);
    }
    await runtime.start();
    view.advanceTime(16);
    expect(layers.battleEffects.children).toEqual(visible);
    expect(runtime.getState()).toBe("waiting_input");
  } finally {
    runtime.destroy();
    view.clear();
    layers.world.destroy({ children: true });
  }
});

it("ignores fadetime when clearing the entire background group", async () => {
  await loadEffect();
  const layers = new LayerGraph();
  layers.attach(new Container());
  const view = new BattleEffectView(layers);
  view.show({ ...input, kind: "background" });
  view.advanceTime(16);
  view.clear("background", -1, 1500);
  expect(layers.battleEffects.children).toHaveLength(0);
  layers.world.destroy({ children: true });
});

it("shows a background with fade type NONE at full opacity", async () => {
  await loadEffect();
  const layers = new LayerGraph();
  layers.attach(new Container());
  const view = new BattleEffectView(layers);
  view.show({ ...input, kind: "background", fadeMs: 1000 });
  view.advanceTime(250);
  const [root] = layers.battleEffects.children;
  expect(root.alpha).toBe(1);
  view.clear();
  layers.world.destroy({ children: true });
});

it("retains a disabled slot when a faded background lacks AVGEffectItem", async () => {
  await loadEffect(undefined, { fadeType: null });
  const layers = new LayerGraph();
  layers.attach(new Container());
  const view = new BattleEffectView(layers);
  const weather = { ...input, kind: "background" as const };
  try {
    const initialDraws = layers.sceneDraw.renderLayerChildren.length;
    view.show(weather);
    view.advanceTime(16);
    const [old] = layers.battleEffects.children;
    view.show({ ...weather, fade: true, delayMs: 100 });
    view.advanceTime(50);
    expect(old.destroyed).toBe(false);
    view.advanceTime(50);
    expect(old.destroyed).toBe(true);
    const [disabled] = layers.battleEffects.children;
    expect(disabled?.visible).toBe(false);
    expect(disabled.children).toHaveLength(0);
    expect(layers.sceneDraw.renderLayerChildren).toHaveLength(initialDraws);
    view.show(weather);
    view.advanceTime(16);
    expect(disabled.destroyed).toBe(true);
    view.clear("background", input.layer, 1000);
    expect(layers.battleEffects.children).toHaveLength(0);
    for (const layer of [1, 5]) view.show({ ...weather, layer, fade: true });
    view.advanceTime(16);
    const [first, extra] = layers.battleEffects.children;
    view.clear("background", 1, 1000);
    expect(first.destroyed).toBe(true);
    view.clear("background");
    expect(extra.destroyed).toBe(false);
    view.clear();
    expect(extra.destroyed).toBe(true);
  } finally {
    view.clear();
    layers.world.destroy({ children: true });
  }
});

it("detaches a TWEEN hide before a replacement and finishes it independently", async () => {
  await loadEffect(undefined, { fadeType: 2 });
  const layers = new LayerGraph();
  layers.attach(new Container());
  const view = new BattleEffectView(layers);
  const weather = { ...input, kind: "background" as const, fadeMs: 1000 };
  view.show(weather);
  view.advanceTime(250);
  const [old] = layers.battleEffects.children;
  expect(old.alpha).toBe(1);
  view.clear("background", input.layer, 1000);
  view.show(weather);
  view.advanceTime(500);
  const current = layers.battleEffects.children[1];
  expect(old.destroyed).toBe(false);
  expect(old.alpha).toBe(1);
  view.advanceTime(500);
  expect(old.destroyed).toBe(true);
  expect(layers.battleEffects.children).toEqual([current]);
  view.clear();
  layers.world.destroy({ children: true });
});

it("waits for a DOTween step before replacing a layer or starting a move", async () => {
  await loadEffect();
  const layers = new LayerGraph();
  layers.attach(new Container());
  const view = new BattleEffectView(layers);
  const weather = { ...input, kind: "background" as const };
  try {
    view.show(weather);
    view.advanceTime(16);
    const [old] = layers.battleEffects.children;
    view.show({
      ...weather,
      move: { x: 100, y: 0, delay: 0, duration: 0 },
    });
    view.advanceTime(0);
    view.advanceTime(16, 0);
    view.advanceTime(0.0005);
    expect(old.destroyed).toBe(false);
    view.advanceTime(0.001);
    expect(old.destroyed).toBe(true);
    const mesh = layers.battleEffects.children[0].children[0] as Mesh;
    view.advanceTime(0.001, 0.5);
    expect(mesh.geometry.getBuffer("aPosition").data[0]).toBe(-2);
    view.advanceTime(0.001);
    expect(mesh.geometry.getBuffer("aPosition").data[0]).toBe(98);
  } finally {
    view.clear();
    layers.world.destroy({ children: true });
  }
});

it("caps frame time before scaling both the delay and battle lifetime", async () => {
  await loadEffect();
  const layers = new LayerGraph();
  layers.attach(new Container());
  const view = new BattleEffectView(layers);
  try {
    view.show({ ...input, delayMs: 200, durationMs: 500 });
    view.advanceTime(100, 0.5);
    view.advanceTime(100, 0.5);
    expect(layers.battleEffects.children).toHaveLength(0);
    view.advanceTime(50, 2);
    const [active] = layers.battleEffects.children;
    view.advanceTime(1000, 0.5);
    view.advanceTime(125, 2);
    expect(active.destroyed).toBe(false);
    view.advanceTime(100);
    expect(active.destroyed).toBe(true);
  } finally {
    view.clear();
    layers.world.destroy({ children: true });
  }
});

it("keeps a delayed spawn across a group clear and ignores a missing prefab", async () => {
  await loadEffect();
  const layers = new LayerGraph();
  layers.attach(new Container());
  const view = new BattleEffectView(layers);
  const weather = { ...input, kind: "background" as const };
  view.show({ ...weather, delayMs: 100 });
  view.clear("background");
  view.advanceTime(100);
  const [active] = layers.battleEffects.children;
  view.show({ ...weather, url: "https://example.org/missing.avgfx.tar" });
  view.advanceTime(100);
  expect(active.destroyed).toBe(false);
  view.clear();
  layers.world.destroy({ children: true });
});

it("moves the emitter after movedelay and retains a RectTransform child's anchored offset", async () => {
  const asset = await loadEffect(undefined, { rect: true });
  const root = new Container();
  const playback = instantiateEffect(
    {
      ...input,
      kind: "background",
      x: -600,
      y: 250,
      move: { x: -400, y: 0, delay: 1, duration: 5 },
    },
    asset,
    root,
  );
  playback.advanceTime(0); // Generation frame. DOLocalMove starts on the following update.
  function advance(seconds: number) {
    playback.advanceTime(seconds);
    playback.draw();
  }
  const positions = (root.children[0] as Mesh).geometry.getBuffer(
    "aPosition",
  ).data;
  advance(1);
  expect(Array.from(positions.slice(0, 2))).toEqual([-602, -239.5]);
  advance(2.5);
  expect(Array.from(positions.slice(0, 2))).toEqual([-452, -52]);
  advance(2.5);
  expect(Array.from(positions.slice(0, 2))).toEqual([-402, 10.5]);
  root.destroy({ children: true });
});

// GameAssembly 2801 0x1842618D0 / 0x184261C70 register DOLocalMove in OnComplete.
// TweenManager.Update (0x18452B3F0) has already captured the active count.
it.each([
  { kind: "background", delayMs: 0 },
  { kind: "background", delayMs: 25 },
  { kind: "background", delayMs: 50 },
  { kind: "battle", delayMs: 0 },
] as const)(
  "starts $kind movement on the update after activation (delay $delayMs ms)",
  async ({ kind, delayMs }) => {
    await loadEffect();
    const layers = new LayerGraph();
    layers.attach(new Container());
    const view = new BattleEffectView(layers);
    // act47side_08_end, line 717. The fixture's first vertex is (-2, 0).
    view.show({
      ...input,
      kind,
      delayMs,
      x: -600,
      y: 250,
      move: { x: -400, y: 0, delay: 0, duration: 5 },
    });
    try {
      view.advanceTime(50);
      const [root] = layers.battleEffects.children;
      const position = () =>
        (root.children[0] as Mesh).geometry.getBuffer("aPosition").data;
      expect.soft(position()[0]).toBeCloseTo(-602, 3);
      expect.soft(position()[1]).toBeCloseTo(-250, 3);
      view.advanceTime(50);
      expect.soft(position()[0]).toBeCloseTo(-598.02, 3);
      expect.soft(position()[1]).toBeCloseTo(-245.025, 3);
    } finally {
      view.clear();
      layers.world.destroy({ children: true });
    }
  },
);

// _TryGenEffect (0x1842472D0) registers its own DOTween sequence inside
// OnComplete. Like DOLocalMove, it first ticks on the following update.
it.each([
  { delayMs: 0, durationMs: 31.25, frames: 1 },
  { delayMs: 15.625, durationMs: 46.875, frames: 2 },
  { delayMs: 0, durationMs: 7500, frames: 240 },
])(
  "starts the $durationMs ms lifetime on the next update after a $delayMs ms delay",
  async ({ delayMs, durationMs, frames }) => {
    await loadEffect();
    const layers = new LayerGraph();
    layers.attach(new Container());
    const view = new BattleEffectView(layers);
    try {
      view.show({ ...input, durationMs, delayMs });
      for (let i = 0; i < frames; i++) view.advanceTime(31.25);
      expect(layers.battleEffects.children).toHaveLength(1);
      view.advanceTime(31.25);
      expect(layers.battleEffects.children).toHaveLength(0);
    } finally {
      view.clear();
      layers.world.destroy({ children: true });
    }
  },
);

// TweenManager.Update accumulates seconds in single precision (0x18452B750).
it("activates a 0.2 s Effect on the fourth 50 ms update", async () => {
  await loadEffect();
  const layers = new LayerGraph();
  layers.attach(new Container());
  const view = new BattleEffectView(layers);
  try {
    view.show({ ...input, delayMs: Math.fround(0.2) * 1000 });
    for (let i = 0; i < 3; i++) view.advanceTime(50);
    expect(layers.battleEffects.children).toHaveLength(0);
    view.advanceTime(50);
    expect(layers.battleEffects.children).toHaveLength(1);
  } finally {
    view.clear();
    layers.world.destroy({ children: true });
  }
});

// DOTweenComponent.Update (0x184510E70) reads the capped Time.deltaTime.
// 40 additions of 0.025f fall short of 1, while three capped ticks reach it.
it.each([
  { frameMs: 25, frames: 41 },
  { frameMs: 1000, frames: 3 },
])(
  "replaces BgEffect after $frames updates of $frameMs ms for a 1 s delay",
  async ({ frameMs, frames }) => {
    await loadEffect();
    const layers = new LayerGraph();
    layers.attach(new Container());
    const view = new BattleEffectView(layers);
    try {
      const bg = { ...input, kind: "background" as const };
      view.show(bg);
      view.advanceTime(25);
      const [old] = layers.battleEffects.children;
      view.show({ ...bg, delayMs: 1000 });
      for (let i = 1; i < frames; i++) view.advanceTime(frameMs);
      expect(old.destroyed).toBe(false);
      view.advanceTime(frameMs);
      expect(old.destroyed).toBe(true);
      expect(layers.battleEffects.children).toHaveLength(1);
    } finally {
      view.clear();
      layers.world.destroy({ children: true });
    }
  },
);

// DoUpdateDelay (0x1848AD120) returns zero at equality. TweenManager.Update
// (0x18452B750) only enters the zero-duration branch on positive overshoot.
it("waits past movedelay for an instantaneous BgEffect move", async () => {
  await loadEffect();
  const layers = new LayerGraph();
  layers.attach(new Container());
  const view = new BattleEffectView(layers);
  try {
    view.show({
      ...input,
      kind: "background",
      move: { x: 100, y: 0, delay: 1 / 16, duration: 0 },
    });
    const xs = Array.from({ length: 4 }, () => {
      view.advanceTime(31.25);
      const [root] = layers.battleEffects.children;
      return (root.children[0] as Mesh).geometry.getBuffer("aPosition").data[0];
    });
    expect(xs).toEqual([-2, -2, -2, 98]);
  } finally {
    view.clear();
    layers.world.destroy({ children: true });
  }
});

// _TryGenEffect (0x1842472D0) compares both zero and the prefab duration
// using MathUtil.Equals(float, float) (0x186A42730).
it.each([0.000005, 0.00001, 1.000005])(
  "keeps the prefab's 1 s lifetime for duration=%s within tolerance",
  async (seconds) => {
    await loadEffect();
    const layers = new LayerGraph();
    layers.attach(new Container());
    const view = new BattleEffectView(layers);
    try {
      view.show({ ...input, durationMs: Math.fround(seconds) * 1000 });
      view.advanceTime(125);
      for (let i = 0; i < 7; i++) view.advanceTime(125);
      expect(layers.battleEffects.children).toHaveLength(1);
      view.advanceTime(125);
      expect(layers.battleEffects.children).toHaveLength(0);
    } finally {
      view.clear();
      layers.world.destroy({ children: true });
    }
  },
);

it("skips timed destruction when the root duration compares equal to zero", async () => {
  const asset = await loadEffect();
  const layers = new LayerGraph();
  layers.attach(new Container());
  const view = new BattleEffectView(layers);
  try {
    asset.durationMs = Math.fround(0.00001) * 1000;
    view.show({ ...input, durationMs: 125 });
    view.advanceTime(125);
    view.advanceTime(125);
    expect(layers.battleEffects.children).toHaveLength(1);
  } finally {
    view.clear();
    layers.world.destroy({ children: true });
  }
});

it("scales uncapped exit time without catching up paused ticks", async () => {
  await loadEffect(undefined, { fadeType: 2 });
  const layers = new LayerGraph();
  layers.attach(new Container());
  let now = 0;
  const view = new BattleEffectView(layers, undefined, () => now);
  try {
    view.show({ ...input, kind: "background" });
    view.advanceTime(16);
    const [active] = layers.battleEffects.children;
    view.clear("background", input.layer, 1000);
    now += 1000;
    view.advanceTime(1000, 0);
    expect(active.destroyed).toBe(false);
    now += 1000;
    view.advanceTime(1000, 0.5);
    now += 249;
    view.advanceTime(249, 2);
    expect(active.destroyed).toBe(false);
    now += 1;
    view.advanceTime(1, 2);
    expect(active.destroyed).toBe(true);
  } finally {
    view.clear();
    layers.world.destroy({ children: true });
  }
});

it("starts the exit stopwatch when the layer is cleared between frames", async () => {
  await loadEffect(undefined, { fadeType: 2 });
  const layers = new LayerGraph();
  layers.attach(new Container());
  let now = 0;
  const view = new BattleEffectView(layers, undefined, () => now);
  const weather = { ...input, kind: "background" as const, fadeMs: 1000 };
  try {
    view.show(weather);
    view.advanceTime(16);
    const [old] = layers.battleEffects.children;
    now = 990;
    view.clear("background", input.layer, 1000);
    view.show(weather);
    now = 1000;
    view.advanceTime(1000);
    const replacement = layers.battleEffects.children.at(-1);
    expect(old.destroyed).toBe(false);
    expect(layers.battleEffects.children).toHaveLength(2);
    now = 1989;
    view.advanceTime(989);
    expect(old.destroyed).toBe(false);
    now = 1990;
    view.advanceTime(1);
    expect(old.destroyed).toBe(true);
    expect(layers.battleEffects.children).toEqual([replacement]);
  } finally {
    view.clear();
    layers.world.destroy({ children: true });
  }
});

// ScaledStopwatch.TotalSeconds (0x186A89B70) converts the accumulated
// milliseconds to float seconds before SmoothStep checks the deadline.
it("finishes a 0.1 s TWEEN hide on the 100 ms tick", async () => {
  await loadEffect(undefined, { fadeType: 2 });
  const layers = new LayerGraph();
  layers.attach(new Container());
  const view = new BattleEffectView(layers);
  try {
    view.show({ ...input, kind: "background", fade: true, fadeMs: 1000 });
    view.advanceTime(16);
    view.advanceTime(1000);
    const [old] = layers.battleEffects.children;
    view.clear("background", input.layer, Math.fround(0.1) * 1000);
    view.advanceTime(99);
    expect(old.destroyed).toBe(false);
    view.advanceTime(1);
    expect(old.destroyed).toBe(true);
  } finally {
    view.clear();
    layers.world.destroy({ children: true });
  }
});

it("defers new requests registered by an activation callback until the next tick", async () => {
  await loadEffect();
  const layers = new LayerGraph();
  layers.attach(new Container());
  const view = new BattleEffectView(layers);
  try {
    layers.battleEffects.once("childAdded", () => {
      view.show({ ...input, delayMs: 50 });
    });
    view.show(input);
    view.advanceTime(100);
    expect(layers.battleEffects.children).toHaveLength(1);
    view.advanceTime(25);
    expect(layers.battleEffects.children).toHaveLength(1);
    view.advanceTime(25);
    expect(layers.battleEffects.children).toHaveLength(2);
  } finally {
    view.clear();
    layers.world.destroy({ children: true });
  }
});

it("resets pending, detached and occupied effects without reviving old requests", async () => {
  await loadEffect(undefined, { fadeType: 2 });
  const layers = new LayerGraph();
  layers.attach(new Container());
  const view = new BattleEffectView(layers);
  const weather = { ...input, kind: "background" as const };
  try {
    view.show(weather);
    view.advanceTime(16);
    view.clear("background", input.layer, 500);
    view.show(weather);
    view.show({ ...weather, delayMs: 100 });
    view.advanceTime(16);
    const [old, current] = layers.battleEffects.children;
    view.clear();
    expect(old.destroyed).toBe(true);
    expect(current.destroyed).toBe(true);
    view.show(weather);
    view.advanceTime(16);
    const [fresh] = layers.battleEffects.children;
    view.advanceTime(100);
    expect(layers.battleEffects.children).toEqual([fresh]);
  } finally {
    view.clear();
    layers.world.destroy({ children: true });
  }
});
