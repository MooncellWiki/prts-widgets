import { Assets, Texture, type Mesh } from "pixi.js";
import { expect, it } from "vitest";

import { LayerGraph } from "@/widgets/StoryPlayer/engine/rendering/core/LayerGraph";
import {
  propertyId,
  bindClip,
  type AnimatedNode,
  type BindingGap,
  type Clip,
} from "@/widgets/StoryPlayer/engine/rendering/effects/animation";
import {
  bindController,
  controller,
  type Controller,
} from "@/widgets/StoryPlayer/engine/rendering/effects/controller";
import { createEffectSimulation } from "@/widgets/StoryPlayer/engine/rendering/effects/effectSimulation";
import { vec } from "@/widgets/StoryPlayer/engine/rendering/effects/transform";
import { BattleEffectView } from "@/widgets/StoryPlayer/engine/rendering/panels/BattleEffectView";

import { localBurst } from "../helpers/particleFixture";

// FX03, avg_059_yanwu_hei_01. Two clips, End (Bool), two 0.75 gates,
// then an empty destroy state. A unit ramp exposes each clip's local time.
function clip(length: number, base: number): Clip {
  return {
    m_Name: String(base),
    m_ClipBindingConstant: {
      genericBindings: [{ path: 0, attribute: 7, typeID: 23, isPPtrCurve: 0 }],
    },
    m_MuscleClip: {
      m_StartTime: 0,
      m_StopTime: length,
      m_LoopTime: false,
      m_Clip: {
        data: {
          m_StreamedClip: {
            curveCount: 1,
            frames: [{ time: 0, keys: [[0, 0, 0, 1, base]] }],
          },
          m_ConstantClip: { data: [] },
          m_DenseClip: { m_CurveCount: 0 },
        },
      },
    },
  };
}

function fixture({
  parameter = "End",
  type = 4,
  initial = false,
  terminal = "destroy",
  firstLength = 1,
  lastLength = 1,
  lastExit = 0.75,
  lastCondition = 0,
  transitionDuration = 0,
  transitionOffset = 0,
} = {}) {
  const id = propertyId(parameter);
  function transition(to: number, exit: number, mode: number) {
    return {
      data: {
        m_DestinationState: to,
        m_HasExitTime: true,
        m_ExitTime: exit,
        m_TransitionOffset: transitionOffset,
        m_TransitionDuration: transitionDuration,
        m_HasFixedDuration: true,
        m_ConditionConstantArray: mode
          ? [{ data: { m_EventID: id, m_ConditionMode: mode } }]
          : [],
      },
    };
  }
  const states = ["loop", "end", terminal].map((name, i) => ({
    data: {
      m_NameID: propertyId(name),
      m_PathID: propertyId(`Base Layer.${name}`),
      m_FullPathID: propertyId(`Base Layer.${name}`),
      m_Speed: 1,
      m_BlendTreeConstantArray:
        i === 2 ? [] : [{ data: { m_NodeArray: [{ data: { m_ClipID: i } }] } }],
      m_TransitionConstantArray:
        i === 0
          ? [transition(1, 0.75, 1)]
          : i === 1
            ? [transition(2, lastExit, lastCondition)]
            : [],
    },
  }));
  const c: Controller = {
    m_TOS: [
      [id, parameter],
      [propertyId(terminal), terminal],
    ],
    m_AnimationClips: [{ $ref: 0 }, { $ref: 1 }],
    m_Controller: {
      m_Values: {
        data: { m_ValueArray: [{ m_ID: id, m_Type: type, m_Index: 0 }] },
      },
      m_DefaultValues: { data: { m_BoolValues: [initial] } },
      m_StateMachineArray: [
        { data: { m_StateConstantArray: states, m_DefaultState: 0 } },
      ],
    },
  };
  const clips = [clip(firstLength, 0), clip(lastLength, 10)];
  return controller(c, (ref) => clips[ref.$ref]);
}

function bind(c: ReturnType<typeof controller>) {
  const node: AnimatedNode = {
    local: {
      position: vec(),
      rotation: { x: 0, y: 0, z: 0, w: 1 },
      scale: vec(1, 1, 1),
    },
    activeSelf: true,
    properties: new Map(),
  };
  const tick = bindController(c, new Map([[0, node]]));
  return { tick, value: () => node.properties.get(7)?.[0] };
}

it("latches End before exitTime and only completes in destroy", () => {
  const c = fixture();
  expect(c.supportsHide).toBe(true);
  const first = bind(c);
  const second = bind(c);
  first.tick(0.2);
  first.tick(0.2, 1);
  expect(first.tick(0.5)).toBe(false);
  expect(first.value()).toBe(0.5);
  expect(first.tick(0.75)).toBe(false);
  expect(first.value()).toBe(10);
  expect(first.tick(1.25, 1)).toBe(false);
  expect(first.tick(1.5)).toBe(true);
  expect(second.tick(2)).toBe(false);
  expect(second.value()).toBe(1);
});

it("changes speed on the current state without rescaling elapsed time", () => {
  const { tick, value } = bind(fixture({ firstLength: 2, lastLength: 1 }));
  tick(1, undefined, 4);
  expect(value()).toBe(0.5);
  tick(1.5, 1);
  expect(value()).toBe(10);
  // 2x continues through the shorter second clip even on repeated requests.
  expect(tick(1.75, 1)).toBe(false);
  expect(value()).toBe(10.5);
  expect(tick(1.875, 1)).toBe(true);
});

it.each([
  { parameter: "end" },
  { type: 9 },
  { terminal: "destroy " },
  { lastCondition: 2 }, // avg_060_dust_01 requires End=false on the last edge.
])("declines an unsupported hide path %o", (options) => {
  const c = fixture(options);
  expect(c.supportsHide).toBe(false);
  const { tick } = bind(c);
  tick(1, 1);
  expect(tick(3)).toBe(false);
});

it("keeps a default loop trigger on a non-target controller", () => {
  const { tick, value } = bind(
    fixture({ parameter: "loop", type: 9, initial: true }),
  );
  tick(1);
  expect(value()).toBe(10);
});

it("keeps FX09 zero-length sampling finite and does not wrap a late exit", () => {
  const { tick, value } = bind(fixture({ firstLength: 0, lastExit: 1.5 }));
  tick(0, undefined, 5);
  expect(value()).toBe(0);
  expect(tick(1, 5)).toBe(false);
  expect(value()).toBe(10);
  expect(tick(2)).toBe(false);
  expect(value()).toBe(11);
  expect(tick(2.5)).toBe(true);
});

it("mixes poses over a fixed interval including destination offset", () => {
  const { tick, value } = bind(
    fixture({ transitionDuration: 0.25, transitionOffset: 0.125 }),
  );
  tick(0.75, 1);
  expect(value()).toBe(0.75);
  tick(0.875);
  expect(value()).toBe((0.875 + 10.25) / 2);
  tick(1);
  expect(value()).toBe(10.375);
  expect(tick(1.375)).toBe(false);
  expect(tick(1.5)).toBe(false);
  expect(tick(1.625)).toBe(true);
});

function transform() {
  return { position: vec(), rotation: { ...vec(), w: 1 }, scale: vec(1, 1, 1) };
}
it("preserves PPtr indices and null slots while skipping missing transform widths", () => {
  const c = clip(2, 0);
  c.m_ClipBindingConstant = {
    genericBindings: [
      { path: 2, typeID: 4, attribute: 1, isPPtrCurve: 0 },
      { path: 0, typeID: 199, attribute: 0, isPPtrCurve: 1 },
      {
        path: 0,
        typeID: 114,
        attribute: propertyId("weight"),
        isPPtrCurve: 0,
        script: { $ref: 5 },
      },
      {
        path: 0,
        typeID: 114,
        attribute: propertyId("weight"),
        isPPtrCurve: 0,
        script: { $ref: 7 },
      },
    ],
    pptrCurveMapping: [{ $ref: 23 }, null, null],
  };
  const data = c.m_MuscleClip.m_Clip.data;
  data.m_StreamedClip = {
    curveCount: 4,
    frames: [0, 1, Math.fround(1.2)].map((time, i) => ({
      time,
      keys: [[3, 0, 0, 3, i]],
    })),
  };
  c.m_ClipBindingConstant.genericBindings.push({
    path: 0,
    typeID: 23,
    customType: 22,
    attribute: propertyId("_TintColor"),
    isPPtrCurve: 0,
  });
  data.m_ConstantClip.data = [0.037, 0.8, 1];
  const node: AnimatedNode = {
    local: transform(),
    activeSelf: true,
    properties: new Map(),
  };
  node.volumeScript = 5;
  node.meshMaterial = false;
  const unbound: BindingGap[] = [];
  const apply = bindClip(c, new Map([[0, node]]), unbound);
  expect(unbound).toEqual([
    { clip: c.m_Name, binding: 0, path: 2, reason: "path" },
    { clip: c.m_Name, binding: 3, path: 0, reason: "field" },
    { clip: c.m_Name, binding: 4, path: 0, reason: "material" },
  ]);
  expect(node.properties.size).toBe(0);
  apply(0.8);
  expect(node.materialIndex).toBe(0);
  expect(node.materialRef).toEqual({ $ref: 23 });
  expect(node.properties.get(propertyId("weight") & 0xfffffff)?.[0]).toBe(
    0.037,
  );
  apply(1);
  expect(node.materialIndex).toBe(1);
  expect(node.materialVisible).toBe(false);
  apply(1.2);
  expect(node.materialIndex).toBe(2);
  expect(node.materialRef).toBeNull();
  expect(node.local.position).toEqual(vec());
});

it("updates animated particle fields on only one instance before its corresponding simulation step", () => {
  const c = clip(2, 1);
  c.m_ClipBindingConstant.genericBindings = [
    {
      path: 0,
      typeID: 198,
      attribute: propertyId("simulationSpeed"),
      isPPtrCurve: 0,
    },
  ];
  const system = localBurst();
  const asset = {
    nodes: [
      {
        name: "root",
        active: true,
        delay: 0,
        draws: [],
        parent: -1,
        local: transform(),
        clip: c,
        particle: { mode: "simulate" as const, system },
      },
    ],
    fadeSystems: new Set([system]),
  };
  const input = {
    kind: "battle" as const,
    url: "test",
    layer: 1,
    x: 0,
    y: 0,
    rotationX: 0,
    rotationY: 0,
    rotationZ: 0,
    fadeMs: 0,
    delayMs: 0,
    durationMs: 0,
  };
  const first = createEffectSimulation(input, asset);
  const second = createEffectSimulation(input, asset);
  first.advanceTime(0.25);
  const state = first.nodes[0].particle!;
  expect(state.emitter!.system.simulationSpeed).toBe(1.25);
  expect(second.nodes[0].particle!.emitter!.system.simulationSpeed).toBe(1);
  expect(system.simulationSpeed).toBe(1);
  first.advanceTime(0.25, { capacity: 0 });
  expect(state.capacity).toBe(0);
  expect(state.emitter!.particles[0].agePercent).toBeGreaterThan(60);
});

it("FX03 retains the detached root past fadetime until the update after destroy", () => {
  const url = "test/FX03.avgfx.tar";
  const layers = new LayerGraph();
  const root = layers.battleEffects;
  const view = new BattleEffectView(layers);
  Assets.cache.set(url, {
    nodes: [
      {
        name: "root",
        parent: -1,
        delay: 0,
        local: {},
        draws: [],
        controller: fixture(),
      },
    ],
    fadeType: 4,
    animatorIndex: 0,
  });
  const bg = {
    kind: "background",
    url,
    x: 0,
    y: 0,
    rotationX: 0,
    rotationY: 0,
    rotationZ: 0,
    delayMs: 0,
    durationMs: 0,
    fadeMs: 0,
    layer: 1,
  } as const;
  try {
    view.show(bg);
    view.advanceTime(125);
    const old = root.children[0];
    view.clear("background", 1, 1000);
    view.show(bg);
    for (let i = 0; i < 11; i++) view.advanceTime(125);
    expect(old.destroyed).toBe(false);
    const next = root.children[1];
    view.advanceTime(125);
    expect(old.destroyed).toBe(true);
    expect(root.children).toEqual([next]);
  } finally {
    view.clear();
    Assets.cache.remove(url);
  }
});

it("FX07 clears only the last successful image even if a later request failed", () => {
  const layers = new LayerGraph();
  const root = layers.battleEffects;
  const view = new BattleEffectView(layers);
  const url = "test/FX07.avgfx.tar";
  const imageUrl = "test/FX07.png";
  Assets.cache.set(url, { nodes: [], durationMs: 25, fadeType: 0 });
  Assets.cache.set(imageUrl, Texture.WHITE);
  const image = {
    kind: "image",
    url,
    imageUrl,
    x: 0,
    y: 0,
    rotationX: 0,
    rotationY: 0,
    rotationZ: 0,
    delayMs: 0,
    durationMs: 0,
    fadeMs: 0,
    layer: 1,
  } as const;
  try {
    view.show(image);
    view.show(image);
    expect(root.children).toHaveLength(2);
    const [a, b] = root.children;
    view.advanceTime(50);
    view.advanceTime(50);
    view.show({ ...image, imageUrl: "missing.png" });
    view.clear("image");
    expect(b.destroyed).toBe(true);
    view.clear("image");
    expect(root.children).toEqual([a]);
  } finally {
    view.clear();
    Assets.cache.remove(url);
    Assets.cache.remove(imageUrl);
  }
});

it("FX07 isolates the specified CG renderer across instances sharing a mesh and surface", () => {
  const layers = new LayerGraph();
  const view = new BattleEffectView(layers);
  const url = "test/FX07-shared.avgfx.tar";
  const mesh = {};
  const target = { m_SortingOrder: 0 };
  const surface = { shader: "AlphaBlend", maps: {}, floats: {}, colors: {} };
  const draws = [target, { m_SortingOrder: 1 }].map((renderer) => ({
    mesh,
    part: 0,
    surface,
    renderer,
  }));
  const data = {
    positions: new Float32Array(9),
    uv: new Float32Array(6),
    count: 3,
    indices: [new Uint32Array([0, 1, 2])],
    boundsCenter: vec(),
  };
  Assets.cache.set(url, {
    nodes: [
      {
        name: "root",
        parent: -1,
        delay: 0,
        active: true,
        local: {
          position: vec(),
          scale: vec(1, 1, 1),
          rotation: { ...vec(), w: 1 },
        },
        draws,
      },
    ],
    fadeType: 0,
    durationMs: 0,
    fadeSystems: new Set(),
    ranks: new Map([
      [0, 0],
      [1, 1],
    ]),
    imageTargets: new Set([target]),
    meshes: new Map([[mesh, data]]),
    textures: new Map(),
    masks: new Map(),
  });
  const images = new Map([
    ["image-a", new Texture()],
    ["image-b", new Texture()],
  ]);
  try {
    for (const [imageUrl, texture] of images) {
      Assets.cache.set(imageUrl, texture);
      view.show({
        kind: "image",
        url,
        imageUrl,
        x: 0,
        y: 0,
        rotationX: 0,
        rotationY: 0,
        rotationZ: 0,
        delayMs: 0,
        durationMs: 0,
        fadeMs: 0,
        layer: 1,
      });
    }
    const roots = layers.battleEffects.children;
    expect(roots).toHaveLength(2);
    const sources = roots.map((root) =>
      root.children.map((child) => (child as Mesh).shader!.resources.uMain),
    );
    for (const [i, texture] of [...images.values()].entries()) {
      expect(sources[i][0]).toBe(texture.source);
      expect(sources[i][1]).toBe(Texture.WHITE.source);
    }
  } finally {
    view.clear();
    Assets.cache.remove(url);
    for (const [imageUrl, texture] of images) {
      Assets.cache.remove(imageUrl);
      texture.destroy(true);
    }
  }
});
