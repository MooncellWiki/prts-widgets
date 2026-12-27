import { Container } from "pixi.js";
import { expect, it, onTestFinished, vi } from "vitest";

import {
  LayerGraph,
  setSceneDepth,
  setSceneQueue,
} from "@/widgets/StoryPlayer/engine/rendering/core/LayerGraph";
import {
  propertyId,
  type AnimatedNode,
} from "@/widgets/StoryPlayer/engine/rendering/effects/animation";
import type { MeshData } from "@/widgets/StoryPlayer/engine/rendering/effects/effectAsset";
import type { Surface } from "@/widgets/StoryPlayer/engine/rendering/effects/effectPrefab";
import {
  geometryBatch,
  paint,
  white,
} from "@/widgets/StoryPlayer/engine/rendering/effects/material";
import { materialPass } from "@/widgets/StoryPlayer/engine/rendering/effects/materialPass";
import { createParticleEmitter } from "@/widgets/StoryPlayer/engine/rendering/effects/particleEmitter";
import {
  packParticleStreams,
  supportsParticleStreams,
} from "@/widgets/StoryPlayer/engine/rendering/effects/particleStreams";
import { createParticleRenderer } from "@/widgets/StoryPlayer/engine/rendering/effects/particleSystemRenderer";
import {
  euler,
  vec,
  world,
} from "@/widgets/StoryPlayer/engine/rendering/effects/transform";

import { constant, localBurst } from "../helpers/particleFixture";

const node = (): AnimatedNode => ({
  local: { position: vec(), rotation: euler(vec()), scale: vec(1, 1, 1) },
  activeSelf: true,
  properties: new Map(),
});
const surface = (shader: string, floats: Surface["floats"] = {}): Surface => ({
  shader,
  maps: {},
  floats,
  colors: {},
});
const maps = { textures: new Map(), masks: new Map() };
function container() {
  const root = new Container();
  onTestFinished(() => root.destroy({ children: true }));
  return root;
}
const xyzw = [1, 2, 3, 4, 5, 6, 7, 8];
const streams = (...tail: number[]) => ({
  m_UseCustomVertexStreams: true,
  m_VertexStreams: [0, 1, 3, 4, ...tail],
});
it("validates the five AVG vertex layouts and preserves the Custom2-first mesh layout", () => {
  expect(packParticleStreams(streams(), xyzw)).toBeUndefined();
  expect(packParticleStreams(streams(34, 38), xyzw)).toEqual(xyzw);
  expect(packParticleStreams(streams(34, 36), xyzw)).toEqual([
    1, 2, 3, 4, 5, 6,
  ]);
  expect(packParticleStreams(streams(38, 34), xyzw)).toEqual([
    5, 6, 7, 8, 1, 2, 3, 4,
  ]);
  expect(
    packParticleStreams(
      streams(34, 36, 5),
      xyzw,
      new Float32Array([25, 24, 20, 21]),
      1,
    ),
  ).toEqual([1, 2, 3, 4, 5, 6, 20, 21]);
  expect(supportsParticleStreams(streams(34, 36, 5))).toBe(true);
  expect(supportsParticleStreams(streams(36, 34))).toBe(false);
  expect(supportsParticleStreams({ m_UseCustomVertexStreams: false })).toBe(
    true,
  );
});
it("resolves the PC pass declarations even when a stale property names another blend", () => {
  expect(
    materialPass(surface("Additive", { _SrcBlend: 1, _DstBlend: 10 })),
  ).toMatchObject({ src: 5, dst: 1, srcA: 0, dstA: 10 });
  expect(
    materialPass(surface("Dissolve/Dissolve AB", { _DstBlend: 1 })),
  ).toMatchObject({ src: 5, dst: 10, srcA: 0, dstA: 10 });
  const ram = surface("Ram/Disturb(CustomData)", {
    _PremultiplyAlpha: 1,
    _DstBlend: 1,
    _SrcBlend: 5,
    _CullMode: 2,
    _ZTest: 4,
  });
  expect(materialPass(ram)).toMatchObject({
    src: 1,
    dst: 1,
    srcA: 0,
    dstA: 10,
    cull: 2,
    zTest: 4,
    grab: false,
  });
  expect(
    materialPass({
      ...ram,
      shaderName: "Torappu/Particles-L2D/Ram/Disturb(CustomData)",
    }),
  ).toMatchObject({ src: 1, dst: 1, srcA: 0, dstA: 1 });
  expect(
    materialPass({ ...ram, shaderName: "Torappu/UI/Ram/Disturb(CustomData)" }),
  ).toMatchObject({ src: 5, dst: 1, srcA: 5, dstA: 1 });
  expect(materialPass(surface("Disturb/Disturb GrabPassOnce"))).toMatchObject({
    grab: true,
    grabName: "_DisturbGrabTexture",
    queue: 3100,
  });
  expect(
    materialPass({ ...surface("Disturb/Disturb GrabPass"), queue: 3200 }),
  ).toMatchObject({ grab: true, grabName: undefined, queue: 3200 });
});
it("honors serialized custom order and keeps UV adjustment in Unity coordinates", () => {
  const mat = surface("Ram/Disturb(CustomData)", {
    _HGCustomVertexStream: 1,
    _IntensityU: 0.5,
    _IntensityV: 0.25,
    _Amount: 0.2,
    _DstBlend: 1,
  });
  const batch = geometryBatch(
    container(),
    maps,
    mat,
    0,
    1,
    new Uint32Array([0]),
  );
  batch.vertex(
    0,
    vec(),
    0.5,
    0.25,
    white,
    paint(node(), mat, 0),
    packParticleStreams(streams(38, 34), xyzw),
  );
  const geometry = batch.mesh.geometry;
  expect([...geometry.uvs]).toEqual([5.5, 6.25]);
  expect(geometry.getBuffer("aMask").data[0]).toBe(7.5);
  expect(geometry.getBuffer("aMask").data[1]).toBe(8.25);
  expect(geometry.getBuffer("aMask").data[2]).toBeCloseTo(1.2);
  expect(geometry.getBuffer("aControl").data[0]).toBe(2.5);
  expect(geometry.getBuffer("aWarp").data[2]).toBe(3.5);
  expect(batch.mesh.blendMode).toBe("add");
});
it("keeps animation overrides, UV rotation and second-map scroll local to the active node", () => {
  const mat = surface("Dissolve/Dissolve AB");
  mat.maps._MainTex = {
    m_Texture: null,
    m_Scale: vec(2, 1),
    m_Offset: vec(0.2, 0.4),
  };
  mat.scripts = [
    { _rotateTex1: 1, angle1: 90 },
    {
      xspeed: 1,
      yspeed: 0,
      useSecondMap: 1,
      secondMapName: "_DissolveTex",
      secondYSpeed: -0.5,
      keepInitOffset: 1,
    },
  ];
  const first = node(),
    second = node();
  first.activeTime = 0.25;
  first.properties.set(propertyId("_MainTex_ST") & 0xfffffff, [3]);
  first.properties.set(propertyId("angle1") & 0xfffffff, [0]);
  const a = paint(first, mat, 1);
  expect(a.main).toMatchObject({ sx: 3, sy: 1, x: 0.7, y: 0.4 });
  expect(a.mask.y).toBe(-0.25);
  expect(paint(second, mat, 1).main.xy).toBeCloseTo(-1);
  expect(paint(second, mat, 1).main.yx).toBeCloseTo(2);
  expect(mat.maps._MainTex.m_Scale.x).toBe(2);
});
it("repeats both axes of the scrolling map only, including negative offsets", () => {
  const mat = surface("Disturb/Disturb Anchor");
  mat.maps._MainTex = {
    m_Texture: null,
    m_Scale: vec(1, 1),
    m_Offset: vec(2, 3),
  };
  mat.scripts = [
    {
      tweenRepeat: 1,
      keepInitOffset: 1,
      useSharedMaterial: 1,
      xspeed: 0,
      yspeed: 0,
      useSecondMap: 1,
      secondMapName: "_DisturTex",
      secondXSpeed: 0.01,
      secondYSpeed: -0.02,
    },
  ];
  const style = paint(node(), mat, 1);
  expect(style.main).toMatchObject({ x: 2, y: 3 });
  expect(style.noise).toMatchObject({ x: 0.02, y: 0.96 });
  mat.scripts = [{ xspeed: -0.6, protectMainUV: 1 }];
  expect(paint(node(), mat, 1).main.x).toBeCloseTo(0.8);
});
it("sorts by canvas order then queue, preserving depth within one queue", () => {
  const graph = new LayerGraph();
  const stage = container();
  graph.attach(stage);
  const draw = (order: number, queue: number, depth: number) => {
    const d = graph.battleEffects.addChild(new Container());
    d.zIndex = order;
    setSceneDepth(d, depth);
    setSceneQueue(d, queue);
    return d;
  };
  const high = draw(181, 3100, 10);
  const normal = draw(181, 3000, 0);
  const far = draw(181, 3000, 5);
  const earlier = draw(180, 3200, 6);
  expect(
    [high, normal, far, earlier].sort(graph.sceneDraw.sortFunction),
  ).toEqual([earlier, far, normal, high]);
});
function triangle(x: number): MeshData {
  return {
    count: 3,
    positions: new Float32Array([x, 0, 0, x + 1, 0, 0, x, 1, 0]),
    uv: new Float32Array([0, 0, 1, 0, 0, 1]),
    indices: [new Uint32Array([0, 1, 2])],
    boundsCenter: vec(x + 0.5, 0.5),
  };
}
it("keeps multiple mesh variants interleaved and grows a single batch without changing scene ownership", () => {
  const s = localBurst();
  s.InitialModule.startSize = s.InitialModule.startSizeY = constant(1);
  s.InitialModule.maxNumParticles = 1000;
  s.EmissionModule.m_Bursts[0].countCurve = constant(3);
  const n = node();
  const emitter = createParticleEmitter(
    { ...n, activeInHierarchy: true, world: world(n.local) },
    s,
  );
  const draw = createParticleRenderer(
    emitter.frame,
    {
      m_RenderMode: 4,
      m_Pivot: vec(),
      m_Flip: vec(),
      m_RenderAlignment: 2,
      m_SortMode: 0,
      m_LengthScale: 1,
    },
    [triangle(0), triangle(2)],
  );
  const root = container();
  const mat = surface("AlphaBlend");
  const batch = geometryBatch(
    root,
    maps,
    mat,
    1,
    draw.vertexCount,
    draw.indices,
  );
  const mesh = batch.mesh;
  expect(mesh.geometry.positions.length).toBeLessThan(18);
  emitter.advanceTime(0.025);
  const random = vi
    .spyOn(Math, "random")
    .mockReturnValueOnce(0.1)
    .mockReturnValueOnce(0.9)
    .mockReturnValueOnce(0.1);
  onTestFinished(() => random.mockRestore());
  draw.prepare!();
  draw.draw(batch, paint(n, mat, 0));
  const g = mesh.geometry;
  expect([...g.indices]).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
  expect([g.positions[0], g.positions[6], g.positions[12]]).toEqual([
    0, 200, 0,
  ]);
  expect(g.positions[5]).toBe(-100);
  const positions = Array.from(g.positions);
  draw.draw(batch, paint(n, mat, 0));
  expect([...mesh.geometry.positions]).toEqual(positions);
  expect(root.children).toEqual([mesh]);
  expect(random).toHaveBeenCalledTimes(3);
  emitter.advanceTime(1.1);
  draw.draw(batch, paint(n, mat, 1.125));
  expect(mesh.visible).toBe(false);
});

it("allocates billboard buffers by live demand even with a ten-million-slot ceiling", () => {
  const s = localBurst();
  s.looping = true;
  s.InitialModule.maxNumParticles = 10_000_000;
  s.EmissionModule.m_Bursts[0].countCurve = constant(45);
  const n = node();
  const emitter = createParticleEmitter(
    { ...n, activeInHierarchy: true, world: world(n.local) },
    s,
  );
  const draw = createParticleRenderer(emitter.frame, {
    m_RenderMode: 0,
    m_Pivot: vec(),
    m_Flip: vec(),
    m_RenderAlignment: 0,
    m_SortMode: 0,
    m_LengthScale: 1,
  });
  expect(draw.vertexCount).toBeLessThan(45 * 4);
  expect(draw.indices.length).toBe((draw.vertexCount / 4) * 6);
  const mat = surface("AlphaBlend");
  const batch = geometryBatch(
    container(),
    maps,
    mat,
    1,
    draw.vertexCount,
    draw.indices,
  );
  const mesh = batch.mesh;
  emitter.advanceTime(0.025);
  draw.draw(batch, paint(n, mat, 0));
  expect(emitter.frame.liveCount).toBe(45);
  const g = mesh.geometry;
  expect(g.positions.length).toBe(64 * 8);
  expect([...g.indices.slice(44 * 6, 45 * 6)]).toEqual([
    176, 177, 178, 176, 178, 179,
  ]);
  const positions = g.positions;
  draw.draw(batch, paint(n, mat, 0));
  expect(mesh.geometry.positions).toBe(positions);
  expect(positions.slice(45 * 8).every((v) => v === 0)).toBe(true);
});

it("ignores an inactive dissolve pass even when a custom stream supplies a cutoff", () => {
  expect(materialPass(surface("Additive", { _Amount: 0.536 })).dissolve).toBe(
    false,
  );
  for (const value of [0, 1]) {
    expect(
      materialPass(
        surface("Ram/Disturb(CustomData)", { _UseDissolveTex: value }),
      ).dissolve,
    ).toBe(Boolean(value));
    expect(
      materialPass(
        surface("Disturb/Disturb Anchor", { _ToggleUseDissolve: value }),
      ).dissolve,
    ).toBe(Boolean(value));
  }
});
