import { Container, type Mesh } from "pixi.js";
import { expect, it, onTestFinished, vi } from "vitest";

import { instantiateEffect } from "@/widgets/StoryPlayer/engine/rendering/effects/effectInstance";
import { readEffectPrefab } from "@/widgets/StoryPlayer/engine/rendering/effects/effectPrefab";
import { createEffectSimulation } from "@/widgets/StoryPlayer/engine/rendering/effects/effectSimulation";
import { vec } from "@/widgets/StoryPlayer/engine/rendering/effects/transform";

import { constant, localBurst } from "../helpers/particleFixture";

const input = {
  url: "https://test.invalid/background/pair.avgfx.tar",
  kind: "background" as const,
  fadeMs: 0,
  delayMs: 0,
  durationMs: 0,
  x: 0,
  y: 0,
  rotationX: 0,
  rotationY: 0,
  rotationZ: 0,
  layer: 1,
};

// A non-drawing parent and a visible child share a prefab, never a particle buffer.
function pair(
  mode:
    | "disabled"
    | "none"
    | "empty"
    | "passive"
    | "unsupported"
    | "linked"
    | "delayed"
    | "trail"
    | "tailOnly"
    | "visible"
    | "missing",
  delay = 0,
) {
  const objects: { type: string; data: unknown }[] = [];
  const add = (type: string, data: unknown) => ({
    $ref: objects.push({ type, data }) - 1,
  });
  const material = add("Material", {
    m_Shader: add("Shader", { m_Name: "Torappu/Particles/Additive" }),
    m_SavedProperties: { m_TexEnvs: [], m_Colors: [], m_Floats: [] },
  });
  const transform = {
    m_LocalPosition: vec(),
    m_LocalScale: vec(1, 1, 1),
    m_LocalRotation: { ...vec(), w: 1 },
  };
  const renderer = {
    m_Enabled: true,
    m_SortingOrder: 1,
    m_Materials: [material],
    m_Pivot: vec(),
    m_Flip: vec(0.5, 0.5),
    m_RenderMode: 0,
    m_RenderAlignment: 0,
    m_SortMode: 2,
  };
  const object = (name: string, refs: { $ref: number }[]) =>
    add("GameObject", {
      m_Name: name,
      m_IsActive: true,
      m_Component: refs.map((component) => ({ component })),
    });
  const child = localBurst();
  child.InitialModule.maxNumParticles = 2;
  child.EmissionModule.m_Bursts[0].countCurve = constant(2);
  const link = { ...transform, m_Children: [], m_GameObject: { $ref: -1 } };
  const childTransform = add("Transform", link);
  const childParticle = add("ParticleSystem", child);
  link.m_GameObject = object("child", [
    childTransform,
    childParticle,
    add("ParticleSystemRenderer", renderer),
  ]);
  const parent = localBurst();
  parent.InitialModule.maxNumParticles = 10;
  if (mode === "linked") {
    parent.SubModule = {
      subEmitters: [
        { emitter: null, type: 0, emitProbability: 1 },
        { emitter: childParticle, type: 0, emitProbability: 1 },
      ],
    };
    parent.startDelay = constant(1 / 32);
    parent.EmissionModule.m_Bursts[0].countCurve = constant(2);
    child.InitialModule.maxNumParticles = 4;
  }
  if (mode === "tailOnly") {
    parent.ForceModule = {
      x: constant(12),
      y: constant(0),
      z: constant(0),
      inWorldSpace: false,
      randomizePerFrame: false,
    };
    parent.TrailModule = {
      mode: 0,
      ratio: 1,
      worldSpace: false,
      ribbonCount: 1,
      textureMode: 0,
      dieWithParticles: true,
      minVertexDistance: 0,
      lifetime: constant(1),
      sizeAffectsLifetime: false,
      sizeAffectsWidth: true,
      inheritParticleColor: true,
      widthOverTrail: constant(1),
      colorOverLifetime: parent.InitialModule.startColor,
      colorOverTrail: parent.InitialModule.startColor,
    };
  }
  const particle = add(
    "ParticleSystem",
    mode === "passive"
      ? { ...parent, EmissionModule: undefined }
      : mode === "unsupported"
        ? { ...parent, CollisionModule: {} }
        : mode === "linked" || mode === "trail"
          ? { ...parent, TrailModule: {} }
          : parent,
  );
  const root = object("root", [
    add("Transform", { ...transform, m_Children: [childTransform] }),
    add("MonoBehaviour", {
      m_Enabled: 1,
      m_Script: add("MonoScript", { m_ClassName: "AVGEffectItem" }),
      _particleSystemList: [particle],
      _fadeType: 2,
    }),
    add("MonoBehaviour", {
      m_Enabled: 1,
      m_Script: add("MonoScript", { m_ClassName: "FxDelay" }),
      _delayTime: delay,
    }),
    ...(mode === "delayed"
      ? [
          add("MonoBehaviour", {
            m_Enabled: 1,
            m_Script: add("MonoScript", { m_ClassName: "ParticleEffect" }),
            _subFXDelayConfigs: [
              { transform: childTransform, delayTime: 1 / 16 },
            ],
          }),
        ]
      : []),
    ...(mode === "missing"
      ? []
      : [
          add("ParticleSystemRenderer", {
            ...renderer,
            m_SortingOrder: -1,
            m_Enabled:
              mode === "trail" ||
              mode === "tailOnly" ||
              mode === "visible" ||
              mode === "none" ||
              mode === "empty",
            m_RenderMode: mode === "none" || mode === "tailOnly" ? 5 : 0,
            m_Materials:
              mode === "empty"
                ? []
                : mode === "tailOnly"
                  ? [null, material]
                  : [material],
          }),
        ]),
    particle,
  ]);
  const prefab = readEffectPrefab(
    { objects, root: root.$ref, schemaVersion: 1, key: "background/pair" },
    input.url,
  );
  return {
    ...prefab,
    textures: new Map(),
    masks: new Map(),
    meshes: new Map(),
    destroy() {},
  };
}

it.each([
  ["disabled", 1],
  ["none", 1],
  ["empty", 1],
  ["missing", 0],
] as const)(
  "simulates a parent with %s renderer without allocating a draw",
  (mode, rank) => {
    const prefab = pair(mode);
    const sim = createEffectSimulation(input, prefab);
    expect(prefab.nodes[0].draws).toHaveLength(0);
    sim.advanceTime(1 / 32, { capacity: 0.25 });
    expect(sim.nodes[0].particle?.capacity).toBe(2);
    expect(sim.nodes[0].particle?.emitter?.particles).toHaveLength(1);
    expect(sim.nodes[1].particle?.emitter?.particles).toHaveLength(2);
    expect(prefab.ranks.get(1)).toBe(rank);
    const root = new Container();
    onTestFinished(() => root.destroy({ children: true }));
    const playback = instantiateEffect(input, prefab, root);
    playback.advanceTime(1 / 32);
    playback.draw();
    expect(root.children).toHaveLength(1);
    expect(root.children[0].visible).toBe(true);
  },
);

it("holds capacity per instance even without an EmissionModule", () => {
  const prefab = pair("passive");
  const first = createEffectSimulation(input, prefab);
  const second = createEffectSimulation(input, prefab);
  first.advanceTime(1 / 32, { capacity: 0.25 });
  second.advanceTime(1 / 32);
  expect(first.nodes[0].particle?.emitter).toBeUndefined();
  expect(first.nodes[0].particle?.capacity).toBe(2);
  expect(second.nodes[0].particle?.capacity).toBe(10);
  expect(first.nodes[1].particle?.capacity).toBe(2);
  expect(first.nodes[1].particle?.emitter?.particles[0]).not.toBe(
    second.nodes[1].particle?.emitter?.particles[0],
  );
});

it("retains the missing module of an undrawn parent without silently running a partial simulation", () => {
  const prefab = pair("unsupported");
  expect(prefab.nodes[0].particle).toMatchObject({
    mode: "unsupported",
    reason: "CollisionModule",
  });
  const sim = createEffectSimulation(input, prefab);
  sim.advanceTime(1 / 32);
  expect(sim.nodes[0].particle?.emitter).toBeUndefined();
  expect(sim.nodes[1].particle?.emitter?.particles).toHaveLength(2);
});

it("delays the hidden emitter with its hierarchy and applies the whole activation frame", () => {
  const sim = createEffectSimulation(input, pair("disabled", 1 / 16));
  sim.advanceTime(1 / 32);
  expect(sim.nodes[0].particle?.emitter?.particles).toHaveLength(0);
  sim.advanceTime(1 / 32);
  const particles = sim.nodes[0].particle!.emitter!.particles;
  expect(particles).toHaveLength(1);
  expect(particles[0].agePercent).toBeCloseTo((1e-6 * 100) / 32, 10);
  sim.advanceTime(1 / 32);
  expect(particles[0].agePercent).toBeCloseTo(100 / 32, 4);
});

it("reuses the completed frame for additional draws without advancing or consuming randomness", () => {
  const root = new Container();
  onTestFinished(() => root.destroy({ children: true }));
  const instance = instantiateEffect(input, pair("visible"), root);
  instance.advanceTime(1 / 32);
  const random = vi.spyOn(Math, "random");
  onTestFinished(() => random.mockRestore());
  const read = () =>
    root.children.map((child) => {
      const geometry = (child as Mesh).geometry;
      return [Array.from(geometry.positions), Array.from(geometry.uvs)];
    });
  instance.draw();
  const first = read();
  expect(first[0][0].some((n) => n !== 0)).toBe(true);
  instance.draw();
  expect(read()).toEqual(first);
  expect(random).not.toHaveBeenCalled();
});

it("releases an instance once and ignores subsequent updates without destroying the shared prefab", () => {
  const prefab = pair("visible");
  const unload = vi.spyOn(prefab, "destroy");
  const root = new Container();
  const instance = instantiateEffect(input, prefab, root);
  const destroy = vi.spyOn(root, "destroy");
  instance.advanceTime(1 / 32);
  instance.requestExit(100);
  instance.advanceTime(0.1);
  expect(instance.finished).toBe(true);
  instance.dispose();
  instance.dispose();
  instance.advanceTime(1 / 32);
  instance.draw();
  expect(destroy).toHaveBeenCalledTimes(1);
  expect(unload).not.toHaveBeenCalled();
});

it("binds Birth by component reference, retaining an undrawn parent's visual limitation", () => {
  const prefab = pair("linked");
  expect(prefab.nodes[0].particle).toMatchObject({
    mode: "simulate",
    visualGap: "TrailModule",
  });
  expect(() => pair("trail")).toThrow("TrailModule");
  const sim = createEffectSimulation(input, prefab);
  const child = sim.nodes[1].particle!.emitter!;
  expect(child.linked).toBe(true);
  sim.advanceTime(1 / 32);
  expect(child.totalBorn).toBe(0);
  sim.advanceTime(1 / 32);
  expect(child.totalBorn).toBe(4);
  expect(child.pendingRequests).toBe(0);

  const root = new Container();
  onTestFinished(() => root.destroy({ children: true }));
  const playback = instantiateEffect(input, prefab, root);
  expect(root.children).toHaveLength(1);
  const mesh = root.children[0] as Mesh;
  playback.advanceTime(1 / 32);
  playback.draw();
  expect(mesh.visible).toBe(false);
  playback.advanceTime(1 / 32);
  playback.draw();
  expect(mesh.visible).toBe(true);
  // Two simultaneous sources each contribute two quads to the same batch.
  expect(mesh.geometry.positions).toHaveLength(4 * 4 * 2);
  expect(mesh.geometry.positions.slice(24).some((n) => n !== 0)).toBe(true);
});

it("resolves ParticleEffect delays even when the child appears after the script", () => {
  const sim = createEffectSimulation(input, pair("delayed"));
  sim.advanceTime(1 / 32);
  expect(sim.nodes[1].particle!.emitter!.totalBorn).toBe(0);
  sim.advanceTime(1 / 32);
  expect(sim.nodes[1].particle!.emitter!.totalBorn).toBe(2);
});

it("draws only the trail material when the particle body uses RenderMode.None", () => {
  const prefab = pair("tailOnly");
  expect(prefab.nodes[0].draws).toHaveLength(0);
  expect(prefab.nodes[0].particleTrail?.renderer.m_RenderMode).toBe(5);
  const root = new Container();
  const playback = instantiateEffect(input, prefab, root);
  onTestFinished(() => playback.dispose());
  expect(root.children).toHaveLength(2);
  const trail = root.children[0] as Mesh;
  playback.advanceTime(1 / 32);
  playback.draw();
  expect(trail.visible).toBe(false);
  for (let i = 0; i < 4; i++) playback.advanceTime(1 / 32);
  playback.draw();
  expect(trail.visible).toBe(true);
  expect(trail.geometry.indices.length).toBe(24);
  const vertices = Array.from(trail.geometry.positions);
  expect(vertices.every(Number.isFinite)).toBe(true);
  expect(vertices.some((x) => x !== 0)).toBe(true);
  playback.draw();
  expect(Array.from(trail.geometry.positions)).toEqual(vertices);
});
