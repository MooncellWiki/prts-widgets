import { Assets, Container, type Mesh } from "pixi.js";
import { expect, it, onTestFinished, vi } from "vitest";

import {
  LayerGraph,
  setSceneDepth,
} from "@/engines/story-player/rendering/core/LayerGraph";
import {
  property,
  propertyId,
  type Clip,
} from "@/engines/story-player/rendering/effects/animation";
import type { EffectAsset } from "@/engines/story-player/rendering/effects/effectAsset";
import { instantiateEffect } from "@/engines/story-player/rendering/effects/effectInstance";
import {
  bindParticle,
  readEffectPrefab,
} from "@/engines/story-player/rendering/effects/effectPrefab";
import { createEffectSimulation } from "@/engines/story-player/rendering/effects/effectSimulation";
import {
  geometryBatch,
  paint,
} from "@/engines/story-player/rendering/effects/material";
import { proceduralBoundsCenter } from "@/engines/story-player/rendering/effects/particleBounds";
import {
  curveIntegral,
  curveRange,
} from "@/engines/story-player/rendering/effects/particleCurveRange";
import { createParticleEmitter } from "@/engines/story-player/rendering/effects/particleEmitter";
import {
  colorByte,
  createCurveSampler,
  particleCapacity,
  prepareLifetimeColor,
  readParticleSystem,
  sample,
  sampleColor,
  unsupportedModule,
  type ColorCurve,
  type Curve,
  type Gradient,
  type ParticleSystem,
} from "@/engines/story-player/rendering/effects/particleModules";
import * as noise from "@/engines/story-player/rendering/effects/particleNoise";
import * as particleRandom from "@/engines/story-player/rendering/effects/particleRandom";
import { createParticleSystem } from "@/engines/story-player/rendering/effects/particleSystem";
import { createParticleRenderer } from "@/engines/story-player/rendering/effects/particleSystemRenderer";
import {
  euler,
  hierarchyScale,
  sortInverse,
  vec,
  world,
} from "@/engines/story-player/rendering/effects/transform";
import { BattleEffectView } from "@/engines/story-player/rendering/panels/BattleEffectView";
import type { BattleEffectInput } from "@/engines/story-player/types";

import {
  constant,
  burstSettings,
  localBurst,
} from "../helpers/particleFixture";

function burst(settings = burstSettings()) {
  return createParticleSystem(settings, () => ({
    position: vec(),
    transformVector: (v) => v,
  }));
}

// Geometry and sorting fixtures specify only the birth attributes they need.
const { createParticleRandom } = particleRandom;
function mockBirths(...samples: Partial<particleRandom.BirthSamples>[]) {
  const spy = vi
    .spyOn(particleRandom, "createParticleRandom")
    .mockImplementationOnce((system) => {
      const rng = createParticleRandom(system);
      return {
        ...rng,
        birth: (index) => ({ ...rng.birth(index), ...samples[index] }),
      };
    });
  onTestFinished(() => spy.mockRestore());
}

function emitter(position = vec(), angles = vec()) {
  const local = { position, rotation: euler(angles), scale: vec(1, 1, 1) };
  return { local, world: world(local), activeInHierarchy: true };
}

function particleFixture(
  node: ReturnType<typeof emitter>,
  system: ParticleSystem,
  renderer: Parameters<typeof createParticleRenderer>[1],
) {
  const simulation = createParticleEmitter(node, system);
  const view = createParticleRenderer(simulation.frame, renderer);
  return {
    ...view,
    frame: simulation.frame,
    advanceTime(seconds: number, capacity?: number) {
      simulation.advanceTime(seconds, capacity);
      view.prepare?.();
    },
  };
}

function drawBurst(particles: ReturnType<typeof particleFixture>) {
  const root = new Container();
  const batch = geometryBatch(
    root,
    { textures: new Map(), masks: new Map() },
    { shader: "Additive", maps: {}, colors: {}, floats: {} },
    1,
    particles.vertexCount,
    particles.indices,
  );
  const uv = { sx: 1, sy: 1, x: 0, y: 0 };
  const style = {
    tint: [1, 1, 1, 1],
    main: uv,
    mask: uv,
    threshold: -1,
    width: 1,
  };
  return {
    root,
    batch,
    frame: particles.frame,
    draw: () => particles.draw(batch, style),
    advance(seconds: number, capacity?: number) {
      particles.advanceTime(seconds, capacity);
      particles.draw(batch, style);
    },
  };
}

const stretch = {
  m_Pivot: vec(),
  m_Flip: vec(),
  m_LengthScale: 1,
  m_RenderMode: 1,
  m_RenderAlignment: 0,
  m_SortMode: 0,
};
const billboard = { ...stretch, m_RenderMode: 0 };

function drawBesideMesh(particles: ReturnType<typeof particleFixture>) {
  const { root, batch, advance } = drawBurst(particles);
  const layers = new LayerGraph();
  layers.attach(new Container());
  layers.battleEffects.addChild(root);
  const other = root.addChild(new Container({ zIndex: batch.mesh.zIndex }));
  layers.sceneDraw.attach(other, batch.mesh);
  onTestFinished(() => layers.world.destroy({ children: true }));
  return {
    batch,
    advance,
    order(meshZ = 0) {
      setSceneDepth(other, meshZ);
      layers.sceneDraw.sortRenderLayerChildren();
      return layers.sceneDraw.renderLayerChildren
        .filter((draw) => draw.parent === root)
        .map((draw) => (draw === other ? "mesh" : "particles"));
    },
  };
}

it("projects a stretched quad and preserves alpha above one through the vertex buffer", () => {
  const particles = particleFixture(
    emitter(vec(), vec(0, 90)),
    burstSettings(),
    { ...stretch, m_LengthScale: -2 },
  );
  const { root, batch, advance } = drawBurst(particles);
  advance(0.06);
  const { geometry } = batch.mesh;
  expect(batch.mesh.blendMode).toBe("add");
  expect(Array.from(geometry.positions, Math.round)).toEqual([
    3, -50, 203, -50, 203, 50, 3, 50,
  ]);
  expect(Array.from(geometry.uvs)).toEqual([0, 1, 1, 1, 1, 0, 0, 0]);
  expect(geometry.getBuffer("aTint").data[3]).toBeCloseTo((2 * 190) / 255, 6);
  advance(0.02);
  expect(batch.mesh.visible).toBe(false);
  root.destroy({ children: true });
});

it("applies the burst birth fraction on the first positive step only", () => {
  const system = burst();
  system.advanceTime(0);
  expect(system.particles).toHaveLength(0);
  system.advanceTime(1 / 60);
  const particle = system.particles[0];
  expect(particle.position.z).toBeCloseTo(1e-6 / 60, 12);
  expect(particle.agePercent / 100).toBeCloseTo(1e-6 / 60 / 0.04, 10);
  expect(particle.color.a).toBe(0);

  system.advanceTime(1 / 60);
  expect(particle.position.z).toBeCloseTo(Math.fround(1 / 60) * (1 + 1e-6), 12);
});

it("ages the burst for the full second substep of a 50 ms frame", () => {
  const system = burst();
  system.advanceTime(0.05);
  const particle = system.particles[0];
  expect(particle.alive).toBe(true);
  const age = Math.fround(0.025) * (1 + 1e-6);
  expect(particle.position.z).toBeCloseTo(age, 12);
  // 2801 SimulateParticles stores 62.50006103515625% after these two steps.
  expect(particle.agePercent).toBe(62.50006103515625);
  expect(particle.color.a).toBe(158 / 255);

  system.advanceTime(0.016);
  expect(particle.alive).toBe(false);
});

it("waits for a positive interval after the serialized start delay expires", () => {
  const settings = burstSettings();
  settings.startDelay = constant(Math.fround(0.03));
  const system = burst(settings);
  system.advanceTime(0.03);
  expect(system.particles).toHaveLength(0);
  system.advanceTime(0.01);
  expect(system.particles[0].position.z).toBeCloseTo(1e-8, 12);
});

// Update1Incremental, PC 2801. At unit speed Z measures particle age in seconds.
it.each([
  { delay: 30, frames: [60], age: 0.00000003 },
  { delay: 30, frames: [62], age: 0.031 },
  { delay: 30, frames: [10, 70], age: 0.04666667 },
  { delay: 90, frames: [125], age: 0.03125 },
])(
  "consumes a $delay ms delay within full-frame substeps for $frames ms",
  ({ delay, frames, age }) => {
    const settings = burstSettings();
    settings.startDelay = constant(delay / 1000);
    settings.InitialModule.startLifetime = constant(1);
    const system = burst(settings);
    for (const ms of frames) system.advanceTime(ms / 1000);
    expect(system.particles[0].position.z).toBeCloseTo(age, 8);
  },
);

it("expires a 40 ms particle during the two full steps after its delayed birth", () => {
  const settings = burstSettings();
  settings.startDelay = constant(0.03);
  const system = burst(settings);
  system.advanceTime(0.01);
  expect(system.particles).toHaveLength(0);
  system.advanceTime(0.07);
  expect(system.particles[0].alive).toBe(false);
});

// scrollSpeed from the 2801 straight slash emitters (m_PreInfinity = 2).
const scrollCurve: Curve = {
  ...constant(1),
  minMaxState: 1,
  maxCurve: {
    m_Curve: [
      {
        time: 0.394050598,
        value: 0.010154724,
        inSlope: 0,
        outSlope: 0,
        weightedMode: 0,
      },
      { time: 1, value: 0.258885175, inSlope: 0, outSlope: 0, weightedMode: 0 },
    ],
  },
};

it("holds the first scroll key before its time and interpolates inside the curve", () => {
  expect(sample(scrollCurve, 0)).toBeCloseTo(0.010154724, 8);
  expect(sample(scrollCurve, 0.35)).toBeCloseTo(0.010154724, 8);
  expect(sample(scrollCurve, 0.5)).toBeCloseTo(0.0303081, 7);
});

function noiseSettings(strength: Curve, scrollSpeed = constant(0)) {
  return {
    quality: 2,
    octaves: 1,
    separateAxes: false,
    remapEnabled: false,
    strength,
    frequency: 1,
    damping: false,
    scrollSpeed,
    positionAmount: constant(1),
    rotationAmount: constant(0),
    sizeAmount: constant(0),
  };
}

it.each([
  { speed: constant(2), duration: 1, scroll: 0.032 },
  { speed: scrollCurve, duration: 1, scroll: 0.0001624756 },
  { speed: scrollCurve, duration: 0.036, scroll: 0.00048493 },
])(
  "skips noise scroll at birth and samples the end of the next step ($scroll)",
  ({ speed, duration, scroll }) => {
    const settings = burstSettings();
    settings.startDelay = constant(0.03);
    settings.lengthInSec = duration;
    settings.NoiseModule = noiseSettings(constant(1), speed);
    const curl = vi.spyOn(noise, "curlNoise");
    onTestFinished(() => curl.mockRestore());
    const system = burst(settings);
    system.advanceTime(0.016);
    system.advanceTime(0.016);
    system.advanceTime(0.016);
    expect(curl).toHaveBeenCalledTimes(2);
    expect(curl.mock.calls[0][2]).toBe(0);
    expect(curl.mock.calls[1][2]).toBeCloseTo(scroll, 8);
  },
);

it("samples cone volume depth before applying the shape transform", () => {
  const settings = burstSettings();
  settings.ShapeModule = {
    ...settings.ShapeModule!,
    type: 8,
    length: 6,
    m_Scale: vec(0, 1, 2),
    m_Rotation: vec(0, 90),
    m_Position: vec(1, 2, 3),
  };
  expect(unsupportedModule(settings)).toBeUndefined();
  mockBirths({ shapeC: 0.5 });
  const system = burst(settings);
  system.advanceTime(0.016);
  const { position, velocity } = system.particles[0];
  expect(position.x).toBeCloseTo(7);
  expect(position.y).toBeCloseTo(2);
  expect(position.z).toBeCloseTo(3);
  expect(velocity.x).toBeCloseTo(1);
  expect(velocity.z).toBeCloseTo(0);
});

it("normalizes the cone direction after collapsing a shape axis", () => {
  const settings = burstSettings();
  Object.assign(settings.ShapeModule!, {
    type: 8,
    angle: 30,
    m_Scale: vec(0, 1, 1),
  });
  mockBirths({ shapeA: 0, shapeB: 0 });
  const system = burst(settings);
  system.advanceTime(0.016);
  expect(system.particles[0].velocity).toEqual(vec(0, 0, 1));
});

it("scales the entire local trajectory and quad with the current emitter, excluding parent scale", () => {
  const settings = burstSettings();
  settings.moveWithTransform = 0;
  settings.ShapeModule!.m_Position = vec(0, 0, 1);
  settings.InitialModule.startSpeed = constant(10);
  settings.InitialModule.startSize = constant(0.3);
  const node = emitter(vec(), vec(0, 90));
  const parent = world({ ...emitter().local, scale: vec(7, 7, 7) });
  // avg_daoguang_zhixian_01_small/lizi
  node.local.scale = vec(0.4008517, 0.4008517, 0.4008517);
  node.world = world(node.local, parent);
  const { root, batch, advance } = drawBurst(
    particleFixture(node, settings, stretch),
  );
  const { positions } = batch.mesh.geometry;
  advance(0.016);
  const start = positions[0];
  expect(start).toBeCloseTo(40.08517, 4);
  advance(0.016);
  expect(positions[0] - start).toBeCloseTo(6.41363, 4);

  node.local.scale = vec(2, 3, 4);
  node.world = world(node.local, parent);
  advance(0);
  expect(Array.from(positions, Math.round)).toEqual([
    464, 60, 404, 60, 404, -60, 464, -60,
  ]);
  root.destroy({ children: true });
});

it("transforms local velocity before projecting the stretch direction", () => {
  const settings = burstSettings();
  settings.moveWithTransform = 0;
  settings.ShapeModule!.m_Rotation = vec(0, (Math.asin(0.6) * 180) / Math.PI);
  Object.assign(settings.InitialModule, {
    startSpeed: constant(10),
    size3D: true,
    startSize: constant(0.3),
    startSizeY: constant(0.4),
  });
  const node = emitter();
  node.local.scale = vec(2, 3, 4);
  node.world = world(node.local);
  const { root, batch, advance } = drawBurst(
    particleFixture(node, settings, stretch),
  );
  advance(0.016);
  advance(0.016);
  // PC 2801 stretch vertices with local velocity (6, 0, 8).
  const { positions } = batch.mesh.geometry;
  expect(positions[0]).toBeCloseTo(19.2, 4);
  expect(positions[1]).toBeCloseTo(60, 4);
  expect(positions[2]).toBeCloseTo(-8.88987, 4);
  root.destroy({ children: true });
});

it.each([
  {
    name: "ConeVolume",
    shape: {
      ...burstSettings().ShapeModule!,
      type: 8,
      radius: { value: 0.5 },
      length: 7,
      m_Position: vec(0, 1, 0),
      m_Scale: vec(0, 1, 1),
    },
    x: 6.4,
    y: 300,
  },
  { name: "no Shape", shape: undefined, x: 1.6, y: 0 },
])("captures world-space scale at emission with $name", ({ shape, x, y }) => {
  const settings = { ...burstSettings(), ShapeModule: shape };
  mockBirths({ shapeA: 0, shapeC: 0 });
  const node = emitter(vec(), vec(0, 90));
  node.local.scale = vec(2, 3, 4);
  node.world = world(node.local);
  const { root, batch, advance } = drawBurst(
    particleFixture(node, settings, billboard),
  );
  advance(0.016);
  node.local.scale = vec(1, 1, 1);
  node.world = world(node.local);
  advance(0.016);
  // A world burst retains its initial position and velocity after rescaling.
  const p = batch.mesh.geometry.positions;
  expect((p[0] + p[4]) / 2).toBeCloseTo(x, 4);
  expect((p[1] + p[5]) / 2).toBeCloseTo(-y, 4);
  root.destroy({ children: true });
});

it("projects a local blade from its pivot and follows the animated rotation without re-emitting", () => {
  const settings = burstSettings();
  delete settings.ShapeModule;
  settings.moveWithTransform = 0;
  settings.InitialModule.size3D = true;
  settings.InitialModule.startSize = constant(2);
  settings.InitialModule.startSpeed = constant(0);
  expect(unsupportedModule(settings)).toBeUndefined();
  const node = emitter(vec(10, 20));
  const particles = particleFixture(node, settings, {
    ...billboard,
    m_RenderAlignment: 2,
    m_Pivot: vec(0.5, 0),
  });
  const { root, batch, advance } = drawBurst(particles);
  advance(0.01);
  const { geometry } = batch.mesh;
  expect(Array.from(geometry.positions, Math.round)).toEqual([
    10, -70, 210, -70, 210, 30, 10, 30,
  ]);
  node.world = emitter(vec(30, 40), vec(0, 0, 90)).world;
  advance(0.01);
  expect(Array.from(geometry.positions, Math.round)).toEqual([
    -20, -40, -20, -240, 80, -240, 80, -40,
  ]);
  expect(geometry.getBuffer("aTint").data[3]).toBeCloseTo((2 * 63) / 255, 6);
  // Local billboard rotation precedes the quad job's projected X/Z scales.
  node.local.scale = vec(2, 3, 4);
  advance(0);
  expect(Array.from(geometry.positions, Math.round)).toEqual([
    -70, -40, -70, -840, 130, -840, 130, -40,
  ]);
  expect(root.children).toHaveLength(1);
  root.destroy({ children: true });
});

it("projects a Local billboard's Z pivot along its rotated normal using the original width", () => {
  const settings = burstSettings();
  settings.moveWithTransform = 0;
  settings.InitialModule.startSpeed = constant(0);
  settings.InitialModule.size3D = true;
  settings.InitialModule.startSize = constant(2);
  const { root, batch, advance } = drawBurst(
    particleFixture(emitter(vec(), vec(0, -60)), settings, {
      ...billboard,
      m_RenderAlignment: 2,
      m_Pivot: vec(0.5, 0, 1),
    }),
  );
  advance(0.016);
  const { positions } = batch.mesh.geometry;
  expect(positions[0]).toBeCloseTo(-173.20508, 4);
  expect(positions[1]).toBeCloseTo(-50);
  expect(positions[2]).toBeCloseTo(-73.20508, 4);
  root.destroy({ children: true });
});

it.each([
  {
    size: vec(13, 1),
    scale: vec(1, 1, 1),
    left: 330,
    right: 970,
    top: -24.61538,
  },
  { size: vec(0.5, 1), scale: vec(2, 3, 4), left: -30, right: 130, top: -320 },
  { size: vec(5, 1), scale: vec(1, 1, 1), left: 0, right: 500, top: -50 },
  { size: vec(), scale: vec(1, 1, 1), left: 0, right: 0, top: 0 },
])(
  "limits billboard size around its original center for $size",
  ({ size, scale, left, right, top }) => {
    const settings = burstSettings();
    settings.InitialModule.startSpeed = constant(0);
    settings.InitialModule.size3D = true;
    settings.InitialModule.startSize = constant(size.x);
    settings.InitialModule.startSizeY = constant(size.y);
    const node = emitter();
    node.local.scale = scale;
    node.world = world(node.local);
    const { root, batch, advance } = drawBurst(
      particleFixture(node, settings, {
        ...billboard,
        m_Pivot: vec(0.5, 0),
        m_MinParticleSize: 0.25,
        m_MaxParticleSize: 0.5,
      }),
    );
    advance(0.016);
    const { positions } = batch.mesh.geometry;
    expect(positions[0]).toBeCloseTo(left, 4);
    expect(positions[1]).toBeCloseTo(top, 4);
    expect(positions[2]).toBeCloseTo(right, 4);
    expect(positions[5]).toBeCloseTo(-top, 4);
    root.destroy({ children: true });
  },
);

it("captures the world position at emission and keeps a View billboard facing the camera", () => {
  const settings = burstSettings();
  settings.startDelay = constant(0.02);
  const node = emitter();
  const particles = particleFixture(node, settings, billboard);
  const { root, batch, advance } = drawBurst(particles);
  advance(0.01);
  expect(batch.mesh.visible).toBe(false);
  node.world = emitter(vec(30, 40), vec(0, 0, 90)).world;
  advance(0.015);
  expect(batch.mesh.visible).toBe(true);
  node.world = emitter().world;
  advance(0.01);
  expect(Array.from(batch.mesh.geometry.positions, Math.round)).toEqual([
    -20, -90, 80, -90, 80, 10, -20, 10,
  ]);
  root.destroy({ children: true });
});

// PC 2801 UpdateBounds (0xAD7C30) can bound the whole local trajectory.
// A one-second flight at ±2 units/s has its center at ±100 px from frame one.
it.each([
  { speed: 2, meshZ: 50, expected: ["particles", "mesh"] },
  { speed: -2, meshZ: -50, expected: ["mesh", "particles"] },
])(
  "sorts a local billboard by its procedural bounds at speed $speed",
  ({ speed, meshZ, expected }) => {
    const s = localBurst();
    s.InitialModule.startSpeed = constant(speed);
    expect(unsupportedModule(s)).toBeUndefined();
    const { advance, order } = drawBesideMesh(
      particleFixture(emitter(), s, billboard),
    );
    advance(0.016);
    expect(order(meshZ)).toEqual(expected);
  },
);

it.each([
  { space: 0, stopAction: 0, depth: 6.6 },
  { space: 0, stopAction: 1, depth: -7 },
  { space: 1, stopAction: 0, depth: -7 },
])(
  "sorts Stretch in space $space with stopAction=$stopAction",
  ({ space, stopAction, depth }) => {
    const settings = burstSettings();
    settings.moveWithTransform = space;
    settings.stopAction = stopAction;
    settings.InitialModule.startSize = constant(0.3);
    settings.SizeModule = {
      separateAxes: true,
      curve: constant(0.1),
      y: constant(2),
    };
    const node = emitter(
      vec(0, 0, 5),
      vec(0, (Math.asin(0.6) * 180) / Math.PI),
    );
    const { advance, order } = drawBesideMesh(
      particleFixture(node, settings, stretch),
    );
    advance(0.016);
    // Travel midpoint at 5 + 0.8 * 2 px, or live tail midpoint at 5 - 0.8 * 15 px.
    expect(order(depth - 0.01)).toEqual(["particles", "mesh"]);
    expect(order(depth + 0.01)).toEqual(["mesh", "particles"]);
  },
);

it.each([
  { fudge: 0, depth: 30 },
  { fudge: -100, depth: -9970 },
])(
  "applies sortingFudge $fudge in world units to same-order draws",
  ({ fudge, depth }) => {
    // main_14-11_end: spark_add_02 and the blade's d3 share a sorting order.
    const node = emitter(vec(0, 0, 30), vec(0, 90));
    const { advance, order } = drawBesideMesh(
      particleFixture(node, burstSettings(), {
        ...stretch,
        m_SortingFudge: fudge,
      }),
    );
    advance(0.016);
    expect(order(depth - 0.01)).toEqual(["particles", "mesh"]);
    expect(order(depth + 0.01)).toEqual(["mesh", "particles"]);
  },
);

it.each([
  { limit: undefined, depth: -10 },
  {
    limit: {
      separateAxis: false,
      dampen: 1,
      drag: constant(0),
      magnitude: constant(1),
    },
    depth: 15,
  },
])(
  "sorts a rotated cone at depth $depth based on its velocity limit",
  ({ limit, depth }) => {
    const settings = burstSettings();
    settings.moveWithTransform = 0;
    settings.InitialModule.maxNumParticles = 3;
    settings.EmissionModule.m_Bursts[0].countCurve = constant(3);
    settings.InitialModule.startSpeed = constant(0);
    settings.ShapeModule!.radius.value = 1;
    settings.ShapeModule!.radiusThickness = 0;
    settings.ClampVelocityModule = limit;
    // Azimuths of +X, +Y, -X on the rim of the cone.
    mockBirths({ shapeA: 0 }, { shapeA: 0.25 }, { shapeA: 0.5 });
    const node = emitter(vec(0, 0, -10), vec(45, 45));
    const { advance, order } = drawBesideMesh(
      particleFixture(node, settings, billboard),
    );
    advance(0.016);
    // The full cone is centered on the emitter. Only the dynamic path uses
    // the three live particles' center (0, 0.5, 0), which projects to +15 px.
    expect(order(depth - 0.01)).toEqual(["particles", "mesh"]);
    expect(order(depth + 0.01)).toEqual(["mesh", "particles"]);
  },
);

// 2801 ShapeModule::CalculateProceduralBounds (0xF0BF90) and local force.
// Only the two-constant speed range has a nonzero minimum travel.
it.each([
  { speed: constant(2), depth: 1048.50235 },
  {
    speed: { ...constant(2), minMaxState: 3 as const, minScalar: 1 },
    depth: 1013.14697,
  },
])("sorts a transformed ConeVolume at depth $depth", ({ speed, depth }) => {
  const s = burstSettings();
  s.moveWithTransform = 0;
  Object.assign(s.ShapeModule!, {
    type: 8,
    radius: { value: 1 },
    angle: 30,
    length: 2,
    m_Position: vec(0, 0, 5),
    m_Rotation: vec(0, 45),
    m_Scale: vec(2, 3, 4),
  });
  s.InitialModule.startSpeed = speed;
  s.InitialModule.startLifetime = {
    ...constant(1),
    minMaxState: 3,
    minScalar: 2,
  };
  s.ForceModule = {
    inWorldSpace: false,
    randomizePerFrame: false,
    x: constant(0),
    y: constant(0),
    z: { ...constant(3), minMaxState: 3, minScalar: -1 },
  };
  expect(unsupportedModule(s)).toBeUndefined();
  const { advance, order } = drawBesideMesh(
    particleFixture(emitter(), s, billboard),
  );
  advance(0.016);
  expect(order(depth - 0.01)).toEqual(["particles", "mesh"]);
  expect(order(depth + 0.01)).toEqual(["mesh", "particles"]);
});

it("keeps a delayed particle batch in the layer and reorders it as it crosses another draw at the same order", () => {
  const settings = burstSettings();
  settings.moveWithTransform = 0;
  settings.startDelay = constant(0.01);
  settings.InitialModule.startSpeed = constant(0);
  const node = emitter(vec(0, 0, 10));
  const particles = particleFixture(node, settings, billboard);
  const { batch, advance, order } = drawBesideMesh(particles);
  advance(0.005);
  expect(batch.mesh.visible).toBe(false);
  advance(0.01);
  expect(order()).toEqual(["particles", "mesh"]);
  node.world = emitter(vec(0, 0, -10)).world;
  advance(0.01);
  expect(order()).toEqual(["mesh", "particles"]);
  node.activeInHierarchy = false;
  advance(0.02);
  node.activeInHierarchy = true;
  advance(0.005);
  expect(batch.mesh.visible).toBe(false);
  advance(0.01);
  expect(batch.mesh.visible).toBe(true);
  expect(order()).toEqual(["mesh", "particles"]);
});

function drawParticle(
  node: ReturnType<typeof emitter>,
  s: ParticleSystem,
  renderer: Parameters<typeof particleFixture>[2],
) {
  const draw = drawBurst(particleFixture(node, s, renderer));
  onTestFinished(() => draw.root.destroy({ children: true }));
  return draw;
}

// Update1b -> Update1Incremental -> StartModules, 0xAD7530 -> 0xAD6F40 -> 0xAD5320.
it.each([
  { ms: 30, space: 1, mode: 0, x: 90, y: 0 },
  { ms: 60, space: 1, mode: 0, x: 75, y: 0 },
  { ms: 90, space: 1, mode: 0, x: 70, y: 0 },
  { ms: 120, space: 1, mode: 0, x: 67.5, y: 0 },
  { ms: 90, space: 1, mode: 2, x: 80, y: -4 },
  { ms: 90, space: 0, mode: 0, x: 90, y: 0 },
])(
  "places a delayed burst on a moving emitter ($ms ms, space $space, mode $mode)",
  ({ ms, space, mode, x, y }) => {
    const s = localBurst();
    s.moveWithTransform = space;
    s.emitterVelocityMode = mode;
    s.InitialModule.customEmitterVelocity = vec(5, 2, 1);
    s.startDelay = constant(0.03);
    const node = emitter();
    const draw = drawParticle(node, s, billboard);
    draw.advance(0.01);
    expect(draw.batch.mesh.visible).toBe(false);
    node.world = emitter(vec(90)).world;
    draw.advance(ms / 1000);
    const p = draw.batch.mesh.geometry.positions;
    expect((p[0] + p[4]) / 2).toBeCloseTo(x, 3);
    expect(-(p[1] + p[5]) / 2).toBeCloseTo(y, 3);
  },
);

it("drops emitter motion history on reactivation during a delay", () => {
  const s = localBurst();
  s.moveWithTransform = 1;
  s.startDelay = constant(0.01);
  const node = emitter();
  const draw = drawParticle(node, s, billboard);
  draw.advance(0.005);
  node.activeInHierarchy = false;
  draw.advance(0.016);
  node.world = emitter(vec(90)).world;
  node.activeInHierarchy = true;
  draw.advance(0.09);
  const p = draw.batch.mesh.geometry.positions;
  expect((p[0] + p[4]) / 2).toBeCloseTo(90, 3);
});

function dippingCurve(): Curve {
  return {
    ...constant(1),
    minMaxState: 1,
    maxCurve: {
      m_Curve: [
        { time: 0, value: 1, inSlope: 0, outSlope: -8, weightedMode: 0 },
        { time: 1, value: 1, inSlope: 8, outSlope: 0, weightedMode: 0 },
      ],
    },
  };
}

function limitedBurst(speed: number) {
  const s = localBurst();
  s.InitialModule.startSpeed = constant(speed);
  s.ClampVelocityModule = {
    separateAxis: false,
    dampen: 1,
    drag: constant(0),
    magnitude: dippingCurve(),
  };
  return s;
}

it("keeps a stationary local billboard finite when the speed limit curve dips below zero", () => {
  const s = limitedBurst(0);
  expect(unsupportedModule(s)).toBeUndefined();
  const draw = drawParticle(emitter(), s, billboard);
  for (let i = 0; i < 6; i++) draw.advance(1 / 32);
  const p = draw.batch.mesh.geometry.positions;
  expect(p[0]).toBeCloseTo(-100);
  draw.advance(1 / 32);
  expect(p.every(Number.isFinite)).toBe(true);
  expect(p[0]).toBeCloseTo(-100);
});

it("reverses a moving particle when the speed limit becomes negative", () => {
  const system = burst(limitedBurst(1));
  for (let i = 0; i < 7; i++) system.advanceTime(1 / 32);
  expect(system.particles[0].velocity.z).toBeCloseTo(-0.0546875, 5);
});

it("clamps a shared size curve after Hermite interpolation", () => {
  // SizeModule::Update, 0xB07BC0. Both keys are positive.
  const s = localBurst();
  s.SizeModule = { curve: dippingCurve(), separateAxes: false, y: constant(1) };
  const system = burst(s);
  system.advanceTime(0.016);
  for (let i = 0; i < 20; i++) system.advanceTime(0.025);
  const p = system.particles[0];
  expect(p.alive).toBe(true);
  expect([p.sizeX, p.sizeY]).toEqual([0, 0]);
});

it("clamps each size factor independently without changing signed curves", () => {
  const s = localBurst();
  s.SizeModule = { separateAxes: true, curve: constant(1.5), y: constant(-1) };
  const system = burst(s);
  system.advanceTime(0.016);
  const p = system.particles[0];
  expect([p.sizeX, p.sizeY]).toEqual([3, 0]);
  expect(sample(s.SizeModule.y)).toBe(-1);
});

it.each([
  {
    sy: 2,
    min: 0.25,
    pivot: 0,
    length: 1,
    scale: vec(1, 1, 1),
    width: 160,
    center: 0,
  },
  {
    sy: 13,
    min: 0,
    pivot: 0,
    length: 1,
    scale: vec(1, 1, 1),
    width: 49.23077,
    center: 0,
  },
  {
    sy: 2,
    min: 0,
    pivot: 0.5,
    length: 1,
    scale: vec(1, 1, 1),
    width: 100,
    center: -50,
  },
  {
    sy: 2,
    min: 0.5,
    pivot: 0.5,
    length: -1,
    scale: vec(2, 4, 3),
    width: 480,
    center: 80,
  },
])(
  "limits stretch width to $width px with center Y=$center",
  ({ sy, min, pivot, length, scale, width, center }) => {
    // PrepareForRender -> 0xE9C7A0 -> 0xEB8A00, 1280 px across at 100 px/unit.
    const s = localBurst();
    s.InitialModule.startSize = constant(1);
    s.InitialModule.startSizeY = constant(sy);
    s.InitialModule.startSpeed = constant(1);
    const node = emitter(vec(), vec(0, 90));
    node.local.scale = scale;
    node.world = world(node.local);
    const draw = drawParticle(node, s, {
      ...stretch,
      m_Pivot: vec(pivot),
      m_LengthScale: length,
      m_MinParticleSize: min,
      m_MaxParticleSize: 0.5,
    });
    draw.advance(0.016);
    const p = draw.batch.mesh.geometry.positions;
    expect(p[0] - p[2]).toBeCloseTo(100 * sy * length * scale.x, 3);
    expect(Math.abs(p[1] - p[7])).toBeCloseTo(width, 3);
    // Pixi screen Y points down, Unity world Y points up.
    expect(-(p[1] + p[7]) / 2).toBeCloseTo(center, 3);
  },
);

it("projects the initial particle Y rotation of a local billboard", () => {
  // RenderJobCommon -> 0xEA4C10 -> 0xEB7310.
  const s = localBurst();
  s.InitialModule.rotation3D = true;
  s.InitialModule.startRotationY = constant(Math.PI / 3);
  expect(unsupportedModule(s)).toBeUndefined();
  const draw = drawParticle(emitter(), s, {
    ...billboard,
    m_RenderAlignment: 2,
    m_Pivot: vec(0.5),
  });
  draw.advance(0.016);
  const p = draw.batch.mesh.geometry.positions;
  expect(p[2] - p[0]).toBeCloseTo(100, 3);
});

it.each([
  { alignment: 0, first: 162.12667, right: 360.13274 },
  { alignment: 2, first: 200.61324, right: 302.96798 },
])(
  "applies three-axis particle rotation before alignment $alignment and scaling",
  ({ alignment, first, right }) => {
    const s = localBurst();
    s.InitialModule.rotation3D = true;
    s.InitialModule.startRotationX = constant(0.37);
    s.InitialModule.startRotationY = constant(-0.61);
    s.InitialModule.startRotation = constant(1.11);
    const node = emitter(vec(), vec(0, 60));
    node.local.scale = vec(2, 4, 3);
    node.world = world(node.local);
    const draw = drawParticle(node, s, {
      ...billboard,
      m_RenderAlignment: alignment,
      m_Pivot: vec(0.4, -0.1, 0.6),
      m_MaxParticleSize: 1.8 / 6.4,
    });
    draw.advance(0.016);
    const p = draw.batch.mesh.geometry.positions;
    expect(p[0]).toBeCloseTo(first, 3);
    expect(p[1]).toBeCloseTo(-198.76395, 3);
    expect(p[2]).toBeCloseTo(right, 3);
    expect(p[3]).toBeCloseTo(252.18163, 3);
  },
);

it("checks X and Y start curves only for three-axis rotation", () => {
  const s = localBurst();
  s.InitialModule.startRotationX = scrollCurve;
  expect(unsupportedModule(s)).toBeUndefined();
  s.InitialModule.rotation3D = true;
  expect(unsupportedModule(s)).toBe("InitialModule");
});

it("mirrors local billboard U coordinates for a sample below flip X", () => {
  // 0xEA8E10 -> 0xED1170 -> 0xED1490.
  const renderer = { ...billboard, m_RenderAlignment: 2, m_Flip: vec(1) };
  const draw = drawParticle(emitter(), fixedBurst(), renderer);
  draw.advance(0.016);
  expect(Array.from(draw.batch.mesh.geometry.uvs)).toEqual([
    1, 1, 0, 1, 0, 0, 1, 0,
  ]);
});

// The first particle draws exactly 1 on the selected axis. The next
// particle draws less than 1 and flips (0xED1227, 0xED12A5).
it.each([
  { seed: 6590490, flip: vec(1), second: [1, 1] },
  { seed: 57623053, flip: vec(0, 1), second: [0, 0] },
])(
  "keeps the unflipped UV at the random endpoint for seed $seed",
  ({ seed, flip, second }) => {
    const s = prewarmed(constant(5), 4);
    s.autoRandomSeed = false;
    s.randomSeed = seed;
    const view = drawParticle(emitter(), bindWeather(s), {
      ...billboard,
      m_Flip: flip,
    });
    view.draw();
    const { uvs } = view.batch.mesh.geometry;
    expect([uvs[0], uvs[1]]).toEqual([0, 1]);
    expect([uvs[8], uvs[9]]).toEqual(second);
  },
);

it("keeps a surviving stretch particle's UV flips when it changes slots", () => {
  // Seed 3687 gives opposite flips and lifetimes of 11.6 ms and 405 ms.
  const s = fixedBurst(3687);
  s.InitialModule.maxNumParticles = 2;
  s.EmissionModule.m_Bursts[0].countCurve = constant(2);
  s.InitialModule.startSpeed = constant(1);
  s.InitialModule.startLifetime = {
    ...constant(1),
    minMaxState: 3,
    minScalar: 0.01,
  };
  const draw = drawParticle(emitter(vec(), vec(0, 90)), s, {
    ...stretch,
    m_Flip: vec(0.5, 0.5),
  });
  draw.advance(0.016);
  const { uvs } = draw.batch.mesh.geometry;
  expect(Array.from(uvs.slice(0, 2))).toEqual([1, 1]);
  expect(Array.from(uvs.slice(8, 10))).toEqual([0, 0]);
  draw.advance(0.016);
  expect(Array.from(uvs.slice(0, 2))).toEqual([0, 0]);
});

// PC 2801, Update1b -> StartModules -> UpdateModulesPreSimulationIncremental.
// The first noise sample sees the frame-end origin. Emitter motion is applied
// after the modules have updated the particle's velocity.
it("samples birth noise before rewinding the moving emitter", () => {
  const s = fixedBurst(195);
  s.moveWithTransform = 1;
  s.startDelay = constant(0.03);
  s.NoiseModule = {
    ...noiseSettings(constant(1)),
    frequency: 0.5,
    damping: true,
  };
  s.ClampVelocityModule = {
    magnitude: constant(0.1),
    dampen: 1,
    separateAxis: false,
    drag: constant(0),
  };
  expect(unsupportedModule(s)).toBeUndefined();
  const node = emitter();
  const draw = drawParticle(node, s, billboard);
  draw.advance(0.01);
  node.world = emitter(vec(90)).world;
  draw.advance(0.09);
  const p = draw.batch.mesh.geometry.positions;
  expect((p[0] + p[4]) / 2).toBeCloseTo(69.56974, 3);
  expect(-(p[1] + p[5]) / 2).toBeCloseTo(-0.36062, 3);
});

// ForceModule::Update (0xAF2C90) transforms local forces each step.
it.each([1, 4])(
  "updates a world particle's local force with emitter Z scale %i",
  (z) => {
    const s = localBurst();
    s.moveWithTransform = 1;
    s.ForceModule = {
      inWorldSpace: false,
      randomizePerFrame: false,
      x: constant(0),
      y: constant(0),
      z: constant(100),
    };
    expect(unsupportedModule(s)).toBeUndefined();
    const node = emitter();
    const draw = drawParticle(node, s, billboard);
    draw.advance(0.016);
    node.local.rotation = euler(vec(0, 90));
    node.local.scale = vec(1, 1, z);
    node.world = world(node.local);
    draw.advance(0.02);
    const p = draw.batch.mesh.geometry.positions;
    expect((p[0] + p[4]) / 2).toBeCloseTo(4 * z, 3);
    draw.advance(0.02);
    expect((p[0] + p[4]) / 2).toBeCloseTo(12 * z, 3);
  },
);

// InitialModule::Start (0xB11010) uses one sign for the entire rotation.
it("reverses all three start angles when reversal is certain", () => {
  const s = localBurst();
  s.InitialModule = {
    ...s.InitialModule,
    randomizeRotationDirection: 1,
    rotation3D: true,
    startRotationX: constant(0.37),
    startRotationY: constant(-0.61),
    startRotation: constant(Math.PI / 4),
  };
  expect(unsupportedModule(s)).toBeUndefined();
  const system = burst(s);
  system.advanceTime(0.016);
  const p = system.particles[0];
  expect(p.rotationX).toBeCloseTo(-0.37, 6);
  expect(p.rotationY).toBeCloseTo(0.61, 6);
  expect(p.rotation).toBeCloseTo(-Math.PI / 4, 6);
});

it("samples one reversal per particle and keeps its sign across frames", () => {
  const s = fixedBurst(2);
  s.InitialModule.maxNumParticles = 2;
  s.EmissionModule.m_Bursts[0].countCurve = constant(2);
  s.InitialModule.randomizeRotationDirection = 0.5;
  s.InitialModule.startRotation = constant(1);
  s.InitialModule.rotation3D = true;
  s.InitialModule.startRotationX = constant(0.5);
  const system = burst(s);
  for (let i = 0; i < 2; i++) {
    system.advanceTime(0.016);
    expect(system.particles.map((p) => [p.rotationX, p.rotation])).toEqual([
      [-0.5, -1],
      [0.5, 1],
    ]);
  }
});

// ConeVolume -> EmitterStoreData (0xF0D6B0), even with rotation3D disabled.
it("aligns the billboard with the direction of a +Z volume cone", () => {
  const s = localBurst();
  s.InitialModule.startSpeed = constant(1);
  s.ShapeModule = {
    ...burstSettings().ShapeModule!,
    type: 8,
    length: 1,
    alignToDirection: true,
  };
  expect(unsupportedModule(s)).toBeUndefined();
  const draw = drawParticle(emitter(), s, {
    ...billboard,
    m_RenderAlignment: 2,
    m_Pivot: vec(0.5),
  });
  draw.advance(0.016);
  const p = draw.batch.mesh.geometry.positions;
  expect(p[0]).toBeCloseTo(0, 3);
  expect(p[2]).toBeCloseTo(-200, 3);
});

it("adds cone angles before shape scaling, rotation and speed", () => {
  const s = localBurst();
  s.ShapeModule = {
    ...burstSettings().ShapeModule!,
    type: 8,
    angle: 35,
    length: 1,
    m_Scale: vec(0, 1, 1),
    m_Rotation: vec(30, 60),
    alignToDirection: true,
  };
  s.InitialModule.rotation3D = true;
  s.InitialModule.startRotationX = constant(0.37);
  s.InitialModule.startRotationY = constant(-0.61);
  s.InitialModule.startRotation = constant(1.11);
  s.InitialModule.startSpeed = constant(-1);
  // Arc, radius and depth samples from PC 2801.
  mockBirths({ shapeA: 0.36893897, shapeB: 0.77185878, shapeC: 0.3852704 });
  const system = burst(s);
  system.advanceTime(0.016);
  const p = system.particles[0];
  expect(p.rotationX).toBeCloseTo(0.1315905, 6);
  expect(p.rotationY).toBeCloseTo(-3.5244527, 6);
  expect(p.rotation).toBeCloseTo(1.11, 6);
});

// InitialModule::Start clamps each initial dimension independently of SizeModule.
it.each([
  { x: 2, y: -1, size: [2, 0] },
  { x: -2, y: 1, size: [0, 1] },
])(
  "clamps the initial size ($x, $y) before drawing a billboard",
  ({ x, y, size }) => {
    const s = localBurst();
    s.InitialModule.startSize = constant(x);
    s.InitialModule.startSizeY = constant(y);
    expect(unsupportedModule(s)).toBeUndefined();
    const system = burst(s);
    system.advanceTime(0.016);
    const p = system.particles[0];
    expect([p.startSizeX, p.startSizeY]).toEqual(size);
    expect([p.sizeX, p.sizeY]).toEqual(size);
  },
);

function sortedBurst(count: number) {
  const s = localBurst();
  s.InitialModule.maxNumParticles = count;
  s.EmissionModule.m_Bursts[0].countCurve = constant(count);
  s.InitialModule.startSize = { ...constant(2), minScalar: 1, minMaxState: 3 };
  return s;
}

// PrepareForRenderThreaded -> ParticleSystemRenderer::Sort (0xABD820).
it.each([1, 4])(
  "sorts billboards along the local view axis in mode %i",
  (m_SortMode) => {
    const s = sortedBurst(2);
    s.ShapeModule = {
      ...burstSettings().ShapeModule!,
      type: 8,
      length: 1,
      radius: { value: 1 },
      radiusThickness: 0,
    };
    expect(unsupportedModule(s)).toBeUndefined();
    const node = emitter();
    node.local.scale = vec(1, 1, 4);
    node.world = world(node.local);
    // Size identifies the particles at (0, 1, 0.25) and (1, 0, 0.75).
    mockBirths(
      { size: 0, shapeA: 0.25, shapeC: 0.25 },
      { size: 0.9, shapeA: 0, shapeC: 0.75 },
    );
    const draw = drawParticle(node, s, { ...billboard, m_SortMode });
    draw.advance(0.016);
    const p = draw.batch.mesh.geometry.positions;
    expect(p[2] - p[0]).toBeCloseTo(190, 3);
    expect(p[10] - p[8]).toBeCloseTo(100, 3);
    // The inverse emitter transform changes the viewing direction to (-4, 0, 1).
    node.local.rotation = euler(vec(0, 45));
    node.world = world(node.local);
    draw.advance(0);
    expect(p[2] - p[0]).toBeCloseTo(100, 3);
    expect(p[10] - p[8]).toBeCloseTo(190, 3);
  },
);

it.each([
  { mode: 2, widths: [150, 100, 125], later: [150, 100, 0] },
  { mode: 3, widths: [125, 100, 150], later: [100, 150, 0] },
])(
  "sorts surviving particles by remaining lifetime in mode $mode",
  ({ mode, widths, later }) => {
    const s = sortedBurst(3);
    s.InitialModule.startLifetime = {
      ...constant(1),
      minScalar: 0.125,
      minMaxState: 3,
    };
    mockBirths(
      { lifetime: 0.5, size: 0 },
      { lifetime: 0.75, size: 0.5 },
      { lifetime: 0.25, size: 0.25 },
    );
    const draw = drawParticle(emitter(), s, { ...billboard, m_SortMode: mode });
    const p = draw.batch.mesh.geometry.positions;
    const sizes = () => [0, 8, 16].map((i) => p[i + 2] - p[i]);
    draw.advance(0.016);
    expect(sizes()).toEqual(widths);
    draw.advance(0.35);
    expect(sizes()).toEqual(later);
  },
);

// Vary the width to identify each slot in the geometry buffer.
function sortedSlots(
  count: number,
  m_SortMode: number,
  alternateLifetimes = false,
) {
  const s = sortedBurst(count);
  if (alternateLifetimes)
    s.InitialModule.startLifetime = {
      ...constant(1),
      minScalar: 0.5,
      minMaxState: 3,
    };
  mockBirths(
    ...Array.from({ length: count }, (_, i) => ({
      lifetime: (i % 2) / 2,
      size: i / count,
    })),
  );
  const draw = drawParticle(emitter(), s, { ...billboard, m_SortMode });
  draw.advance(0.016);
  const p = draw.batch.mesh.geometry.positions;
  return Array.from({ length: count }, (_, i) =>
    Math.round(((p[i * 8 + 2] - p[i * 8]) / 100 - 1) * count),
  );
}

// ParticleSystemRenderer::Sort (0xABD820) partitions from 32 live entries.
it.each([1, 2, 3, 4])(
  "matches the 2801 order for equal depth and lifetime in mode %i",
  (mode) => {
    const slots = Array.from({ length: 31 }, (_, i) => i);
    expect(sortedSlots(31, mode)).toEqual(slots);
    expect(sortedSlots(32, mode)).toEqual([...slots.reverse(), 31]);
  },
);

it("uses the 2801 pivot order for two interleaved lifetimes", () => {
  // Mode 2 puts the odd slots (0.75 s) before the even ones (0.5 s).
  expect(sortedSlots(33, 2, true)).toEqual([
    31, 1, 3, 29, 5, 7, 27, 9, 11, 25, 13, 15, 23, 17, 19, 21, 30, 28, 26, 24,
    22, 16, 18, 32, 14, 12, 10, 8, 6, 4, 2, 0, 20,
  ]);
});

it("uses three medians for a 66-particle batch with alternating lifetimes", () => {
  const slots = sortedSlots(66, 2, true);
  // The last four long-lived slots and the first four short-lived slots.
  expect(slots.slice(29, 37)).toEqual([3, 63, 1, 21, 32, 64, 54, 58]);
});

it.each([
  // EffectCanvas is 100 units ahead of the camera. Both keys round to -99.7f.
  { z: 0, length: 1e-6, expected: [100, 150] },
  // Twenty units behind the canvas still leaves 80 units of camera depth.
  { z: -2000, length: 0.25, expected: [150, 100] },
  // Both camera depths fall inside the near plane and clamp to -1e-6f.
  { z: -10000, length: 0.25, expected: [100, 150] },
])(
  "orders camera-relative depths and near-plane ties at emitter z=$z",
  ({ z, length, expected }) => {
    const s = sortedBurst(2);
    s.ShapeModule = { ...burstSettings().ShapeModule!, type: 8, length };
    mockBirths({ size: 0, shapeC: 0.25 }, { size: 0.5, shapeC: 0.75 });
    const draw = drawParticle(emitter(vec(0, 0, z)), s, {
      ...billboard,
      m_SortMode: 4,
    });
    draw.advance(0.016);
    const p = draw.batch.mesh.geometry.positions;
    expect([p[2] - p[0], p[10] - p[8]]).toEqual(expected);
  },
);

// PC 2801 UpdateLocalToWorldMatrixAndScales -> SetMatrices -> Sort.
// The camera is at local Z=-10000 under Hierarchy scaling. At that depth
// slots 1, 2, 3 and 7 of the seeded Box burst tie at the near-plane limit.
it.each([
  { mode: 1, z: -1000, expected: [4, 6, 0, 5, 2, 7, 3, 1] },
  { mode: 4, z: -1000, expected: [4, 6, 0, 5, 2, 7, 3, 1] },
  { mode: 1, z: -10000, expected: [4, 6, 0, 5, 1, 2, 3, 7] },
  { mode: 4, z: -10000, expected: [4, 6, 0, 5, 1, 2, 3, 7] },
])(
  "sorts a local Box burst at Z=$z relative to EffectCanvas in mode $mode",
  ({ mode, z, expected }) => {
    const system = fixedBurst();
    system.scalingMode = 0;
    system.ShapeModule = {
      ...burstSettings().ShapeModule!,
      type: 5,
      m_Position: vec(0, 0, z),
      m_Scale: vec(1, 1, 4),
    };
    system.EmissionModule.m_Bursts[0].countCurve = constant(8);
    const prefab = bindWeatherPrefab(system, mode);
    const simulation = createEffectSimulation(
      {
        url: "https://example.org/background/weather.avgfx.tar",
        kind: "background",
        fadeMs: 0,
        layer: 0,
        x: 0,
        y: 0,
        rotationX: 0,
        rotationY: 0,
        rotationZ: 0,
        delayMs: 0,
        durationMs: 0,
      },
      prefab,
    );
    const frame = simulation.nodes[0].particle!.emitter!;
    const { renderer } = prefab.nodes[0].draws[0];
    const draw = drawBurst({
      ...createParticleRenderer(frame, renderer),
      frame,
      advanceTime: (seconds) => simulation.advanceTime(seconds),
    });
    onTestFinished(() => draw.root.destroy({ children: true }));
    draw.advance(0.016);
    expect(frame.particles).toHaveLength(8);
    // Each fixed-seed birth has a distinct X. The canvas scale cancels
    // pixelsPerUnit, so its quad center directly identifies the source slot.
    const { positions } = draw.batch.mesh.geometry;
    for (const [i, slot] of expected.entries()) {
      const center = (positions[8 * i] + positions[8 * i + 4]) / 2;
      expect(center).toBeCloseTo(frame.particles[slot].position.x, 5);
    }
  },
);

// SimulateParticles (0xAD3F00) accumulates a float32 percentage per particle.
it.each([
  { lifetime: Math.fround(0.65), frame: 40, hz: 60 },
  { lifetime: 0.75, frame: 46, hz: 60 },
  { lifetime: 0.75, frame: 75, hz: 100 },
  { lifetime: 0.25, frame: 16, hz: 60 },
])(
  "keeps a $lifetime s particle through frame $frame at $hz Hz",
  ({ lifetime, frame, hz }) => {
    const s = localBurst();
    s.InitialModule.startLifetime = constant(lifetime);
    const system = burst(s);
    for (let i = 0; i < frame; i++) system.advanceTime(1 / hz);
    expect(system.particles[0].alive).toBe(true);
    system.advanceTime(1 / hz);
    expect(system.particles[0].alive).toBe(false);
  },
);

// Update1b (0xAD7530) only starts the simulation at 10 microseconds or more.
it("keeps the birth step pending across a five-microsecond initial frame", () => {
  const s = localBurst();
  s.InitialModule.startSpeed = constant(1);
  const system = burst(s);
  system.advanceTime(0.000005);
  expect(system.particles).toHaveLength(0);
  system.advanceTime(0.016);
  expect(system.particles[0].position.z).toBeCloseTo(0.016 * 1e-6, 12);
});

it("applies the 10 microsecond threshold to a frame before consuming delay", () => {
  const s = localBurst();
  s.startDelay = constant(0.000005);
  const system = burst(s);
  system.advanceTime(0.00001);
  expect(system.particles).toHaveLength(1);
});

// PC 2801 ColorModule::Update (0xAF2BC0). The "a" billboard in
// avg_daoguang_zhixian_01_large and avg_036_daoguang_01 shares this ramp.
it.each([
  { frame: 29, alphaByte: 112 },
  { frame: 40, alphaByte: 2 },
])(
  "uses the PC slash alpha byte at 60 Hz on frame $frame",
  ({ frame, alphaByte }) => {
    const s = localBurst();
    s.InitialModule.startLifetime = constant(Math.fround(0.65));
    s.InitialModule.startSize = constant(13);
    const white = { r: 1, g: 1, b: 1, a: 1 };
    s.ColorModule = {
      gradient: {
        minMaxState: 1,
        maxGradient: {
          m_Mode: 0,
          m_NumColorKeys: 2,
          m_NumAlphaKeys: 3,
          key0: white,
          key1: white,
          key2: { r: 0, g: 0, b: 0, a: 0 },
          ctime0: 0,
          ctime1: 65535,
          atime0: 14071,
          atime1: 22745,
          atime2: 65535,
        },
      },
    };
    expect(unsupportedModule(s)).toBeUndefined();
    const draw = drawParticle(emitter(), s, {
      ...billboard,
      m_RenderAlignment: 2,
    });
    for (let i = 0; i < frame; i++) draw.advance(1 / 60);
    expect(draw.batch.mesh.visible).toBe(true);
    // geometryBatch multiplies the particle color by twice the material tint.
    const alpha = draw.batch.mesh.geometry.getBuffer("aTint").data[3];
    expect(alpha).toBeCloseTo((2 * alphaByte) / 255, 6);
  },
);

it("samples the endpoint on the live frame at exactly 100 percent", () => {
  const s = burstSettings();
  s.InitialModule.startLifetime = constant(0.25);
  const system = burst(s);
  for (let i = 0; i < 16; i++) system.advanceTime(1 / 60);
  const p = system.particles[0];
  expect(p.alive).toBe(true);
  expect(p.agePercent).toBe(100);
  expect(p.color.a).toBe(1);
});

// The 2801 geometry jobs mask the half extents with agePercent < 100.
// Particle simulation still keeps the particle at exactly 100 percent.
it.each([billboard, stretch])(
  "projects zero area at exactly 100 percent in render mode $m_RenderMode",
  (renderer) => {
    const s = localBurst();
    s.InitialModule.startLifetime = constant(0.25);
    s.InitialModule.startSize = constant(1);
    s.InitialModule.startSpeed = constant(1);
    const draw = drawParticle(emitter(vec(), vec(0, 90)), s, renderer);
    const p = draw.batch.mesh.geometry.positions;
    const area = () =>
      Math.abs((p[2] - p[0]) * (p[7] - p[1]) - (p[3] - p[1]) * (p[6] - p[0]));
    for (let i = 0; i < 15; i++) draw.advance(1 / 60);
    expect(area()).toBeCloseTo(10000, 2);
    draw.advance(1 / 60);
    expect(draw.batch.mesh.visible).toBe(true);
    expect(area()).toBe(0);
    // Stretch retains its length even though its width is zero.
    expect(p[2] - p[0]).toBeCloseTo(renderer === stretch ? -100 : 0, 3);
  },
);

// Non-freeform Stretch (0xEB8A00) derives the width axis from the two ends.
it.each([1, -1])(
  "keeps the transverse pivot on the correct side of a mirrored stretch with length %i",
  (length) => {
    const s = localBurst();
    s.moveWithTransform = 1;
    s.InitialModule.startSize = constant(1);
    s.InitialModule.startSpeed = constant(1);
    const node = emitter(vec(), vec(0, 90));
    node.local.scale = vec(-1, 1, 1);
    node.world = world(node.local);
    const draw = drawParticle(node, s, {
      ...stretch,
      m_Pivot: vec(0.5),
      m_LengthScale: length,
    });
    draw.advance(0.016);
    const p = draw.batch.mesh.geometry.positions;
    expect(p[2] - p[0]).toBeCloseTo(100 * length, 3);
    expect(p[1]).toBeCloseTo(-100 * length, 3);
    expect(p[7]).toBeCloseTo(0, 3);
  },
);

// Gradient::InitializeOptimized (0x482DC0) inserts an RGB sample at the
// intermediate alpha key. Start Color32 = (128, 51, 204, 127).
it("merges RGB and alpha keys before multiplying by the initial color", () => {
  const s = burstSettings();
  s.InitialModule.startColor = {
    minMaxState: 0,
    minColor: { r: 1, g: 1, b: 1, a: 1 },
    maxColor: {
      r: 0.5,
      g: 0.2,
      b: 0.8,
      a: 127 / 255,
    },
  };
  s.ColorModule = {
    gradient: {
      minMaxState: 1,
      maxGradient: {
        m_Mode: 0,
        m_NumColorKeys: 2,
        m_NumAlphaKeys: 3,
        key0: { r: 0, g: 1, b: 0.5, a: 0 },
        key1: { r: 1, g: 0, b: 1, a: 1 },
        key2: { r: 0, g: 0, b: 0, a: 0 },
        ctime0: 0,
        ctime1: 65535,
        atime0: 0,
        atime1: 16384,
        atime2: 65535,
      },
    },
  };
  const system = burst(s);
  system.advanceTime(0.01);
  system.advanceTime(0.01);
  const { color } = system.particles[0];
  expect(color).toEqual({
    r: 32 / 255,
    g: 38 / 255,
    b: 127 / 255,
    a: 126 / 255,
  });
  system.advanceTime(0.01);
  expect(color).toEqual({
    r: 64 / 255,
    g: 26 / 255,
    b: 153 / 255,
    a: 85 / 255,
  });
});

// PrepareForRender (0xABB770) overrides View before SetMatrices (0xABD2C0).
it.each([0, 1])(
  "rotates a direction-aligned View billboard in simulation space %i",
  (space) => {
    const s = localBurst();
    s.moveWithTransform = space;
    s.InitialModule.startSpeed = constant(1);
    s.ShapeModule = {
      ...burstSettings().ShapeModule!,
      type: 8,
      length: 1,
      alignToDirection: true,
    };
    expect(unsupportedModule(s)).toBeUndefined();
    const draw = drawParticle(emitter(vec(), vec(0, 60)), s, {
      ...billboard,
      m_RenderAlignment: 0,
      m_Pivot: vec(0.5),
    });
    draw.advance(0.016);
    const p = draw.batch.mesh.geometry.positions;
    // A +Z cone reverses X. The 60-degree Y rotation halves the projection.
    expect(p[2] - p[0]).toBeCloseTo(-100, 3);
  },
);

// KillParticle (0xABA7F0) moves the last live particle into the vacated slot.
it("keeps the compacted draw order after the first particle expires in mode 0", () => {
  const s = sortedBurst(3);
  s.InitialModule.startLifetime = {
    ...constant(1),
    minScalar: 0.01,
    minMaxState: 3,
  };
  expect(unsupportedModule(s)).toBeUndefined();
  mockBirths(
    { lifetime: 0, size: 0 },
    { lifetime: 0.5, size: 0.25 },
    { lifetime: 0.75, size: 0.75 },
  );
  const draw = drawParticle(emitter(), s, billboard);
  const p = draw.batch.mesh.geometry.positions;
  const widths = () => [0, 8, 16].map((i) => p[i + 2] - p[i]);
  draw.advance(0.016);
  expect(widths()).toEqual([100, 125, 175]);
  draw.advance(0.016);
  expect(widths()).toEqual([175, 125, 0]);
});

// KillParticles (0xAC0550) revisits the first four slots when particle 8
// replaces particle 0. Both expire on the same substep.
it("compacts simultaneous deaths across groups and tracks the moved particles", () => {
  const s = sortedBurst(10);
  s.InitialModule.startSize = constant(1);
  s.InitialModule.startLifetime = {
    ...constant(0.06),
    minScalar: 0.01,
    minMaxState: 3,
  };
  const lifetimes = [0, 0.75, 0, 0.75, 0, 0.75, 0.75, 0.75, 0, 0.25];
  mockBirths(...lifetimes.map((lifetime) => ({ lifetime })));
  const system = burst(s);
  system.advanceTime(0.016);
  const original = [...system.particles];
  const order = () =>
    system.particles.filter((p) => p.alive).map((p) => original.indexOf(p));
  system.advanceTime(0.016);
  expect(order()).toEqual([7, 1, 9, 3, 6, 5]);
  system.advanceTime(0.016);
  expect(order()).toEqual([7, 1, 5, 3, 6]);
});

function billboardDraw(flip = vec()) {
  return {
    renderer: {
      ...billboard,
      m_Flip: flip,
      m_Enabled: true,
      m_SortingOrder: 0,
      m_Materials: [],
      m_CameraVelocityScale: 0,
      m_VelocityScale: 0,
      m_FreeformStretching: false,
      m_UseCustomVertexStreams: false,
    },
    surface: { shader: "Additive", maps: {}, colors: {}, floats: {} },
    part: 0,
  };
}

function activeBinding(path: string) {
  return {
    typeID: 1,
    path: propertyId(path),
    attribute: propertyId("m_IsActive"),
    isPPtrCurve: 0,
  };
}

function positionBinding(path: string) {
  return { typeID: 4, path: propertyId(path), attribute: 1, isPPtrCurve: 0 };
}

function materialBinding(path: string, name: string, component = 0) {
  const type = name === "_Amount" ? 2 : name === "_TintColor" ? 1 : 0;
  return {
    typeID: 199,
    customType: 22,
    isPPtrCurve: 0,
    path: propertyId(path),
    attribute:
      ((type << 30) | (component << 28) | (propertyId(name) & 0xfffffff)) >>> 0,
  };
}

// An optional streamed first scalar followed by constant channels.
function testClip(
  genericBindings: Clip["m_ClipBindingConstant"]["genericBindings"],
  constants: number[],
  keys: number[][] = [],
): Clip {
  return {
    m_Name: "test",
    m_ClipBindingConstant: { genericBindings },
    m_MuscleClip: {
      m_StartTime: 0,
      m_StopTime: 1,
      m_LoopTime: false,
      m_Clip: {
        data: {
          m_DenseClip: { m_CurveCount: 0 },
          m_ConstantClip: { data: constants },
          m_StreamedClip: {
            curveCount: keys.length ? 1 : 0,
            frames: keys.map(([time, value, slope = 0]) => ({
              time,
              keys: [[0, 0, 0, slope, value]],
            })),
          },
        },
      },
    },
  };
}

function delayedEffect({
  flip = vec(),
  unscaledAnimation = false,
  parentDelay = 0,
  bladeDelay = 0.125,
  startDelay = 0,
  animateParent = false,
  activation = [
    [0, 0],
    [0.25, 1],
    [0.625, 0],
    [0.75, 1],
  ],
} = {}): [BattleEffectInput, EffectAsset] {
  const system = localBurst();
  system.startDelay = constant(startDelay);
  const draw = billboardDraw(flip);
  const local = emitter().local;
  const url = "https://test.invalid/battle/late.avgfx.tar";
  return [
    {
      url,
      kind: "battle",
      fadeMs: 0,
      x: 0,
      y: 0,
      rotationX: 0,
      rotationY: 0,
      rotationZ: 0,
      layer: 1,
      durationMs: 0,
      delayMs: 0,
    },
    {
      durationMs: 1000,
      fadeType: undefined,
      itemEnabled: false,
      fadeSystems: new Set(),
      meshes: new Map(),
      textures: new Map(),
      masks: new Map(),
      ranks: new Map([[0, 0]]),
      destroy() {},
      nodes: [
        {
          name: "root",
          parent: -1,
          active: true,
          local,
          delay: 0,
          draws: [],
          unscaledAnimation,
          clip: testClip(
            [activeBinding(animateParent ? "gate" : "gate/blade")],
            [],
            activation,
          ),
        },
        {
          name: "gate",
          parent: 0,
          active: true,
          local,
          delay: parentDelay,
          draws: [],
        },
        {
          name: "blade",
          parent: 1,
          active: animateParent,
          local,
          delay: bladeDelay,
          particle: { mode: "simulate", system },
          renderer: { typeID: 199, material: draw.surface },
          draws: [draw],
        },
      ],
    },
  ];
}

function delayedPlayback(options: Parameters<typeof delayedEffect>[0]) {
  const root = new Container();
  const playback = instantiateEffect(...delayedEffect(options), root);
  onTestFinished(playback.dispose);
  return { root, playback };
}

function delayedEmitter(options: Parameters<typeof delayedEffect>[0] = {}) {
  const { root, playback } = delayedPlayback(options);
  return (seconds: number, unscaledSeconds = seconds) => {
    playback.advanceTime(seconds, { unscaledSeconds });
    playback.draw();
    return root.children[0].visible;
  };
}

it("simulates two playbacks of one prefab independently without a scene", () => {
  const [input, asset] = delayedEffect({
    animateParent: true,
    activation: [[0, 1]],
  });
  asset.nodes[1].local = emitter(vec(2, 0)).local;
  asset.nodes[2].local = emitter(vec(1, 0)).local;
  const first = createEffectSimulation(input, asset);
  expect(first.nodes[2].world.position).toEqual(vec(3, 0));
  const second = createEffectSimulation(input, asset);
  const a = first.nodes[2].particle!.emitter!;
  const b = second.nodes[2].particle!.emitter!;
  first.advanceTime(0.125);
  expect(a.particles).toHaveLength(1);
  expect(b.particles).toHaveLength(0);
  second.advanceTime(0.0625);
  expect(b.particles).toHaveLength(0);
  second.advanceTime(0.0625);
  expect(b.particles).toHaveLength(1);
  expect(b.particles[0]).not.toBe(a.particles[0]);
  const age = b.particles[0].agePercent;
  first.advanceTime(0.016);
  expect(a.particles[0].agePercent).toBeGreaterThan(age);
  expect(b.particles[0].agePercent).toBe(age);
});

// RenderJobCommon (0xED1170) chooses corners 3, 2, 3, 0 for these seeds.
it("draws prewarmed random flips before the first advance and across skipped draws", () => {
  const [input, asset] = delayedEffect({
    animateParent: true,
    activation: [[0, 1]],
    bladeDelay: 0,
    flip: vec(0.5, 0.5),
  });
  const s = prewarmed(constant(5), 4);
  s.autoRandomSeed = false;
  s.randomSeed = 1111111;
  asset.nodes[2].particle = { mode: "simulate", system: s };
  const root = new Container();
  const playback = instantiateEffect(input, asset, root);
  onTestFinished(playback.dispose);
  const mesh = root.children[0] as Mesh;
  playback.draw();
  expect(mesh.visible).toBe(true);
  const uv = mesh.geometry.uvs.slice();
  expect([0, 8, 16, 24].map((i) => [uv[i], uv[i + 1]])).toEqual([
    [0, 0],
    [1, 0],
    [0, 0],
    [0, 1],
  ]);
  playback.draw();
  expect(mesh.geometry.uvs).toEqual(uv);
  playback.advanceTime(1 / 60);
  playback.advanceTime(1 / 60);
  playback.draw();
  expect(mesh.geometry.uvs).toEqual(uv);
});

it("allows skipped and repeated draws without advancing particles or sampling flips", () => {
  const { root, playback } = delayedPlayback({
    animateParent: true,
    activation: [[0, 1]],
    flip: vec(0.5, 0.5),
  });
  const mesh = root.children[0] as Mesh;
  playback.advanceTime(0.0625);
  playback.draw();
  expect(mesh.visible).toBe(false);
  playback.advanceTime(0.0625);
  playback.advanceTime(0.016);
  expect(mesh.visible).toBe(false);
  const random = vi.spyOn(Math, "random");
  onTestFinished(() => random.mockRestore());
  playback.draw();
  expect(mesh.visible).toBe(true);
  const uv = mesh.geometry.uvs.slice();
  const positions = mesh.geometry.positions.slice();
  playback.draw();
  expect(mesh.geometry.uvs).toEqual(uv);
  expect(mesh.geometry.positions).toEqual(positions);
  expect(random).not.toHaveBeenCalled();
  playback.dispose();
  expect(root.destroyed).toBe(true);
  expect(mesh.destroyed).toBe(true);
  playback.advanceTime(0.016);
  playback.draw();
  playback.dispose();
});

// With no BattleController, _GenEffect leaves both prefab clocks intact.
it.each([false, true])(
  "respects unscaledAnimation=%s independently of a child particle delay",
  (unscaledAnimation) => {
    const advance = delayedEmitter({
      unscaledAnimation,
      bladeDelay: 0,
      startDelay: 0.4,
      activation: [
        [0, 0],
        [0.5, 1],
      ],
    });
    expect(advance(1 / 3, 0.5)).toBe(false);
    expect(advance(0.125)).toBe(unscaledAnimation);
    advance(0.25);
    expect(advance(0.2)).toBe(true);
  },
);

// The 125 ms Invoke callback runs before ParticleSystem::BeginUpdate.
// Only the system's own startDelay consumes part of that frame's delta.
it.each([
  { dt: 1 / 64, startDelay: 0 },
  { dt: 0.016, startDelay: 0.01 },
])(
  "emits on the FxDelay callback frame with dt=$dt and startDelay=$startDelay",
  ({ dt, startDelay }) => {
    const advance = delayedEmitter({
      animateParent: true,
      activation: [[0, 1]],
      bladeDelay: 0.125,
      startDelay,
    });
    for (let i = 0; i < 7; i++) expect(advance(dt)).toBe(false);
    expect(advance(dt)).toBe(true);
  },
);

// FxDelay.OnEnable (0x1805D9570) deactivates the child while Invoke is pending.
it("preserves the pending child callback when a parent toggles during its wait", () => {
  const advance = delayedEmitter({
    animateParent: true,
    activation: [
      [0, 1],
      [1 / 32, 0],
      [1 / 16, 1],
    ],
  });
  expect(advance(0)).toBe(false);
  expect(advance(1 / 32)).toBe(false); // Parent off.
  expect(advance(1 / 32)).toBe(false); // Parent on.
  expect(advance(1 / 16)).toBe(true); // Original callback at 125 ms.
  expect(advance(1 / 32)).toBe(true);
});

it.each([1 / 8, 5 / 32])(
  "runs the pending child Invoke before the Animator restores the parent at %s s",
  (restore) => {
    const advance = delayedEmitter({
      animateParent: true,
      activation: [
        [0, 1],
        [1 / 16, 0],
        [restore, 1],
      ],
    });
    expect(advance(0)).toBe(false);
    expect(advance(1 / 16)).toBe(false);
    // The pending child callback sees an inactive parent. OnEnable runs
    // later on this very frame and schedules a second 125 ms wait.
    expect(advance(restore - 1 / 16)).toBe(false);
    expect(advance(1 / 16)).toBe(false);
    expect(advance(1 / 16)).toBe(true);
  },
);

it("lets the Animator reactivate the same object during its pending FxDelay", () => {
  const advance = delayedEmitter({
    activation: [
      [0, 0],
      [1 / 32, 1],
      [2 / 32, 0],
      [3 / 32, 1],
    ],
  });
  expect(advance(0)).toBe(false);
  expect(advance(1 / 32)).toBe(false);
  expect(advance(1 / 32)).toBe(false);
  // OnEnable sees m_isWaiting and leaves the Animator's SetActive(true) intact.
  expect(advance(1 / 32)).toBe(true);
});

it("reapplies a held true during FxDelay without replacing the pending Invoke", () => {
  const sim = createEffectSimulation(
    ...delayedEffect({
      activation: [
        [0, 0],
        [1 / 32, 1],
      ],
    }),
  );
  const blade = sim.nodes[2];
  sim.advanceTime(1 / 32);
  expect(blade.activeSelf).toBe(false);
  sim.advanceTime(1 / 32);
  expect(blade.activeInHierarchy).toBe(true);
  expect(blade.invokeAt).toBe(5 / 32);
  expect(blade.particle!.emitter!.particles).toHaveLength(1);
  const first = blade.particle!.emitter!.particles[0];
  sim.advanceTime(3 / 32);
  expect(blade.invokeAt).toBeUndefined();
  expect(blade.particle!.emitter!.particles[0]).toBe(first);
});

it("reapplies a held false after FxDelay reopens the object", () => {
  const sim = createEffectSimulation(
    ...delayedEffect({
      activation: [
        [0, 0],
        [1 / 32, 1],
        [2 / 32, 0],
      ],
    }),
  );
  const blade = sim.nodes[2];
  sim.advanceTime(1 / 32);
  sim.advanceTime(1 / 32);
  expect(blade.invokeAt).toBe(5 / 32);
  sim.advanceTime(3 / 32);
  expect(blade.invokeAt).toBeUndefined();
  expect(blade.activeSelf).toBe(false);
  expect(blade.particle!.emitter!.liveCount).toBe(0);
});

// SetBoundCurveFloatValue (0x8E488E, 0x8E48A3) compares float32 values.
it.each([
  [-0.0011, true],
  [-0.001, false],
  [0.001, false],
  [Math.fround(0.001) + 1e-12, false],
  [0.0011, true],
  [0.5, true],
] as const)("samples m_IsActive at %s as %s", (value, expected) => {
  const advance = delayedEmitter({ bladeDelay: 0, activation: [[0, value]] });
  expect(advance(1 / 32)).toBe(expected);
});

it.each([
  { ...positionBinding("gate"), attribute: 5 },
  { path: 0, attribute: propertyId("m_IsActive") },
  { path: propertyId("gate"), attribute: propertyId("m_Name") },
  {
    path: propertyId("gate"),
    attribute: propertyId("m_IsActive"),
    customType: 1,
  },
  {
    path: propertyId("gate"),
    attribute: propertyId("m_IsActive"),
    isPPtrCurve: 1,
  },
])("ignores an invalid binding %o without shifting later curves", (binding) => {
  const [input, asset] = delayedEffect({
    activation: [[0, 0]],
    bladeDelay: 0,
  });
  const clip = asset.nodes[0].clip!;
  // The invalid streamed binding must still consume the first scalar.
  const bindings = clip.m_ClipBindingConstant.genericBindings;
  bindings.unshift({ ...bindings[0], ...binding });
  clip.m_MuscleClip.m_Clip.data.m_ConstantClip.data.push(1);
  const sim = createEffectSimulation(input, asset);
  sim.advanceTime(1 / 32);
  expect(sim.nodes[1].activeInHierarchy).toBe(true);
  expect(sim.nodes[2].activeInHierarchy).toBe(true);
});

it("writes a duplicate activation key only once without shifting later curves", () => {
  const [input, asset] = delayedEffect({ bladeDelay: 0 });
  const binding = activeBinding("gate/blade");
  asset.nodes[0].clip = testClip(
    [binding, { ...binding }, positionBinding("gate")],
    [0, 1, 12, 0, 0],
  );
  const sim = createEffectSimulation(input, asset);
  const frame = sim.nodes[2].particle!.emitter!;
  sim.advanceTime(1 / 32);
  expect(sim.nodes[1].local.position.x).toBe(12);
  expect(frame.liveCount).toBe(1);
  const first = frame.particles[0];
  sim.advanceTime(1 / 32);
  expect(frame.particles[0]).toBe(first);
});

// BindingSort (0x8EF4B2) visits gate/leaf (639522073) before gate
// (3089864852). The child must already be off when its parent opens.
it.each([false, true])(
  "orders activation writes independently of the streamed channels (leaf first=%s)",
  (leafFirst) => {
    const [input, asset] = delayedEffect({ animateParent: true });
    const [root, gate, leaf] = asset.nodes;
    gate.active = false;
    leaf.name = "leaf";
    const paths = leafFirst ? ["gate/leaf", "gate"] : ["gate", "gate/leaf"];
    root.clip = testClip(paths.map(activeBinding), []);
    const stream = root.clip.m_MuscleClip.m_Clip.data.m_StreamedClip;
    stream.curveCount = 2;
    stream.frames = [0, 2 / 32].map((time) => ({
      time,
      keys: paths.map((path, i) => [
        i,
        0,
        0,
        0,
        Number(path === "gate" || time > 0),
      ]),
    }));
    const original = structuredClone(root.clip);
    const sim = createEffectSimulation(input, asset);
    const child = sim.nodes[2];
    sim.advanceTime(1 / 32);
    expect(sim.nodes[1].activeSelf).toBe(true);
    expect(child.activeSelf).toBe(false);
    expect(child.invokeAt).toBeUndefined();
    sim.advanceTime(1 / 32);
    expect(child.invokeAt).toBe(6 / 32);
    expect(child.activeSelf).toBe(false);
    expect(child.particle!.emitter!.liveCount).toBe(0);
    sim.advanceTime(1 / 32);
    expect(child.invokeAt).toBe(6 / 32);
    expect(child.particle!.emitter!.liveCount).toBe(1);
    expect(root.clip).toEqual(original);
  },
);

// DirectorManager::ExecuteStage (0x622147, 0x62217C) processes new play
// commands after the batch. The child first writes on the next frame.
it.each([false, true])(
  "starts a child Animator one batch after its parent enables it (unscaled=%s)",
  (unscaled) => {
    const [input, asset] = delayedEffect({
      animateParent: true,
      activation: [[0, 1]],
      bladeDelay: 0,
    });
    const gate = asset.nodes[1];
    gate.active = false;
    gate.unscaledAnimation = unscaled;
    gate.clip = testClip([positionBinding("blade")], [0, 0], [[0, 0, 1]]);
    const sim = createEffectSimulation(input, asset);
    const blade = sim.nodes[2];
    sim.advanceTime(1 / 32, { unscaledSeconds: 1 / 16 });
    expect(blade.activeInHierarchy).toBe(true);
    expect(blade.local.position.x).toBe(0);
    sim.advanceTime(1 / 32, { unscaledSeconds: 1 / 16 });
    expect(blade.local.position.x).toBe(unscaled ? 1 / 16 : 1 / 32);
  },
);

it("allows a burst before a newly enabled Animator can close its child", () => {
  const [input, asset] = delayedEffect({
    animateParent: true,
    activation: [[0, 1]],
    bladeDelay: 0,
  });
  const gate = asset.nodes[1];
  gate.active = false;
  gate.clip = testClip([activeBinding("blade")], [0]);
  const sim = createEffectSimulation(input, asset);
  const frame = sim.nodes[2].particle!.emitter!;
  sim.advanceTime(1 / 32);
  expect(frame.liveCount).toBe(1);
  sim.advanceTime(1 / 32);
  expect(frame.liveCount).toBe(0);
});

// SetVectorIndexed starts a missing override at zero (0x396F2F), including
// the first write after Animator::Deactivate drops the property sheet.
it.each([false, true])(
  "draws the surface until the first vector write of each activation (full=%s)",
  (full) => {
    const [input, asset] = delayedEffect({
      animateParent: true,
      activation: [
        [0, 1],
        [3 / 32, 0],
        [4 / 32, 1],
      ],
      bladeDelay: 0,
    });
    const [, gate, blade] = asset.nodes;
    gate.active = false;
    const channels = (name: string, index: number) =>
      (full ? [0, 1, 2, 3] : [index]).map((i) =>
        materialBinding("blade", name, i),
      );
    gate.clip = testClip(
      [...channels("_TintColor", 3), ...channels("_MainTex_ST", 2)],
      full ? [1, 0.25, 0.5, 0.5, 1, 2, 0.75, 0.25] : [0.5, 0.75],
    );
    const surface = blade.draws[0].surface;
    surface.colors._TintColor = { r: 0.5, g: 1, b: 0.25, a: 1 };
    surface.maps._MainTex = {
      m_Texture: null,
      m_Scale: vec(2, 3),
      m_Offset: vec(0.25, 0.5),
    };
    const root = new Container();
    const playback = instantiateEffect(input, asset, root);
    onTestFinished(playback.dispose);
    const mesh = root.children[0] as Mesh;
    function frame(tint: number[], uv: number[]) {
      playback.advanceTime(1 / 32);
      playback.draw();
      expect(mesh.visible).toBe(true);
      expect(Array.from(mesh.geometry.getBuffer("aTint").data)).toEqual(
        Array(4).fill(tint).flat(),
      );
      expect(Array.from(mesh.geometry.uvs)).toEqual(uv);
    }
    function activation() {
      frame([1, 2, 0.5, 2], [0.25, 3.5, 2.25, 3.5, 2.25, 0.5, 0.25, 0.5]);
      if (full)
        frame([2, 0.5, 1, 1], [0.75, 2.25, 1.75, 2.25, 1.75, 0.25, 0.75, 0.25]);
      else frame([0, 0, 0, 1], [0.75, 0, 0.75, 0, 0.75, 0, 0.75, 0]);
    }
    activation();
    playback.advanceTime(1 / 32);
    playback.draw();
    expect(mesh.visible).toBe(false);
    activation();
  },
);

// Animator::Deactivate (0x9000A7) drops just the bound renderers' custom
// properties, even if the controller will keep its time.
it.each([false, true])(
  "clears the bound renderer until its Animator next samples (keep=%s)",
  (keep) => {
    const [input, asset] = delayedEffect({
      animateParent: true,
      bladeDelay: 0,
    });
    const [root, gate, blade] = asset.nodes;
    const otherDraw = billboardDraw();
    asset.nodes.push({
      ...blade,
      name: "other",
      renderer: { typeID: 199, material: otherDraw.surface },
      draws: [otherDraw],
    });
    root.clip = testClip(
      [activeBinding("gate"), materialBinding("gate/other", "_Amount")],
      [0.875],
      [
        [0, 1],
        [2 / 32, 0],
        [3 / 32, 1],
      ],
    );
    gate.keepAnimatorStateOnDisable = keep;
    gate.clip = testClip(
      [materialBinding("blade", "_Amount"), activeBinding("other")],
      [1],
      [[0, 0.5, 1]],
    );
    const surface = blade.draws[0].surface;
    surface.floats._Amount = 0.25;
    const sim = createEffectSimulation(input, asset);
    const second = createEffectSimulation(input, asset);
    const [, , target, other] = sim.nodes;
    const amount = () => paint(target, surface, sim.time).threshold;
    expect(target.properties.size).toBe(0);
    sim.advanceTime(1 / 32);
    second.advanceTime(1 / 32);
    const old = property(target, "_Amount");
    const unrelated = property(other, "_Amount");
    expect(old).toEqual([0.5 + 1 / 32]);
    expect(unrelated).toEqual([0.875]);
    expect(property(second.nodes[2], "_Amount")).not.toBe(old);

    sim.advanceTime(1 / 32);
    expect(target.properties.size).toBe(0);
    expect(property(other, "_Amount")).toBe(unrelated);
    sim.advanceTime(1 / 32);
    expect(target.activeInHierarchy).toBe(true);
    expect(target.properties.size).toBe(0);
    expect(amount()).toBe(0.25);
    sim.advanceTime(1 / 32);
    expect(amount()).toBe(0.5 + (keep ? 3 : 1) / 32);
    expect(property(target, "_Amount")).not.toBe(old);
    expect(property(second.nodes[2], "_Amount")).toEqual([0.5 + 1 / 32]);
    expect(surface.floats._Amount).toBe(0.25);
  },
);

it.each([false, true])(
  "drops stale writes when two Animators disable and re-enable a host in one batch (keep=%s)",
  (keep) => {
    const [input, asset] = delayedEffect({
      animateParent: true,
      bladeDelay: 0,
    });
    const [root, gate, blade] = asset.nodes;
    // The outer Animator closes the gate on frame one, the inner reopens it.
    root.clip = testClip(
      [activeBinding("inner/gate")],
      [],
      [
        [0, 0],
        [1 / 16, 1],
      ],
    );
    asset.nodes.splice(1, 0, {
      ...gate,
      name: "inner",
      clip: testClip([activeBinding("gate")], [1]),
    });
    gate.parent = 1;
    blade.parent = 2;
    gate.keepAnimatorStateOnDisable = keep;
    gate.clip = testClip(
      [positionBinding("blade"), activeBinding("blade")],
      [0, 0, 0],
      [[0, 0, 1]],
    );
    const sim = createEffectSimulation(input, asset);
    const child = sim.nodes[3];
    sim.advanceTime(1 / 32);
    expect(sim.nodes[2].activeInHierarchy).toBe(true);
    expect(child.local.position.x).toBe(1 / 32);
    expect(child.activeSelf).toBe(true);
    expect(child.particle!.emitter!.liveCount).toBe(1);
    sim.advanceTime(1 / 32);
    expect(child.local.position.x).toBe(keep ? 2 / 32 : 1 / 32);
    expect(child.activeSelf).toBe(false);
  },
);

// Awake queues 16 and 18 run for the entire subtree before the parent
// FxDelay can close it in queue 21 (0x69CBE7, 0x69CB0B, 0x69ABAC).
it.each([
  { keep: true, initial: true },
  { keep: true, initial: false },
  { keep: false, initial: true },
  { keep: false, initial: false },
])(
  "binds child defaults before a parent delay (keep=$keep, initial=$initial)",
  ({ keep, initial }) => {
    const [input, asset] = delayedEffect({
      animateParent: true,
      bladeDelay: 0,
    });
    const [root, gate, leaf] = asset.nodes;
    const path = "middle/parent";
    // BindingSort opens parent, writes gate, then changes leaf while the
    // parent is waiting. Middle reopens gate after root closes it on F3.
    root.clip = testClip(
      [
        activeBinding(`${path}/gate`),
        activeBinding(path),
        activeBinding(`${path}/gate/leaf`),
      ],
      [1, Number(!initial)],
      [
        [0, 1],
        [3 / 32, 0],
        [4 / 32, 1],
      ],
    );
    asset.nodes.splice(
      1,
      0,
      {
        ...gate,
        name: "middle",
        clip: testClip([activeBinding("parent/gate")], [1]),
      },
      { ...gate, name: "parent", parent: 1, active: false, delay: 1 / 8 },
    );
    gate.parent = 2;
    gate.keepAnimatorStateOnDisable = keep;
    gate.clip = testClip(
      [activeBinding("leaf"), materialBinding("leaf", "_Amount")],
      [Number(!initial), 0.75],
    );
    leaf.name = "leaf";
    leaf.parent = 3;
    leaf.active = initial;
    leaf.draws[0].surface.floats._Amount = 0.25;
    const sim = createEffectSimulation(input, asset);
    const [, , parent, host, child] = sim.nodes;
    const particle = child.particle!;
    sim.advanceTime(1 / 32);
    expect(parent.invokeAt).toBe(5 / 32);
    expect(host.activeInHierarchy).toBe(false);
    expect(child.activeSelf).toBe(!initial);
    expect(child.activeInHierarchy).toBe(false);
    expect(particle.emitter!.totalBorn).toBe(0);
    expect(particle.emitter!.liveCount).toBe(0);

    sim.advanceTime(1 / 32);
    expect(host.activeInHierarchy).toBe(true);
    expect(parent.invokeAt).toBe(5 / 32);
    expect(property(child, "_Amount")).toBeUndefined();
    sim.advanceTime(1 / 32);
    const restored = keep ? initial : !initial;
    expect(child.activeInHierarchy).toBe(restored);
    expect(particle.emitter!.liveCount).toBe(Number(restored));
    expect(property(child, "_Amount")).toEqual([0.25]);
    sim.advanceTime(1 / 32);
    expect(child.activeInHierarchy).toBe(!initial);
    expect(property(child, "_Amount")).toEqual([0.75]);
    expect(parent.invokeAt).toBe(5 / 32);
    sim.advanceTime(1 / 32);
    expect(parent.invokeAt).toBeUndefined();
    expect(host.activeInHierarchy).toBe(true);
  },
);

// UpdateAvatars (0x90B6D8) reloads the current binding/output pointers of
// an already scheduled Animator. A host reopened next frame has no job.
it.each([
  { keep: true, initial: true, sameFrame: true, reopened: true },
  { keep: true, initial: false, sameFrame: true, reopened: false },
  { keep: false, initial: true, sameFrame: true, reopened: false },
  { keep: false, initial: false, sameFrame: true, reopened: true },
  { keep: true, initial: true, sameFrame: false, reopened: false },
  { keep: true, initial: false, sameFrame: false, reopened: true },
  { keep: false, initial: true, sameFrame: false, reopened: false },
  { keep: false, initial: false, sameFrame: false, reopened: true },
])(
  "restores only a scheduled Animator's defaults (keep=$keep, initial=$initial, sameFrame=$sameFrame)",
  ({ keep, initial, sameFrame, reopened }) => {
    const [input, asset] = delayedEffect({
      animateParent: true,
      bladeDelay: 0,
      activation: [
        [0, 1],
        [2 / 32, 0],
        [3 / 32, 1],
      ],
    });
    const [root, gate, blade] = asset.nodes;
    root.clip!.m_ClipBindingConstant.genericBindings[0] =
      activeBinding("inner/gate");
    asset.nodes.splice(1, 0, {
      ...gate,
      name: "inner",
      clip: sameFrame ? testClip([activeBinding("gate")], [1]) : undefined,
    });
    gate.parent = 1;
    blade.parent = 2;
    blade.active = initial;
    const surface = blade.draws[0].surface;
    surface.colors._TintColor = { r: 1, g: 0.5, b: 1, a: 0.25 };
    gate.keepAnimatorStateOnDisable = keep;
    gate.clip = testClip(
      [activeBinding("blade"), materialBinding("blade", "_TintColor", 3)],
      [Number(!initial), 0.75],
    );
    const sim = createEffectSimulation(input, asset);
    const child = sim.nodes.at(-1)!;
    const tint = () => paint(child, surface, sim.time).tint;
    sim.advanceTime(1 / 32);
    expect(child.activeSelf).toBe(!initial);
    expect(tint()).toEqual([0, 0, 0, 0.75]);
    sim.advanceTime(1 / 32);
    expect(sim.nodes[2].activeInHierarchy).toBe(sameFrame);
    expect(child.activeSelf).toBe(reopened);
    expect(child.particle!.emitter!.liveCount).toBe(
      Number(sameFrame && reopened),
    );
    const surfaceTint = [1, 0.5, 1, 0.25];
    expect(tint()).toEqual(sameFrame ? [0, 0, 0, 0.25] : surfaceTint);
    expect(property(child, "_TintColor")).toEqual(
      sameFrame ? [0, 0, 0, 0.25] : undefined,
    );
    sim.advanceTime(1 / 32);
    expect(sim.nodes[2].activeInHierarchy).toBe(true);
    expect(child.activeSelf).toBe(!initial);
    expect(child.particle!.emitter!.liveCount).toBe(Number(!initial));
    expect(tint()).toEqual(sameFrame ? [0, 0, 0, 0.75] : surfaceTint);
    expect(property(child, "_TintColor")).toEqual(
      sameFrame ? [0, 0, 0, 0.75] : undefined,
    );
    sim.advanceTime(1 / 32);
    expect(child.activeSelf).toBe(!initial);
    expect(tint()).toEqual([0, 0, 0, 0.75]);
  },
);

it.each([false, true])(
  "captures defaults at rebind before a third ancestor overwrites them (keep=%s)",
  (keep) => {
    const [input, asset] = delayedEffect({
      animateParent: true,
      bladeDelay: 0,
    });
    const [root, gate, blade] = asset.nodes;
    blade.draws[0].surface.floats._Amount = 0.25;
    // On frame two, the root closes the gate and writes a new material
    // override. The middle Animator reopens it and the third changes both
    // values before the gate's own pending job runs.
    root.clip = testClip(
      [
        activeBinding("middle/third/gate"),
        materialBinding("middle/third/gate/blade", "_Amount"),
      ],
      [0.375],
      [
        [0, 1],
        [2 / 32, 0],
      ],
    );
    const keys = [
      [0, 1],
      [2 / 32, 0],
    ];
    asset.nodes.splice(
      1,
      0,
      {
        ...gate,
        name: "middle",
        clip: testClip([activeBinding("third/gate")], [1]),
      },
      {
        ...gate,
        name: "third",
        parent: 1,
        clip: testClip(
          [
            activeBinding("gate/blade"),
            materialBinding("gate/blade", "_Amount"),
          ],
          [0.875],
          keys,
        ),
      },
    );
    gate.parent = 2;
    blade.parent = 3;
    gate.keepAnimatorStateOnDisable = keep;
    gate.clip = testClip(
      [activeBinding("blade"), materialBinding("blade", "_Amount")],
      [0.75],
      keys,
    );
    const sim = createEffectSimulation(input, asset);
    const child = sim.nodes[4];
    sim.advanceTime(1 / 32);
    expect(property(child, "_Amount")).toEqual([0.75]);
    expect(child.activeSelf).toBe(true);
    sim.advanceTime(1 / 32);
    expect(child.activeSelf).toBe(true);
    expect(child.particle!.emitter!.liveCount).toBe(1);
    expect(property(child, "_Amount")).toEqual([keep ? 0.25 : 0.375]);
  },
);

it.each([false, true])(
  "writes the closing frame's transform and skips the reopening frame (keep=%s)",
  (keep) => {
    const [input, asset] = delayedEffect({
      animateParent: true,
      bladeDelay: 0,
      activation: [
        [0, 1],
        [2 / 32, 0],
        [3 / 32, 1],
      ],
    });
    const gate = asset.nodes[1];
    gate.keepAnimatorStateOnDisable = keep;
    gate.clip = testClip([positionBinding("blade")], [0, 0], [[0, 0, 1]]);
    const sim = createEffectSimulation(input, asset);
    const blade = sim.nodes[2];
    sim.advanceTime(1 / 32);
    expect(blade.local.position.x).toBe(1 / 32);
    sim.advanceTime(1 / 32);
    expect(blade.activeInHierarchy).toBe(false);
    expect(blade.local.position.x).toBe(2 / 32);
    sim.advanceTime(1 / 32);
    expect(blade.activeInHierarchy).toBe(true);
    expect(blade.local.position.x).toBe(2 / 32);
    sim.advanceTime(1 / 32);
    expect(blade.local.position.x).toBe(keep ? 3 / 32 : 1 / 32);
  },
);

it("skips activation writes from an inactive Animator owner", () => {
  const [input, asset] = delayedEffect({ activation: [[0, 1]] });
  const [root, gate] = asset.nodes;
  gate.active = false;
  gate.clip = root.clip!;
  delete root.clip;
  gate.clip.m_ClipBindingConstant.genericBindings[0].path = propertyId("blade");
  const sim = createEffectSimulation(input, asset);
  sim.advanceTime(1 / 32);
  expect(sim.nodes[2].activeSelf).toBe(false);
});

it("starts a fresh wait if the callback ran while the parent was inactive", () => {
  const advance = delayedEmitter({
    animateParent: true,
    activation: [
      [0, 1],
      [1 / 16, 0],
      [1 / 4, 1],
    ],
  });
  expect(advance(1 / 16)).toBe(false);
  expect(advance(1 / 16)).toBe(false); // Callback while hidden.
  expect(advance(1 / 8)).toBe(false); // Parent on.
  expect(advance(1 / 16)).toBe(false);
  expect(advance(1 / 8)).toBe(true);
});

function overlappingDelays(bladeDelay: number, middle = false) {
  const [input, asset] = delayedEffect({
    animateParent: true,
    parentDelay: 1 / 8,
    bladeDelay,
    activation: [
      [0, 1],
      [3 / 16, 0],
      [1 / 4, 1],
    ],
  });
  const [, gate, child] = asset.nodes;
  gate.active = false;
  child.active = false;
  if (middle) {
    asset.nodes.splice(2, 0, {
      name: "middle",
      parent: 1,
      active: true,
      local: gate.local,
      delay: 0,
      draws: [],
    });
    child.parent = 2;
  }
  const sim = createEffectSimulation(input, asset);
  const blade = sim.nodes.at(-1)!;
  sim.advanceTime(0);
  blade.activeSelf = true; // External activation under the waiting parent.
  sim.advanceTime(1 / 8); // Parent callback starts the child's wait.
  sim.advanceTime(1 / 16); // Close the parent.
  sim.advanceTime(1 / 16); // Reopen it and schedule its second Invoke.
  expect(blade.invokeAt).toBe(1 / 8 + bladeDelay);
  expect(sim.nodes[1].invokeAt).toBe(3 / 8);
  return { sim, blade };
}

// DelayedCallManager::Update (0x3583D0) visits the earlier deadline
// first. At equal deadlines the child was registered first, at 125 ms.
it.each([3 / 16, 1 / 4])(
  "dispatches the child's earlier or tied Invoke first (delay %s)",
  (delay) => {
    const { sim, blade } = overlappingDelays(delay);
    sim.advanceTime(5 / 32); // 406.25 ms, both callbacks are due.
    expect(blade.activeInHierarchy).toBe(false);
    expect(blade.particle!.emitter!.liveCount).toBe(0);
    expect(blade.invokeAt).toBe(13 / 32 + delay);
    sim.advanceTime(delay);
    expect(blade.particle!.emitter!.liveCount).toBe(1);
  },
);

it("propagates activation through an intermediate node before the next due Invoke", () => {
  const { sim, blade } = overlappingDelays(9 / 32, true);
  // The parent (375 ms) and child (406.25 ms) are both overdue.
  sim.advanceTime(3 / 16);
  expect(blade.activeInHierarchy).toBe(true);
  expect(blade.invokeAt).toBeUndefined();
  expect(blade.particle!.emitter!.liveCount).toBe(1);
});

it("keeps the child Invoke from a transient activation before Animator writes", () => {
  const sim = createEffectSimulation(
    ...delayedEffect({
      parentDelay: 1 / 8,
      bladeDelay: 1 / 4,
      activation: [
        [0, 1],
        [1 / 8, 0],
        [3 / 16, 1],
      ],
    }),
  );
  const blade = sim.nodes[2];
  sim.advanceTime(1 / 32);
  sim.advanceTime(3 / 32); // Parent callback, then the Animator writes false.
  expect(blade.activeSelf).toBe(false);
  expect(blade.invokeAt).toBe(3 / 8);
  sim.advanceTime(1 / 16);
  expect(blade.activeInHierarchy).toBe(true);
  expect(blade.particle!.emitter!.liveCount).toBe(1);
  expect(blade.invokeAt).toBe(3 / 8);
});

it("clears particles when the parent turns off and on within one frame", () => {
  const sim = createEffectSimulation(
    ...delayedEffect({
      bladeDelay: 0,
      activation: [[0, 1]],
    }),
  );
  const [, gate, blade] = sim.nodes;
  const emitter = blade.particle!.emitter!;
  sim.advanceTime(1 / 32);
  expect(emitter.particles).toHaveLength(1);
  const first = emitter.particles[0];
  gate.activeSelf = false;
  expect(emitter.liveCount).toBe(0);
  gate.activeSelf = true;
  sim.advanceTime(1 / 32);
  expect(emitter.liveCount).toBe(1);
  expect(emitter.particles[0]).not.toBe(first);
});

// At 281.25 ms the parent Invoke runs before the Animator writes true again.
it("lets the held key reopen the child in the parent's callback frame", () => {
  const sim = createEffectSimulation(
    ...delayedEffect({
      parentDelay: 1 / 8,
      activation: [
        [0, 0],
        [1 / 16, 1],
      ],
    }),
  );
  const blade = sim.nodes[2];
  sim.advanceTime(1 / 16);
  expect(blade.activeSelf).toBe(true);
  expect(blade.activeInHierarchy).toBe(false);
  sim.advanceTime(7 / 32);
  expect(blade.invokeAt).toBe(13 / 32);
  expect(blade.particle!.emitter!.liveCount).toBe(1);
  sim.advanceTime(1 / 8);
  expect(blade.invokeAt).toBeUndefined();
  expect(blade.activeInHierarchy).toBe(true);
});

it("gives a child without FxDelay the full frame when its parent activates", () => {
  const advance = delayedEmitter({
    parentDelay: 1 / 8,
    bladeDelay: 0,
    startDelay: 1 / 16,
    activation: [
      [0, 0],
      [1 / 16, 1],
    ],
  });
  expect(advance(1 / 16)).toBe(false);
  expect(advance(3 / 32)).toBe(true);
});

it("starts a fresh FxDelay each time the Animator enables the emitter", () => {
  const advance = delayedEmitter();
  for (let i = 0; i < 16; i++) expect(advance(1 / 64)).toBe(false);
  // Enabled at 0.25 s. Each callback precedes its frame's particle update.
  expect(advance(0.125)).toBe(true);
  expect(advance(0.125)).toBe(true);
  expect(advance(0.125)).toBe(false);
  expect(advance(0.125)).toBe(false);
  expect(advance(0.125)).toBe(true);
  expect(advance(1 / 64)).toBe(true);
});

it("waits for the parent, FxDelay and startDelay without an Animator override", () => {
  const [input, asset] = delayedEffect({
    parentDelay: 0.375,
    startDelay: 6 / 32,
  });
  delete asset.nodes[0].clip;
  asset.nodes[2].active = true;
  const sim = createEffectSimulation(input, asset);
  const blade = sim.nodes[2];
  const emitter = blade.particle!.emitter!;
  sim.advanceTime(0.25);
  expect(blade.invokeAt).toBeUndefined();
  sim.advanceTime(0.125);
  expect(blade.invokeAt).toBe(0.5);
  sim.advanceTime(5 / 32); // Child callback leaves 1/32 s of startDelay.
  expect(emitter.liveCount).toBe(0);
  sim.advanceTime(1 / 32);
  expect(emitter.liveCount).toBe(0);
  sim.advanceTime(1 / 64);
  expect(emitter.liveCount).toBe(1);
});

// SimulateParticles (0xAD3F00) keeps ring-buffer particles alive beyond
// one lifetime. The ordinary free-list path must not claim these modes.
it.each([1, 2])(
  "rejects unsupported ring buffer mode %i before simulation",
  (ringBufferMode) => {
    expect(unsupportedModule({ ...localBurst(), ringBufferMode })).toBe(
      "ParticleSystem ring buffer",
    );
  },
);

it.each([4, 8])(
  "keeps forward velocity when shape %i collapses the entire direction",
  (type) => {
    const s = burstSettings();
    s.moveWithTransform = 0;
    s.InitialModule.startSpeed = constant(10);
    Object.assign(s.ShapeModule!, {
      type,
      length: 7,
      m_Scale: vec(1, 1, 0),
      m_Rotation: vec(0, 60),
    });
    expect(unsupportedModule(s)).toBeUndefined();
    const system = burst(s);
    system.advanceTime(0.016);
    expect(system.particles[0].velocity.z).toBeCloseTo(10, 4);
  },
);

it.each([billboard, stretch])(
  "uses the 2801 size floor for render mode $m_RenderMode",
  (renderer) => {
    const s = localBurst();
    s.InitialModule.startSpeed = constant(1);
    s.InitialModule.startSize = constant(1e-7);
    s.InitialModule.startSizeY = constant(1e-7);
    const draw = drawParticle(emitter(vec(), vec(0, 90)), s, {
      ...renderer,
      m_MinParticleSize: 1 / 12.8,
      m_MaxParticleSize: 0.5,
    });
    draw.advance(0.016);
    // Reference size 1e-6, original width 1e-7, screen minimum 100 px.
    const p = draw.batch.mesh.geometry.positions;
    expect(Math.abs(p[1] - p[7])).toBeCloseTo(10, 3);
  },
);

function curveKey(time: number, value: number, slope = 0) {
  return { time, value, inSlope: slope, outSlope: slope, weightedMode: 0 };
}

function keyedCurve(
  scalar: number,
  ...keys: Curve["maxCurve"]["m_Curve"]
): Curve {
  return { ...constant(scalar), minMaxState: 1, maxCurve: { m_Curve: keys } };
}

function linearRamp(scalar: number): Curve {
  return keyedCurve(scalar, curveKey(0, 0, 1), curveKey(1, 1, 1));
}

function betweenCurves(min: Curve, max: Curve): Curve {
  return { ...max, minMaxState: 2, minCurve: min.maxCurve };
}

function localVelocity(x: Curve, y: Curve, z: Curve) {
  return {
    x,
    y,
    z,
    inWorldSpace: false,
    orbitalX: constant(0),
    orbitalY: constant(0),
    orbitalZ: constant(0),
    radial: constant(0),
    speedModifier: constant(1),
  };
}

it("takes Hermite extrema for lifetime and integrated displacement for velocity", () => {
  const peak = linearRamp(1);
  Object.assign(peak.maxCurve.m_Curve[0], { value: 1, outSlope: 4 });
  Object.assign(peak.maxCurve.m_Curve[1], { value: 1, inSlope: -4 });
  expect(curveRange(peak)).toEqual([1, 2]);
  expect(curveIntegral(peak, 0.5, 0)).toBeCloseTo(5 / 6, 6);
  const reversing = linearRamp(2);
  reversing.maxCurve.m_Curve[0].value = -0.5;
  reversing.maxCurve.m_Curve[1].value = 0.5;
  expect(curveRange(reversing, true)[0]).toBeCloseTo(-0.25, 6);
});

it("integrates each velocity curve across its own keys and clamped tails", () => {
  const minCurve = linearRamp(1).maxCurve;
  Object.assign(minCurve.m_Curve[0], {
    time: 0.25,
    value: -1,
    outSlope: Infinity,
  });
  Object.assign(minCurve.m_Curve[1], { time: 0.5, value: 1 });
  const curve: Curve = { ...linearRamp(2), minMaxState: 2, minCurve };
  // At 0.75 the unscaled areas are -0.25 and 0.28125.
  expect(curveIntegral(curve, 0.75, 0.5)).toBeCloseTo(0.03125, 6);
});

// avg_snow_02 #23 retains a burst arc on a Box. DetermineSupportsProcedural
// (0xACA0E0) ignores arc settings for this shape.
it("ignores unused arc settings when admitting a Box and computing bounds", () => {
  const s = localBurst();
  s.ShapeModule = {
    ...burstSettings().ShapeModule!,
    type: 5,
    arc: { value: 360, mode: 3, spread: 0.25 },
  };
  expect(unsupportedModule(s)).toBeUndefined();
  expect(proceduralBoundsCenter(s)).toEqual(vec());
});

it("projects a rotated box's full size and keeps partial cone arcs procedural", () => {
  const s = localBurst();
  s.InitialModule.startSpeed = constant(2);
  s.ShapeModule = {
    ...burstSettings().ShapeModule!,
    type: 5,
    m_Position: vec(10, 2, 3),
    m_Rotation: vec(0, 35, 0),
    m_Scale: vec(4, 3, 9),
  };
  const center = proceduralBoundsCenter(s)!;
  expect(center.x).toBeCloseTo(7.68327585, 5);
  expect(center.y).toBeCloseTo(1.75, 5);
  expect(center.z).toBeCloseTo(3.8191522, 5);
  s.ShapeModule = {
    ...burstSettings().ShapeModule!,
    angle: 30,
    radius: { value: 1 },
    arc: { mode: 0, value: 60, spread: 0 },
  };
  expect(proceduralBoundsCenter(s)).toEqual(vec(0, 0, 1));
});

// AnimationCurveTpl<float>::Evaluate (0x48BE80), keys at 0.25 and 0.625.
// Loop repeats at the end key itself. PingPong reaches it before reversing.
it.each([
  { pre: 0, post: 1, before: 1, end: 0, after: 2, later: 1 },
  { pre: 1, post: 0, before: 2, end: 3, after: 1, later: 2 },
  { pre: 2, post: 2, before: 0, end: 3, after: 3, later: 3 },
])(
  "samples particle curve tails independently (pre $pre, post $post)",
  ({ pre, post, before, end, after, later }) => {
    const c = linearRamp(1);
    const [a, b] = c.maxCurve.m_Curve;
    Object.assign(a, { time: 0.25, outSlope: 8 });
    Object.assign(b, { time: 0.625, value: 3, inSlope: 8 });
    c.maxCurve.m_PreInfinity = pre;
    c.maxCurve.m_PostInfinity = post;
    expect(sample(c, 0.125)).toBeCloseTo(before, 5);
    expect(sample(c, 0.625)).toBeCloseTo(end, 5);
    expect(sample(c, 0.875)).toBeCloseTo(after, 5);
    expect(sample(c, 1.5)).toBeCloseTo(later, 5);
  },
);

// PC 2801 SizeModule::Update (0xB07BC0) -> AnimationCurve::Evaluate
// (0x48BE80). At age 10%, 10 * 0.01f is one float below the end key
// 0.1f. At age 50%, the quotient 0.5f / 0.1f rounds to exactly 5.
it.each([
  // The first step retains a segment ending at 0.020000003278255463.
  // At 2% a cold lookup returns zero, but this is the second step.
  { start: 0.1, end: 0.14, age: 2, size: 0.9999997615814209 },
  { start: 0, end: 0.1, age: 10, size: 0.9999999403953552 },
  { start: 0, end: 0.1, age: 50, size: 0 },
])(
  "samples the looping size curve at age $age%",
  ({ start, end, age, size }) => {
    const settings = burstSettings();
    settings.InitialModule.startLifetime = constant(1);
    const curve = keyedCurve(
      1,
      curveKey(Math.fround(start), 0, 10),
      curveKey(Math.fround(end), 1, 10),
    );
    curve.maxCurve.m_PreInfinity = 1;
    curve.maxCurve.m_PostInfinity = 1;
    settings.SizeModule = { curve, y: curve, separateAxes: false };
    expect(unsupportedModule(settings)).toBeUndefined();
    const system = burst(settings);
    system.advanceTime(0.0001);
    for (let i = 0; i < age / 2; i++) system.advanceTime(0.02);
    expect(system.particles[0].agePercent).toBe(age);
    expect(system.particles[0].sizeX).toBe(size);
    expect(sample(curve, end)).toBe(0);
  },
);

it("keeps optimized velocity bounds at 1 and extends a discontinuous last step", () => {
  const ramp = linearRamp(10);
  expect(curveRange(ramp, true)).toEqual([0, 5]);
  const keys = ramp.maxCurve.m_Curve;
  keys.splice(1, 0, { ...keys[0], time: 0.5, value: 0.5 });
  expect(curveRange(ramp, true)).toEqual([0, 5]);
  keys[2].inSlope = Infinity;
  // 10 * (0.125 + 0.51 * 0.5). Actual particle motion still ends at t=1.
  expect(curveRange(ramp, true)[1]).toBeCloseTo(3.8, 5);
  expect(curveIntegral(ramp, 1, 0)).toBeCloseTo(3.75, 5);
});

it("uses the generic bounds for both curves when only one needs a clamped tail", () => {
  const minCurve = linearRamp(1).maxCurve;
  for (const key of minCurve.m_Curve)
    Object.assign(key, { value: -1, inSlope: 0, outSlope: 0 });
  minCurve.m_Curve[1].time = 0.75;
  const pair: Curve = { ...linearRamp(2), minMaxState: 2, minCurve };
  const [min, max] = curveRange(pair, true);
  expect(min).toBeCloseTo(-2.02, 5);
  expect(max).toBeCloseTo(1.0201, 5);
});

it("includes the velocity zero crossing between 1 and 1.01 in generic bounds", () => {
  const v = linearRamp(10);
  const key = v.maxCurve.m_Curve[0];
  v.maxCurve.m_Curve = [0, 0.25, 0.5, 1].map((time) => ({
    ...key,
    time,
    value: time - 1.005,
  }));
  expect(curveRange(v, true)[0]).toBeCloseTo(-5.050125, 5);
});

// 0xACBFE0 limits the slot lookup to 0.99999f, while the selected
// polynomial still sees the full time. Equal key times use a 1e-4 span.
it.each([
  { split: 1, expected: 0.25 },
  { split: Math.fround(0.99999), expected: 0.27105504 },
])(
  "selects the native polynomial at a late split of $split",
  ({ split, expected }) => {
    const c = linearRamp(1);
    const keys = c.maxCurve.m_Curve;
    keys[0].outSlope = keys[1].inSlope = 0;
    keys.splice(1, 0, { ...keys[0], time: split, value: 0.25, inSlope: 0 });
    expect(sample(c, 1)).toBeCloseTo(expected, 6);
  },
);

// 0xACBFE0 and 0xAC0020 share the optimization flag for the two curves.
it("wraps both rate curves if the lower curve needs the generic path", () => {
  const { maxCurve } = linearRamp(1);
  maxCurve.m_PostInfinity = 1;
  const minCurve = { ...maxCurve };
  const pair: Curve = { ...linearRamp(1), minMaxState: 2, minCurve, maxCurve };
  expect(sample(pair, 1, 0.5)).toBe(1);
  minCurve.m_Curve = [0, 0.25, 0.75, 1].map((time) => ({
    ...maxCurve.m_Curve[0],
    time,
    value: time,
  }));
  expect(sample(pair, 1, 0.5)).toBe(0);
});

it("includes the new value when a lifetime jump starts another segment", () => {
  const life = linearRamp(1);
  const [a, b] = life.maxCurve.m_Curve;
  Object.assign(a, { value: 0.25, inSlope: 0, outSlope: Infinity });
  Object.assign(b, { value: 0.5, inSlope: 0, outSlope: 0 });
  life.maxCurve.m_Curve.splice(1, 0, { ...b, time: 0.5, value: 1 });
  expect(curveRange(life)).toEqual([0.25, 1]);
});

// FindMinMax (0xACC4B0 -> 0xAC7B10) visits even a zero-width segment.
it("counts a held lifetime peak at two coincident end keys", () => {
  const life = keyedCurve(
    1,
    { ...curveKey(0, 1), outSlope: "Infinity" },
    curveKey(1, 3),
    curveKey(1, 1),
  );
  expect(curveRange(life)).toEqual([1, 3]);
});

// MinMaxCurve::FindMinMax (0xACC4B0) scales the two slots after finding
// the extrema. CalculateProceduralBounds (0xF0BF90) uses them differently.
it("keeps the two speed slots in native order for a negative multiplier", () => {
  const s = localBurst();
  s.InitialModule.startSpeed = linearRamp(-4);
  s.ShapeModule = {
    ...burstSettings().ShapeModule!,
    type: 5,
    m_Position: vec(0, 0, 5),
  };
  expect(unsupportedModule(s)).toBeUndefined();
  expect(proceduralBoundsCenter(s)?.z).toBeCloseTo(2.75, 5);
});

// 0xACC7E0 -> 0x491980 -> 0x490E30. With unit scale the solver
// loses the root. Scaling to 0.8f changes the rounded coefficients.
it("decides whether the cubic root survives after scaling the velocity", () => {
  const z = keyedCurve(1, curveKey(0, -1, 6), curveKey(1, 1, 6));
  expect(curveRange(z, true)).toEqual([0, 0]);
  z.scalar = Math.fround(0.8);
  const s = localBurst();
  s.VelocityModule = localVelocity(linearRamp(0), linearRamp(0), z);
  expect(proceduralBoundsCenter(s)?.z).toBeCloseTo(-0.05, 6);
  expect(curveRange(z, true)[0]).toBeCloseTo(-0.1, 6);
});

// The 2801 cubic solver (0x490E30) can return no finite roots. This
// affects UpdateBounds (0xAD7C30) only, not the actual displacement.
it.each([
  { slope: 12, center: 1 },
  { slope: 11.9, center: 0.9735171 },
  { slope: 12.1, center: 0.9822193 },
])(
  "matches the procedural center for a reversing cubic with slope $slope",
  ({ slope, center }) => {
    const s = localBurst();
    const z = linearRamp(1);
    const [first, last] = z.maxCurve.m_Curve;
    Object.assign(first, { value: -1, outSlope: Math.fround(slope) });
    Object.assign(last, { value: 3, inSlope: 0 });
    s.VelocityModule = localVelocity(linearRamp(0), linearRamp(0), z);
    expect(unsupportedModule(s)).toBeUndefined();
    expect(curveIntegral(z, 0.09, 0)).toBeLessThan(0);
    expect(proceduralBoundsCenter(s)?.z).toBeCloseTo(center, 5);
  },
);

it("carries fractional emission across a loop and reuses expired slots", () => {
  const s = localBurst();
  // The second step crosses the boundary halfway through the interval.
  s.lengthInSec = 0.046875;
  s.looping = true;
  s.InitialModule.startLifetime = constant(0.02);
  s.EmissionModule.rateOverTime = constant(16);
  s.EmissionModule.m_Bursts = [];
  expect(unsupportedModule(s)).toBeUndefined();
  const system = burst(s);
  system.advanceTime(0.03125);
  expect(system.particles).toHaveLength(0);
  system.advanceTime(0.03125);
  const first = system.particles[0];
  expect(first.alive).toBe(true);
  system.advanceTime(0.03125);
  expect(first.alive).toBe(false);
  system.advanceTime(0.03125);
  expect(system.particles).toHaveLength(1);
  expect(system.particles[0]).not.toBe(first);
  expect(system.particles[0].alive).toBe(true);
});

it("uses the 2801 interval adjustment when every step spans a whole loop", () => {
  const s = localBurst();
  s.lengthInSec = 0.03125;
  s.looping = true;
  s.EmissionModule.rateOverTime = constant(16);
  s.EmissionModule.m_Bursts = [];
  const system = burst(s);
  system.advanceTime(0.03125);
  system.advanceTime(0.03125);
  // Update1Incremental passes [1e-6, 0] to EmitOverTime. Carry is 0.999968.
  expect(system.particles).toHaveLength(0);
  system.advanceTime(0.03125);
  expect(system.particles[0].agePercent).toBeCloseTo(3.1248, 4);
});

// Exercise the archive reader. Lower-level simulation tests may intentionally
// inject values outside ParticleSystemReadOnlyState::Transfer's bounds.
function bindWeatherPrefab(system: ParticleSystem, m_SortMode = 0) {
  const objects: { type: string; data: unknown }[] = [];
  const add = (type: string, data: unknown) => ({
    $ref: objects.push({ type, data }) - 1,
  });
  const material = add("Material", {
    m_Shader: add("Shader", { m_Name: "Torappu/Particles/Additive" }),
    m_SavedProperties: { m_TexEnvs: [], m_Colors: [], m_Floats: [] },
  });
  const particle = add("ParticleSystem", system);
  const components = [
    add("Transform", {
      m_Children: [],
      m_LocalPosition: vec(),
      m_LocalScale: vec(1, 1, 1),
      m_LocalRotation: { ...vec(), w: 1 },
    }),
    add("MonoBehaviour", {
      m_Enabled: 1,
      m_Script: add("MonoScript", { m_ClassName: "AVGEffectItem" }),
      _particleSystemList: [particle],
    }),
    particle,
    add("ParticleSystemRenderer", {
      ...billboard,
      m_SortMode,
      m_RenderAlignment: 0,
      m_Enabled: true,
      m_SortingOrder: 0,
      m_Materials: [material],
    }),
  ];
  const root = add("GameObject", {
    m_Name: "weather",
    m_IsActive: true,
    m_Component: components.map((component) => ({ component })),
  }).$ref;
  return readEffectPrefab(
    { objects, root, schemaVersion: 1, key: "background/weather" },
    "https://example.org/background/weather.avgfx.tar",
  );
}

function bindWeather(system: ParticleSystem) {
  const prefab = bindWeatherPrefab(system);
  const bound = prefab.nodes[0].particle!.system;
  expect(prefab.fadeSystems.has(bound)).toBe(true);
  return bound;
}

// 0xAC2410 -> 0xAE62E0 clamps serialized length before the first tick.
it("loads a 15 ms loop as 50 ms before a zero-time burst", () => {
  const s = localBurst();
  s.lengthInSec = Math.fround(0.015);
  s.looping = true;
  s.InitialModule.maxNumParticles = 8;
  s.InitialModule.startLifetime = constant(2);
  const system = burst(bindWeather(s));
  const counts = Array.from({ length: 6 }, () => {
    system.advanceTime(0.024);
    return system.particles.filter((p) => p.alive).length;
  });
  expect(counts).toEqual([1, 1, 2, 2, 3, 3]);
});

it("bounds the serialized duration and simulation speed at the native maxima", () => {
  const s = localBurst();
  s.lengthInSec = 200000;
  s.simulationSpeed = 200;
  const bound = bindWeather(s);
  expect([bound.lengthInSec, bound.simulationSpeed]).toEqual([100000, 100]);
});

// PC 2801 applies per-endpoint clamps before sampling, during Transfer.
function emitFourFrames(s: ParticleSystem) {
  const sim = burst(bindWeather(s));
  return Array.from({ length: 4 }, () => {
    sim.advanceTime(0.01);
    return sim.particles.filter((p) => p.alive).length;
  });
}

it.each([-0.1, 0])(
  "normalizes startDelay with minScalar %f during binding",
  (lo) => {
    const s = fixedRate(100, 40);
    s.moveWithTransform = 1;
    s.startDelay = randomRange(Math.fround(lo), Math.fround(0.1));
    const counts = emitFourFrames(s);
    expect(s.startDelay.minScalar).toBe(Math.fround(lo));
    expect(counts).toEqual([0, 0, 1, 2]);
  },
);

it.each([-100, 0])(
  "normalizes rateOverTime with minScalar %i during binding",
  (lo) => {
    const s = fixedRate(100, 40);
    s.moveWithTransform = 1;
    s.EmissionModule.rateOverTime = randomRange(lo, 100);
    const counts = emitFourFrames(s);
    expect(s.EmissionModule.rateOverTime.minScalar).toBe(lo);
    expect(counts).toEqual([0, 0, 1, 1]);
  },
);

it("preserves reversed ranges and only caps the emission rate", () => {
  const s = fixedRate(0);
  s.startDelay = randomRange(20_000_000, -1);
  s.EmissionModule.rateOverTime = randomRange(20_000_000, -1);
  const bound = bindWeather(s);
  expect(bound.startDelay).toEqual(randomRange(20_000_000, 0));
  expect(bound.EmissionModule.rateOverTime).toEqual(randomRange(10_000_000, 0));
  expect(s.startDelay.scalar).toBe(-1);
  expect(s.EmissionModule.rateOverTime).toEqual(randomRange(20_000_000, -1));
});

it("limits the serialized rate multiplier without changing the curve keys", () => {
  const s = fixedRate(0);
  s.EmissionModule.rateOverTime = linearRamp(20_000_000);
  const bound = bindWeather(s);
  expect(bound.EmissionModule.rateOverTime).toEqual(linearRamp(10_000_000));
  expect(s.EmissionModule.rateOverTime.scalar).toBe(20_000_000);
});

// PC 2801 Transfer and CheckConsistency (0xAC8520) across admitted modules.
it("normalizes InitialModule lifetime, size, speed, rotation, and gravity during binding", () => {
  const s = fixedRate(0, 20, 10);
  s.looping = false;
  s.moveWithTransform = 1;
  s.InitialModule.startLifetime = randomRange(-1, 1);
  s.InitialModule.startSize = randomRange(-2, 2);
  s.InitialModule.startSpeed = randomRange(-200000, 200000);
  s.InitialModule.startRotation = randomRange(-5000, 5000);
  s.InitialModule.gravityModifier = randomRange(-200000, 200000);
  s.InitialModule.randomizeRotationDirection = 2;
  const bound = bindWeather(s);
  expect(bound.InitialModule.startLifetime.minScalar).toBe(Math.fround(1e-4));
  expect(bound.InitialModule.startSize.minScalar).toBe(0);
  expect(bound.InitialModule.startSpeed).toEqual(randomRange(-100000, 100000));
  expect(bound.InitialModule.startRotation).toEqual(
    randomRange(
      Math.fround(-1745.3292236328125),
      Math.fround(1745.3292236328125),
    ),
  );
  expect(bound.InitialModule.gravityModifier).toEqual(
    randomRange(-100000, 100000),
  );
  expect(bound.InitialModule.randomizeRotationDirection).toBe(1);
  // Original manifest curves remain untouched.
  expect(s.InitialModule.startLifetime.minScalar).toBe(-1);
  expect(s.InitialModule.startSize.minScalar).toBe(-2);
  // Verify TwoConstants(-1, 1) lifetime and TwoConstants(-2, 2) size match native.
  const sim = burst(bound);
  sim.advanceTime(0.01);
  expect(sim.particles.slice(0, 5).map((p) => p.startSizeX)).toEqual([
    1.042521357536316, 0.653039276599884, 1.2334243059158325,
    0.5175467133522034, 1.2171610593795776,
  ]);
  expect(sim.particles[0].inverseLifetime).toBeCloseTo(1.58705294, 5);
  expect(sim.particles[1].inverseLifetime).toBeCloseTo(2.09972215, 5);
});

it("clamps constant startLifetime to 1e-4f during binding (0x1CF020)", () => {
  const s = fixedRate(0, 4, 1);
  s.looping = false;
  s.moveWithTransform = 1;
  s.InitialModule.startLifetime = constant(1e-5);
  const sim = burst(bindWeather(s));
  sim.advanceTime(0.00005);
  expect(sim.particles).toHaveLength(1);
  expect(sim.particles[0].agePercent).toBeCloseTo(0.00005, 8);
});

it("clamps burst count, time, and probability during binding (0xAE7630, 0xAF14D0)", () => {
  // Negative TwoConstants minScalar would wrap unsigned emission count to maxNumParticles.
  const s = fixedRate(0, 20, 1);
  s.looping = false;
  s.randomSeed = 1;
  s.moveWithTransform = 1;
  s.EmissionModule.m_Bursts[0] = {
    time: -0.5,
    countCurve: randomRange(-5, 5),
    cycleCount: 1,
    probability: 1.5,
  };
  const bound = bindWeather(s);
  expect(bound.EmissionModule.m_Bursts[0].time).toBe(0);
  expect(bound.EmissionModule.m_Bursts[0].countCurve).toEqual(
    randomRange(0, 5),
  );
  expect(bound.EmissionModule.m_Bursts[0].probability).toBe(1);
  const sim = burst(bound);
  sim.advanceTime(0.01);
  expect(sim.particles.filter((p) => p.alive)).toHaveLength(4);

  // Burst time beyond lengthInSec clamps to lengthInSec and fires on wrap.
  const late = fixedRate(0, 20, 3);
  late.looping = true;
  late.moveWithTransform = 1;
  late.EmissionModule.m_Bursts[0].time = 2.5;
  const lateSim = burst(bindWeather(late));
  const counts = [0, 1, 2].map(() => {
    lateSim.advanceTime(0.4);
    return lateSim.particles.filter((p) => p.alive).length;
  });
  expect(counts).toEqual([0, 0, 3]);
});

it("clamps ClampVelocityModule magnitude and dampen during binding (0xAFA620)", () => {
  const s = fixedRate(0, 4, 1);
  s.looping = false;
  s.moveWithTransform = 1;
  s.InitialModule.startSpeed = constant(10);
  s.ClampVelocityModule = {
    magnitude: constant(-2),
    dampen: 1.5,
    separateAxis: false,
    drag: constant(-1),
  };
  const bound = bindWeather(s);
  expect(bound.ClampVelocityModule?.magnitude.scalar).toBe(0);
  expect(bound.ClampVelocityModule?.dampen).toBe(1);
  expect(bound.ClampVelocityModule?.drag.scalar).toBe(0);
  const sim = burst(bound);
  sim.advanceTime(0.01);
  expect(sim.particles[0].velocity.z).toBe(0);
  expect(Number.isFinite(sim.particles[0].position.z)).toBe(true);
});

it("clamps NoiseModule frequency and ShapeModule parameters during binding (0xEEE5B0, 0xF09200)", () => {
  const s = fixedRate(0, 4, 1);
  s.looping = false;
  s.moveWithTransform = 1;
  s.NoiseModule = {
    ...noiseSettings(constant(200000)),
    frequency: 0,
    damping: true,
    scrollSpeed: constant(-200000),
  };
  s.ShapeModule = {
    type: 4,
    angle: 120,
    length: -2,
    radius: { value: 0 },
    radiusThickness: 2,
    arc: { value: 450, mode: 0, spread: 0 },
    m_Position: vec(),
    m_Rotation: vec(),
    m_Scale: vec(1, 1, 1),
    m_Texture: null,
    alignToDirection: false,
    randomDirectionAmount: -1,
    sphericalDirectionAmount: -1,
    randomPositionAmount: -1,
  };
  const bound = bindWeather(s);
  expect(bound.NoiseModule?.frequency).toBe(Math.fround(1e-4));
  expect(bound.NoiseModule?.strength.scalar).toBe(100000);
  expect(bound.NoiseModule?.scrollSpeed.scalar).toBe(-100000);
  expect(bound.ShapeModule?.angle).toBe(90);
  expect(bound.ShapeModule?.length).toBe(0);
  expect(bound.ShapeModule?.radiusThickness).toBe(1);
  expect(bound.ShapeModule?.radius.value).toBe(Math.fround(1e-4));
  expect(bound.ShapeModule?.arc.value).toBe(360);
});

it("clears prewarm on non-looping systems during binding (0xAF1760)", () => {
  const s = localBurst();
  s.looping = false;
  s.prewarm = true;
  const bound = bindWeather(s);
  expect(bound.prewarm).toBe(false);
  expect(unsupportedModule(bound)).toBeUndefined();
});

// CheckConsistency -> MinMaxCurve::Reset (0xAF1760 -> 0xAD08E0)
// runs before validation. The archive may still contain a delay curve.
it("resets a serialized start delay only for looping prewarm", () => {
  const s = prewarmed(constant(3), 2);
  s.startDelay = linearRamp(1);
  const bound = bindWeather(s);
  expect(bound.startDelay).toMatchObject({
    minMaxState: 0,
    minScalar: 0,
    scalar: 0,
  });
  expect(burst(bound).particles).toHaveLength(2);
  expect(s.startDelay.minMaxState).toBe(1);
  s.looping = false;
  expect(() => bindWeather(s)).toThrow("ParticleSystem timing");
  s.startDelay = constant(0.5);
  expect(bindWeather(s).startDelay.scalar).toBe(0.5);
  s.looping = true;
  s.prewarm = false;
  s.startDelay = linearRamp(1);
  expect(() => bindWeather(s)).toThrow("ParticleSystem timing");
});

// InitialModule::Start (0xB1152D) and RotationModule (0xAFC929) test
// reverse < random01 without guarding zero. Seed 11760281 hits random01 === 0.
it("flips rotation when randomizeRotationDirection is 0 and random01 is 0", () => {
  const s = fixedRate(0, 4, 1);
  s.looping = false;
  s.moveWithTransform = 1;
  s.randomSeed = 11760281;
  s.InitialModule.startRotation = constant(1);
  s.InitialModule.randomizeRotationDirection = 0;
  s.RotationModule = {
    curve: constant(2),
    x: constant(0),
    y: constant(0),
    separateAxes: false,
  };
  const sim = burst(bindWeather(s));
  sim.advanceTime(0.1);
  sim.advanceTime(0.1);
  expect(sim.particles[0].seed).toBe(3072831140);
  expect(sim.particles[0].rotation).toBeCloseTo(-1.35, 5);
});

// ForceModule::Update (0xAF2CF1) dispatches all three axes on x.minMaxState.
it("dispatches ForceModule on x.minMaxState when z uses a different start mode", () => {
  const s = fixedRate(0, 4, 4);
  s.looping = false;
  s.moveWithTransform = 1;
  s.ForceModule = {
    x: constant(0),
    y: constant(0),
    z: randomRange(2, 6),
    inWorldSpace: false,
    randomizePerFrame: false,
  };
  const sim = burst(bindWeather(s));
  sim.advanceTime(0.02);
  sim.advanceTime(0.03);
  for (const p of sim.particles) expect(p.velocity.z).toBeCloseTo(0.18, 5);
});

// Generic curve lookup compares float32 times even with JS double literals.
it("matches cached coincident first key when key times are JS double literals", () => {
  const curve: Curve = {
    minMaxState: 1,
    scalar: 1,
    minScalar: 0,
    maxCurve: {
      m_Curve: [
        { time: 0.2, value: 10, inSlope: 0, outSlope: 0, weightedMode: 0 },
        { time: 0.2, value: 20, inSlope: 0, outSlope: 0, weightedMode: 0 },
        { time: 0.6, value: 40, inSlope: 0, outSlope: 0, weightedMode: 0 },
      ],
      m_PreInfinity: 2,
      m_PostInfinity: 0,
    },
  };
  const sampler = createCurveSampler(curve, false);
  expect([0.1, 1.0, 0.2, 0.4, 1.0].map((t) => sampler(t, 0))).toEqual([
    10, 20, 10, 30, 20,
  ]);
});

it("bounds one-shot TwoConstants burst capacity to its upper count endpoint", () => {
  const s = localBurst();
  s.looping = false;
  s.InitialModule.maxNumParticles = 1000;
  s.EmissionModule.m_Bursts[0].countCurve = randomRange(5, 6);
  expect(particleCapacity(bindWeather(s))).toBe(6);
  s.EmissionModule.m_Bursts[0].countCurve = randomRange(1500, 2000);
  expect(particleCapacity(bindWeather(s))).toBe(1000);
});

// StartParticles (0xAD5A00) multiplies by the reciprocal duration.
it("samples the initial lifetime and size on the 10 ms key of a 5 s system", () => {
  const s = localBurst();
  s.lengthInSec = 5;
  const curve = linearRamp(1);
  curve.maxCurve.m_Curve = [0, Math.fround(0.002), 1].map((time, i) => ({
    time,
    value: i ? 2 : 1,
    inSlope: 0,
    outSlope: i ? 0 : "Infinity",
    weightedMode: 0,
  }));
  s.InitialModule.startSize = curve;
  s.InitialModule.startLifetime = curve;
  const system = burst(bindWeather(s));
  system.advanceTime(0.01);
  const p = system.particles[0];
  expect([p.startSizeX, p.inverseLifetime]).toEqual([2, 0.5]);
});

// UnityPlayer 2801: EmitOverTime -> EmitCommon -> StartModules.
it("spreads time-based births within the step at rain_far's rate", () => {
  const s = localBurst();
  s.InitialModule.startSpeed = constant(15);
  s.InitialModule.maxNumParticles = 16;
  s.EmissionModule.m_Bursts = [];
  s.EmissionModule.rateOverTime = constant(150);
  const system = burst(s);
  system.advanceTime(0.016);

  const positions = system.particles
    .map((p) => p.position.z)
    .sort((a, b) => a - b);
  expect(positions).toHaveLength(2);
  expect(positions[0]).toBeCloseTo(0.04, 5);
  expect(positions[1]).toBeCloseTo(0.14, 5);
});

function steppedCurve(time: number): Curve {
  return keyedCurve(
    10,
    { ...curveKey(0, 0), outSlope: Infinity },
    curveKey(Math.fround(time), 1),
    curveKey(1, 1),
  );
}

it("samples the rate at the end of the emission interval", () => {
  const s = localBurst();
  s.InitialModule.maxNumParticles = 4;
  s.EmissionModule.m_Bursts = [];
  s.EmissionModule.rateOverTime = linearRamp(1024);
  const system = burst(s);
  system.advanceTime(1 / 32);
  expect(system.particles).toHaveLength(1);
  system.advanceTime(1 / 32);
  expect(system.particles).toHaveLength(3);
});

// A narrow Hermite segment overflows. EmitOverTime (0xAF1B77)
// selects zero for the NaN sample and keeps the carry finite.
it("keeps emitting after a NaN rate sample", () => {
  const s = fixedRate(0, 4);
  s.EmissionModule.rateOverTime = keyedCurve(
    100,
    curveKey(0, 0),
    curveKey(Math.fround(0.0001), Math.fround(1e31)),
    curveKey(Math.fround(0.0002), 1),
    curveKey(1, 1),
  );
  const sim = burst(bindWeather(s));
  sim.advanceTime(0.00005);
  expect(sim.particles).toHaveLength(0);
  sim.advanceTime(0.02);
  expect(sim.particles).toHaveLength(2);
});

// The second step adds exactly 1e-4f. EmitCommon (0xAF1801) uses a
// spacing of 10000, so the birth is already over 10 ms old.
it("uses reciprocal spacing at the float emission threshold", () => {
  const s = fixedRate(0, 4);
  s.InitialModule.startLifetime = constant(Math.fround(0.01));
  const high = Math.fround(31.9984);
  s.EmissionModule.rateOverTime = keyedCurve(
    1,
    curveKey(0, high),
    curveKey(1 / 32, high),
    curveKey(1 / 16, Math.fround(0.0032)),
    curveKey(1, 0),
  );
  const sim = burst(bindWeather(s));
  sim.advanceTime(1 / 32);
  sim.advanceTime(1 / 32);
  expect(sim.particles).toHaveLength(0);
});

// EmitOverTime (0xAF19F0) accumulates float samples of the Hermite
// polynomial. Rounding only its final result changes the birth frame.
it.each([
  { duration: 0.125, rate: 20, from: 1, to: 0, frames: 4, fps: 40, count: 0 },
  { duration: 1, rate: 1000, from: 0, to: 1, frames: 15, fps: 60, count: 14 },
])(
  "preserves fractional emission across $frames frames at $fps fps",
  ({ duration, rate, from, to, frames, fps, count }) => {
    const s = localBurst();
    s.lengthInSec = duration;
    s.InitialModule.maxNumParticles = 32;
    s.EmissionModule.m_Bursts = [];
    s.EmissionModule.rateOverTime = keyedCurve(
      rate,
      curveKey(0, from),
      curveKey(1, to),
    );
    const system = burst(bindWeather(s));
    for (let i = 0; i < frames; i++) system.advanceTime(1 / fps);
    expect(system.particles).toHaveLength(count);
  },
);

it("samples the start speed at each particle's birth time", () => {
  const s = localBurst();
  s.InitialModule.startSpeed = linearRamp(32);
  s.InitialModule.maxNumParticles = 4;
  s.EmissionModule.m_Bursts = [];
  s.EmissionModule.rateOverTime = constant(64);
  const system = burst(s);
  system.advanceTime(1 / 32);

  const speeds = system.particles
    .map((p) => p.velocity.z)
    .sort((a, b) => a - b);
  expect(speeds).toHaveLength(2);
  expect(speeds[0]).toBeCloseTo(0.5, 4);
  expect(speeds[1]).toBeCloseTo(1, 4);
});

// StartModules (0xAD5320) interpolates normalized interval endpoints.
it("samples the third rate birth on the 10% speed key at 50 fps", () => {
  const s = localBurst();
  s.InitialModule.startSpeed = steppedCurve(0.1);
  s.InitialModule.maxNumParticles = 32;
  s.EmissionModule.m_Bursts = [];
  s.EmissionModule.rateOverTime = constant(30);
  const system = burst(bindWeather(s));
  for (let i = 0; i < 6; i++) system.advanceTime(0.02);
  expect(system.particles.map((p) => p.velocity.z)).toEqual([0, 0, 10]);
});

it("reuses an expired slot for emission in the same step", () => {
  const s = localBurst();
  s.InitialModule.maxNumParticles = 1;
  s.InitialModule.startLifetime = constant(0.01);
  s.EmissionModule.m_Bursts = [];
  s.EmissionModule.rateOverTime = constant(64);
  const system = burst(s);
  system.advanceTime(1 / 64);
  expect(system.particles[0].alive).toBe(true);
  system.advanceTime(1 / 64);
  expect(system.particles.filter((p) => p.alive)).toHaveLength(1);
  expect(system.particles[0].agePercent).toBeLessThan(0.001);
});

it("keeps gravity vertical when the local emitter is rotated 90 degrees about X", () => {
  const s = localBurst();
  s.InitialModule.gravityModifier = constant(1);
  const draw = drawParticle(emitter(vec(), vec(90)), s, billboard);
  draw.advance(0.016);
  draw.advance(0.016);
  const p = draw.batch.mesh.geometry.positions;
  expect((p[1] + p[5]) / 2).toBeCloseTo(0.251136, 3);
});

it("preserves both rate and burst births when filling a partially used SIMD group", () => {
  const s = localBurst();
  s.InitialModule.startLifetime = constant(0.02);
  s.InitialModule.maxNumParticles = 16;
  s.EmissionModule.rateOverTime = constant(150);
  s.EmissionModule.m_Bursts[0].countCurve = constant(2);
  const system = burst(s);
  system.advanceTime(0.016);
  system.advanceTime(0.016);
  const ages = system.particles.filter((p) => p.alive).map((p) => p.agePercent);
  expect(ages).toHaveLength(5);
  // Three survivors leave a one-slot gap, filled from the tail of the new group.
  expect(ages[3]).toBeCloseTo(60, 4);
  expect(ages[4]).toBeCloseTo(26.66667, 4);
});

it("counts expired rate lanes before committing a capacity-limited batch", () => {
  const s = localBurst();
  s.InitialModule.startLifetime = constant(0.02);
  s.InitialModule.maxNumParticles = 3;
  s.EmissionModule.rateOverTime = constant(150);
  s.EmissionModule.m_Bursts = [];
  const system = burst(s);
  for (const t of [0.016, 0.016, 0.03125]) system.advanceTime(t);
  const alive = system.particles.filter((p) => p.alive);
  expect(alive).toHaveLength(2);
  expect(alive[0].agePercent).toBeCloseTo(16.25, 4);
  expect(alive[1].agePercent).toBeCloseTo(49.58335, 4);
});

it("changes the emission cap per instance without killing live particles", () => {
  const s = localBurst();
  s.InitialModule.maxNumParticles = 32;
  s.EmissionModule.m_Bursts = [];
  s.EmissionModule.rateOverTime = constant(150);
  const a = burst(s),
    b = burst(s);
  const counts = [32, 1, 0, 8].map((cap) => {
    a.advanceTime(1 / 32, cap);
    b.advanceTime(1 / 32);
    return a.particles.length;
  });
  expect(counts).toEqual([4, 4, 4, 8]);
  expect(b.particles).toHaveLength(18);
  expect(s.InitialModule.maxNumParticles).toBe(32);
});

// NoiseModule::Update (0xEF15F0) only advances scroll for the existing range.
it.each([
  { rate: 64, steps: 2, scroll: [0, 1 / 32, 1 / 32] },
  { rate: 16, steps: 5, scroll: [0, 1 / 32] },
])(
  "shares the current noise offset across births at $rate particles/s",
  ({ rate, steps, scroll }) => {
    const s = localBurst();
    s.InitialModule.maxNumParticles = 8;
    s.EmissionModule.m_Bursts = [];
    s.EmissionModule.rateOverTime = constant(rate);
    s.NoiseModule = noiseSettings(constant(1), constant(2));
    const curl = vi.spyOn(noise, "curlNoise");
    onTestFinished(() => curl.mockRestore());
    const system = burst(s);
    for (let i = 0; i < steps; i++) system.advanceTime(1 / 64);
    expect(curl.mock.calls.map((call) => call[2])).toEqual(scroll);
  },
);

// ParticleSystemState::Tick -> Update1Incremental (0xAF2B60 -> 0xAD6F40).
it.each([
  { duration: 1 / 16, rate: 64, steps: 2, count: 2 },
  { duration: Math.fround(0.15), rate: 100, steps: 5, count: 12 },
])(
  "ages survivors without emitting on the step reaching $duration seconds",
  ({ duration, rate, steps, count }) => {
    const s = localBurst();
    s.lengthInSec = duration;
    s.InitialModule.maxNumParticles = 32;
    s.EmissionModule.m_Bursts = [];
    s.EmissionModule.rateOverTime = constant(rate);
    const system = burst(s);
    for (let i = 1; i < steps; i++) system.advanceTime(1 / 32);
    expect(system.particles).toHaveLength(count);
    const first = system.particles[0];
    const age = first.agePercent;
    system.advanceTime(1 / 32);
    expect(first.agePercent - age).toBeCloseTo(3.125, 5);
    expect(system.particles).toHaveLength(count);
  },
);

it("transforms local velocity into world simulation space before integrating it", () => {
  const s = localBurst();
  s.moveWithTransform = 1;
  s.VelocityModule = {
    x: constant(1),
    y: constant(0),
    z: constant(0),
    inWorldSpace: false,
    orbitalX: constant(0),
    orbitalY: constant(0),
    orbitalZ: constant(0),
    radial: constant(0),
    speedModifier: constant(1),
  };
  expect(unsupportedModule(s)).toBeUndefined();
  const system = createParticleSystem(s, () => ({
    position: vec(),
    transformVector: ({ x, y, z }) => vec(-y, 2 * x, z),
  }));
  system.advanceTime(0.016);
  system.advanceTime(0.016);
  const p = system.particles[0];
  expect(p.velocity).toMatchObject({ x: 0, y: 2, z: 0 });
  expect(p.position.y).toBeCloseTo(0.032, 6);
});

it("reverses angular velocity with the initial rotation direction", () => {
  const s = localBurst();
  s.InitialModule.randomizeRotationDirection = 1;
  s.InitialModule.startRotation = constant(2);
  s.RotationModule = {
    curve: constant(1),
    x: constant(0),
    y: constant(0),
    separateAxes: false,
  };
  expect(unsupportedModule(s)).toBeUndefined();
  const system = burst(s);
  system.advanceTime(0.016);
  system.advanceTime(0.016);
  expect(system.particles[0].rotation).toBeCloseTo(-2.016, 6);
});

function fixedBurst(randomSeed = 1111111) {
  const s = localBurst();
  s.autoRandomSeed = false;
  s.randomSeed = randomSeed;
  s.InitialModule.maxNumParticles = 10;
  return s;
}

function randomRange(minScalar: number, scalar: number): Curve {
  return { ...constant(scalar), minScalar, minMaxState: 3 };
}

// ResetSeeds -> InitialModule::Start, PC 2801. The 3D case uses the emission
// and lifetime settings from avg_blood_fire_01. Even constant Y/Z consume draws.
it.each([
  { seed: 1111111, size3D: true, expected: [1.84828138, 1.70544446] },
  {
    seed: 1111111,
    size3D: false,
    expected: [1.84828138, 2.72693563, 1.26402509],
  },
  { seed: 0, size3D: true, expected: [1.96518588, 3.36405611, 3.15149665] },
  { seed: -807552711, size3D: true, expected: [1.45739305, 2.19212699] },
])(
  "replays seed $seed with size3D=$size3D independently",
  ({ seed, size3D, expected }) => {
    const s = fixedBurst(seed);
    s.lengthInSec = 2;
    s.InitialModule.size3D = size3D;
    s.InitialModule.startLifetime = randomRange(
      Math.fround(0.1),
      Math.fround(0.8),
    );
    s.EmissionModule.rateOverTime = constant(5);
    expect(unsupportedModule(s)).toBeUndefined();
    const random = vi.spyOn(Math, "random").mockReturnValue(0.1);
    onTestFinished(() => random.mockRestore());
    const first = burst(s);
    first.advanceTime(1 / 32);
    const replay = burst(s);
    for (let i = 0; i < 13; i++) {
      if (i > 0) first.advanceTime(1 / 32);
      replay.advanceTime(1 / 32);
    }
    expect(random).not.toHaveBeenCalled();
    expect(first.particles).toEqual(replay.particles);
    const live = first.particles.filter((p) => p.alive);
    expect(live).toHaveLength(expected.length);
    live.forEach((p, i) =>
      expect(p.inverseLifetime).toBeCloseTo(expected[i], 5),
    );
  },
);

it("advances fixed birth seeds in groups of four and separates the shape stream", () => {
  const s = fixedBurst();
  s.ShapeModule = { ...burstSettings().ShapeModule!, type: 5 };
  s.EmissionModule.m_Bursts[0].countCurve = constant(5);
  const range = randomRange(0, 1);
  Object.assign(s.InitialModule, {
    startSize: range,
    startSizeY: range,
    startSpeed: range,
    startRotation: range,
    randomizeRotationDirection: 0.5,
  });
  const sim = burst(s);
  sim.advanceTime(1 / 32);
  const [first, , third, , fifth] = sim.particles;
  expect(first.position.x).toBeCloseTo(-0.021260679, 6);
  expect(first.position.y).toBeCloseTo(-0.130061686, 6);
  expect(first.position.z).toBeCloseTo(0.356278777, 6);
  expect(first.velocity.z).toBeCloseTo(0.20194724, 6);
  expect(first.sizeX).toBeCloseTo(0.52126068, 6);
  expect(first.sizeY).toBeCloseTo(0.02307677, 6);
  expect(third.rotation).toBeCloseTo(-0.46367675, 6);
  expect(fifth.sizeX).toBeCloseTo(0.39687377, 6);
});

it("uses one emission draw per step, including before a ranged burst", () => {
  const s = fixedBurst();
  s.EmissionModule.m_Bursts[0].countCurve = randomRange(1, 7);
  const initial = burst(s);
  initial.advanceTime(1 / 32);
  expect(initial.particles).toHaveLength(7);

  s.EmissionModule.m_Bursts = [];
  s.EmissionModule.rateOverTime = randomRange(0, 100);
  const sim = burst(s);
  const counts = Array.from({ length: 6 }, () => {
    sim.advanceTime(1 / 32);
    return sim.particles.length;
  });
  expect(counts).toEqual([0, 2, 4, 4, 6, 7]);
});

it.each([true, undefined])(
  "chooses one fresh seed per activation with autoRandomSeed=%s",
  (autoRandomSeed) => {
    const s = fixedBurst();
    s.autoRandomSeed = autoRandomSeed;
    s.InitialModule.startSize = randomRange(1, 2);
    s.EmissionModule.m_Bursts[0].countCurve = randomRange(3, 7);
    const random = vi.spyOn(Math, "random");
    onTestFinished(() => random.mockRestore());
    const node = emitter();
    const sim = createParticleEmitter(node, s);
    for (const seed of [1111109, 573051754]) {
      random.mockReturnValueOnce(seed / 0x100000000);
      node.activeInHierarchy = true;
      const replay = burst({ ...s, autoRandomSeed: false, randomSeed: seed });
      for (let i = 0; i < 2; i++) {
        sim.advanceTime(0.01);
        replay.advanceTime(0.01);
        expect(sim.frame.particles).toEqual(replay.particles);
      }
      node.activeInHierarchy = false;
      sim.advanceTime(0.01);
    }
    expect(random).toHaveBeenCalledTimes(2);
    expect(s.randomSeed).toBe(1111111);
  },
);

it("derives UV flips from each fixed particle seed", () => {
  const s = fixedBurst();
  s.EmissionModule.m_Bursts[0].countCurve = constant(4);
  const draw = drawParticle(emitter(), s, {
    ...billboard,
    m_Flip: vec(0.5, 0.5),
  });
  const random = vi.spyOn(Math, "random").mockReturnValue(0.5);
  onTestFinished(() => random.mockRestore());
  draw.advance(0.016);
  const { uvs } = draw.batch.mesh.geometry;
  expect([0, 8, 16, 24].map((i) => [uvs[i], uvs[i + 1]])).toEqual([
    [0, 1],
    [1, 0],
    [0, 1],
    [1, 0],
  ]);
  expect(random).not.toHaveBeenCalled();
});

it("frees the single slot for the second birth at a 14 ms lifetime", () => {
  const s = localBurst();
  s.looping = true;
  s.InitialModule.startLifetime = constant(Math.fround(0.014));
  s.EmissionModule.m_Bursts = [];
  s.EmissionModule.rateOverTime = constant(100);
  const sim = burst(s);
  sim.advanceTime(0.011);
  sim.advanceTime(0.013);
  expect(sim.particles[0].agePercent).toBeCloseTo(28.571434, 4);
});

it("clips a negative burst count to available slots as an unsigned request", () => {
  const s = localBurst();
  s.looping = true;
  s.lengthInSec = Math.fround(0.05);
  s.InitialModule.maxNumParticles = 8;
  s.EmissionModule.m_Bursts[0].countCurve = keyedCurve(
    4,
    { ...curveKey(0, 0.25), outSlope: -2 },
    { ...curveKey(1, 0.25), inSlope: 2 },
  );
  expect(unsupportedModule(s)).toBeUndefined();
  const sim = burst(s);
  sim.advanceTime(0.025);
  expect(sim.particles.filter((p) => p.alive)).toHaveLength(8);
});

// AccumulateBurst converts to a signed int32 first. The out-of-range
// result is sign-extended into the unsigned request before capacity clips it.
it.each([
  constant(2 ** 32),
  randomRange(2 ** 32, 2 ** 32),
  keyedCurve(2 ** 32, curveKey(0, 1), curveKey(1, 1)),
])("clips a 2^32 burst with mode $minMaxState on both paths", (curve) => {
  const s = prewarmedBurst(0, 1, 609);
  s.InitialModule.maxNumParticles = 4;
  s.EmissionModule.m_Bursts[0].countCurve = curve;
  expect(burst(bindWeather(s)).particles.map((p) => p.agePercent)).toEqual(
    Array(4).fill(Math.fround(99.99990845)),
  );
  s.prewarm = false;
  const regular = burst(bindWeather(s));
  regular.advanceTime(0.025);
  expect(regular.particles).toHaveLength(4);
});

it("adds a negative request to occupied slots before unsigned clipping", () => {
  const s = prewarmedBurst(0.05, 1, 609);
  s.InitialModule.maxNumParticles = 8;
  s.EmissionModule.rateOverTime = constant(64);
  s.EmissionModule.m_Bursts[0].countCurve = keyedCurve(
    1,
    curveKey(0, -3),
    curveKey(1, -3),
  );
  // Two recorded births plus (2 - 3) wraps back to one. The second
  // step records nothing, so the third particle comes from step three.
  const warm = burst(bindWeather(s));
  expect(warm.particles[2].agePercent).toBe(Math.fround(90.62490845));
  s.prewarm = false;
  const regular = burst(bindWeather(s));
  const count = () => regular.particles.filter((p) => p.alive).length;
  regular.advanceTime(1 / 32);
  expect(count()).toBe(2);
  regular.advanceTime(1 / 32);
  expect(count()).toBe(0);
  regular.advanceTime(1 / 32);
  expect(count()).toBe(2);
  expect(regular.particles[0].seed).toBe(3472983836);
});

// A 2^64 emission converts to 2^63. StartModules (0xAD557B) sees a
// zero low word, so all four births have the minimum time offset.
it("uses only the signed low word for ordinary rate lanes", () => {
  const s = fixedRate(0, 4);
  s.InitialModule.startLifetime = constant(Math.fround(0.01));
  s.EmissionModule.rateOverTime = keyedCurve(
    2 ** 22,
    curveKey(0, 2 ** 47),
    curveKey(1, 2 ** 47),
  );
  const sim = burst(bindWeather(s));
  sim.advanceTime(1 / 32);
  expect(sim.particles.map((p) => p.agePercent)).toEqual(
    Array(4).fill(Math.fround(0.0003125)),
  );
});

it("truncates fractional burst curve counts in AccumulateBurst (0xAF0B80)", () => {
  const s = localBurst();
  s.InitialModule.maxNumParticles = 4;
  const curve = linearRamp(1.75);
  for (const key of curve.maxCurve.m_Curve) {
    key.value = 1;
    key.inSlope = key.outSlope = 0;
  }
  s.EmissionModule.m_Bursts[0].countCurve = curve;
  expect(unsupportedModule(s)).toBeUndefined();
  const system = burst(s);
  system.advanceTime(0.016);
  expect(system.particles).toHaveLength(1);
});

it("evaluates burst counts at the interval end, including the tail of a loop", () => {
  const s = localBurst();
  s.InitialModule.maxNumParticles = 64;
  s.EmissionModule.m_Bursts[0].countCurve = linearRamp(64);
  const first = burst(s);
  first.advanceTime(1 / 32);
  expect(first.particles).toHaveLength(2);

  s.looping = true;
  s.EmissionModule.m_Bursts[0].time = 0.99;
  const loop = burst(s);
  loop.advanceTime(63 / 64);
  expect(loop.particles).toHaveLength(0);
  loop.advanceTime(1 / 32);
  expect(loop.particles).toHaveLength(64);
});

it.each([
  { seed: 3, expected: 3 },
  { seed: 0, expected: 4 },
  { seed: 2, expected: 5 },
])(
  "selects from the inclusive integer burst range for seed $seed",
  ({ seed, expected }) => {
    const s = fixedBurst(seed);
    s.EmissionModule.m_Bursts[0].countCurve = randomRange(3, 5);
    const system = burst(s);
    system.advanceTime(0.016);
    expect(system.particles).toHaveLength(expected);
  },
);

// UpdateLocalToWorldMatrixAndScales (0xAD9400) retains the full basis.
it("keeps hierarchy shear when transforming a local shape offset", () => {
  const s = localBurst();
  s.scalingMode = 0;
  s.ShapeModule = { ...burstSettings().ShapeModule!, m_Position: vec(1) };
  expect(unsupportedModule(s)).toBeUndefined();
  const node = emitter(vec(), vec(0, 0, 45));
  // The parent maps one local unit to 200 horizontal or 100 vertical pixels.
  const parent = world({ ...emitter().local, scale: vec(200, 100, 100) });
  node.world = world(node.local, parent);
  const draw = drawParticle(node, s, billboard);
  draw.advance(0.016);
  const p = draw.batch.mesh.geometry.positions;
  expect((p[0] + p[4]) / 2).toBeCloseTo(141.4214, 3);
  expect((p[1] + p[5]) / 2).toBeCloseTo(-70.7107, 3);
  // The diagonal of the rotated scale matrix gives 1.5 on X.
  expect(p[2] - p[0]).toBeCloseTo(300, 3);
});

function forwardBurst(scalingMode: number, moveWithTransform: number) {
  const s = fixedBurst();
  s.InitialModule.size3D = false;
  s.InitialModule.maxNumParticles = 4;
  s.InitialModule.startSpeed = constant(10);
  s.scalingMode = scalingMode;
  s.moveWithTransform = moveWithTransform;
  return bindWeather(s);
}

// PC 2801 InitialModule::Start (0xB11010) normalizes the third column
// of the birth matrix before StartVelocity applies the sampled speed.
it.each([
  {
    name: "shear",
    mode: 0,
    sx: 200,
    yaw: 45,
    sz: 1,
    vx: 8.944274,
    x: 223.6069,
  },
  { name: "reflection", mode: 0, sx: -100, yaw: 90, sz: 1, vx: -10, x: -250 },
  { name: "mirrored Z", mode: 0, sx: 100, yaw: 90, sz: -1, vx: -10, x: -250 },
  { name: "collapsed", mode: 0, sx: 100, yaw: 90, sz: 0, vx: 0, x: 0 },
  { name: "tiny Z", mode: 0, sx: 100, yaw: 90, sz: 1e-15, vx: 0, x: 0 },
  { name: "small Z", mode: 0, sx: 100, yaw: 90, sz: 2e-15, vx: 10, x: 250 },
  {
    name: "local mirrored Z",
    mode: 1,
    sx: 100,
    yaw: 90,
    sz: -1,
    vx: -10,
    x: -250,
  },
  {
    name: "uniform",
    mode: 0,
    sx: 100,
    yaw: 45,
    sz: 1,
    vx: 7.071068,
    x: 176.7767,
  },
  {
    name: "local",
    mode: 1,
    sx: 200,
    yaw: 45,
    sz: 1,
    vx: 7.071068,
    x: 176.7767,
  },
])(
  "uses the birth matrix for world particles without Shape ($name)",
  ({ mode, sx, yaw, sz, vx, x }) => {
    const parent = world({ ...emitter().local, scale: vec(sx, 100, 100) });
    const node = emitter(vec(), vec(0, yaw));
    node.local.scale.z = sz;
    node.world = world(node.local, parent);
    const draw = drawParticle(node, forwardBurst(mode, 1), billboard);
    for (let i = 0; i < 9; i++) draw.advance(1 / 32);
    const p = draw.batch.mesh.geometry.positions;
    expect((p[0] + p[4]) / 2).toBeCloseTo(x, 3);
    expect(draw.frame.particles[0].velocity.x).toBeCloseTo(vx, 4);
  },
);

it("uses an identity birth matrix for local simulation without Shape", () => {
  const parent = world({ ...emitter().local, scale: vec(200, 100, 100) });
  const node = emitter(vec(), vec(0, 45));
  node.world = world(node.local, parent);
  const sim = createParticleEmitter(node, forwardBurst(0, 0));
  for (let i = 0; i < 9; i++) sim.advanceTime(1 / 32);
  expect(sim.frame.particles[0].velocity).toEqual(vec(0, 0, 10));
  expect(sim.frame.particles[0].position.z).toBeCloseTo(2.5, 4);
});

it("converts hierarchy vectors and sizes at the EffectCanvas boundary", () => {
  const s = localBurst();
  s.scalingMode = 0;
  const node = emitter(vec(), vec(0, 0, 45));
  node.world = world(
    node.local,
    world({ ...emitter().local, scale: vec(2, 1, 1) }),
  );
  const { frame } = createParticleEmitter(node, s);
  const right = frame.toWorldVector(vec(1));
  expect(right.x).toBeCloseTo(0.01414214, 7);
  expect(right.y).toBeCloseTo(0.00707107, 7);
  expect(frame.sizeScale.x).toBeCloseTo(0.015, 7);
  // 0x483CE0 rounds the reciprocal and cofactors before applying the inverse.
  expect(frame.toLocalVector(vec(0, 0, 1)).z).toBe(100.00000762939453);
});

it("preserves a rotated emitter's signed width under a mirrored parent", () => {
  const parent = world({ ...emitter().local, scale: vec(-1, 1, 1) });
  const child = world(emitter(vec(), vec(0, 0, 45)).local, parent);
  expect(child.right.x).toBeCloseTo(-Math.SQRT1_2, 6);
  expect(child.right.y).toBeCloseTo(Math.SQRT1_2, 6);
  expect(child.rotation.z).toBeCloseTo(-0.38268346, 6);
  expect(hierarchyScale(child).x).toBeCloseTo(-1, 6);
});

it("combines the reflection signs of all ancestors before rotating a child", () => {
  const root = world({ ...emitter().local, scale: vec(-1, 1, 1) });
  const pivot = world(
    { ...emitter(vec(), vec(0, 30)).local, scale: vec(1, -1, 1) },
    root,
  );
  const child = world(emitter(vec(), vec(45)).local, pivot);
  // PC 2801, UpdateLocalToWorldMatrixAndScales (0xAD9400).
  expect(child.rotation.x).toBeCloseTo(-0.36964381, 6);
  expect(child.rotation.y).toBeCloseTo(-0.23911762, 6);
  expect(child.rotation.z).toBeCloseTo(-0.09904576, 6);
  const size = hierarchyScale(child);
  expect(size.x).toBeCloseTo(-1, 6);
  expect(size.y).toBeCloseTo(-1, 6);
  expect(size.z).toBeCloseTo(1, 6);
});

it("uses the inverse hierarchy basis for gravity under shear", () => {
  const s = localBurst();
  s.scalingMode = 0;
  s.InitialModule.gravityModifier = constant(1);
  const node = emitter(vec(), vec(0, 0, 45));
  node.world = world(
    node.local,
    world({ ...emitter().local, scale: vec(2, 1, 1) }),
  );
  const draw = drawParticle(node, s, billboard);
  draw.advance(0.016);
  draw.advance(0.016);
  const p = draw.batch.mesh.geometry.positions;
  expect((p[0] + p[4]) / 2).toBeCloseTo(0, 4);
  expect((p[1] + p[5]) / 2).toBeCloseTo(0.251136, 4);
});

// 0xF85D07 requires every axis to support optimized evaluation. Adding
// two zero keys on Y forces X to wrap the interval before its first key.
it.each([
  { times: [0, 1], expected: 0 },
  { times: [0, 0.25, 0.5, 1], expected: 0.0125 },
])(
  "selects the velocity path for all axes with Y keys $times",
  ({ times, expected }) => {
    const s = localBurst();
    s.moveWithTransform = 1;
    s.InitialModule.maxNumParticles = 10;
    s.EmissionModule.m_Bursts = [];
    s.EmissionModule.rateOverTime = constant(80);
    const x = keyedCurve(1, curveKey(Math.fround(0.00009), 0), curveKey(1, 1));
    x.maxCurve.m_PreInfinity = x.maxCurve.m_PostInfinity = 1;
    const y = keyedCurve(1, ...times.map((t) => curveKey(t, 0)));
    const z = keyedCurve(1, curveKey(0, 0), curveKey(1, 0));
    s.VelocityModule = localVelocity(x, y, z);
    expect(unsupportedModule(s)).toBeUndefined();
    const system = burst(s);
    system.advanceTime(0.025);
    expect(system.particles[1].position.x).toBeCloseTo(expected, 6);
  },
);

// VelocityModule::Update (0xF85940) skips linear velocity on a mode mismatch.
it("does not add linear velocity when the three curve modes disagree", () => {
  const s = localBurst();
  s.VelocityModule = localVelocity(constant(1), linearRamp(0), constant(0));
  expect(unsupportedModule(s)).toBeUndefined();
  // CalculateProceduralBounds (0xF85670) still considers each axis.
  expect.soft(proceduralBoundsCenter(s)?.x).toBeCloseTo(0.5, 5);
  const system = burst(s);
  system.advanceTime(0.016);
  system.advanceTime(0.016);
  expect(system.particles[0].velocity.x).toBe(0);
});

it("keeps the procedural Z bounds even when mixed modes suppress motion", () => {
  const s = localBurst();
  s.VelocityModule = localVelocity(linearRamp(0), constant(0), constant(4));
  expect(unsupportedModule(s)).toBeUndefined();
  const system = burst(s);
  system.advanceTime(0.016);
  system.advanceTime(0.016);
  expect(system.particles[0].velocity.z).toBe(0);
  expect(proceduralBoundsCenter(s)?.z).toBeCloseTo(2, 5);
});

// EmitOverTime (0xAF19F0) checks scalar > 0 before sampling either endpoint.
it.each([
  { scalar: 0, count: 0 },
  { scalar: 0, count: 1 },
  { scalar: -4, count: 1 },
])(
  "keeps only $count burst births when rate scalar is $scalar",
  ({ scalar, count }) => {
    const s = fixedBurst();
    s.EmissionModule.m_Bursts.length = count;
    s.EmissionModule.rateOverTime = {
      ...constant(scalar),
      minMaxState: 3,
      minScalar: 100,
    };
    expect(unsupportedModule(s)).toBeUndefined();
    const system = burst(s);
    system.advanceTime(1 / 32);
    expect(system.particles.filter((p) => p.alive)).toHaveLength(count);
  },
);

// Update1b (0xAD7530) multiplies a float frame time by simulationSpeed.
it("retains the fractional birth below 1 on the first 20 ms frame at 5x", () => {
  const s = localBurst();
  s.looping = true;
  s.simulationSpeed = 5;
  s.InitialModule.maxNumParticles = 8;
  s.EmissionModule.m_Bursts = [];
  s.EmissionModule.rateOverTime = constant(10);
  expect(unsupportedModule(s)).toBeUndefined();
  const system = burst(s);
  const counts = [0, 1].map(() => {
    system.advanceTime(0.02);
    return system.particles.filter((p) => p.alive).length;
  });
  expect(counts).toEqual([0, 1]);
});

// InitialModule::GetGravity (0xB0FF00) checks the scalar before sampling.
it("skips a two-constant gravity modifier with zero scalar", () => {
  const s = fixedBurst();
  s.InitialModule.gravityModifier = {
    ...constant(0),
    minMaxState: 3,
    minScalar: 1,
  };
  expect(unsupportedModule(s)).toBeUndefined();
  const system = burst(s);
  system.advanceTime(0.03125);
  system.advanceTime(0.03125);
  expect(system.particles[0].velocity.y).toBe(0);
});

// EmitOverTime (0xAF19F0) samples the interval's right endpoint. Both
// the generic and optimized curves use the new value at the step key.
it("starts a stepped emission rate on its interior key", () => {
  const s = localBurst();
  s.looping = true;
  s.InitialModule.maxNumParticles = 4;
  s.EmissionModule.m_Bursts = [];
  const key = { inSlope: 0, outSlope: 0, weightedMode: 0 };
  s.EmissionModule.rateOverTime = {
    ...constant(32),
    minMaxState: 1,
    maxCurve: {
      m_Curve: [
        { ...key, time: 0, value: 0, outSlope: Infinity },
        { ...key, time: 1 / 16, value: 1 },
        { ...key, time: 1, value: 1 },
      ],
    },
  };
  expect(unsupportedModule(s)).toBeUndefined();
  const system = burst(s);
  const counts = Array.from({ length: 3 }, () => {
    system.advanceTime(1 / 32);
    return system.particles.length;
  });
  expect(counts).toEqual([0, 1, 2]);
});

// PC 2801 MinMaxCurve::BuildCurves (0xAC7A80) optimizes two keys at 0
// and 1. EmitOverTime samples the optimized tail at exactly 1 on wrap.
it.each([
  { path: "optimized", times: [0, 1], expected: [1, 3, 4, 6] },
  {
    path: "optimized with a short tail",
    times: [0, Math.fround(0.99999)],
    expected: [1, 3, 4, 6],
  },
  { path: "generic", times: [0, 0.25, 0.75, 1], expected: [1, 1, 2, 2] },
])("samples a looping rate ($path)", ({ times, expected }) => {
  const s = localBurst();
  s.looping = true;
  s.lengthInSec = 1 / 16;
  s.InitialModule.maxNumParticles = 8;
  s.EmissionModule.m_Bursts = [];
  const rate = linearRamp(64);
  const key = rate.maxCurve.m_Curve[0];
  rate.maxCurve.m_Curve = times.map((time) => ({ ...key, time, value: time }));
  rate.maxCurve.m_PostInfinity = 1;
  s.EmissionModule.rateOverTime = rate;
  expect(unsupportedModule(s)).toBeUndefined();
  const system = burst(s);
  const counts = Array.from({ length: 4 }, () => {
    system.advanceTime(1 / 32);
    return system.particles.filter((p) => p.alive).length;
  });
  expect(counts).toEqual(expected);
});

it.each([
  { post: 0, count: 10 },
  { post: 1, count: 2 },
  { post: 2, count: 10 },
])("prewarms a zero-span rate with post-infinity $post", ({ post, count }) => {
  const rate = keyedCurve(3, curveKey(0, 1), curveKey(0, 5));
  rate.maxCurve.m_PreInfinity = 2;
  rate.maxCurve.m_PostInfinity = post;
  expect(burst(bindWeather(prewarmed(rate, 10))).particles).toHaveLength(count);
});

it("retains the last key after a zero-span pre-Loop sample", () => {
  const rate = keyedCurve(3, curveKey(0.5, 1), curveKey(0.5, 5));
  rate.maxCurve.m_PreInfinity = rate.maxCurve.m_PostInfinity = 1;
  const sim = burst(bindWeather(prewarmed(rate, 10)));
  expect(sim.particles).toHaveLength(7);
});

function loopCurve(scalar: number, start = 0.1, end = 0.14) {
  const curve = keyedCurve(
    scalar,
    curveKey(Math.fround(start), 0, 10),
    curveKey(Math.fround(end), 1, 10),
  );
  curve.maxCurve.m_PreInfinity = curve.maxCurve.m_PostInfinity = 1;
  return curve;
}

// PC 2801 Update1b (0xAD7530). At 20 ms the first system is still inside
// the segment cached at 10 ms. A fresh lookup rounds to the next cycle.
it("retains a Loop rate segment for one emitter only", () => {
  const s = localBurst();
  s.looping = true;
  s.InitialModule.maxNumParticles = 10;
  s.EmissionModule.m_Bursts = [];
  s.EmissionModule.rateOverTime = loopCurve(100);
  expect(unsupportedModule(s)).toBeUndefined();

  const warm = burst(s);
  warm.advanceTime(0.01);
  expect(warm.particles).toHaveLength(0);
  const cold = burst(s);
  cold.advanceTime(0.02);
  expect(cold.particles).toHaveLength(0);
  warm.advanceTime(0.01);
  expect(warm.particles).toHaveLength(1);
  expect(warm.particles[0].agePercent).toBeCloseTo(0.80624968, 6);
});

it("caches the two rate curves independently and excludes the right endpoint", () => {
  const minCurve = loopCurve(1).maxCurve;
  for (const key of minCurve.m_Curve) {
    key.value *= 0.5;
    key.inSlope = key.outSlope = 0;
  }
  const rate = createCurveSampler({
    ...loopCurve(1),
    minMaxState: 2,
    minCurve,
  });
  expect(rate(0.01, 1)).toBeCloseTo(0.80624974, 7);
  expect(rate(0.02, 0)).toBeCloseTo(0.49999997, 7);
  expect(rate(0.02, 1)).toBeCloseTo(0.99999976, 7);
  expect(rate(0.020000003278255463, 1)).toBe(0);
});

// PC 2801 SizeModule (0xB07BC0), VelocityModule (0xF85940) and
// RotationModule (0xB01C10) sample a float32 fraction of the lifetime.
it.each([3, 4])(
  "switches %i-key steps at exactly 55 percent of lifetime",
  (count) => {
    const s = localBurst();
    s.InitialModule.size3D = false;
    s.InitialModule.startSize = constant(1);
    const step = linearRamp(1);
    const [first, last] = step.maxCurve.m_Curve;
    const times = count === 3 ? [0.55, 1] : [0.55, 0.75, 1];
    step.maxCurve.m_Curve = [
      { ...first, outSlope: Infinity },
      ...times.map((t) => ({
        ...last,
        time: Math.fround(t),
        inSlope: 0,
        outSlope: 0,
      })),
    ];
    s.VelocityModule = localVelocity(step, step, step);
    s.SizeModule = { curve: step, separateAxes: false, y: step };
    s.RotationModule = {
      curve: step,
      x: constant(0),
      y: constant(0),
      separateAxes: false,
    };
    expect(unsupportedModule(s)).toBeUndefined();
    const system = burst(s);
    system.advanceTime(0.001);
    for (let i = 0; i < 54; i++) system.advanceTime(0.01);
    const p = system.particles[0];
    expect(p.sizeX).toBe(0);
    system.advanceTime(0.01);
    expect(p.agePercent).toBe(55);
    expect.soft(p.sizeX).toBe(1);
    expect(p.position.x).toBe(0);
    system.advanceTime(0.01);
    expect.soft(p.position.x).toBeCloseTo(0.01, 6);
    expect(p.rotation).toBeCloseTo(0.01, 6);
  },
);

// First four lanes of battle/avg_dunji_01_large, object 27. ResetSeeds
// (0xAD0CF0) initializes both Rand4 streams from one automatic seed.
it("shares the initial cone radius and lifetime sample with automatic seeds", () => {
  const s = burstSettings();
  s.autoRandomSeed = true;
  s.randomSeed = 0;
  s.moveWithTransform = 0;
  s.InitialModule.maxNumParticles = 1000;
  s.InitialModule.startLifetime = randomRange(
    Math.fround(0.15),
    Math.fround(0.45),
  );
  s.InitialModule.startSize = randomRange(0.5, 1);
  s.InitialModule.startSpeed = randomRange(5, 10);
  s.EmissionModule.m_Bursts[0].countCurve = randomRange(5, 6);
  s.ShapeModule!.angle = 90;
  s.ShapeModule!.radius.value = 1.5;
  // The PC probe selected seed 1111109 and emitted six particles.
  const random = vi
    .spyOn(Math, "random")
    .mockReturnValue(1111109 / 0x100000000);
  onTestFinished(() => random.mockRestore());
  const sim = burst(bindWeather(s));
  sim.advanceTime(1 / 32);
  expect(sim.particles).toHaveLength(6);
  expect(1 / sim.particles[0].inverseLifetime).toBeCloseTo(0.23715165, 7);
  for (const p of sim.particles.slice(0, 4)) {
    const dt = p.agePercent / p.inverseLifetime / 100;
    const r = Math.hypot(
      p.position.x - p.velocity.x * dt,
      p.position.y - p.velocity.y * dt,
    );
    const q = (1 / p.inverseLifetime - 0.15) / 0.3;
    expect((1 - (r / 1.5) ** 2) / 0.99).toBeCloseTo(q, 5);
  }
});

// PC 2801 StartModules (0xAD5990) scans the aligned batch before its
// logical length is committed. Slot zero expires and takes slot three.
it("replaces an expired newborn from the padded end of a SIMD group", () => {
  const s = fixedBurst(6);
  s.looping = true;
  s.moveWithTransform = 1;
  s.InitialModule.size3D = false;
  s.InitialModule.startLifetime = randomRange(
    Math.fround(0.001),
    Math.fround(0.05),
  );
  s.EmissionModule.rateOverTime = constant(80);
  s.EmissionModule.m_Bursts = [];
  const sim = burst(bindWeather(s));
  sim.advanceTime(1 / 32);
  expect(sim.particles.map((p) => p.seed)).toEqual([3730019879]);
  sim.advanceTime(0.017);
  expect(sim.particles.filter((p) => p.alive)).toHaveLength(0);
});

// EmitOverTime samples the wrapped endpoint before the previous cycle's
// tail (0xAF1AFD, 0xAF1B4A), even when the first sample covers zero time.
it("refreshes the rate curve cache before sampling the end of the cycle", () => {
  const s = localBurst();
  s.looping = true;
  s.moveWithTransform = 1;
  s.lengthInSec = 0.5;
  s.InitialModule.maxNumParticles = 100;
  s.InitialModule.startLifetime = constant(5);
  s.EmissionModule.m_Bursts = [];
  const rate = keyedCurve(
    100,
    curveKey(Math.fround(0.1), 0, 10),
    curveKey(Math.fround(0.2), 1, 10),
  );
  rate.maxCurve.m_PreInfinity = rate.maxCurve.m_PostInfinity = 1;
  s.EmissionModule.rateOverTime = rate;
  const sim = burst(bindWeather(s));
  for (let i = 0; i < 15; i++) sim.advanceTime(1 / 32);
  expect(sim.particles).toHaveLength(21);
  sim.advanceTime(1 / 32);
  expect(sim.particles).toHaveLength(21);
});

// RCPPS plus two refinements in StartParticles (0xAD5A86) selects the
// segment immediately to the left of this step on Intel CPUs.
it("samples the lifetime just before a 10% step at 27 ms", () => {
  const s = localBurst();
  s.moveWithTransform = 1;
  s.lengthInSec = Math.fround(0.27);
  s.InitialModule.startLifetime = keyedCurve(
    1,
    { ...curveKey(0, 1), outSlope: "Infinity" },
    curveKey(Math.fround(0.1), 2),
    curveKey(1, 2),
  );
  const sim = burst(bindWeather(s));
  sim.advanceTime(0.027);
  expect(sim.particles[0].inverseLifetime).toBe(1);
});

// PC 2801 Update1b. A four-particle burst with identical ages keeps the
// previously selected segment in both velocity and angular velocity.
it("retains the Loop segment across motion updates at two percent age", () => {
  const s = localBurst();
  s.moveWithTransform = 1;
  s.InitialModule.size3D = false;
  s.InitialModule.maxNumParticles = 100;
  s.EmissionModule.m_Bursts[0].countCurve = constant(4);
  s.VelocityModule = localVelocity(loopCurve(100), loopCurve(0), loopCurve(0));
  s.RotationModule = {
    curve: loopCurve(100),
    x: constant(0),
    y: constant(0),
    separateAxes: false,
  };
  const sim = burst(bindWeather(s));
  sim.advanceTime(0.0001);
  sim.advanceTime(0.02);
  expect(sim.particles[0].agePercent).toBe(2);
  sim.advanceTime(0.02);
  expect.soft(sim.particles[0].position.x).toBeCloseTo(2.99999905, 5);
  expect(sim.particles[0].rotation).toBeCloseTo(2.99999905, 5);
});

// PC 2801 Update1Incremental (0xAD705F). A step chosen above ten
// seconds persists until the backlog falls to five seconds or less.
it.each([
  { frame: 0.3, speed: 20, duration: 0.1, count: 49 },
  { frame: 0.2, speed: 50, duration: 1, count: 11 },
  { frame: 0.2, speed: 60, duration: 1, count: 6 },
])(
  "coarsens a $frame s frame at $speed times speed for a $duration s loop",
  ({ frame, speed, duration, count }) => {
    const s = localBurst();
    s.moveWithTransform = 1;
    s.looping = true;
    s.simulationSpeed = speed;
    s.lengthInSec = Math.fround(duration);
    s.InitialModule.maxNumParticles = 100;
    s.InitialModule.startLifetime = constant(20);
    const sim = burst(bindWeather(s));
    sim.advanceTime(frame);
    expect(sim.particles.filter((p) => p.alive)).toHaveLength(count);
  },
);

function fixedRate(rate: number, capacity = 10, burstCount = 0) {
  const s = fixedBurst();
  s.looping = true;
  s.InitialModule.size3D = false;
  s.InitialModule.maxNumParticles = capacity;
  if (burstCount)
    s.EmissionModule.m_Bursts[0].countCurve = constant(burstCount);
  else s.EmissionModule.m_Bursts = [];
  s.EmissionModule.rateOverTime = constant(rate);
  return s;
}

// AddNewParticles (0xAC66A0) only clips births in mode 0.
it.each([1, 2])("rejects ringBufferMode %i when binding the prefab", (mode) => {
  const s = fixedRate(32, 1);
  s.ringBufferMode = mode;
  expect(() => bindWeather(s)).toThrow("ParticleSystem ring buffer");
});

it("keeps the live particle at capacity when the ring buffer is disabled", () => {
  const s = fixedRate(32, 1);
  s.ringBufferMode = 0;
  s.moveWithTransform = 1;
  s.InitialModule.startSpeed = constant(10);
  const sim = burst(bindWeather(s));
  for (let i = 0; i < 3; i++) sim.advanceTime(1 / 32);
  expect(sim.particles).toHaveLength(1);
  expect(sim.particles[0].seed).toBe(3868353909);
  expect(sim.particles[0].position.z).toBeCloseTo(0.625, 5);
});

function clampedJump(scalar: number, time: number, first = true) {
  const curve = keyedCurve(
    scalar,
    ...(first ? [] : [curveKey(0, 0)]),
    curveKey(time, 0),
    curveKey(time, 1),
    curveKey(1, 1),
  );
  curve.maxCurve.m_PreInfinity = curve.maxCurve.m_PostInfinity = 2;
  return curve;
}

// InvalidateCache (0x48F570) starts at key zero, the same index as
// a clamped sample at 10 ms. Only a coincident first pair hits that key.
it.each([
  { first: true, at20: 0, at30: 1 },
  { first: false, at20: 1, at30: 2 },
])(
  "samples coincident rate keys (first pair = $first)",
  ({ first, at20, at30 }) => {
    const s = fixedRate(0, 16);
    s.moveWithTransform = 1;
    s.EmissionModule.rateOverTime = clampedJump(100, Math.fround(0.02), first);
    const bound = bindWeather(s);
    const warm = burst(bound);
    warm.advanceTime(0.01);
    expect(warm.particles).toHaveLength(0);
    const cold = burst(bound);
    cold.advanceTime(0.02);
    expect(cold.particles).toHaveLength(first ? 0 : 2);
    warm.advanceTime(0.01);
    expect(warm.particles).toHaveLength(at20);
    warm.advanceTime(0.01);
    expect(warm.particles).toHaveLength(at30);
  },
);

// SizeModule::Update (0xB07BC0) samples four lanes per axis. On frame one
// the two padded lanes restore the pre-clamp key. On frame two X hits it,
// then the second live particle moves the cache to the next key for Y.
it("keeps the clamped key selected by padding across shared size passes", () => {
  const s = fixedRate(64, 4);
  s.moveWithTransform = 1;
  s.InitialModule.size3D = true;
  s.InitialModule.startSizeY = constant(2);
  const curve = clampedJump(1, 0.007812530733644962);
  s.SizeModule = { curve, y: constant(1), separateAxes: false };
  const sim = burst(bindWeather(s));
  sim.advanceTime(1 / 32);
  sim.advanceTime(1 / 128);
  expect(sim.particles).toHaveLength(2);
  expect(sim.particles[0]).toMatchObject({ sizeX: 0, sizeY: 2 });
});

// PC 2801 Update1b (0xAD7530). Use a second instance to distinguish the
// first lookup at 20 ms from a lookup after the 10 ms birth.
it("preserves the initial lifetime segment across consecutive births", () => {
  const s = fixedRate(100);
  s.InitialModule.startLifetime = loopCurve(1);
  const bound = bindWeather(s);
  const warm = burst(bound);
  warm.advanceTime(0.01);
  const cold = burst(bound);
  cold.advanceTime(0.02);
  expect(cold.particles[0].inverseLifetime).toBeCloseTo(100000, 0);
  warm.advanceTime(0.01);
  expect.soft(warm.particles[1].inverseLifetime).toBeCloseTo(1.00000024, 5);
  warm.advanceTime(0.01);
  expect(warm.particles.filter((p) => p.alive).map((p) => p.seed)).toEqual([
    3868353909, 3199382966, 3138832562,
  ]);
});

it("retains the Loop segments for start size, angle and gravity at 20 ms", () => {
  const s = fixedRate(100);
  s.InitialModule.size3D = true;
  s.InitialModule.startSize = loopCurve(1);
  s.InitialModule.startSizeY = loopCurve(2);
  s.InitialModule.startRotation = loopCurve(1);
  s.InitialModule.gravityModifier = loopCurve(100);
  const sim = burst(bindWeather(s));
  sim.advanceTime(0.01);
  sim.advanceTime(0.01);
  const [first, second] = sim.particles;
  expect.soft(second.startSizeX).toBeCloseTo(0.99999976, 5);
  expect.soft(second.startSizeY).toBeCloseTo(1.99999952, 5);
  expect.soft(second.rotation).toBeCloseTo(0.99999976, 5);
  expect(first.velocity.y).toBeCloseTo(-9.81000614, 4);
});

// StartVelocity (0xAD5F10) visits two rate lanes, then two padded lanes
// at the step endpoint. The last one restores the segment ending at 0.5f.
it("includes padding in the start speed history without emitting extra particles", () => {
  const s = fixedRate(64, 32);
  s.InitialModule.startSpeed = loopCurve(100);
  const sim = burst(bindWeather(s));
  for (let i = 0; i < 16; i++) sim.advanceTime(1 / 32);
  expect(sim.particles).toHaveLength(32);
  expect(sim.particles[30].velocity.z).toBeCloseTo(99.99997711, 5);
});

// At capacity two, padded lanes restore the first particle's segment.
// At capacity four, the third birth refreshes both curves at age zero.
// At capacity five, the second batch spans the old gap and a new group.
it.each([
  { cap: 2, rate: 32, firstValue: 7.19205809 },
  { cap: 4, rate: 32, firstValue: 4.06705761 },
  { cap: 5, rate: 96, firstValue: 4.06705761 },
])(
  "retains the motion segment selected by the last SIMD lane at capacity $cap",
  ({ cap, rate, firstValue }) => {
    const s = fixedRate(rate, cap);
    s.moveWithTransform = 1;
    s.InitialModule.startLifetime = constant(25 / 32);
    const motion = (scalar: number) => loopCurve(scalar, 0.5, 0.57);
    s.VelocityModule = localVelocity(motion(100), motion(0), motion(0));
    s.RotationModule = {
      curve: motion(100),
      x: constant(0),
      y: constant(0),
      separateAxes: false,
    };
    const sim = burst(bindWeather(s));
    sim.advanceTime(0.125);
    const [first] = sim.particles;
    expect(sim.particles).toHaveLength(cap);
    expect.soft(first.position.x).toBeCloseTo(firstValue, 5);
    expect(first.rotation).toBeCloseTo(firstValue, 5);
  },
);

it("samples padded lanes when only the lower rotation curve loops", () => {
  const s = fixedRate(32, 2);
  s.moveWithTransform = 1;
  s.InitialModule.startLifetime = constant(25 / 32);
  const upper = loopCurve(100, 0.5, 0.57);
  upper.maxCurve.m_PreInfinity = upper.maxCurve.m_PostInfinity = 2;
  s.RotationModule = {
    curve: {
      ...upper,
      minMaxState: 2,
      minCurve: loopCurve(100, 0.5, 0.57).maxCurve,
    },
    x: constant(0),
    y: constant(0),
    separateAxes: false,
  };
  const sim = burst(bindWeather(s));
  sim.advanceTime(0.125);
  expect(sim.particles[0].rotation).toBeCloseTo(2.57169843, 5);
});

// 0xAD9E4E samples the dying lane before KillParticles (0xAC0550).
// CopyParticle leaves the old clock for this update, then UpdateBounds
// (0xAD7D2F) replaces it with the last survivor's clock for the next one.
it.each([
  { rate: 400, cap: 9, steps: 14, seed: 3957892192, x: 5.19999838 },
  { rate: 32, cap: 5, steps: 16, seed: 3138832562, x: 4.19999552 },
])(
  "retains the Loop segment across compaction at $rate particles/s",
  ({ rate, cap, steps, seed, x }) => {
    const s = fixedRate(rate, cap, 2);
    s.moveWithTransform = 1;
    s.InitialModule.startLifetime = constant(0.125);
    const zero = loopCurve(0, 0, 0.1);
    s.VelocityModule = localVelocity(loopCurve(100, 0, 0.1), zero, zero);
    const sim = burst(bindWeather(s));
    for (let i = 0; i < steps; i++) sim.advanceTime(0.01);
    expect(sim.particles[0].seed).toBe(seed);
    expect(sim.particles[0].position.x).toBeCloseTo(x, 5);
  },
);

// PC 2801 AccumulateBurst (0xAF0B80) uses a persistent count curve.
it("retains a burst count segment across consecutive loops", () => {
  const s = fixedRate(0, 10, 1);
  s.InitialModule.startLifetime = constant(Math.fround(0.2));
  s.EmissionModule.m_Bursts[0].countCurve = loopCurve(10);
  const bound = bindWeather(s);
  const sim = burst(bound);
  sim.advanceTime(0.01);
  expect(sim.particles.filter((p) => p.alive)).toHaveLength(8);
  sim.advanceTime(0.02125);
  for (let i = 0; i < 31; i++) sim.advanceTime(1 / 32);
  expect(sim.particles.filter((p) => p.alive)).toHaveLength(0);
  const cold = burst(bound);
  cold.advanceTime(0.02);
  expect(cold.particles.filter((p) => p.alive)).toHaveLength(0);
  sim.advanceTime(0.02);
  expect(sim.particles.filter((p) => p.alive)).toHaveLength(9);
});

// PC 2801, Update1b (0xAD7530) in world space with no shape or emitter motion.
// The reflected branch uses 0x48F030, including for intervals shorter than 0.0001f.
it.each([
  { start: 0.1, end: 0.2, scale: 6, dt: 1 / 60, count: 4 },
  { start: 0.1, end: 0.2, scale: 6, dt: 0.02, count: 4 },
  { start: 0.01, end: 0.01005, scale: 10, dt: 0.00996, count: 8 },
  { start: 0.01, end: 0.01005, scale: 10, dt: 0.010065, count: 7 },
])(
  "counts a reflected PingPong burst at $dt",
  ({ start, end, scale, dt, count }) => {
    const s = fixedRate(0, 12, 1);
    s.moveWithTransform = 1;
    const curve = loopCurve(scale, start, end);
    curve.maxCurve.m_PreInfinity = curve.maxCurve.m_PostInfinity = 0;
    s.EmissionModule.m_Bursts[0].countCurve = curve;
    const sim = burst(bindWeather(s));
    sim.advanceTime(dt);
    expect(sim.particles.filter((p) => p.alive)).toHaveLength(count);
  },
);

// 0x48F8B0 rounds the elapsed period product above the input at 0.809f.
it("keeps a reflected PingPong sample at the first key after rounding", () => {
  const c = keyedCurve(
    1,
    curveKey(Math.fround(0.06), 0),
    curveKey(Math.fround(0.06001), 1),
  );
  c.maxCurve.m_PostInfinity = 0;
  expect(sample(c, 0.809)).toBe(0);
});

// 0x48BE80 keeps the previous Loop segment even at the PingPong endpoint.
it("preserves the pre-infinity Loop cache across PingPong samples", () => {
  const curve = loopCurve(1);
  curve.maxCurve.m_PostInfinity = 0;
  const value = createCurveSampler(curve);
  expect(value(0.01, 0)).toBeCloseTo(0.80624974, 7);
  expect(value(0.14, 0)).toBe(1);
  expect(value(0.15, 0)).toBeCloseTo(0.80624992, 7);
  expect(value(0.02, 0)).toBeCloseTo(0.99999976, 7);
});

function rangedLoop(scalar: number, start = 0.5, end = 0.57): Curve {
  const minCurve = loopCurve(1, start, end).maxCurve;
  for (const k of minCurve.m_Curve) {
    k.value = k.inSlope = k.outSlope = 0;
  }
  return { ...loopCurve(scalar, start, end), minMaxState: 2, minCurve };
}

function groupOfFour() {
  const s = fixedRate(0, 10, 4);
  s.InitialModule.startLifetime = constant(25 / 32);
  return s;
}

// PC 2801 SizeModule::Update (0xB07BC0) samples the advanced age.
it("keeps both size curve segments at eight percent age", () => {
  const s = groupOfFour();
  s.SizeModule = { curve: rangedLoop(1), y: constant(1), separateAxes: false };
  const sim = burst(bindWeather(s));
  for (let i = 0; i < 3; i++) sim.advanceTime(1 / 32);
  expect(sim.particles[0].agePercent).toBeCloseTo(8, 4);
  expect(sim.particles[0].sizeX).toBeCloseTo(0.339706, 5);
});

// 0xAC69C2 enables three size axes from InitialModule.size3D alone.
// SizeModule::Update (0xB07BC0) visits the complete live range per axis.
// At capacity one UpdateBounds (0xAD7D2F) keeps all four clocks in sync.
it.each([
  { capacity: 1, x: 2, y: 2 },
  { capacity: 4, x: 2, y: 0 },
  { capacity: 8, x: 2, y: 2 },
  { capacity: 12, x: 0, y: 2 },
])(
  "samples a shared 3D Loop size curve in axis order at capacity $capacity",
  ({ capacity, x, y }) => {
    const s = fixedRate(200, capacity);
    s.moveWithTransform = 1;
    s.InitialModule.size3D = true;
    s.InitialModule.startSizeY = constant(2);
    s.SizeModule = { curve: loopCurve(1), y: constant(1), separateAxes: false };
    const sim = burst(bindWeather(s));
    for (let i = 0; i < 22; ++i) sim.advanceTime(0.02);
    const p = sim.particles[0];
    expect(p.seed).toBe(3868353909);
    expect(p.agePercent).toBe(42);
    expect.soft(p.sizeX).toBeCloseTo(x, 5);
    expect(p.sizeY).toBeCloseTo(y, 5);
  },
);

// After two 1/32 s frames the last size pass reads [4, 0, 4, 4]% ages.
// UpdateBounds then copies age zero to the tail. On frame three Size
// reads the last lane at 4% even if a third particle fills the gap.
it.each([2, 3])(
  "finishes every axis of a shared size range at capacity %i",
  (capacity) => {
    const s = fixedRate(32, capacity);
    s.moveWithTransform = 1;
    s.InitialModule.size3D = true;
    s.InitialModule.startSizeY = constant(2);
    s.InitialModule.startLifetime = constant(25 / 32);
    s.SizeModule = {
      curve: rangedLoop(1),
      y: constant(1),
      separateAxes: false,
    };
    const sim = burst(bindWeather(s));
    for (let i = 0; i < 3; i++) sim.advanceTime(1 / 32);
    expect(sim.particles[0].sizeX).toBeCloseTo(0.339706, 5);
    expect(sim.particles[0].sizeY).toBeCloseTo(0.339706, 5);
  },
);

// PC 2801 ClampVelocityModule::Update (0xB01470) samples the previous age.
it("keeps a ranged speed limit across the eight percent boundary", () => {
  const s = groupOfFour();
  s.InitialModule.startSpeed = constant(10);
  s.ClampVelocityModule = {
    magnitude: rangedLoop(10),
    drag: constant(0),
    dampen: 1,
    separateAxis: false,
  };
  const sim = burst(bindWeather(s));
  for (let i = 0; i < 4; i++) sim.advanceTime(1 / 32);
  expect(sim.particles[0].velocity.z).toBeCloseTo(0.58503735, 5);
});

// The second birth fills one gap. At the end of frame two the four
// size samples use ages [4, 0, 4, 4]%. Limit sees [4, 0, 0, 0]% on frame
// three after UpdateBounds (0xAD7D2F), even if no third particle is born.
it.each([2, 3])(
  "tracks padded size and speed limit samples at capacity %i",
  (capacity) => {
    const s = fixedRate(32, capacity);
    s.InitialModule.startLifetime = constant(25 / 32);
    s.InitialModule.startSpeed = constant(10);
    s.SizeModule = { curve: constant(1), y: rangedLoop(1), separateAxes: true };
    s.ClampVelocityModule = {
      magnitude: rangedLoop(10),
      drag: constant(0),
      dampen: 1,
      separateAxis: false,
    };
    const sim = burst(bindWeather(s));
    for (let i = 0; i < 3; i++) sim.advanceTime(1 / 32);
    expect(sim.particles).toHaveLength(capacity);
    expect(sim.particles[0].sizeX).toBe(2);
    expect.soft(sim.particles[0].sizeY).toBeCloseTo(0.339706, 5);
    expect(sim.particles[0].velocity.z).toBeCloseTo(0.58503729, 5);
    sim.advanceTime(1 / 32);
    expect(sim.particles[0].velocity.z).toBeCloseTo(0, 5);
  },
);

// UpdateLocalToWorldMatrixAndScales (0xAD9400) inverts the world matrix
// at 0x483CE0. A degenerate basis gives zero on every axis until restored.
it.each([
  { mode: 0, scale: vec(0.001, 0.001, 0.001), center: 0.958008 },
  { mode: 0, scale: vec(0.01, 0.01, 0.01), center: 192.55978 },
  // Adjacent float Z scales straddle the threshold after canvas conversion.
  { mode: 0, scale: vec(1, 1, 3.162277835144778e-7), center: 0.958008 },
  { mode: 0, scale: vec(1, 1, 3.162278119361872e-7), center: 2.874026 },
  { mode: 0, scale: vec(1, 1, -3.162278119361872e-7), center: 2.874026 },
  { mode: 1, scale: vec(1, 1, 0), center: 0.958008 },
  { mode: 1, scale: vec(1, 1, 1), center: 2.874025 },
])(
  "converts gravity before restoring scale $scale in scaling mode $mode",
  ({ mode, scale, center }) => {
    const s = fixedRate(0, 4, 1);
    s.scalingMode = mode;
    s.InitialModule.gravityModifier = constant(1);
    const node = emitter();
    node.local.scale = scale;
    node.world = world(node.local);
    const draw = drawParticle(node, bindWeather(s), billboard);
    draw.advance(1 / 32);
    draw.advance(1 / 32);
    node.local.scale = vec(1, 1, 1);
    node.world = world(node.local);
    draw.advance(1 / 32);
    const p = draw.batch.mesh.geometry.positions;
    expect((p[1] + p[5]) / 2).toBeCloseTo(center, 3);
  },
);

// 0xAD9400 builds the basis from the rounded quaternion. At these scales
// the 45-degree basis is invertible but the 90-degree basis is not.
it.each([
  { mode: 0, z: 1.581138917572389e-7, x: 70.71067047 },
  { mode: 1, z: 3.162277839759142e-13, x: 0.70710677 },
])("tests the rotated basis in scaling mode $mode", ({ mode, z, x }) => {
  const s = localBurst();
  s.scalingMode = mode;
  const parent = world({ ...emitter().local, scale: vec(2, 1, 1) });
  const inverseY = (angle: number) => {
    const node = emitter(vec(), vec(0, 0, angle));
    node.local.scale = vec(1, 1, z);
    node.world = world(node.local, parent);
    return createParticleEmitter(node, s).frame.toLocalVector(vec(0, 1));
  };
  expect(inverseY(45).x).toBeCloseTo(x, 5);
  expect(inverseY(90)).toEqual(vec());
});

// PC 2801 (0x0FD2C0). Reflect the child at each level and compose from
// the emitter up. All four components come from the native float result.
it("composes Local rotations through two mirrored parents", () => {
  const root = world({
    ...emitter(vec(), vec(0, 0, 30)).local,
    scale: vec(-1, 1, 1),
  });
  const parent = world(
    { ...emitter(vec(), vec(0, 45)).local, scale: vec(1, -1, 1) },
    root,
  );
  const child = world(emitter(vec(), vec(60)).local, parent);
  expect(child.rotation).toEqual({
    x: -0.36042338609695435,
    y: -0.43967974185943604,
    z: 0.022260025143623352,
    w: 0.8223631381988525,
  });
});

// UpdateLocalToWorldMatrixAndScales (0xAD99DB). These two nearby
// scales switch the inverse in opposite directions if products round late.
it.each([
  { a: 30, b: 90, scale: 0.00006812921492382884, y: 0.958008 },
  { a: 60, b: 60, scale: 0.00006812920764787123, y: 28124.24868 },
  { a: 30, b: 90, scale: 1, y: 2.874025 },
])(
  "restores Local scale $scale after composing Z rotations $a and $b",
  ({ a, b, scale, y }) => {
    const s = fixedRate(0, 4, 1);
    s.scalingMode = 1;
    s.InitialModule.gravityModifier = constant(1);
    // Use the float32 components in the prefab, including both rotations.
    const pose = (angle: number) => {
      const half = (angle * Math.PI) / 360;
      return {
        position: vec(),
        rotation: {
          ...vec(0, 0, Math.fround(Math.sin(half))),
          w: Math.fround(Math.cos(half)),
        },
        scale: vec(1, 1, 1),
      };
    };
    const parent = world(pose(a));
    const local = pose(b);
    local.scale = vec(scale, scale, scale);
    const node = {
      local,
      world: world(local, parent),
      activeInHierarchy: true,
    };
    const draw = drawParticle(node, bindWeather(s), billboard);
    draw.advance(1 / 32);
    draw.advance(1 / 32);
    node.local.scale = vec(1, 1, 1);
    node.world = world(node.local, parent);
    draw.advance(1 / 32);
    const p = draw.batch.mesh.geometry.positions;
    expect((p[1] + p[5]) / 2).toBeCloseTo(y, 1);
  },
);

// PC 2801 UpdateLocalToWorldMatrixAndScales + Update1b. A parent scale
// animation restores unit scale after two frames of local gravity.
it.each([
  { sx: 100, sy: 0, invX: 0, invY: 0, x: 0, y: 0.958008 },
  { sx: 1, sy: Math.fround(3.15e-7), invX: 0, invY: 0, x: 0, y: 0.958008 },
  {
    sx: 100,
    sy: 1,
    invX: 43.734352,
    invY: 74.750122,
    x: 0.821365,
    y: 2.399813,
  },
])(
  "restores a rotated parent after two frames at scale ($sx, $sy, 1)",
  ({ sx, sy, invX, invY, x, y }) => {
    const s = fixedRate(0, 4, 1);
    s.scalingMode = 0;
    s.InitialModule.gravityModifier = constant(1);
    const node = emitter(vec(), vec(0, 0, 30));
    const parent = emitter(vec(), vec(0, 0, 30)).local;
    const pose = (scale: ReturnType<typeof vec>) => {
      node.world = world(node.local, world({ ...parent, scale }));
    };
    pose(vec(sx, sy, 1));
    const draw = drawParticle(node, bindWeather(s), billboard);
    draw.advance(1 / 32);
    draw.advance(1 / 32);
    const inv = draw.frame.toLocalVector(vec(0, 1));
    pose(vec(1, 1, 1));
    draw.advance(1 / 32);
    const p = draw.batch.mesh.geometry.positions;
    const xCenter = (p[0] + p[4]) / 2;
    const yCenter = (p[1] + p[5]) / 2;
    expect.soft(inv.x).toBeCloseTo(invX, 3);
    expect.soft(inv.y).toBeCloseTo(invY, 3);
    expect.soft(xCenter).toBeCloseTo(x, 4);
    expect(yCenter).toBeCloseTo(y, 4);
  },
);

// 0x0FCA00 multiplies the two descendant rotations before the scaled root.
// Grouping the root and pivot first gives a nonzero inverse even in float32.
it("composes a three-level basis from the emitter up", () => {
  const s = fixedRate(0);
  s.scalingMode = 0;
  const pivot = emitter(vec(), vec(0, 0, 30)).local;
  const root = world({ ...pivot, scale: vec(100, 0, 1) });
  const node = emitter(vec(), vec(0, 0, 45));
  node.world = world(node.local, world(pivot, root));
  const { frame } = createParticleEmitter(node, s);
  expect(frame.toLocalVector(vec(0, 1))).toEqual(vec());
});

// NoiseModule::Update (0xEF15F0) advances scroll only when particles exist.
it("keeps the ranged noise scroll segment from 10 ms to 20 ms", () => {
  const s = groupOfFour();
  s.NoiseModule = noiseSettings(constant(1), rangedLoop(100, 0.1, 0.14));
  const sim = burst(bindWeather(s));
  sim.advanceTime(0.005);
  sim.advanceTime(0.005);
  // Native scroll advances from 0.40312487 to 1.40312457 on the third tick.
  expect(sim.particles[0].velocity.z).toBeCloseTo(-0.92233187, 4);
  sim.advanceTime(0.01);
  expect(sim.particles[0].velocity.z).toBeCloseTo(0.7896595, 4);
});

// CalculateNoiseJob (0xEECD59) starts at key zero for both bounds.
// Selecting the second key gives strength 5 and speed tile 2 instead.
it.each([false, true])(
  "uses the first coincident noise key on prewarmed births with dual = %s",
  (dual) => {
    const s = fixedRate(0, 4, 4);
    s.prewarm = true;
    s.InitialModule.startLifetime = constant(Math.fround(0.05));
    s.EmissionModule.m_Bursts[0].time = Math.fround(0.96);
    const strength = keyedCurve(
      5,
      curveKey(0, 0),
      curveKey(0, 1),
      curveKey(0.5, 1),
      curveKey(1, 1),
    );
    s.NoiseModule = noiseSettings(
      dual ? betweenCurves(strength, strength) : strength,
    );
    s.UVModule = speedSheet(4, 10);
    const { particles } = burst(bindWeather(s));
    expect(particles.map((p) => p.frame)).toEqual([0, 0, 0, 0]);
    expect(particles[0].velocity).toEqual(vec());
  },
);

// CalculateNoiseJob (0xEECBF0) shares the upper and lower segments inside
// one job. At age 2% the previous particle's segment still contains t.
it("shares the noise strength segment between particles in a job", () => {
  const s = fixedRate(100, 40);
  s.InitialModule.startLifetime = constant(0.5);
  s.NoiseModule = noiseSettings(rangedLoop(5, 0.1, 0.14));
  const sim = burst(bindWeather(s));
  sim.advanceTime(0.02);
  const p = sim.particles[1];
  expect(p.seed).toBe(3698548295);
  expect(p.agePercent).toBe(2);
  expect(p.velocity.y).toBeCloseTo(1.15086615, 5);
  sim.advanceTime(0.02);
  expect(p.velocity.y).toBeCloseTo(1.80784011, 5);
  expect(p.velocity.z).toBeCloseTo(-4.45972633, 5);
  for (let i = 2; i < 15; i++) sim.advanceTime(0.02);
  expect(p.position.x).toBeCloseTo(0.58525276, 4);
  expect(p.position.y).toBeCloseTo(-0.040549, 4);
});

it("resets noise strength when the next update starts at age 2%", () => {
  const s = fixedRate(0, 4, 4);
  s.NoiseModule = noiseSettings(rangedLoop(5, 0.1, 0.14));
  const sim = burst(bindWeather(s));
  sim.advanceTime(0.0001);
  sim.advanceTime(0.02);
  const p = sim.particles[1];
  expect(p.agePercent).toBe(2);
  expect(p.velocity.y).toBeCloseTo(1.15086615, 5);
  sim.advanceTime(0.02);
  expect(p.velocity.y).toBeCloseTo(0, 5);
  expect(p.velocity.z).toBeCloseTo(0, 5);
});

it("resets both noise strength segments between substeps of one frame", () => {
  const s = fixedRate(0, 4, 4);
  s.NoiseModule = noiseSettings({
    ...loopCurve(5),
    minMaxState: 2,
    minCurve: loopCurve(5).maxCurve,
  });
  const sim = burst(bindWeather(s));
  sim.advanceTime(0.0001);
  const p = sim.particles[1];
  expect(p.velocity.y).toBeCloseTo(1.34645557, 5);
  // Two 20 ms steps. Reusing either bound at 2% leaves a nonzero drift.
  sim.advanceTime(0.04);
  expect(p.agePercent).toBe(4);
  expect(p.velocity.y).toBeCloseTo(0, 5);
});

// CalculateNoise (0xEE2C50) splits 501 particles at slot 252. With 500
// particles the same slot is still inside the first job at the same age.
it.each([
  { capacity: 500, y: 1.83896768 },
  { capacity: 501, y: 0 },
])(
  "splits noise strength jobs with $capacity live particles",
  ({ capacity, y }) => {
    const s = fixedRate(25200, capacity);
    s.InitialModule.startLifetime = constant(0.5);
    s.NoiseModule = noiseSettings(rangedLoop(5, 0.1, 0.14));
    const sim = burst(bindWeather(s));
    sim.advanceTime(0.02);
    const p = sim.particles[252];
    expect(p.seed).toBe(1792884095);
    expect(p.agePercent).toBe(2);
    sim.advanceTime(0.02);
    expect(p.velocity.y).toBeCloseTo(y, 5);
  },
);

// ParticleSystemRenderer::Sort (0xABD820) normalizes columns by RMS norm and
// falls back to math::svdInverse (0xE111F0) rather than zeroing on det² < 1e-25.
it.each([1, 4])(
  "sorts local billboards across singular and small scales in mode %i",
  (m_SortMode) => {
    const s = sortedBurst(2);
    s.scalingMode = 1;
    s.ShapeModule = {
      ...burstSettings().ShapeModule!,
      type: 8,
      length: 1,
      radius: { value: 1 },
      radiusThickness: 0,
    };

    for (const scale of [vec(1, 0, 1), vec(5e-5, 5e-5, 5e-5)]) {
      const node = emitter();
      node.local.scale = scale;
      node.world = world(node.local);
      // Particles at local z = 0.25 (size 1.0) and z = 0.75 (size 1.9).
      mockBirths(
        { size: 0, shapeA: 0.25, shapeC: 0.25 },
        { size: 0.9, shapeA: 0, shapeC: 0.75 },
      );
      const draw = drawParticle(node, s, { ...billboard, m_SortMode });
      expect(draw.frame.toLocalVector(vec(0, 0, 1))).toEqual(vec());
      draw.advance(0.016);
      const p = draw.batch.mesh.geometry.positions;
      // Back-to-front: z = 0.75 (larger quad) must draw before z = 0.25.
      expect(p[2] - p[0]).toBeGreaterThan(p[10] - p[8]);
    }
  },
);

// math::svdInverse (0xE111F0) computes the Moore-Penrose pseudoinverse on
// rank-deficient, sheared, reflected, and near-zero 3x3 bases.
it("computes the SVD pseudoinverse for rank-deficient and degenerate sort bases", () => {
  // Sheared rank-2 basis: cols = [(1,0,0), (1,0,0), (0,0,1)].
  const sheared = {
    right: vec(1, 0, 0),
    up: vec(1, 0, 0),
    forward: vec(0, 0, 1),
  };
  const invSheared = sortInverse(sheared);
  expect(invSheared(vec(1, 0, 0))).toEqual(vec(0.5, 0.5, 0));
  expect(invSheared(vec(0, 1, 0))).toEqual(vec(0, 0, 0));
  expect(invSheared(vec(0, 0, 1))).toEqual(vec(0, 0, 1));

  // Reflected rank-2 basis preserves reflections and drops the zero axis.
  const reflected = sortInverse({
    right: vec(-2, 0, 0),
    up: vec(0, 0, 0),
    forward: vec(0, 0, 4),
  });
  expect(reflected(vec(2, 5, 4)).x).toBeCloseTo(-1, 6);
  expect(reflected(vec(2, 5, 4)).y).toBeCloseTo(0, 6);
  expect(reflected(vec(2, 5, 4)).z).toBeCloseTo(1, 6);

  // Rotated rank-1 basis projects world +Z onto the surviving local X axis.
  const node = emitter(vec(), vec(0, 45));
  node.local.scale = vec(1, 0, 0);
  node.world = world(node.local);
  const s = sortedBurst(2);
  s.scalingMode = 1;
  s.ShapeModule = {
    ...burstSettings().ShapeModule!,
    type: 4,
    radius: { value: 1 },
    radiusThickness: 0,
  };
  // Local (+1, 0, 0) maps to world z = -sin(45) (closer), (-1, 0, 0) to +sin(45) (farther).
  mockBirths({ size: 0, shapeA: 0 }, { size: 0.9, shapeA: 0.5 });
  const draw = drawParticle(node, s, { ...billboard, m_SortMode: 1 });
  draw.advance(0.016);
  const p = draw.batch.mesh.geometry.positions;
  expect(p[2] - p[0]).toBeGreaterThan(p[10] - p[8]);

  // Mean squared column norm below 1e-30f zeroes the entire inverse (0xABDAC3).
  const tiny = sortInverse({
    right: vec(1e-16, 0, 0),
    up: vec(0, 1e-16, 0),
    forward: vec(0, 0, 1e-16),
  });
  expect(tiny(vec(1, 2, 3))).toEqual(vec());
});

// ClampVelocityModule::Update (0xB01470) gates MagnitudeUpdateTpl on dampen > 0.
it("skips ClampVelocityModule when dampen is 0 without zeroing tiny velocities", () => {
  const s = fixedRate(0, 4, 1);
  s.looping = false;
  s.moveWithTransform = 1;
  s.InitialModule.startSpeed = constant(1e-16);
  s.ClampVelocityModule = {
    magnitude: loopCurve(10),
    dampen: -0.5,
    separateAxis: false,
    drag: constant(0),
  };
  const bound = bindWeather(s);
  expect(bound.ClampVelocityModule?.dampen).toBe(0);
  const sim = burst(bound);
  sim.advanceTime(0.016);
  expect(sim.particles[0].velocity.z).toBe(Math.fround(1e-16));
});

// Transfer<StreamedBinaryRead> clamps enums, counts, and NaN scalars to lower bounds.
it("clamps enum fields, burst count, and NaN scalars in readParticleSystem", () => {
  const s = localBurst();
  s.lengthInSec = Number.NaN;
  s.simulationSpeed = Number.NaN;
  s.stopAction = 9;
  s.ringBufferMode = -1;
  s.moveWithTransform = -2;
  s.emitterVelocityMode = 5;
  s.scalingMode = -1;
  s.InitialModule.maxNumParticles = -5;
  s.EmissionModule.m_Bursts = Array.from({ length: 10 }, () => ({
    time: 0,
    countCurve: constant(1),
    cycleCount: -3,
    probability: 1,
  }));
  s.NoiseModule = {
    ...noiseSettings(constant(1)),
    quality: 3,
    octaves: 0,
    frequency: Number.NaN,
  };
  s.ShapeModule = {
    ...burstSettings().ShapeModule!,
    type: 25,
    arc: { value: 360, mode: -1, spread: -0.5 },
  };
  const bound = readParticleSystem(s);
  expect(bound.lengthInSec).toBe(Math.fround(0.05));
  expect(bound.simulationSpeed).toBe(0);
  expect(bound.stopAction).toBe(3);
  expect(bound.ringBufferMode).toBe(0);
  expect(bound.moveWithTransform).toBe(0);
  expect(bound.emitterVelocityMode).toBe(2);
  expect(bound.scalingMode).toBe(0);
  expect(bound.InitialModule.maxNumParticles).toBe(0);
  expect(bound.EmissionModule.m_Bursts).toHaveLength(8);
  expect(bound.EmissionModule.m_Bursts[0].cycleCount).toBe(0);
  expect(bound.NoiseModule?.quality).toBe(2);
  expect(bound.NoiseModule?.octaves).toBe(1);
  expect(bound.NoiseModule?.frequency).toBe(Math.fround(1e-4));
  expect(bound.ShapeModule?.type).toBe(20);
  expect(bound.ShapeModule?.arc.mode).toBe(0);
  expect(bound.ShapeModule?.arc.spread).toBe(0);

  // Clamped out-of-range Noise/Shape/space enums admit cleanly once valid.
  const admitted = readParticleSystem({
    ...localBurst(),
    ringBufferMode: -1,
    moveWithTransform: -1,
    scalingMode: -1,
    NoiseModule: {
      ...noiseSettings(constant(1)),
      quality: 3,
      octaves: 0,
    },
    ShapeModule: {
      ...burstSettings().ShapeModule!,
      type: 4,
      arc: { value: 360, mode: -1, spread: -0.5 },
    },
  });
  expect(unsupportedModule(admitted)).toBeUndefined();
});

// Constant burst count matches AccumulateBurst (0xAF0B80) truncation and
// AddNewParticles (0xAC66A0) capacity clipping, like other curve modes.
it("admits fractional and over-capacity constant bursts consistently", () => {
  const fractional = localBurst();
  fractional.InitialModule.maxNumParticles = 10;
  fractional.EmissionModule.m_Bursts[0].countCurve = constant(2.9);
  expect(unsupportedModule(fractional)).toBeUndefined();
  expect(particleCapacity(fractional)).toBe(2);
  const fSim = burst(fractional);
  fSim.advanceTime(0.016);
  expect(fSim.particles.filter((p) => p.alive)).toHaveLength(2);

  const capped = localBurst();
  capped.InitialModule.maxNumParticles = 4;
  capped.EmissionModule.m_Bursts[0].countCurve = constant(20);
  expect(unsupportedModule(capped)).toBeUndefined();
  expect(particleCapacity(capped)).toBe(4);
  const cSim = burst(capped);
  cSim.advanceTime(0.016);
  expect(cSim.particles.filter((p) => p.alive)).toHaveLength(4);
});

it("flips the UVs inside the selected weather tile", () => {
  const s = fixedBurst();
  s.UVModule = {
    tilesX: 2,
    tilesY: 2,
    cycles: 1,
    startFrame: constant(0.25),
    frameOverTime: constant(0),
    animationType: 0,
    rowMode: 1,
    rowIndex: 0,
  };
  const draw = drawParticle(emitter(), s, { ...billboard, m_Flip: vec(1) });
  draw.advance(0.016);
  expect(Array.from(draw.batch.mesh.geometry.uvs)).toEqual([
    1, 1, 0.5, 1, 0.5, 0.5, 1, 0.5,
  ]);
});

// UVModule::Update -> billboard jobs -> texture coordinates (0xED0B10).
it.each([
  {
    tilesX: 2,
    tilesY: 6,
    animationType: 0,
    rowIndex: 0,
    progress: 5 / 12,
    expected: 5,
  },
  {
    tilesX: 5,
    tilesY: 2,
    animationType: 0,
    rowIndex: 0,
    progress: 0.7,
    expected: 7,
  },
  {
    tilesX: 5,
    tilesY: 5,
    animationType: 1,
    rowIndex: 1,
    progress: 0.5,
    expected: 2,
  },
  {
    tilesX: 6,
    tilesY: 2,
    animationType: 1,
    rowIndex: 1,
    progress: 5 / 6,
    expected: 11,
  },
])(
  "rounds the scaled $tilesX by $tilesY sheet position before selecting a tile",
  ({ tilesX, tilesY, animationType, rowIndex, progress, expected }) => {
    const s = localBurst();
    s.UVModule = {
      ...grid(),
      tilesX,
      tilesY,
      animationType,
      rowIndex,
      cycles: 1,
      frameOverTime: constant(Math.fround(progress)),
    };
    const draw = drawParticle(emitter(), bindWeather(s), billboard);
    draw.advance(0.016);
    const [u, v] = draw.batch.mesh.geometry.uvs;
    expect(u).toBeCloseTo((expected % tilesX) / tilesX, 6);
    expect(v).toBeCloseTo(1 - Math.floor(expected / tilesX) / tilesY, 6);
  },
);

// 0xED0B10 rounds the row independently of the tile. The refined
// reciprocal times seven falls just below one, but times 7.4375 does not.
it.each([
  {
    progress: 0.5,
    left: 0.9999999403953552,
    right: 1.1428570747375488,
    top: 1,
  },
  { progress: 0.53125, left: 0, right: 0.1428571343421936, top: 0.5 },
])(
  "selects the row of tile seven from continuous sheet progress $progress",
  ({ progress, left, right, top }) => {
    const s = localBurst();
    s.UVModule = {
      ...grid(),
      tilesX: 7,
      tilesY: 2,
      cycles: 1,
      frameOverTime: constant(progress),
    };
    const draw = drawParticle(emitter(), bindWeather(s), billboard);
    draw.advance(0.016);
    expect(draw.frame.particles[0].frame).toBe(7);
    expect(Array.from(draw.batch.mesh.geometry.uvs)).toEqual([
      left,
      top,
      right,
      top,
      right,
      top - 0.5,
      left,
      top - 0.5,
    ]);
  },
);

// PC 2801 avg_066_leaves_falling, yezi_z and yezi_z (1).
it("rounds the random frame product before adding the lower sheet bound", () => {
  mockBirths({ seed: 8768020 });
  const s = localBurst();
  s.UVModule = {
    ...grid(),
    tilesX: 3,
    tilesY: 6,
    cycles: 1,
    rowMode: 1,
    frameOverTime: {
      ...constant(Math.fround(1 / 3)),
      minMaxState: 3,
      minScalar: Math.fround(2 / 9),
    },
  };
  const draw = drawParticle(emitter(), bindWeather(s), billboard);
  draw.advance(0.016);
  const [u, v] = draw.batch.mesh.geometry.uvs;
  expect(u).toBeCloseTo(2 / 3, 6);
  expect(v).toBeCloseTo(5 / 6, 6);
});

// UVModule::Update (0xF40C90) with the random rows from the 068 CG sheets.
it.each([
  { node: "leaf_end", tilesY: 3, expected: 8 },
  { node: "yudi_middle", tilesY: 2, expected: 5 },
])(
  "keeps the last column of $node at a float boundary",
  ({ tilesY, expected }) => {
    mockBirths({ seed: 9053514 });
    const s = localBurst();
    s.UVModule = {
      ...grid(),
      tilesX: 3,
      tilesY,
      cycles: 1,
      animationType: 1,
      rowMode: 1,
      frameOverTime: {
        ...constant(Math.fround(0.9999)),
        minMaxState: 3,
        minScalar: 0,
      },
    };
    const system = burst(bindWeather(s));
    system.advanceTime(0.016);
    system.advanceTime(0.25);
    expect(system.particles[0].frame).toBe(expected);
  },
);

it.each([0, 2, 1, -1])(
  "respects the UV0 bit of sheet channel mask %i",
  (uvChannelMask) => {
    const s = localBurst();
    const sheet = { ...grid(), cycles: 1, uvChannelMask };
    s.UVModule = sheet;
    const draw = drawParticle(emitter(), bindWeather(s), billboard);
    draw.advance(0.016);
    expect(Array.from(draw.batch.mesh.geometry.uvs)).toEqual(
      uvChannelMask & 1
        ? [0, 0.5, 0.5, 0.5, 0.5, 0.25, 0, 0.25]
        : [0, 1, 1, 1, 1, 0, 0, 0],
    );
  },
);

// UVModule::Transfer (0xF12960) bounds the serialized enums before
// checking grid support, selecting a clock and choosing a row.
it.each([
  { animationType: 2, rowMode: 0 },
  { animationType: 1, rowMode: -1 },
])(
  "bounds animationType=$animationType and rowMode=$rowMode on load",
  (modes) => {
    const s = localBurst();
    s.UVModule = {
      ...grid(),
      ...modes,
      rowIndex: 2,
      cycles: 1,
      frameOverTime: constant(0),
    };
    const sim = burst(bindWeather(s));
    sim.advanceTime(0.016);
    expect(sim.particles[0].frame).toBe(4);
  },
);

it.each([
  { raw: -1, timeMode: 0, frame: 4 },
  { raw: 3, timeMode: 2, frame: 2 },
])(
  "bounds serialized sheet timing $raw before binding",
  ({ raw, timeMode, frame }) => {
    const s = localBurst();
    s.UVModule = { ...grid(), mode: -1, rowMode: 4, cycles: 1 };
    Object.assign(s.UVModule, { timeMode: raw, fps: 8 });
    const bound = bindWeather(s);
    expect(bound.UVModule).toMatchObject({ mode: 0, timeMode, rowMode: 2 });
    expect(s.UVModule.timeMode).toBe(raw);
    const sim = burst(bound);
    sim.advanceTime(0.016);
    sim.advanceTime(0.26);
    expect(sim.particles[0].frame).toBe(frame);
  },
);

// UVModule::Transfer (0xF12960) clamps settings before Update.
it.each([
  {
    field: "cycles",
    settings: { cycles: -1, frameOverTime: constant(0.25) },
    expected: 0,
  },
  { field: "fps", settings: { timeMode: 2 as const, fps: -8 }, expected: 0 },
  {
    field: "speed range",
    settings: { timeMode: 1 as const, speedRange: { x: -1, y: 1 } },
    expected: 0,
  },
  { field: "column count", settings: { tilesX: 0 }, expected: 2 },
])("bounds the sheet $field on load", ({ settings, expected }) => {
  const s = localBurst();
  s.UVModule = { ...grid(), cycles: 1, ...settings };
  const system = burst(bindWeather(s));
  system.advanceTime(0.016);
  system.advanceTime(0.25);
  expect(system.particles[0].frame).toBe(expected);
});

it("samples velocity axes independently and keeps the samples stable", () => {
  mockBirths({ seed: 2986698944, reverse: 1 });
  const s = localBurst();
  const range = (): Curve => ({ ...constant(1), minMaxState: 3, minScalar: 0 });
  s.VelocityModule = {
    x: range(),
    y: range(),
    z: range(),
    inWorldSpace: false,
    orbitalX: constant(0),
    orbitalY: constant(0),
    orbitalZ: constant(0),
    radial: constant(0),
    speedModifier: constant(1),
  };
  s.RotationModule = {
    curve: range(),
    x: constant(0),
    y: constant(0),
    separateAxes: false,
  };
  s.UVModule = {
    tilesX: 2,
    tilesY: 4,
    cycles: 1,
    startFrame: range(),
    frameOverTime: range(),
    animationType: 1,
    rowMode: 1,
    rowIndex: 0,
  };
  const system = burst(s);
  system.advanceTime(0.016);
  const particle = system.particles[0];
  const initial = { ...particle.velocity };
  expect(initial.x).toBeCloseTo(0.8959688, 6);
  expect(initial.y).toBeCloseTo(0.4217107, 6);
  expect(initial.z).toBeCloseTo(0.411657, 6);
  // UVModule: start 0.0766088 + frame 0.547111, random row 2.
  expect(particle.frame).toBe(5);
  system.advanceTime(0.016);
  expect(particle.velocity).toEqual(initial);
  expect(particle.rotation).toBeCloseTo(0.3269636 * 0.016, 6);
});

// StartModules (0xAD5320) passes distinct clocks to InitialModule and StartVelocity.
it("samples initial values once per tick while interpolating the start speed", () => {
  const s = localBurst();
  s.InitialModule.maxNumParticles = 4;
  s.EmissionModule.m_Bursts = [];
  s.EmissionModule.rateOverTime = constant(64);
  s.InitialModule.startSpeed = linearRamp(64);
  s.InitialModule.startLifetime = linearRamp(64);
  s.InitialModule.startSize = linearRamp(64);
  s.InitialModule.startRotation = linearRamp(64);
  s.InitialModule.startColor = burstSettings().ColorModule!.gradient;
  expect(unsupportedModule(s)).toBeUndefined();
  const system = burst(s);
  system.advanceTime(1 / 32);
  const { particles } = system;
  expect(particles.map((p) => Math.round(p.velocity.z))).toEqual([2, 1]);
  expect(
    particles.map((p) => [
      p.inverseLifetime,
      p.startSizeX,
      p.rotation,
      Math.round(p.color.a * 255),
    ]),
  ).toEqual([
    [0.5, 2, 2, 8],
    [0.5, 2, 2, 8],
  ]);
});

function grid() {
  return {
    mode: 0,
    tilesX: 2,
    tilesY: 4,
    cycles: 3,
    startFrame: constant(0),
    frameOverTime: constant(0.5),
    animationType: 0,
    rowMode: 0,
    rowIndex: 0,
  };
}

it.each([
  { animationType: 0, rowIndex: 0, start: 0, expected: 2 },
  { animationType: 0, rowIndex: 0, start: 0.25, expected: 4 },
  { animationType: 1, rowIndex: 2, start: 0, expected: 4 },
  { animationType: 1, rowIndex: 2, start: 0.5, expected: 5 },
])(
  "advances an 8 fps sheet in seconds with row $rowIndex and start $start",
  ({ animationType, rowIndex, start, expected }) => {
    const s = localBurst();
    s.InitialModule.startLifetime = constant(2);
    s.UVModule = {
      ...grid(),
      timeMode: 2,
      fps: 8,
      animationType,
      rowIndex,
      startFrame: constant(start),
    };
    expect(unsupportedModule(s)).toBeUndefined();
    const system = burst(s);
    system.advanceTime(0.016);
    system.advanceTime(0.26);
    expect(system.particles[0].frame).toBe(expected);
  },
);

it.each([
  { speed: 0, x: 1, y: 5, expected: 0 },
  { speed: 3, x: 1, y: 5, expected: 3 },
  { speed: 29.375, x: 28, y: 39, expected: 1 },
  { speed: 6, x: 1, y: 5, expected: 7 },
  { speed: 2, x: 5, y: 1, expected: 5 },
  { speed: 2, x: 0, y: 0, expected: 0 },
])(
  "maps speed $speed in [$x, $y] to a sheet frame",
  ({ speed, x, y, expected }) => {
    const s = localBurst();
    s.InitialModule.startSpeed = constant(speed);
    s.UVModule = { ...grid(), timeMode: 1, speedRange: { x, y }, cycles: 1 };
    expect(unsupportedModule(s)).toBeUndefined();
    const system = burst(s);
    system.advanceTime(0.016);
    expect(system.particles[0].frame).toBe(expected);
  },
);

// PC 2801 Update1b (0xAD7530) → UVModule::Update (0xF40C90).
// The last integration step puts the particle on a tile boundary.
it.each([
  {
    start: 3,
    force: -10,
    max: 1,
    side: 2,
    dt: 1 / 60,
    steps: 22,
    velocity: -0.500000536441803,
    frame: 2,
  },
  {
    start: 8,
    force: 1,
    max: 16,
    side: 8,
    dt: 0.02,
    steps: 26,
    velocity: 8.500011444091797,
    frame: 34,
  },
  {
    start: 4,
    force: 1,
    max: 8,
    side: 8,
    dt: 0.01,
    steps: 26,
    velocity: 4.250005722045898,
    frame: 34,
  },
  {
    start: 5,
    force: -5,
    max: 2,
    side: 2,
    dt: 0.016,
    steps: 51,
    velocity: 1.0000022649765015,
    frame: 2,
  },
])(
  "selects speed tile $frame after $steps steps of $dt seconds under Z force $force",
  ({ start, force, max, side, dt, steps, velocity, frame }) => {
    const s = localBurst();
    s.autoRandomSeed = false;
    s.randomSeed = 608;
    s.InitialModule.size3D = false;
    s.InitialModule.startSpeed = constant(start);
    s.ForceModule = {
      x: constant(0),
      y: constant(0),
      z: constant(force),
      inWorldSpace: false,
      randomizePerFrame: false,
    };
    s.UVModule = {
      ...grid(),
      tilesX: side,
      tilesY: side,
      cycles: 1,
      timeMode: 1,
      speedRange: { x: 0, y: max },
    };
    const system = burst(bindWeather(s));
    for (let i = 0; i < steps; i++) system.advanceTime(dt);
    const p = system.particles[0];
    expect(p.frame).toBe(frame);
    expect(p.velocity.z).toBe(velocity);
  },
);

it("rejects non-grid sheets or missing frame rates before binding", () => {
  const s = localBurst();
  s.UVModule = { ...grid(), mode: 1 };
  expect(unsupportedModule(s)).toBe("UVModule");
  s.UVModule = { ...grid(), timeMode: 2, fps: NaN };
  expect(unsupportedModule(s)).toBe("UVModule");
});

// PC 2801 UVModule::Update -> 0xF3F0C0 -> 0xACC270 samples four lanes
// in order. At 2% the third lane is still in the first lane's Loop segment.
it("retains the frame curve segment across particles in a single update", () => {
  const s = fixedRate(100);
  s.UVModule = {
    ...grid(),
    tilesX: 4,
    tilesY: 2,
    cycles: 1,
    frameOverTime: loopCurve(0.75),
  };
  const sim = burst(bindWeather(s));
  sim.advanceTime(0.03);
  expect(sim.particles[2].agePercent).toBe(2);
  expect(sim.particles.map((p) => p.frame)).toEqual([3, 4, 5]);
});

// Size sees the original lanes, then UpdateBounds (0xAD7D2F) repeats
// the second live age before PrepareForRenderThreaded (0xABBFBD).
// This leaves the UV sampler above the jump for the next draw.
it("refreshes the padded frame curve segment after the size pass", () => {
  const s = fixedRate(64, 4);
  s.UVModule = {
    ...grid(),
    cycles: 2,
    frameOverTime: clampedJump(0.75, 0.015625061467289925),
  };
  const bound = bindWeather(s);
  const first = drawParticle(emitter(), bound, billboard);
  first.advance(1 / 32);
  expect(first.frame.particles.map((p) => p.frame)).toEqual([0, 6]);
  first.advance(1 / 128);
  expect(first.frame.particles.map((p) => p.frame)).toEqual([6, 6]);
});

// UVModule::UpdateSheetTpl<0> (0xF141F0) wraps time before evaluating the curve.
it("restarts the frame curve on the second lifetime cycle", () => {
  const s = localBurst();
  s.UVModule = {
    ...grid(),
    timeMode: 0,
    cycles: 2,
    frameOverTime: linearRamp(0.5),
  };
  expect(unsupportedModule(s)).toBeUndefined();
  const system = burst(s);
  system.advanceTime(1 / 64);
  for (let i = 0; i < 25; i++) system.advanceTime(1 / 32);
  expect(system.particles[0].agePercent).toBeCloseTo(78.125, 3);
  expect(system.particles[0].frame).toBe(2);
});

it.each([
  { animationType: 0, expected: 6 },
  { animationType: 1, expected: 0 },
])(
  "applies the constant sheet shortcut for animation type $animationType",
  ({ animationType, expected }) => {
    const s = localBurst();
    s.UVModule = {
      ...grid(),
      animationType,
      cycles: 2,
      frameOverTime: constant(0.375),
    };
    const system = burst(s);
    system.advanceTime(0.016);
    expect(system.particles[0].frame).toBe(expected);
  },
);

it("rounds sheet constants before multiplying by three cycles at the wrap boundary", () => {
  const s = localBurst();
  s.UVModule = {
    ...grid(),
    tilesY: 2,
    startFrame: constant(0.3),
    frameOverTime: constant(0.9),
  };
  const system = burst(bindWeather(s));
  system.advanceTime(0.02);
  expect(system.particles[0].framePosition).toBe(3.9999990463256836);
  expect(system.particles[0].frame).toBe(3);
});

// UVModule::UpdateSheetTpl<0> (0xF141F0), single row, billboard.
it.each([
  { rowMode: 0, rowIndex: -1, frame: 0 },
  { rowMode: 0, rowIndex: 1, frame: 2 },
  { rowMode: 0, rowIndex: 5, frame: 6 },
  { rowMode: 2, rowIndex: 1, frame: 0 },
])(
  "selects a valid tile for row mode $rowMode and index $rowIndex",
  ({ rowMode, rowIndex, frame }) => {
    const s = localBurst();
    s.UVModule = {
      ...grid(),
      timeMode: 0,
      animationType: 1,
      cycles: 1,
      frameOverTime: constant(0),
      rowMode,
      rowIndex,
    };
    expect(unsupportedModule(s)).toBeUndefined();
    const system = burst(s);
    system.advanceTime(0.016);
    expect(system.particles[0].frame).toBe(frame);
  },
);

// UVModule::Transfer (0xF12960) validates the two scalars separately
// via 0x1CEF90, before UpdateSheetTpl<0> adds and wraps them.
it.each([
  { start: 1, frame: 0, expected: 7 },
  { start: 0, frame: 1, expected: 7 },
  { start: -0.25, frame: 0, expected: 0 },
  { start: 1, frame: 0.5, expected: 3 },
  { start: 0.5, frame: 0.5, expected: 0 },
  { start: Math.fround(0.9999), frame: 0, expected: 7 },
])(
  "validates frame $frame and start $start before wrapping the sheet",
  ({ start, frame, expected }) => {
    const s = localBurst();
    s.UVModule = {
      ...grid(),
      cycles: 1,
      startFrame: constant(start),
      frameOverTime: constant(frame),
    };
    expect(unsupportedModule(s)).toBeUndefined();
    const system = burst(s);
    system.advanceTime(0.016);
    expect(system.particles[0].frame).toBe(expected);
  },
);

function randomColorCurve(mode: number, red = 1): ColorCurve {
  const black = { r: 0, g: 0, b: 0, a: 0 };
  const high = { r: red, g: 1, b: 1, a: 1 };
  const ramp = (key0: typeof high, key1: typeof high) => ({
    m_Mode: 0,
    m_NumAlphaKeys: 2,
    m_NumColorKeys: 2,
    ctime0: 0,
    ctime1: 65535,
    atime0: 0,
    atime1: 65535,
    key0,
    key1,
  });
  if (mode === 2) return { minMaxState: 2, minColor: black, maxColor: high };
  if (mode === 3)
    return {
      minMaxState: 3,
      minGradient: ramp(black, black),
      maxGradient: ramp(high, high),
    };
  return { minMaxState: 4, maxGradient: ramp(black, high) };
}

// PC 2801 avg_035_sandfall_01 / lizi. Gradient::EvaluateHDR (0xF8E50)
// multiplies the random time by 65535 in float before interpolation.
it("samples the sandfall start gradient at a float32 tick", () => {
  mockBirths({ color: Math.fround(1772857 / 0x7fffff) });
  const s = localBurst();
  s.InitialModule.startColor = {
    minMaxState: 4,
    maxGradient: {
      m_Mode: 0,
      m_NumAlphaKeys: 2,
      m_NumColorKeys: 2,
      atime0: 0,
      atime1: 65535,
      ctime0: 0,
      ctime1: 29105,
      key0: {
        r: 0.7839999794960022,
        g: 0.7244808673858643,
        b: 0.6491519808769226,
        a: 1,
      },
      key1: {
        r: 0.5910000205039978,
        g: 0.5002550482749939,
        b: 0.4414770305156708,
        a: 1,
      },
    },
  };
  const system = burst(bindWeather(s));
  system.advanceTime(0.016);
  const { r, g, b, a } = system.particles[0].color;
  expect([r, g, b, a].map((x) => Math.round(x * 255))).toEqual([
    176, 158, 140, 255,
  ]);
});

// InitialModule::Start -> 0xAE1D00 -> 0xAE2E40 packs each ramp
// independently before mixing with a truncated byte weight.
it.each([1, 3])(
  "packs each start gradient before mixing a red value of %s",
  (red) => {
    mockBirths({ color: Math.fround(4194304 / 0x7fffff) });
    const s = localBurst();
    s.InitialModule.startColor = randomColorCurve(3, red);
    const system = burst(bindWeather(s));
    system.advanceTime(0.016);
    const { r, g, b, a } = system.particles[0].color;
    expect([r, g, b, a].map((x) => Math.round(x * 255))).toEqual([
      127, 127, 127, 127,
    ]);
  },
);

// ColorModule::Update (0xAF2BC0) uses 0x591BC05C in the RandN seed.
// For two gradients 0xAECE10 truncates the random weight to a byte.
it.each([
  { mode: 2, seed: 2986698944, byte: 82 },
  { mode: 2, seed: 42, byte: 134 },
  { mode: 3, seed: 42, byte: 132 },
  { mode: 4, seed: 42, byte: 134 },
])("samples ColorModule mode $mode with seed $seed", ({ mode, seed, byte }) => {
  mockBirths({ seed });
  const s = localBurst();
  s.ColorModule = { gradient: randomColorCurve(mode) };
  expect(unsupportedModule(s)).toBeUndefined();
  const system = burst(s);
  for (let i = 0; i < 2; i++) {
    system.advanceTime(0.016);
    const { r, g, b, a } = system.particles[0].color;
    expect([r, g, b, a]).toEqual(Array(4).fill(byte / 255));
  }
});

// ColorModule::Update (0xAF2BC0) and the start tint (0xAE1D00) use
// single-precision interpolation before conversion to Color32.
it("rounds a two-color lifetime tint before packing it", () => {
  mockBirths({ seed: 118491 });
  const s = localBurst();
  const white = { r: 1, g: 1, b: 1, a: 1 };
  s.ColorModule = {
    gradient: {
      minMaxState: 2,
      minColor: { ...white, r: 0.5 },
      maxColor: white,
    },
  };
  const system = burst(bindWeather(s));
  system.advanceTime(0.016);
  expect(system.particles[0].color.r).toBe(184 / 255);
});

// avg_035_sandfall_01, smoke. Isolate its descending red interval.
it("rounds the sandfall start tint before packing it", () => {
  mockBirths({ color: Math.fround(6790969 / 0x7fffff) });
  const s = localBurst();
  const white = { r: 1, g: 1, b: 1, a: 1 };
  s.InitialModule.startColor = {
    minMaxState: 2,
    minColor: { ...white, r: 0.4632353186607361 },
    maxColor: { ...white, r: 0.21799999475479126 },
  };
  const system = burst(bindWeather(s));
  system.advanceTime(0.016);
  expect(system.particles[0].color.r).toBe(67 / 255);
});

// ColorModule::Update (0xAEDB60) packs the sampled color, then multiplies
// it into the start Color32 with an integer round-to-nearest.
it("quantizes a constant lifetime tint before multiplying start color", () => {
  const s = localBurst();
  const start = { r: 127 / 255, g: 1, b: 1, a: 1 };
  const tint = { r: 0.5, g: 0.25, b: 0.75, a: 0.8 };
  s.InitialModule.startColor = {
    minMaxState: 0,
    minColor: start,
    maxColor: start,
  };
  s.ColorModule = {
    gradient: { minMaxState: 0, minColor: tint, maxColor: tint },
  };
  expect(unsupportedModule(s)).toBeUndefined();
  const system = burst(s);
  system.advanceTime(0.016);
  const { r, g, b, a } = system.particles[0].color;
  expect([r, g, b, a]).toEqual([64, 64, 191, 204].map((c) => c / 255));
});

// PC 2801 background/avg_shuihua_01, shuihua. Isolate its ColorModule
// with a white start color and a fixed particle seed.
function shuihuaSettings() {
  const s = localBurst();
  const alpha = {
    m_Mode: 0,
    m_NumColorKeys: 2,
    m_NumAlphaKeys: 4,
    atime0: 0,
    atime1: 12058,
    atime2: 39321,
    atime3: 65535,
    key2: { r: 0, g: 0, b: 0, a: 1 },
    key3: { r: 0, g: 0, b: 0, a: 0 },
  };
  s.ColorModule = {
    gradient: {
      minMaxState: 3,
      minGradient: {
        ...alpha,
        ctime0: 0,
        ctime1: 65535,
        key0: { r: 1, g: 1, b: 1, a: 0 },
        key1: { r: 1, g: 1, b: 1, a: 1 },
      },
      maxGradient: {
        ...alpha,
        ctime0: 7550,
        ctime1: 48024,
        key0: { r: 0.654411792755127, g: 0.9284989237785339, b: 1, a: 0 },
        key1: { r: 0.15441179275512695, g: 0.7900607585906982, b: 1, a: 1 },
      },
    },
  };
  return s;
}

it("mixes the two optimized shuihua ramps at 75 percent lifetime", () => {
  mockBirths({ seed: 42 });
  const system = burst(shuihuaSettings());
  system.advanceTime(0.016);
  for (let i = 0; i < 24; i++) system.advanceTime(1 / 32);
  const p = system.particles[0];
  expect(p.agePercent).toBe(75);
  const { r, g, b, a } = p.color;
  expect([r, g, b, a]).toEqual([143, 227, 255, 159].map((c) => c / 255));
});

// Gradient::InitializeOptimized (0x482DC0) uses RCPPS and two refinements.
// The first alpha segment of the lower ramp reaches byte weight 7 here.
it("matches the shuihua alpha at a gradient weight boundary", () => {
  mockBirths({ seed: 2986698944 });
  const sim = burst(bindWeather(shuihuaSettings()));
  sim.advanceTime(0.0001);
  sim.advanceTime(0.005050795674324036);
  const p = sim.particles[0];
  expect(p.agePercent).toBe(0.5050795674324036);
  const { r, g, b, a } = p.color;
  expect([r, g, b, a]).toEqual([227, 249, 255, 7].map((c) => c / 255));
});

// UVModule float fields are stored and multiplied as float32 after Transfer
// (cycles at 0xF1423E/0xF14B81, scalars via 0x1CEF90 and mulss in 0xACC270).
// Decimals like 1.3 or 0.73 are not exact float32 values when parsed as doubles.
function sheetFloatSystem(
  life: number,
  speed: number,
  rate: number,
  seed: number,
) {
  const s = localBurst();
  s.looping = true;
  s.InitialModule.size3D = false;
  s.InitialModule.maxNumParticles = 64;
  s.InitialModule.startLifetime = constant(life);
  s.InitialModule.startSpeed = constant(speed);
  s.EmissionModule.rateOverTime = constant(rate);
  s.EmissionModule.m_Bursts = [];
  s.autoRandomSeed = false;
  s.randomSeed = seed;
  return s;
}

it("rounds sheet cycles and curve scalars to float32 before sampling (tile boundary)", () => {
  const s = sheetFloatSystem(0.5, 1, 80, 1000);
  s.UVModule = {
    ...grid(),
    tilesX: 3,
    tilesY: 2,
    cycles: 1.3,
    startFrame: constant(0.13),
    frameOverTime: loopCurve(0.73),
  };
  const draw = drawParticle(emitter(), bindWeather(s), billboard);
  for (const dt of [0.007, 0.013, 0.029, 0.037, 0.021, 0.011, 0.007])
    draw.advance(dt);
  // PC 2801 UVModule::Update + quad job: tile 5 (row 1 col 2), not tile 0.
  expect(draw.frame.particles.filter((p) => p.alive)[2].agePercent).toBe(20);
  expect(Array.from(draw.batch.mesh.geometry.uvs).slice(16, 24)).toEqual([
    0.6666666865348816, 0.5, 1, 0.5, 1, 0, 0.6666666865348816, 0,
  ]);
});

it("rounds sheet float fields for grid loop curves on another column count", () => {
  const s = sheetFloatSystem(0.5, 1, 80, 1204);
  s.UVModule = {
    ...grid(),
    tilesX: 9,
    tilesY: 2,
    cycles: 1.3,
    startFrame: constant(0),
    frameOverTime: loopCurve(0.73),
  };
  const draw = drawParticle(emitter(), bindWeather(s), billboard);
  for (const dt of [0.007, 0.013, 0.029, 0.037, 0.021, 0.011, 0.007])
    draw.advance(dt);
  expect(Array.from(draw.batch.mesh.geometry.uvs).slice(16, 24)).toEqual([
    0.444444477558136, 0.5, 0.5555555820465088, 0.5, 0.5555555820465088, 0,
    0.444444477558136, 0,
  ]);
});

// Speed timing (0xF13580 -> 0xAB7D70/0xF392F0) reads float32 speedRange/cycles.
it("rounds speedRange endpoints to float32 in sheet speed timing", () => {
  const s = sheetFloatSystem(2, 3.1, 120, 8002);
  s.UVModule = {
    ...grid(),
    tilesX: 7,
    tilesY: 4,
    cycles: 1,
    startFrame: constant(0.27),
    frameOverTime: constant(0.37),
    timeMode: 1,
    speedRange: { x: 1.3, y: 4.7 },
  };
  const sim = burst(bindWeather(s));
  sim.advanceTime(0.013);
  const p = sim.particles.find((p) => p.seed === 3802727870)!;
  expect(p.agePercent).toBe(0.23333334922790527);
  expect(p.framePosition).toBe(22.383516311645508);
});

// FPS timing (0xF13FB0 -> 0xF3A270) divides float32 fps by the tile count.
it("rounds fps to float32 before computing sheet FPS rate", () => {
  const s = sheetFloatSystem(1.3, 0, 80, 8001);
  s.UVModule = {
    ...grid(),
    tilesX: 9,
    tilesY: 3,
    cycles: 1,
    startFrame: constant(0.13),
    frameOverTime: constant(0.37),
    timeMode: 2,
    fps: 23.7,
  };
  const sim = burst(bindWeather(s));
  sim.advanceTime(0.013);
  const p = sim.particles.find((p) => p.seed === 2003055289)!;
  expect(p.agePercent).toBe(0.038461506366729736);
  expect(p.framePosition).toBe(3.5218496322631836);
});

// Gradient::Evaluate (0xF8E50) clamps the 65535-scaled tick to the ramp's own
// first/last key time before picking the first segment with end >= tick.
function shortTailGradient(shortColors = false): Gradient {
  const cols = shortColors
    ? [
        [1, 0.2, 0.3],
        [0.8, 0.4, 0.5],
        [0.5, 0.7, 0.9],
        [0.2, 1, 0.4],
      ]
    : [
        [1, 1, 1],
        [1, 1, 1],
        [1, 1, 1],
        [1, 1, 1],
      ];
  const alphas = [0.2, 0.4, 0.6, 1];
  const out: Gradient = {
    m_Mode: 0,
    m_NumColorKeys: 2,
    m_NumAlphaKeys: 4,
    ctime0: 0,
    ctime1: 65535,
    atime0: 0,
    atime1: 20000,
    atime2: 50000,
    atime3: 50000,
  };
  for (let i = 0; i < 4; i++) {
    const [r, g, b] = cols[i];
    out[`key${i}`] = { r, g, b, a: alphas[i] };
  }
  return out;
}

it.each([1, 4] as const)(
  "keeps coincident final alpha keys transparent in start color mode %i",
  (minMaxState) => {
    const s = localBurst();
    const white = { r: 1, g: 1, b: 1, a: 1 };
    s.InitialModule.startColor = {
      minMaxState,
      maxGradient: {
        m_Mode: 0,
        m_NumColorKeys: 2,
        m_NumAlphaKeys: 3,
        ctime0: 0,
        ctime1: 65535,
        atime0: 0,
        atime1: 1000,
        atime2: 1000,
        key0: white,
        key1: { ...white, a: 0 },
        key2: white,
      },
    };
    mockBirths({ color: 0.5 });
    const sim = burst(bindWeather(s));
    sim.advanceTime(0.02);
    expect(sim.particles[0].color.a).toBe(0);
  },
);

it("clamps start gradient ticks to the ramp's last alpha time (0xAE1D00 -> 0xF8E50)", () => {
  const g = shortTailGradient();
  const c1: ColorCurve = { minMaxState: 1, maxGradient: g };
  const times = [1, 0.5, 0.76307294, 0.3];
  // Unicorn AE1D00 expected RGBA bytes for the four lanes.
  const expected1 = [
    [255, 255, 255, 153],
    [255, 255, 255, 124],
    [255, 255, 255, 153],
    [255, 255, 255, 101],
  ];
  times.forEach((t, i) => {
    const c = sampleColor(c1, t, 0.5);
    expect([
      colorByte(c.r),
      colorByte(c.g),
      colorByte(c.b),
      colorByte(c.a),
    ]).toEqual(expected1[i]);
  });

  // RandomColor (minMaxState 4) samples the same clamped ramp at random r.
  const c4: ColorCurve = { minMaxState: 4, maxGradient: g };
  const rands = [0.9, 0.3, 0.95, 0.1];
  const expected4 = [
    [255, 255, 255, 153],
    [255, 255, 255, 101],
    [255, 255, 255, 153],
    [255, 255, 255, 68],
  ];
  rands.forEach((r, i) => {
    const c = sampleColor(c4, 0.3, r);
    expect([
      colorByte(c.r),
      colorByte(c.g),
      colorByte(c.b),
      colorByte(c.a),
    ]).toEqual(expected4[i]);
  });
});

it("builds lifetime gradient keys from ramp-clamped alpha times (0xAF2BC0)", () => {
  // Unicorn AF2BC0 expected bytes at ages [50,90,85,100,30,80,77,95].
  const expected1 = [
    [229, 77, 102, 124],
    [209, 97, 122, 153],
    [212, 94, 120, 153],
    [204, 102, 128, 153],
    [187, 39, 36, 99],
    [168, 54, 46, 150],
    [169, 53, 45, 150],
    [162, 58, 49, 150],
  ];
  const ages1 = [50, 90, 85, 100, 30, 80, 77, 95];
  const starts1 = Array.from({ length: 4 }, () => [255, 255, 255, 255]).concat(
    Array.from({ length: 4 }, () => [200, 150, 100, 250]),
  );
  const seeds1 = [101, 102, 103, 104, 105, 106, 107, 108];
  const fn1 = prepareLifetimeColor({
    minMaxState: 1,
    maxGradient: shortTailGradient(true),
  });
  ages1.forEach((age, i) => {
    const [r, g, b, a] = starts1[i];
    const out = { r: 0, g: 0, b: 0, a: 0 };
    fn1(
      age,
      particleRandom.lifetimeSamples(seeds1[i]).color,
      { r: r / 255, g: g / 255, b: b / 255, a: a / 255 },
      out,
    );
    expect([out.r, out.g, out.b, out.a]).toEqual(
      expected1[i].map((byte) => byte / 255),
    );
  });

  // RandomColor lifetime tint on the same short alpha tail.
  const expected4 = [
    [255, 255, 255, 153],
    [255, 255, 255, 105],
    [255, 255, 255, 153],
    [255, 255, 255, 150],
  ];
  const ages4 = [10, 20, 30, 40];
  const seeds4 = [11, 22, 33, 44];
  const fn4 = prepareLifetimeColor({
    minMaxState: 4,
    maxGradient: shortTailGradient(),
  });
  ages4.forEach((age, i) => {
    const out = { r: 0, g: 0, b: 0, a: 0 };
    fn4(
      age,
      particleRandom.lifetimeSamples(seeds4[i]).color,
      { r: 1, g: 1, b: 1, a: 1 },
      out,
    );
    expect([out.r, out.g, out.b, out.a]).toEqual(
      expected4[i].map((byte) => byte / 255),
    );
  });
});

it("does not let UV0 channel masking bypass Sprites-mode UVModule rejection", () => {
  // UVModule::Transfer (0xF12960) clamps mode into [0, 1]; PrepareForRender
  // (0xABB770) sets bit 25 whenever (uvChannelMask & 0x3F) != 0, enabling
  // sprite quad adjustments in mode 1 even when UV0 bit 0 is clear.
  const gridMasked = {
    ...localBurst(),
    UVModule: { ...grid(), uvChannelMask: 2 },
  };
  expect(readParticleSystem(gridMasked).UVModule).toBeUndefined();

  for (const mode of [1, 2]) {
    const sprites = {
      ...localBurst(),
      UVModule: { ...grid(), mode, uvChannelMask: 2 },
    };
    const read = readParticleSystem(sprites);
    expect(read.UVModule?.mode).toBe(1);
    expect(unsupportedModule(read)).toBe("UVModule");
    expect(() => bindWeather(sprites)).toThrow("UVModule");
  }

  // With all six channels disabled the renderer also skips sprite geometry.
  for (const uvChannelMask of [0, 64]) {
    const s = localBurst();
    s.UVModule = { ...grid(), mode: 1, uvChannelMask };
    expect(bindWeather(s).UVModule).toBeUndefined();
  }

  // Negative mode clamps to Grid (0) and UV0 stays the default quad UV.
  const negativeMode = {
    ...localBurst(),
    UVModule: { ...grid(), mode: -1, uvChannelMask: 2 },
  };
  expect(readParticleSystem(negativeMode).UVModule).toBeUndefined();
});

// Color32 packing in InitialModule::Start (0xAE1D00) and ColorModule::Update
// (0xAF2BC0) uses 0xAE1D2F mulps 255.0f -> 0xAE1D36 addps 0.5f -> 0xAE1D3D
// cvttps2dq. At c = 0x3B008080f the float32 product is 0.49999997f and the
// float32 add rounds to 1.0f. Unicorn expectations in native_verify_r3.py.
it("packs gradient colors with a float32 +0.5f addend before truncation", () => {
  const c = 0.0019607841968536377;
  expect(Math.fround(c)).toBe(c);
  const view = new DataView(new ArrayBuffer(4));
  view.setUint32(0, 0x3b00807f);
  expect(colorByte(view.getFloat32(0))).toBe(0);
  expect(colorByte(c)).toBe(1);

  const s1 = localBurst();
  s1.InitialModule.startColor = {
    minMaxState: 0,
    minColor: { r: c, g: 0, b: 1, a: 1 },
    maxColor: { r: c, g: 0, b: 1, a: 1 },
  };
  const sim1 = burst(s1);
  sim1.advanceTime(0.016);
  const p1 = sim1.particles.find((p) => p.alive)!;
  expect([p1.color.r, p1.color.g, p1.color.b, p1.color.a]).toEqual(
    [1, 0, 255, 255].map((b) => b / 255),
  );

  const white = { r: 1, g: 1, b: 1, a: 1 };
  const tint = { r: c, g: 0.5, b: 0.25, a: 1 };
  const s2 = localBurst();
  s2.InitialModule.startColor = {
    minMaxState: 0,
    minColor: white,
    maxColor: white,
  };
  s2.ColorModule = {
    gradient: { minMaxState: 0, minColor: tint, maxColor: tint },
  };
  expect(unsupportedModule(s2)).toBeUndefined();
  const sim2 = burst(bindWeather(s2));
  sim2.advanceTime(0.016);
  const p2 = sim2.particles.find((p) => p.alive)!;
  expect([p2.color.r, p2.color.g, p2.color.b, p2.color.a]).toEqual(
    [1, 128, 64, 255].map((b) => b / 255),
  );
});

// Gradient::EvaluateHDR (0xF8E50) and TwoColors (0xAE1D00 case 2) load float32
// channels from memory, whereas JSON decimals like 0.060348 parse to doubles.
// Expected RGBA bytes from Unicorn 0xAE1D00 (native_verify_r3.py).
it("rounds gradient keys and TwoColors endpoints to float32 before sampling", () => {
  const gDec: Gradient = {
    m_Mode: 0,
    m_NumColorKeys: 2,
    m_NumAlphaKeys: 2,
    ctime0: 0,
    ctime1: 65535,
    atime0: 0,
    atime1: 65535,
    key0: { r: 0.060348, g: 0.25, b: 0.5, a: 0.75 },
    key1: { r: 0.710232, g: 0.75, b: 0.5, a: 0.25 },
  };
  const gc = sampleColor({ minMaxState: 1, maxGradient: gDec }, 0.923913, 0.5);
  expect([gc.r, gc.g, gc.b, gc.a].map(colorByte)).toEqual([169, 182, 128, 73]);

  const minC = { r: 0.691353, g: 0.2, b: 0.4, a: 0.6 };
  const maxC = { r: 0.249213, g: 0.8, b: 0.6, a: 0.4 };
  const r = Math.fround(0.6811347603797913);
  const tc = sampleColor(
    { minMaxState: 2, minColor: minC, maxColor: maxC },
    0.3,
    r,
  );
  expect([tc.r, tc.g, tc.b, tc.a].map(colorByte)).toEqual([100, 155, 137, 118]);

  mockBirths({ color: r });
  const s = localBurst();
  s.InitialModule.startColor = {
    minMaxState: 2,
    minColor: minC,
    maxColor: maxC,
  };
  const sim = burst(s);
  sim.advanceTime(0.016);
  const p = sim.particles.find((p) => p.alive)!;
  expect([p.color.r, p.color.g, p.color.b, p.color.a]).toEqual(
    [100, 155, 137, 118].map((b) => b / 255),
  );
});

// PrepareForRender (0xABB770) packs tilesX into 10 bits and tilesY into 9 bits
// (0xABBD93 shl eax, 0Ah, 0xABBD96 and ecx, 3FFh, 0xABBDA4 and eax, 7FC00h,
// stored to rstate+0x148 at 0xABBDAB), multiplies the masked fields into rstate+0x140
// (0xABBDEA..0xABBE00) for 0xEA8E10, and 0xED0B10 decodes them at 0xED0B81
// (and eax, 3FFh) and 0xED0B8A (and r10d, 1FFh). Unicorn 0xED0B10 with packed
// columns = 1 (raw tilesX = 1025) at framePosition 0.4 outputs left u = 0 and
// right u = 1 (tile 0 of a 1-column sheet), not 1/1025. UVModule::Update itself
// reads full tilesX/tilesY, so Web rejects grids past the packed bit widths.
it("rejects sheet grids beyond the packed 10-bit column and 9-bit row fields", () => {
  for (const dims of [
    { tilesX: 1024, tilesY: 2 },
    { tilesX: 1025, tilesY: 1 },
    { tilesX: 1025, tilesY: 2 },
    { tilesX: 2, tilesY: 512 },
    { tilesX: 2, tilesY: 513 },
  ]) {
    const s = localBurst();
    s.UVModule = { ...grid(), ...dims };
    const bound = readParticleSystem(s);
    expect(bound.UVModule?.tilesX).toBe(dims.tilesX);
    expect(unsupportedModule(bound)).toBe("UVModule");
    expect(() => bindWeather(s)).toThrow("UVModule");
  }
  const maxFit = localBurst();
  maxFit.UVModule = { ...grid(), tilesX: 1023, tilesY: 511 };
  expect(unsupportedModule(readParticleSystem(maxFit))).toBeUndefined();
  expect(bindWeather(maxFit).UVModule?.tilesX).toBe(1023);
});

// Color32 packing clamps to [0, 1] before mulps 255 / addps 0.5 / cvttps2dq, and
// cvttps2dq(NaN) = 0x80000000 packs to byte 0. Expectations from Unicorn 0xAE1D00
// and 0xAF2BC0 (native_verify_r4.py).
it("packs NaN to byte 0 and saturates HDR infinities like native Color32 packing", () => {
  expect(colorByte(NaN)).toBe(0);
  expect(colorByte(Infinity)).toBe(255);
  expect(colorByte(-Infinity)).toBe(0);
  expect(colorByte(2)).toBe(255);
  expect(colorByte(-1)).toBe(0);

  const special = { r: NaN, g: Infinity, b: -Infinity, a: 0.5 };
  const sc0: ColorCurve = {
    minMaxState: 0,
    minColor: special,
    maxColor: special,
  };
  const c0 = sampleColor(sc0, 0, 0);
  expect([c0.r, c0.g, c0.b, c0.a].map(colorByte)).toEqual([0, 255, 0, 128]);

  const c3: ColorCurve = {
    minMaxState: 3,
    minGradient: {
      m_Mode: 0,
      m_NumColorKeys: 2,
      m_NumAlphaKeys: 2,
      ctime0: 0,
      ctime1: 65535,
      atime0: 0,
      atime1: 65535,
      key0: { r: NaN, g: 0.25, b: 0.5, a: 0.75 },
      key1: { r: 0.5, g: 0.5, b: 0.5, a: 1 },
    },
    maxGradient: {
      m_Mode: 0,
      m_NumColorKeys: 2,
      m_NumAlphaKeys: 2,
      ctime0: 0,
      ctime1: 65535,
      atime0: 0,
      atime1: 65535,
      key0: { r: 0.8, g: 0.6, b: 0.4, a: 0.2 },
      key1: { r: 0.2, g: 0.8, b: 1, a: 0.9 },
    },
  };
  for (const [t, r, expected] of [
    [0.3, 0.6, [94, 134, 140, 147]],
    [0, 0.9, [182, 144, 105, 66]],
    [0.8, 0.1, [8, 123, 137, 237]],
  ] as const) {
    const c = sampleColor(c3, t, r);
    expect([c.r, c.g, c.b, c.a].map(colorByte)).toEqual([...expected]);
  }

  const fn0 = prepareLifetimeColor({
    minMaxState: 0,
    minColor: { r: 0.1, g: 0.2, b: 0.3, a: 0.4 },
    maxColor: { r: NaN, g: 0.5, b: 2, a: -1 },
  });
  const out0 = { r: 0, g: 0, b: 0, a: 0 };
  fn0(0, 0, { r: 1, g: 1, b: 1, a: 1 }, out0);
  expect([out0.r, out0.g, out0.b, out0.a]).toEqual(
    [0, 128, 255, 0].map((b) => b / 255),
  );

  const fn1 = prepareLifetimeColor({
    minMaxState: 1,
    maxGradient: {
      m_Mode: 0,
      m_NumColorKeys: 2,
      m_NumAlphaKeys: 2,
      ctime0: 0,
      ctime1: 65535,
      atime0: 0,
      atime1: 65535,
      key0: { r: NaN, g: 0.2, b: 0.4, a: 0.6 },
      key1: { r: 0.8, g: NaN, b: 1, a: 0.3 },
    },
  });
  const expected1 = [
    [0, 0, 40, 153],
    [0, 0, 70, 115],
    [0, 0, 94, 85],
  ];
  [0, 50, 90].forEach((age, i) => {
    const out = { r: 0, g: 0, b: 0, a: 0 };
    fn1(
      age,
      particleRandom.lifetimeSamples(101).color,
      { r: 200 / 255, g: 150 / 255, b: 100 / 255, a: 1 },
      out,
    );
    expect([out.r, out.g, out.b, out.a]).toEqual(
      expected1[i].map((b) => b / 255),
    );
  });
});

// Gradient::Transfer (0x480700) → InitialModule::Start (0xAE1D00).
// RGB and alpha share key slots but have independent counts and times.
it.each([
  { rgb: 2, alpha: 1, bytes: [54, 105, 155, 64] },
  { rgb: 1, alpha: 2, bytes: [51, 102, 153, 67] },
  { rgb: 1, alpha: 1, bytes: [51, 102, 153, 64] },
  { rgb: 0, alpha: 2, bytes: [51, 102, 153, 67] },
  { rgb: 2, alpha: 0, bytes: [54, 105, 155, 64] },
])(
  "expands $rgb RGB and $alpha alpha keys independently without mutating the manifest",
  ({ rgb, alpha, bytes }) => {
    const gradient: Gradient = {
      m_Mode: 0,
      m_NumColorKeys: rgb,
      m_NumAlphaKeys: alpha,
      ctime0: 120,
      ctime1: 47000,
      atime0: 345,
      atime1: 40000,
      key0: { r: 0.2, g: 0.4, b: 0.6, a: 0.25 },
      key1: { r: 0.7, g: 0.8, b: 0.9, a: 0.8 },
    };
    const original = structuredClone(gradient);
    const s = localBurst();
    s.InitialModule.startColor = { minMaxState: 1, maxGradient: gradient };
    const bound = bindWeather(s);
    expect(bound.InitialModule.startColor).toMatchObject({
      maxGradient: {
        m_NumColorKeys: 2,
        m_NumAlphaKeys: 2,
        ctime0: rgb < 2 ? 0 : 120,
        ctime1: rgb < 2 ? 65535 : 47000,
        atime0: alpha < 2 ? 0 : 345,
        atime1: alpha < 2 ? 65535 : 40000,
      },
    });
    expect(gradient).toEqual(original);
    const sim = burst(bound);
    sim.advanceTime(0.02);
    const { r, g, b, a } = sim.particles[0].color;
    expect([r, g, b, a]).toEqual(bytes.map((byte) => byte / 255));
  },
);

it("expands both lifetime gradients when only the first key is serialized", () => {
  const g: Gradient = {
    m_Mode: 0,
    m_NumColorKeys: 1,
    m_NumAlphaKeys: 1,
    key0: { r: 0.2, g: 0.4, b: 0.6, a: 0.25 },
  };
  const s = localBurst();
  s.ColorModule = {
    gradient: { minMaxState: 3, minGradient: g, maxGradient: g },
  };
  const sim = burst(bindWeather(s));
  sim.advanceTime(0.02);
  sim.advanceTime(0.5);
  const { r, g: green, b, a } = sim.particles[0].color;
  expect([r, green, b, a]).toEqual(
    [51, 102, 153, 64].map((byte) => byte / 255),
  );
  expect(g.key1).toBeUndefined();
});

it("rejects invalid serialized gradient key counts", () => {
  const makeGrad = (nc: number, na: number): Gradient => {
    const g: Gradient = {
      m_Mode: 0,
      m_NumColorKeys: nc,
      m_NumAlphaKeys: na,
    };
    for (let i = 0; i < 8; i++) {
      g[`key${i}`] = { r: 0.5, g: 0.25, b: 0.75, a: (i + 1) / 8 };
      g[`ctime${i}`] = Math.round((65535 * i) / 7);
      g[`atime${i}`] = Math.round((65535 * i) / 7);
    }
    return g;
  };

  for (const count of [-1, 0.5, 9, 2.5]) {
    for (const [nc, na] of [
      [count, 2],
      [2, count],
    ]) {
      for (const mode of [1, 3, 4] as const) {
        const s1 = localBurst();
        const startColor: ColorCurve =
          mode === 1
            ? { minMaxState: 1, maxGradient: makeGrad(nc, na) }
            : mode === 4
              ? { minMaxState: 4, maxGradient: makeGrad(nc, na) }
              : {
                  minMaxState: 3,
                  minGradient: makeGrad(2, 2),
                  maxGradient: makeGrad(nc, na),
                };
        s1.InitialModule.startColor = startColor;
        expect(unsupportedModule(readParticleSystem(s1))).toBe("InitialModule");

        const s3 = localBurst();
        const gradient: ColorCurve =
          mode === 1
            ? { minMaxState: 1, maxGradient: makeGrad(nc, na) }
            : mode === 4
              ? { minMaxState: 4, maxGradient: makeGrad(nc, na) }
              : {
                  minMaxState: 3,
                  minGradient: makeGrad(2, 2),
                  maxGradient: makeGrad(nc, na),
                };
        s3.ColorModule = { gradient };
        expect(unsupportedModule(readParticleSystem(s3))).toBe("ColorModule");
      }
    }
  }

  for (const [nc, na] of [
    [2, 2],
    [8, 8],
    [2, 8],
    [8, 2],
  ]) {
    const s = localBurst();
    s.InitialModule.startColor = {
      minMaxState: 1,
      maxGradient: makeGrad(nc, na),
    };
    s.ColorModule = {
      gradient: { minMaxState: 4, maxGradient: makeGrad(nc, na) },
    };
    expect(unsupportedModule(readParticleSystem(s))).toBeUndefined();
  }
});

// Gradient::Transfer (0x480700 at 0x480800/0x480840) reads ctime/atime through
// movzx word into UInt16 slots and fills 8 inline float32 key structs; 0xF8E50
// reads those uint16 words directly. A missing ctime0 in JSON makes channel's
// Math.max(time, undefined) NaN (packed as byte 0) while native post-Transfer
// bytes are non-black, and -1/70000 cannot exist in a post-Transfer UInt16 slot.
// Verified by Unicorn 0xAB4280 Transfer + 0xAE1D00 (native_verify_r5.py) at t=0.3:
// ctime0=-1 native [255,0,0,92] vs R4 Web [188,109,110,92]; ctime0=70000 native
// [199,100,104,92] vs R4 Web [255,0,0,92]; omitted ctime0 native [188,109,110,92]
// vs R4 Web [0,0,0,92] (NaN tick packed to black RGB).
it("rejects gradients with missing or non-UInt16 referenced key times", () => {
  const baseGrad = (): Record<string, unknown> => ({
    m_Mode: 0,
    m_NumColorKeys: 2,
    m_NumAlphaKeys: 3,
    ctime0: 10000,
    ctime1: 60000,
    atime0: 0,
    atime1: 12000,
    atime2: 65535,
    key0: { r: 1, g: 0.2, b: 0.3, a: 0.1 },
    key1: { r: 0.8, g: 0.5, b: 0.7, a: 0.9 },
    key2: { r: 0.4, g: 0.6, b: 0.8, a: 0.5 },
  });
  const badPatches: ((g: Record<string, unknown>) => void)[] = [
    (g) => {
      g.ctime0 = -1;
    },
    (g) => {
      g.ctime0 = 70000;
    },
    (g) => {
      g.ctime1 = 123.5;
    },
    (g) => {
      delete g.ctime0;
    },
    (g) => {
      g.atime1 = -5;
    },
    (g) => {
      g.atime2 = 65536;
    },
    (g) => {
      delete g.atime2;
    },
    (g) => {
      g.atime0 = "NaN";
    },
  ];
  for (const patch of badPatches) {
    for (const mode of [1, 3, 4] as const) {
      const s1 = localBurst();
      const g1 = baseGrad();
      patch(g1);
      s1.InitialModule.startColor =
        mode === 3
          ? {
              minMaxState: 3,
              minGradient: baseGrad() as unknown as Gradient,
              maxGradient: g1 as unknown as Gradient,
            }
          : ({
              minMaxState: mode,
              maxGradient: g1,
            } as unknown as ColorCurve);
      expect(unsupportedModule(readParticleSystem(s1))).toBe("InitialModule");

      const s3 = localBurst();
      const g3 = baseGrad();
      patch(g3);
      s3.ColorModule = {
        gradient: (mode === 3
          ? {
              minMaxState: 3,
              minGradient: baseGrad(),
              maxGradient: g3,
            }
          : { minMaxState: mode, maxGradient: g3 }) as unknown as ColorCurve,
      };
      expect(unsupportedModule(readParticleSystem(s3))).toBe("ColorModule");
    }
  }

  // Valid UInt16 endpoints (0 and 65535) and independent nc != na counts pass.
  const ok = localBurst();
  ok.InitialModule.startColor = {
    minMaxState: 1,
    maxGradient: baseGrad() as unknown as Gradient,
  };
  expect(unsupportedModule(readParticleSystem(ok))).toBeUndefined();
});

// Post-Transfer Gradient keys and MinMaxGradient minColor/maxColor are inline
// structs (0x480700, 0xAB4280), never missing slots. R4 admitted these and Web
// either threw TypeError mid-playback or evaluated NaN channels after preload.
it("rejects color curves with missing key slots or color components", () => {
  const baseGrad = (): Record<string, unknown> => ({
    m_Mode: 0,
    m_NumColorKeys: 2,
    m_NumAlphaKeys: 3,
    ctime0: 0,
    ctime1: 65535,
    atime0: 0,
    atime1: 32768,
    atime2: 65535,
    key0: { r: 0.2, g: 0.3, b: 0.4, a: 0.5 },
    key1: { r: 0.6, g: 0.7, b: 0.8, a: 0.9 },
    key2: { r: 0.4, g: 0.5, b: 0.6, a: 1 },
  });
  const gradPatches: ((g: Record<string, unknown>) => void)[] = [
    (g) => {
      delete g.key1;
    },
    // key2 is only referenced by alpha keys (nc=2 < na=3) via key2.a.
    (g) => {
      delete g.key2;
    },
    (g) => {
      delete (g.key2 as Record<string, unknown>).a;
    },
    (g) => {
      delete (g.key0 as Record<string, unknown>).r;
    },
    (g) => {
      g.key1 = null;
    },
  ];
  for (const patch of gradPatches) {
    const s1 = localBurst();
    const g1 = baseGrad();
    patch(g1);
    s1.InitialModule.startColor = {
      minMaxState: 1,
      maxGradient: g1 as unknown as Gradient,
    };
    expect(unsupportedModule(readParticleSystem(s1))).toBe("InitialModule");

    const s3 = localBurst();
    const g3 = baseGrad();
    patch(g3);
    s3.ColorModule = {
      gradient: {
        minMaxState: 4,
        maxGradient: g3 as unknown as Gradient,
      },
    };
    expect(unsupportedModule(readParticleSystem(s3))).toBe("ColorModule");
  }

  const white = { r: 1, g: 1, b: 1, a: 1 };
  const missingB: Partial<typeof white> = { r: 1, g: 1, a: 1 };
  for (const minMaxState of [0, 2] as const) {
    const s1 = localBurst();
    s1.InitialModule.startColor = {
      minMaxState,
      minColor: missingB as typeof white,
      maxColor: white,
    };
    expect(unsupportedModule(readParticleSystem(s1))).toBe("InitialModule");

    const s2 = localBurst();
    s2.ColorModule = {
      gradient: {
        minMaxState,
        minColor: white,
        maxColor: undefined,
      } as unknown as ColorCurve,
    };
    expect(unsupportedModule(readParticleSystem(s2))).toBe("ColorModule");
  }
});

// Independent RGB and alpha ramps with nc != na and disjoint time axes through
// full channel(), prepareGradient (0x482DC0), and prepareLifetimeColor.
// Expected bytes verified by Unicorn 0xAE1D00 and 0xAF2BC0 (native_verify_r5.py).
it("samples and optimizes gradients with independent color and alpha key counts", () => {
  const g1: Gradient = {
    m_Mode: 0,
    m_NumColorKeys: 2,
    m_NumAlphaKeys: 5,
    ctime0: 5000,
    ctime1: 60000,
    atime0: 0,
    atime1: 12000,
    atime2: 27000,
    atime3: 41000,
    atime4: 65535,
    key0: { r: 0.2, g: 0.4, b: 0.6, a: 0.1 },
    key1: { r: 0.8, g: 0.5, b: 0.1, a: 0.9 },
    key2: { r: 0.3, g: 0.7, b: 0.2, a: 0.4 },
    key3: { r: 0.6, g: 0.2, b: 0.9, a: 0.75 },
    key4: { r: 0.9, g: 0.3, b: 0.5, a: 0.55 },
  };
  const g2: Gradient = {
    m_Mode: 0,
    m_NumColorKeys: 6,
    m_NumAlphaKeys: 3,
    ctime0: 0,
    ctime1: 8000,
    ctime2: 17000,
    ctime3: 29000,
    ctime4: 45000,
    ctime5: 65000,
    atime0: 11000,
    atime1: 33000,
    atime2: 65535,
    key0: { r: 0.9, g: 0.1, b: 0.2, a: 0.2 },
    key1: { r: 0.7, g: 0.3, b: 0.4, a: 0.95 },
    key2: { r: 0.5, g: 0.5, b: 0.6, a: 0.6 },
    key3: { r: 0.3, g: 0.7, b: 0.8, a: 0 },
    key4: { r: 0.1, g: 0.9, b: 0.1, a: 1 },
    key5: { r: 0.4, g: 0.8, b: 0.3, a: 0.5 },
  };

  const sc1 = [0.1, 0.35, 0.8, 0.42].map((t) => {
    const c = sampleColor({ minMaxState: 1, maxGradient: g1 }, t, 0.5);
    return [c.r, c.g, c.b, c.a].map(colorByte);
  });
  expect(sc1).toEqual([
    [55, 103, 149, 137],
    [101, 110, 111, 137],
    [183, 124, 43, 167],
    [114, 112, 101, 105],
  ]);

  const sc4 = [0.13, 0.52, 0.91, 0.77].map((r) => {
    const c = sampleColor({ minMaxState: 4, maxGradient: g2 }, 0.3, r);
    return [c.r, c.g, c.b, c.a].map(colorByte);
  });
  expect(sc4).toEqual([
    [176, 79, 105, 51],
    [60, 195, 147, 239],
    [81, 211, 63, 169],
    [46, 223, 39, 194],
  ]);

  const starts1 = [
    [200, 150, 100, 255],
    [255, 255, 255, 255],
    [128, 220, 90, 180],
    [255, 200, 160, 220],
  ];
  const fn1 = prepareLifetimeColor({ minMaxState: 1, maxGradient: g1 });
  const cm1 = [0, 20, 55, 90].map((age, i) => {
    const s = starts1[i];
    const o = { r: 0, g: 0, b: 0, a: 0 };
    fn1(
      age,
      particleRandom.lifetimeSamples([11, 22, 33, 44][i]).color,
      { r: s[0] / 255, g: s[1] / 255, b: s[2] / 255, a: s[3] / 255 },
      o,
    );
    return [o.r, o.g, o.b, o.a].map((v) => Math.round(v * 255));
  });
  expect(cm1).toEqual([
    [40, 60, 60, 26],
    [73, 105, 135, 221],
    [69, 100, 29, 112],
    [201, 100, 18, 133],
  ]);

  const starts3 = [
    [255, 255, 255, 255],
    [180, 210, 240, 255],
    [200, 180, 150, 200],
    [255, 255, 255, 128],
  ];
  const fn3 = prepareLifetimeColor({
    minMaxState: 3,
    minGradient: g2,
    maxGradient: g1,
  });
  const cm3 = [10, 40, 75, 88].map((age, i) => {
    const s = starts3[i];
    const o = { r: 0, g: 0, b: 0, a: 0 };
    fn3(
      age,
      particleRandom.lifetimeSamples([101, 102, 103, 104][i]).color,
      { r: s[0] / 255, g: s[1] / 255, b: s[2] / 255, a: s[3] / 255 },
      o,
    );
    return [o.r, o.g, o.b, o.a].map((v) => Math.round(v * 255));
  });
  expect(cm3).toEqual([
    [185, 68, 94, 53],
    [73, 108, 126, 135],
    [53, 145, 23, 151],
    [106, 191, 51, 85],
  ]);

  const admit = localBurst();
  admit.InitialModule.startColor = { minMaxState: 1, maxGradient: g1 };
  admit.ColorModule = {
    gradient: { minMaxState: 3, minGradient: g2, maxGradient: g1 },
  };
  expect(unsupportedModule(readParticleSystem(admit))).toBeUndefined();
});

it("prewarms continuous emission with a zero-count burst and preserves live particles at wrap", () => {
  const s = localBurst();
  s.looping = s.prewarm = true;
  s.lengthInSec = 1;
  s.InitialModule.startLifetime = constant(2);
  s.InitialModule.maxNumParticles = 4;
  s.EmissionModule.rateOverTime = constant(2);
  s.EmissionModule.m_Bursts[0].countCurve = constant(0);
  expect(unsupportedModule(s)).toBeUndefined();
  const system = burst(s);
  // ComputePrewarmStartParameters uses two seconds of lifetime with the 2801 fixed step.
  expect(system.particles).toHaveLength(3);
  const first = system.particles[0];
  const age = first.agePercent;
  expect(age).toBeCloseTo(75, 2);
  system.advanceTime(0.5);
  expect(system.particles).toHaveLength(4);
  expect(system.particles[0]).toBe(first);
  expect(first.agePercent).toBeGreaterThan(age);
});

// DetermineSupportsProcedural (0xACA0E0) permits boxes and constant velocity.
it.each([
  { extraSpeed: 0, depth: 100 },
  { extraSpeed: 2, depth: 200 },
])(
  "sorts a local box by the full trajectory with added Z speed $extraSpeed",
  ({ extraSpeed, depth }) => {
    mockBirths({ shapeA: 0.5, shapeB: 0.5, shapeC: 0.5 });
    const s = localBurst();
    s.InitialModule.startSpeed = constant(2);
    s.ShapeModule = { ...burstSettings().ShapeModule!, type: 5 };
    s.VelocityModule = {
      x: constant(0),
      y: constant(0),
      z: constant(extraSpeed),
      inWorldSpace: false,
      speedModifier: constant(1),
      orbitalX: constant(0),
      orbitalY: constant(0),
      orbitalZ: constant(0),
      radial: constant(0),
    };
    expect(unsupportedModule(s)).toBeUndefined();
    const { advance, order } = drawBesideMesh(
      particleFixture(emitter(), s, billboard),
    );
    advance(0.016);
    expect(order(depth - 0.01)).toEqual(["particles", "mesh"]);
    expect(order(depth + 0.01)).toEqual(["mesh", "particles"]);
  },
);

// BuildCurve (0x490AA7) appends 1.01f even when a later key exists.
// EvaluateIntegrated (0x491400) finds that time in the original segment.
it("sorts by the integrated bounds when a velocity key lies beyond 1.01", () => {
  const s = prewarmed(constant(3), 2);
  const z = keyedCurve(1, curveKey(0, 1, -1), curveKey(2, -1, -1));
  z.maxCurve.m_PreInfinity = z.maxCurve.m_PostInfinity = 2;
  s.VelocityModule = localVelocity(zeroVelocity(false), zeroVelocity(false), z);
  const bound = bindWeather(s);
  expect(curveRange(z, true)).toEqual([0, 0.5]);
  expect(proceduralBoundsCenter(bound)?.z).toBe(0.25);
  const { advance, order } = drawBesideMesh(
    particleFixture(emitter(), bound, billboard),
  );
  advance(0);
  expect(order(35)).toEqual(["mesh", "particles"]);
});

// BuildCurve (0x490AA7) extends the final polynomial through 1.01f,
// even when the authored segment has both keys at 1.
it("sorts a coincident final velocity pair by its extended bounds", () => {
  const s = prewarmed(constant(3), 2);
  const z = keyedCurve(1, curveKey(1, 1), curveKey(1, 1));
  z.maxCurve.m_PreInfinity = z.maxCurve.m_PostInfinity = 2;
  s.VelocityModule = localVelocity(zeroVelocity(false), zeroVelocity(false), z);
  const bound = bindWeather(s);
  const { advance, order } = drawBesideMesh(
    particleFixture(emitter(), bound, billboard),
  );
  advance(0);
  expect(order(50.25)).toEqual(["particles", "mesh"]);
  expect(curveRange(z, true)).toEqual([0, Math.fround(1.01)]);
});

it("extrapolates a coincident velocity jump using the minimum key span", () => {
  const z = keyedCurve(
    1,
    curveKey(0, 0),
    curveKey(0.5, 0),
    curveKey(1, 0),
    curveKey(1, 1),
  );
  expect(curveRange(z, true)).toEqual([
    -4899.9814453125, 0.00008437498763669282,
  ]);
});

it("integrates a coincident optimized velocity pair from zero", () => {
  const t = Math.fround(0.00008);
  const z = keyedCurve(
    1,
    curveKey(t, 4, -1),
    curveKey(t, 2, -1),
    curveKey(1, -1, -1),
  );
  expect(curveRange(z, true)).toEqual([0, 0.719205379486084]);
});

it("sorts by the signed area up to a negative optimized middle key", () => {
  const s = prewarmed(constant(3), 4);
  const z = keyedCurve(
    1000,
    curveKey(Math.fround(-0.00009), 1),
    curveKey(Math.fround(-0.00008), 0),
    curveKey(1, 0),
  );
  z.maxCurve.m_PreInfinity = z.maxCurve.m_PostInfinity = 2;
  s.VelocityModule = localVelocity(zeroVelocity(false), zeroVelocity(false), z);
  const { advance, order } = drawBesideMesh(
    particleFixture(emitter(), bindWeather(s), billboard),
  );
  advance(0);
  expect(curveRange(z, true)).toEqual([Math.fround(-0.00832), 0]);
  expect(order(-0.2)).toEqual(["mesh", "particles"]);
});

// GenerateIntegrationCache (0x491ED0) rounds each segment's accumulated
// area before the last segment almost cancels the previous displacement.
it("keeps the rounded velocity bound at a key beyond the generic tail", () => {
  const z = keyedCurve(
    100,
    curveKey(0, 0),
    curveKey(Math.fround(0.1), 1),
    curveKey(Math.fround(0.4), 1),
    curveKey(Math.fround(1.10001), -2),
  );
  expect(curveRange(z, true)[0]).toBe(-0.000522613525390625);
});

it("prewarms the five-second xx lifetime across the four-second loop", () => {
  const s = localBurst();
  s.prewarm = s.looping = true;
  s.lengthInSec = 4;
  s.InitialModule.maxNumParticles = 1000;
  s.InitialModule.startLifetime = constant(5);
  s.EmissionModule.rateOverTime = constant(20);
  s.EmissionModule.m_Bursts = [];
  const system = burst(s);
  expect(system.particles).toHaveLength(99);
  expect(system.particles[0].agePercent).toBeCloseTo(99, 2);
  system.advanceTime(0.016);
  expect(system.particles).toHaveLength(100);
});

// PC 2801. SetActive(true) precedes AVGEffectItem._ProcessTween (0x184302DB0).
it("prewarms sunlight before the initial fade and uses the current cap on reactivation", () => {
  const s = localBurst();
  s.looping = s.prewarm = true;
  s.lengthInSec = 5;
  s.InitialModule.maxNumParticles = 1000;
  s.InitialModule.startLifetime = constant(5);
  s.EmissionModule.m_Bursts = [];
  s.EmissionModule.rateOverTime = constant(1);
  const node = emitter();
  const { advance, batch } = drawParticle(node, s, billboard);
  advance(0.016, 0);
  expect(batch.mesh.visible).toBe(true);

  node.activeInHierarchy = false;
  advance(0.016, 0);
  node.activeInHierarchy = true;
  advance(0.016, 0);
  expect(batch.mesh.visible).toBe(false);
  advance(1, 1);
  expect(batch.mesh.visible).toBe(true);
});

function prewarmed(rate: Curve, capacity: number) {
  const s = localBurst();
  s.prewarm = true;
  s.looping = true;
  s.InitialModule.maxNumParticles = capacity;
  s.EmissionModule.rateOverTime = rate;
  s.EmissionModule.m_Bursts = [];
  return s;
}

function worldEffect(bladeDelay: number, prewarm = true) {
  const [input, asset] = delayedEffect({ animateParent: true, bladeDelay });
  asset.nodes[0].clip = testClip(
    [positionBinding("gate")],
    [0, 0],
    [
      [0, 0],
      [1 / 4, 100],
    ],
  );
  const system = prewarm ? prewarmed(constant(16), 16) : localBurst();
  system.moveWithTransform = 1;
  system.scalingMode = 0;
  system.autoRandomSeed = false;
  system.randomSeed = 77;
  asset.nodes[2].particle = { mode: "simulate", system };
  asset.fadeSystems.add(system);
  return [input, asset] as const;
}

// UpdateAvatars (0x90B66E, 0x90B6E9) completes all Transform jobs before
// any Animator can enable a particle system via a generic property.
it.each([
  { prewarm: false, count: 1, age: (1e-6 * 100) / 32, precision: 10 },
  { prewarm: true, count: 16, age: 96.875, precision: 3 },
])(
  "activates at another Animator's new world position (prewarm=$prewarm)",
  ({ prewarm, count, age, precision }) => {
    const [input, asset] = worldEffect(0, prewarm);
    asset.nodes[0].clip = testClip(
      [activeBinding("gate/blade")],
      [],
      [
        [0, 0],
        [1 / 16, 1],
      ],
    );
    asset.nodes[1].clip = testClip(
      [positionBinding("blade")],
      [0, 0],
      [
        [0, 0],
        [1 / 16, 100],
      ],
    );
    const sim = createEffectSimulation(input, asset);
    const blade = sim.nodes[2];
    const frame = blade.particle!.emitter!;
    sim.advanceTime(1 / 32);
    expect(frame.liveCount).toBe(0);
    sim.advanceTime(1 / 32);
    expect(blade.world.position.x).toBe(100);
    expect(frame.liveCount).toBe(count);
    expect(frame.particles[0].position.x).toBe(1);
    expect(frame.particles[0].agePercent).toBeCloseTo(age, precision);
  },
);

it.each([false, true])(
  "prewarms after the same clip's parent transform (activation first=%s)",
  (activationFirst) => {
    const [input, asset] = worldEffect(0);
    asset.nodes[1].active = false;
    const active = activeBinding("gate");
    const position = positionBinding("gate");
    asset.nodes[0].clip = activationFirst
      ? testClip(
          [active, position],
          [100, 0, 0],
          [
            [0, 0],
            [1 / 32, 1],
          ],
        )
      : testClip([position, active], [100, 0, 0, 1]);
    const sim = createEffectSimulation(input, asset);
    const frame = sim.nodes[2].particle!.emitter!;
    for (let i = 0; i < 2; i++) {
      sim.advanceTime(1 / 32);
      expect(frame.liveCount).toBe(16);
      expect(frame.particles[0].position.x).toBe(1);
    }
  },
);

it("preserves quaternion and scale channels when activation comes first", () => {
  const [input, asset] = worldEffect(0);
  const [root, gate, blade] = asset.nodes;
  gate.active = false;
  blade.local = emitter(vec(25, 0)).local;
  const position = positionBinding("gate");
  const rotation = [0, 0, 2, 0]; // Normalizes to a half turn around Z.
  const scale = [2, 1, 1];
  root.clip = testClip(
    [
      activeBinding("gate"),
      { ...position, attribute: 2 },
      { ...position, attribute: 3 },
      position,
    ],
    [1, ...rotation, ...scale, 150, 0, 0],
  );
  const sim = createEffectSimulation(input, asset);
  sim.advanceTime(1 / 32);
  const child = sim.nodes[2];
  expect(child.world.position.x).toBe(100); // 150 - 2 * 25 pixels
  expect(child.particle!.emitter!.particles[0].position.x).toBe(1);
});

// An Invoke calls Play -> Simulate (0xACF1B1) before the Animator batch.
it("prewarms at the moved world origin before animating the parent, then advances once", () => {
  const [input, asset] = worldEffect(1 / 4);
  input.move = { x: 200, y: 0, delay: 7 / 32, duration: 0 };
  const sim = createEffectSimulation(input, asset);
  const blade = sim.nodes[2];
  const frame = blade.particle!.emitter!;
  sim.advanceTime(7 / 32);
  expect(frame.liveCount).toBe(0);
  sim.advanceTime(1 / 32);
  expect(blade.world.position.x).toBe(300);
  expect(frame.liveCount).toBe(16);
  expect(frame.particles[0].position.x).toBe(2);
  expect(frame.particles[0].agePercent).toBeCloseTo(96.875, 3);
});

it("restarts an active BgEffect at full capacity before TWEEN", () => {
  const [input, asset] = worldEffect(0);
  const request = {
    ...input,
    kind: "background" as const,
    fade: true,
    fadeMs: 1000,
  };
  asset.fadeType = 2;
  asset.itemEnabled = true;
  asset.nodes[2].particle!.system.autoRandomSeed = true;
  const random = vi.spyOn(Math, "random");
  onTestFinished(() => random.mockRestore());
  const prepareSeeds = () =>
    random.mockReturnValueOnce(0.25).mockReturnValueOnce(0.75);
  prepareSeeds();
  const original = createEffectSimulation(
    { ...request, fade: false, fadeMs: 0 },
    asset,
  );
  const frame = original.nodes[2].particle!.emitter!;
  const first = frame.particles[0].seed;
  original.nodes[0].activeSelf = false;
  original.nodes[0].activeSelf = true;
  const second = frame.particles[0].seed;
  expect(second).not.toBe(first);

  prepareSeeds();
  const sim = createEffectSimulation(request, asset);
  sim.advanceTime(0, { capacity: 0 });
  const restarted = sim.nodes[2].particle!.emitter!;
  expect(restarted.liveCount).toBe(15);
  expect(restarted.particles[0].seed).toBe(second);
});

it("applies the current TWEEN limit before a delayed Play but after initial Play", () => {
  const initial = createEffectSimulation(...worldEffect(0));
  const delayed = createEffectSimulation(...worldEffect(1 / 4));
  const first = initial.nodes[2].particle!.emitter!;
  const second = delayed.nodes[2].particle!.emitter!;
  expect(first.totalBorn).toBe(15);
  initial.advanceTime(0, { capacity: 0 });
  expect(first.liveCount).toBe(15);
  delayed.advanceTime(7 / 32, { capacity: 0 });
  expect(second.totalBorn).toBe(0);
  delayed.advanceTime(1 / 32, { capacity: 0.25 });
  expect(second.liveCount).toBe(4);
  expect(second.particles[0].position.x).toBe(0);
});

it("mirrors the stop-emitting bit across deactivation and immediate prewarm", () => {
  const sim = createEffectSimulation(...worldEffect(0));
  const node = sim.nodes[2];
  const state = node.particle!;
  const frame = state.emitter!;
  expect(state.stopEmitting).toBe(false);
  sim.advanceTime(1 / 32, { capacity: 0.5 });
  node.activeSelf = false;
  expect(state.stopEmitting).toBe(true);
  expect(frame.totalBorn).toBe(0);
  node.activeSelf = true;
  expect(state.stopEmitting).toBe(false);
  expect(frame.liveCount).toBe(8);
  expect(frame.totalBorn).toBe(8);
});

function prewarmedSheet(capacity: number, key: number) {
  const s = prewarmed(constant(3), capacity);
  s.autoRandomSeed = false;
  s.randomSeed = 609;
  s.UVModule = {
    ...grid(),
    tilesX: 4,
    tilesY: 1,
    cycles: Math.fround(1.6),
    frameOverTime: clampedJump(0.75, key),
  };
  return bindWeather(s);
}

// UpdateBounds (0xAD7875 -> 0xACEBA0) replaces lane four's 34.999905%
// age with the new third particle's 1.666571% before UVModule::Update.
it("refreshes render padding when all births fit in the previous gap", () => {
  const s = prewarmedSheet(3, 0.11999833583831787);
  const draw = drawParticle(emitter(), s, billboard);
  draw.advance(1 / 60);
  expect(draw.frame.particles.map((p) => p.frame)).toEqual([0, 3, 0]);
  draw.advance(1 / 60);
  expect(draw.frame.particles.map((p) => p.frame)).toEqual([0, 3, 0]);
});

// 0x48F570 initializes the transferred UV curve at key zero. Each call
// to PrepareForRenderThreaded (0xABBEF0) can move it to the right key.
it("advances UV history on each draw and keeps prewarm previews isolated", () => {
  const s = prewarmedSheet(2, 0.09333169460296631);
  const cold = drawParticle(emitter(), s, billboard);
  const warm = drawParticle(emitter(), s, billboard);
  const frames = () => cold.frame.particles.map((p) => p.frame);
  expect(frames()).toEqual([0, 3]);
  warm.draw();
  warm.advance(1 / 60);
  expect(warm.frame.particles.map((p) => p.frame)).toEqual([3, 3]);
  cold.advance(1 / 60);
  expect(frames()).toEqual([0, 3]);
  expect(cold.batch.mesh.geometry.uvs[0]).toBe(0);
  cold.draw();
  expect(frames()).toEqual([3, 3]);
  expect(cold.batch.mesh.geometry.uvs[0]).toBe(0.75);
});

it("keeps drawn UV segments on reactivation and isolates another emitter", () => {
  const s = prewarmedSheet(2, 0.09333169460296631);
  const node = emitter();
  const view = particleFixture(node, s, { ...billboard, m_SortMode: 2 });
  const draw = drawBurst(view);
  onTestFinished(() => draw.root.destroy({ children: true }));
  const frames = () =>
    view.frame.particles.map((p) => [p.frame, p.framePosition]);
  draw.advance(1 / 60);
  expect(frames()).toEqual([
    [0, 0],
    [3, 3],
  ]);
  const first = view.frame.particles.map((p) => [p.seed, p.agePercent]);
  node.activeInHierarchy = false;
  view.advanceTime(1 / 60);
  expect(view.frame.particles).toHaveLength(0);
  node.activeInHierarchy = true;
  view.advanceTime(1 / 60);
  expect(view.frame.particles.map((p) => [p.seed, p.agePercent])).toEqual(
    first,
  );
  expect(frames()).toEqual([
    [3, 3],
    [3, 3],
  ]);
  const other = drawParticle(emitter(), s, billboard);
  other.advance(1 / 60);
  expect(other.frame.particles.map((p) => p.frame)).toEqual([0, 3]);
  for (let pass = 0; pass < 2; pass++) {
    draw.draw();
    expect(frames()).toEqual([
      [3, 3],
      [3, 3],
    ]);
    const uv = draw.batch.mesh.geometry.uvs;
    expect([uv[0], uv[8]]).toEqual([0.75, 0.75]);
  }
});

it("keeps the rate segment but clears live particles on reactivation", () => {
  const s = fixedRate(0, 16);
  s.moveWithTransform = 1;
  s.EmissionModule.rateOverTime = clampedJump(100, Math.fround(0.02));
  const node = emitter();
  const sim = createParticleEmitter(node, bindWeather(s));
  sim.advanceTime(0.02);
  expect(sim.frame.particles).toHaveLength(0);
  sim.advanceTime(0.02);
  expect(sim.frame.particles).toHaveLength(2);
  node.activeInHierarchy = false;
  sim.advanceTime(0.02);
  node.activeInHierarchy = true;
  sim.advanceTime(0.02);
  expect(sim.frame.particles).toHaveLength(2);
});

it("skips UV history for ordinary updates without a draw", () => {
  const s = prewarmedSheet(2, 0.11999833583831787);
  const view = particleFixture(emitter(), s, billboard);
  const draw = drawBurst(view);
  onTestFinished(() => draw.root.destroy({ children: true }));
  view.advanceTime(1 / 60);
  expect(view.frame.particles.map((p) => p.frame)).toEqual([0, 3]);
  draw.advance(1 / 60);
  expect(draw.frame.particles.map((p) => p.frame)).toEqual([0, 3]);
});

// The first burst fills the cap in the first one-second step. Rounding
// the last 150 increments pushes its age to opposite sides of the limit.
it.each([
  { life: 256, ages: [], next: [] },
  { life: 320, ages: [99.99961853027344], next: [99.99993133544922] },
])(
  "preserves the prewarm survival boundary at $life seconds",
  ({ life, ages, next }) => {
    const s = prewarmedBurst(0.5, 1, 609);
    s.InitialModule.startLifetime = constant(life);
    const sim = burst(bindWeather(s));
    const live = () =>
      sim.particles.filter((p) => p.alive).map((p) => p.agePercent);
    expect(live()).toEqual(ages);
    sim.advanceTime(0.001);
    expect(live()).toEqual(next);
  },
);

it("rounds rate group ages across the long to fixed prewarm step change", () => {
  const s = prewarmed(constant(1), 64);
  s.InitialModule.startLifetime = constant(64);
  const { particles } = burst(bindWeather(s));
  expect(particles).toHaveLength(63);
  expect([0, 57, 58, 62].map((i) => particles[i].agePercent)).toEqual([
    98.4373779296875, 9.37490463256836, 7.812404632568359, 1.5624046325683594,
  ]);
});

it("draws lifetime before the particle seed during procedural prewarm", () => {
  const s = prewarmed(constant(4), 4);
  s.autoRandomSeed = false;
  s.randomSeed = 0;
  s.InitialModule.startLifetime = randomRange(0.1, 1);
  const random = vi.spyOn(Math, "random");
  onTestFinished(() => random.mockRestore());

  // PC 2801, 0xB0EF82 and 0xB0F25B. All three groups survive.
  // An expired first lane stays at 100% until the next update.
  const system = burst(s);
  const seeds = () =>
    system.particles.filter((p) => p.alive).map((p) => p.seed);
  expect(seeds()).toEqual([1900725046, 2577666568, 933739666]);
  expect(system.particles[0].agePercent).toBe(100);
  expect(system.particles[1].inverseLifetime).toBeCloseTo(1.81274116, 6);
  system.advanceTime(0.016);
  expect(seeds()).toEqual([933739666, 2577666568, 3332156443]);
  expect(random).not.toHaveBeenCalled();
});

it("only draws lifetime for a fully expired procedural group", () => {
  const s = prewarmed(constant(4), 8);
  s.autoRandomSeed = false;
  s.randomSeed = 609;
  s.InitialModule.startLifetime = keyedCurve(
    1,
    curveKey(0, 0.125),
    curveKey(0.375, 0.125),
    curveKey(0.5, 1),
    curveKey(1, 1),
  );
  // 0xB0F1CC jumps over the seed, size, rotation, and color draws.
  const system = burst(bindWeather(s));
  system.advanceTime(0.016);
  const live = system.particles.filter((p) => p.alive);
  expect(live.map((p) => p.seed)).toEqual([289214979, 1877557620, 3047544257]);
});

it("samples the box on packed prewarm slots across emission records", () => {
  const s = prewarmed(constant(4), 8);
  s.autoRandomSeed = false;
  s.randomSeed = 609;
  s.ShapeModule = { ...burstSettings().ShapeModule!, type: 5 };
  // 0xADB18C calls ShapeModule::Start once for all three survivors.
  const system = burst(bindWeather(s));
  system.advanceTime(0.016);
  const live = system.particles.filter((p) => p.alive);
  expect(live.map((p) => p.position.x)).toEqual([
    expect.closeTo(0.02288777, 6),
    expect.closeTo(-0.15714937, 6),
    expect.closeTo(0.32749939, 6),
    expect.closeTo(0.01244122, 6),
  ]);
});

// 0xAC7B10 evaluates the last polynomial at 1 as 0.99999988f.
// Prewarm starts just after the burst, leaving room for continuous emission.
it("excludes the burst just before the float32 prewarm window", () => {
  const s = prewarmed(constant(8), 5);
  s.lengthInSec = 2;
  s.InitialModule.startLifetime = keyedCurve(
    1,
    curveKey(0, Math.fround(0.1)),
    curveKey(1, 1),
  );
  s.EmissionModule.m_Bursts = [
    { time: 1, countCurve: constant(5), cycleCount: 1, probability: 1 },
  ];
  expect(curveRange(s.InitialModule.startLifetime)[1]).toBe(0.9999998807907104);
  const system = burst(bindWeather(s));
  const count = () => system.particles.filter((p) => p.alive).length;
  const atStart = count();
  system.advanceTime(1 / 60);
  expect([atStart, count()]).toEqual([3, 4]);
});

// 2801 Update1Incremental -> StartParticlesProcedural -> UpdateProcedural.
// Only the incremental path can reuse expired slots during the warm-up.
it.each([
  { space: 0, capacity: 2, survivors: 0 },
  { space: 0, capacity: 4, survivors: 1 },
  { space: 0, capacity: 16, survivors: 4 },
  { space: 1, capacity: 2, survivors: 2 },
])(
  "prewarms space $space with $capacity slots",
  ({ space, capacity, survivors }) => {
    const s = prewarmed(constant(8), capacity);
    s.moveWithTransform = space;
    s.InitialModule.startLifetime = linearRamp(1);
    expect(unsupportedModule(s)).toBeUndefined();
    expect(burst(s).particles.filter((p) => p.alive)).toHaveLength(survivors);
  },
);

// DetermineSupportsProcedural (0xACA0E0) excludes per-particle trails
// even when the trail dies with its particle. Ribbon mode can still fold.
it.each([
  { mode: -1, normalized: 0, survivors: 2 },
  { mode: 0, normalized: 0, survivors: 2 },
  { mode: 0.125, normalized: 0, survivors: 2 },
  { mode: 0.5, normalized: 0, survivors: 2 },
  { mode: 1, normalized: 1, survivors: 0 },
  { mode: 2, normalized: 1, survivors: 0 },
  { mode: NaN, normalized: 0, survivors: 2 },
])(
  "prewarms local trail mode $mode with two slots",
  ({ mode, normalized, survivors }) => {
    const s = prewarmed(constant(8), 2);
    s.InitialModule.startLifetime = linearRamp(1);
    s.TrailModule = { mode, dieWithParticles: true };
    const system = readParticleSystem(s);
    expect(system.TrailModule!.mode).toBe(normalized);
    expect(burst(system).liveCount).toBe(survivors);
    system.TrailModule!.dieWithParticles = false;
    expect(bindParticle(system).mode).toBe(
      normalized === 0 ? "unsupported" : "simulate",
    );
    expect(s.TrailModule).toEqual({ mode, dieWithParticles: true });
  },
);

it("retains 100% lanes in a partially expired procedural group until the next step", () => {
  const s = prewarmed(constant(150), 4);
  const life = linearRamp(1);
  Object.assign(life.maxCurve.m_Curve[0], { value: 0.982, outSlope: 0 });
  life.maxCurve.m_Curve[1].inSlope = 0;
  s.InitialModule.startLifetime = life;
  const system = burst(s);
  expect(system.particles.map((p) => Math.round(p.agePercent * 100))).toEqual([
    9911, 9979, 10000, 10000,
  ]);
  system.advanceTime(0.001);
  expect(system.particles.filter((p) => p.alive)).toHaveLength(3);
});

function prewarmedTail() {
  const s = prewarmed(constant(170), 6);
  s.autoRandomSeed = false;
  s.randomSeed = 609;
  const low = Math.fround(0.97);
  s.InitialModule.startLifetime = keyedCurve(
    1,
    curveKey(0, low),
    curveKey(0.5, low),
    curveKey(1, 1),
  );
  return s;
}

it("commits the surviving tail after skipping four expired lanes", () => {
  const s = prewarmedTail();
  s.InitialModule.startSpeed = constant(5);
  // 0xB0F1F6 decrements the output budget only on the live path.
  const live = burst(bindWeather(s)).particles.filter((p) => p.alive);
  expect(live.map((p) => Math.round(p.agePercent * 100))).toEqual([
    10000, 9966, 9966, 9966, 9642,
  ]);
  // UpdateProcedural applies initial speed over the compacted record time.
  expect(live.map((p) => Math.round(p.position.z * 10000))).toEqual([
    48529, 48823, 49118, 49412, 46765,
  ]);
});

function speedSheet(
  tilesX: number,
  maxSpeed: number,
): ParticleSystem["UVModule"] {
  return {
    ...grid(),
    timeMode: 1,
    tilesX,
    tilesY: 1,
    cycles: 1,
    speedRange: { x: 0, y: maxSpeed },
  };
}

// ForceModule::UpdateProcedural (0xAE99E0) reads the same stored age for
// all three zero-offset survivors, even though their record times differ.
it("applies local force over the actual age of each surviving tail particle", () => {
  const s = prewarmedTail();
  s.ForceModule = {
    inWorldSpace: false,
    randomizePerFrame: false,
    x: constant(0),
    y: constant(0),
    z: constant(4),
  };
  s.UVModule = speedSheet(32, 4);
  const sim = burst(bindWeather(s));
  const tail = () => sim.particles.slice(1, 4);
  expect(tail().map((p) => p.frame)).toEqual([30, 30, 30]);
  for (const p of tail()) {
    expect(p.velocity.z).toBe(3.8666629791259766);
    expect(p.position.z).toBe(1.8688852787017822);
  }
  sim.advanceTime(0.001);
  expect(tail().map((p) => p.frame)).toEqual([30, 30, 30]);
});

it("records a burst before rate births and samples their speed at the same endpoint", () => {
  const s = prewarmed(constant(120), 4);
  s.EmissionModule.m_Bursts = [
    { time: 0, countCurve: constant(2), cycleCount: 1, probability: 1 },
  ];
  s.InitialModule.startSpeed = linearRamp(30);
  const { particles } = burst(s);
  expect(particles.map((p) => Math.round(p.agePercent * 100))).toEqual([
    10000, 10000, 9750, 9833,
  ]);
  for (const p of particles) expect(p.velocity.z).toBeCloseTo(1, 4);
});

// UpdateProcedural (0xADAD10) reconstructs speed from the record time.
it("keeps the prewarm speed phase separate from initial size and lifetime", () => {
  const s = prewarmed(constant(6), 32);
  s.lengthInSec = 7;
  s.InitialModule.startLifetime = constant(3);
  s.InitialModule.startSize = steppedCurve(0.6);
  s.InitialModule.startSpeed = steppedCurve(0.6);
  const { particles } = burst(bindWeather(s));
  expect(particles).toHaveLength(17);
  expect(particles[0].sizeX).toBe(0);
  expect(particles[0].velocity.z).toBe(10);
  expect(particles[0].position.z).toBeCloseTo(28.333303, 4);
});

// 7 * 2.1f - 14.7f rounds to -2^-20. EmitOverTime starts at zero,
// so the first one-second step falls just short of a rate birth.
it("keeps only the burst when prewarm starts just below zero", () => {
  const s = prewarmedBurst(0, 1, 609);
  s.lengthInSec = Math.fround(2.1);
  s.InitialModule.startLifetime = constant(Math.fround(14.7));
  s.EmissionModule.rateOverTime = constant(1);
  const { particles } = burst(bindWeather(s));
  expect(particles.map((p) => p.seed)).toEqual([3649481850]);
  expect(particles[0].agePercent).toBe(99.99951171875);
});

// A full step nudges the start just past 0.5, leaving a negative tail
// of -2^-24. EmitCommon truncates it to zero on both simulation paths.
it.each([
  { space: 0, scalar: 1, ages: [] },
  { space: 1, scalar: 1, ages: [] },
  // The second tail takes the carry below -1. Its unsigned count
  // fills four rate lanes, with no burst record.
  { space: 0, scalar: 10_000_000, ages: [0, 0, 0, 0] },
])(
  "truncates a negative prewarm tail at rate $scalar in space $space",
  ({ space, scalar, ages }) => {
    const rate = keyedCurve(
      scalar,
      curveKey(0, 0),
      curveKey(0.25, 0),
      curveKey(Math.fround(0.999999), 0),
      curveKey(1, 1),
    );
    rate.maxCurve.m_PreInfinity = rate.maxCurve.m_PostInfinity = 2;
    const s = prewarmed(rate, 4);
    s.moveWithTransform = space;
    s.lengthInSec = 0.5;
    s.InitialModule.startLifetime = constant(10 + 2 ** -20);
    const { particles } = burst(bindWeather(s));
    expect(particles.map((p) => p.agePercent)).toEqual(ages);
  },
);

// UpdateProcedural (0xADB380) applies the negative carry to motion
// even though GenerateProcedural (0xB0EF9B) gives both lanes the same age.
it("sorts a prewarmed burst by depth after a negative rate tail", () => {
  const s = prewarmedBurst(0.01, 2, 609);
  s.lengthInSec = Math.fround(0.16);
  s.InitialModule.startLifetime = constant(Math.fround(9.6));
  s.InitialModule.startSpeed = constant(10);
  s.InitialModule.size3D = false;
  s.InitialModule.startSize = randomRange(1, 2);
  const rate = keyedCurve(
    300,
    curveKey(0, 1),
    curveKey(0.25, 1),
    curveKey(0.5, 0),
    curveKey(1, 0),
  );
  rate.maxCurve.m_PostInfinity = 1;
  s.EmissionModule.rateOverTime = rate;
  const draw = drawParticle(emitter(), bindWeather(s), {
    ...billboard,
    m_SortMode: 1,
  });
  draw.draw();
  const [a, b] = draw.frame.particles;
  expect(a.agePercent).toBe(b.agePercent);
  expect([a.position.z, b.position.z]).toEqual([
    95.73265838623047, 95.73307037353516,
  ]);
  const p = draw.batch.mesh.geometry.positions;
  expect(p[2] - p[0]).toBeCloseTo(b.sizeX * 100, 3);
});

// Keep the serialized rate scalar within the 10^7 limit and put the
// remaining factor in the keys. The first prewarm step lasts one second.
function widePrewarmAges(rate: number, count: number, capacity = 4) {
  const value = rate / 2 ** 22;
  const s = prewarmedBurst(0, count, 609);
  s.lengthInSec = 2;
  s.InitialModule.maxNumParticles = capacity;
  s.InitialModule.startLifetime = constant(12);
  s.EmissionModule.rateOverTime = keyedCurve(
    2 ** 22,
    curveKey(0, value),
    curveKey(1, value),
  );
  if (!count) s.EmissionModule.m_Bursts = [];
  return burst(bindWeather(s)).particles.map((p) => p.agePercent);
}

it("clips a wide continuous request on the first prewarm step", () => {
  expect(widePrewarmAges(2 ** 32, 0)).toEqual(Array(4).fill(91.66626739501953));
  expect(widePrewarmAges(2 ** 32, 4)).toEqual(Array(4).fill(99.99949645996094));
});

it.each([
  { exponent: 54, age: 91.66626739501953 },
  { exponent: 64, age: 95.83293914794922 },
])("keeps one burst birth at rate 2^$exponent", ({ exponent, age }) => {
  expect(widePrewarmAges(2 ** exponent, 1)).toEqual([
    99.99949645996094,
    age,
    age,
    age,
  ]);
});

it("counts the stored burst record when a folded request wraps at 2^32", () => {
  const ages = widePrewarmAges(2 ** 32 - 256, 258, 258);
  // The first step records two births. The next one still has 256 slots.
  expect(ages).toHaveLength(258);
  expect(ages[1]).toBe(99.99949645996094);
  expect(ages[2]).toBe(83.33306121826172);
});

it("skips oversized prewarm replays before writing any particles", () => {
  // One folded record exceeds the Web limit with a capacity of just one.
  expect(widePrewarmAges(65_536, 1, 1)).toHaveLength(0);
  // Three smaller rate groups can also exceed it together.
  expect(widePrewarmAges(32_768, 0, 65_537)).toHaveLength(0);
});

// 0xAD5BF0 sees 59 recorded births when the burst and four rate births coincide.
it("keeps the whole rate group when a procedural burst fills the last slot", () => {
  const s = prewarmed(constant(120), 60);
  s.EmissionModule.m_Bursts = [
    { time: 0.5, countCurve: constant(1), cycleCount: 1, probability: 1 },
  ];
  const { particles } = burst(s);
  expect(particles).toHaveLength(64);
  for (const p of particles.slice(59)) expect(p.agePercent).toBeCloseTo(50, 3);
  const node = emitter();
  node.activeInHierarchy = false;
  const draw = drawParticle(node, s, billboard);
  node.activeInHierarchy = true;
  draw.advance(0);
  const positions = draw.batch.mesh.geometry.positions;
  expect(positions[63 * 8]).toBeCloseTo(-100);
});

it("draws all quads after a delayed burst whose count jumps then decreases", () => {
  const s = prewarmed(constant(120), 60);
  const first = { ...curveKey(0, 0), outSlope: Infinity };
  const countCurve = keyedCurve(
    1,
    first,
    curveKey(0.5, 2, -4),
    curveKey(1, 0, -4),
  );
  s.EmissionModule.m_Bursts = [
    { time: 0.5, countCurve, cycleCount: 1, probability: 1 },
  ];
  // FindMinMax misses the jump. The sampled burst still fills slot 60.
  expect(curveRange(countCurve)).toEqual([0, 0]);
  const node = emitter();
  node.activeInHierarchy = false;
  const draw = drawParticle(node, bindWeather(s), billboard);
  node.activeInHierarchy = true;
  draw.advance(0);
  expect(draw.frame.particles).toHaveLength(64);
  const geometry = draw.batch.mesh.geometry;
  expect(geometry.positions[63 * 8]).toBeCloseTo(-100);
  expect(geometry.uvs[63 * 8 + 2]).toBe(1);
  expect(geometry.getBuffer("aTint").data[63 * 16 + 3]).toBe(2);
  expect(geometry.getBuffer("aMask").data[63 * 16 + 2]).toBe(-1);
  expect(geometry.indices[63 * 6 + 5]).toBe(255);
  draw.advance(0.016);
  expect(geometry.positions[62 * 8]).toBeCloseTo(-100);
  expect(geometry.positions[63 * 8]).toBe(0);
});

// VelocityModule::UpdateProcedural (0xF86210) integrates y = 12t.
it("integrates the velocity curve up to each procedural particle's age", () => {
  const s = prewarmed(constant(2), 16);
  s.VelocityModule = localVelocity(
    linearRamp(0),
    linearRamp(12),
    linearRamp(0),
  );
  expect(unsupportedModule(s)).toBeUndefined();
  const system = burst(s);
  const p = system.particles[0];
  expect(p.agePercent).toBeCloseTo(50, 3);
  expect(p.position.y).toBeCloseTo(1.5, 4);
  expect(p.velocity.y).toBeCloseTo(6, 4);
  system.advanceTime(0.016);
  expect(p.position.y).toBeCloseTo(1.596, 4);
});

function prewarmedBurst(time: number, count: number, seed: number) {
  const s = fixedBurst(seed);
  s.prewarm = s.looping = true;
  s.InitialModule.maxNumParticles = count;
  const entry = s.EmissionModule.m_Bursts[0];
  entry.time = Math.fround(time);
  entry.countCurve = constant(count);
  return s;
}

function zeroVelocity(generic: boolean) {
  const times = generic ? [0, 0.3, 0.6, 1] : [0, 1];
  return keyedCurve(1, ...times.map((t) => curveKey(Math.fround(t), 0)));
}

it("uses the transferred first key for prewarm lifetime and size", () => {
  const s = prewarmedBurst(0, 1, 609);
  s.InitialModule.maxNumParticles = 5;
  s.EmissionModule.rateOverTime = constant(2);
  s.InitialModule.startLifetime = clampedJump(1, Math.fround(0.0333333));
  const { particles } = burst(bindWeather(s));
  expect(particles.map((p) => p.seed)).toEqual([289214979]);
  expect(particles[0].agePercent).toBe(49.99990463256836);

  s.InitialModule.startLifetime = constant(1);
  s.SizeModule = {
    curve: clampedJump(1, 0.9999990463256836),
    y: constant(1),
    separateAxes: false,
  };
  expect(burst(bindWeather(s)).particles.map((p) => p.sizeX)).toEqual([0, 0]);
});

it.each([
  { dual: false, speed: 0 },
  { dual: true, speed: 0.5703437328338623 },
])(
  "uses the transferred first velocity key with dual = $dual",
  ({ dual, speed }) => {
    const s = prewarmedBurst(0.5, 1, 609);
    const zero = zeroVelocity(false);
    const jump = clampedJump(4, 0.4999995231628418);
    const x = dual ? betweenCurves(zero, zero) : zero;
    const y = dual
      ? betweenCurves(keyedCurve(1, curveKey(0, 2), curveKey(1, -1)), jump)
      : jump;
    s.VelocityModule = localVelocity(x, y, x);
    s.UVModule = speedSheet(4, 10);
    const [p] = burst(bindWeather(s)).particles;
    expect(p.velocity.y).toBe(speed);
    expect(p.frame).toBe(0);
  },
);

// ComputePrewarmStartParameters (0xAC8F88) advances the field caches
// without spending any of the subsequent live emission's random draws.
it("keeps the rate and burst segments visited by the prewarm trial", () => {
  const step = Math.fround(0.0333333);
  const s = prewarmed(clampedJump(100, step), 5);
  s.autoRandomSeed = false;
  s.randomSeed = 609;
  const { particles } = burst(bindWeather(s));
  expect(particles[0].agePercent).toBe(Math.fround(96.99991));
  expect(particles[0].seed).toBe(3649481850);
  const b = prewarmedBurst(0, 1, 609);
  b.EmissionModule.m_Bursts[0].countCurve = clampedJump(1, step);
  expect(burst(bindWeather(b)).particles).toHaveLength(0);

  // The second loop visits the right segment. It must already be
  // selected at the first burst of the real simulation.
  b.lengthInSec = 0.75;
  b.InitialModule.maxNumParticles = 5;
  b.InitialModule.startLifetime = constant(1.5);
  b.EmissionModule.m_Bursts[0].time = Math.fround(0.02);
  b.EmissionModule.m_Bursts[0].countCurve = clampedJump(
    1,
    Math.fround(step / 0.75),
  );
  expect(burst(bindWeather(b)).particles.map((p) => p.agePercent)).toEqual([
    Math.fround(99.99991),
    48.88883972167969,
  ]);
});

it("keeps trial emission draws and fractional carry out of the live stream", () => {
  const s = prewarmedBurst(0, 1, 609);
  s.InitialModule.maxNumParticles = 10;
  s.EmissionModule.rateOverTime = betweenCurves(
    keyedCurve(1, curveKey(0, Math.fround(0.1)), curveKey(1, Math.fround(0.4))),
    clampedJump(100, Math.fround(0.0333333)),
  );
  s.EmissionModule.m_Bursts[0].countCurve = randomRange(1, 5);
  const sim = burst(bindWeather(s));
  expect(sim.particles.slice(0, 3).map((p) => p.agePercent)).toEqual([
    Math.fround(99.99991),
    97.8026351928711,
    93.87589263916016,
  ]);
  sim.advanceTime(1 / 60);
  expect(sim.particles[9].seed).toBe(34203869);
});

// 0xF82383 dispatches instantaneous velocity per axis. On the next
// incremental step 0xF85D07 chooses one kernel for all three axes.
it("switches a mixed velocity module from per-axis to shared sampling", () => {
  const s = prewarmed(constant(2), 10);
  const y = keyedCurve(
    10,
    curveKey(Math.fround(0.00005), 0, 1),
    curveKey(1, 1, 1),
  );
  s.VelocityModule = localVelocity(zeroVelocity(true), y, zeroVelocity(false));
  s.UVModule = speedSheet(4, 10);
  const sim = burst(bindWeather(s));
  const p = sim.particles[0];
  expect(p.velocity.y).toBe(5.000240802764893);
  expect(p.frame).toBe(2);
  sim.advanceTime(1 / 60);
  expect(p.velocity.y).toBe(4.9997406005859375);
  expect(p.frame).toBe(1);
});

it("uses the optimized lookup cap on one axis of a generic velocity module", () => {
  const s = prewarmedBurst(0, 1, 609);
  s.VelocityModule = localVelocity(
    zeroVelocity(true),
    steppedCurve(0.999992),
    zeroVelocity(false),
  );
  s.UVModule = speedSheet(4, 10);
  const p = burst(bindWeather(s)).particles[0];
  expect(p.agePercent).toBe(Math.fround(99.99991));
  expect(p.velocity.y).toBe(0);
  expect(p.frame).toBe(0);
});

// BuildOptimizedCurve (0x490B00) keeps the key span for the coefficients
// but integrates the first polynomial from zero. The generic builder
// (0x4908B0) inserts a constant segment before the first key.
it.each([
  { genericX: false, y: 0.007270799018442631, nextY: 4.174589157104492 },
  { genericX: true, y: -0.032731398940086365, nextY: 4.133253574371338 },
])(
  "integrates velocity and rotation independently with generic X = $genericX",
  ({ genericX, y, nextY }) => {
    const s = prewarmed(constant(2), 10);
    const curve = keyedCurve(
      1000,
      curveKey(Math.fround(0.00008), -0.25, 1),
      curveKey(1, 0.75, 1),
    );
    s.VelocityModule = localVelocity(
      zeroVelocity(genericX),
      curve,
      zeroVelocity(false),
    );
    s.RotationModule = {
      curve,
      x: constant(0),
      y: constant(0),
      separateAxes: false,
    };
    const sim = burst(bindWeather(s));
    const p = sim.particles[0];
    expect(p.position.y).toBe(y);
    expect(p.rotation).toBe(0.007270799018442631);
    expect(p.velocity.y).toBe(Math.fround(250.039093));
    sim.advanceTime(1 / 60);
    expect(p.rotation).toBeCloseTo(4.174589157104492, 5);
    expect(p.position.y).toBeCloseTo(nextY, 5);
  },
);

// InitialModule::Update (0xB13480). A single ulp in the base velocity
// can cross a speed tile boundary after the procedural handoff.
it.each([
  {
    scaleY: 1,
    drift: 2.9239916801452637,
    steps: 0,
    velocity: -1.0000011920928955,
    frame: 2,
  },
  {
    scaleY: 1.8,
    drift: 1.1799951791763306,
    steps: 0,
    velocity: -1.000001072883606,
    frame: 2,
  },
  {
    scaleY: 1,
    drift: 3.18559193611145,
    steps: 2,
    velocity: -1.0000011920928955,
    frame: 2,
  },
  {
    scaleY: 1.8,
    drift: 1.825329065322876,
    steps: 2,
    velocity: -0.5000004768371582,
    frame: 0,
  },
  {
    scaleY: 1.3,
    drift: 3.6190719604492188,
    steps: 1,
    velocity: 0.5000004768371582,
    frame: 0,
  },
  {
    scaleY: 0.7,
    drift: 6.292562007904053,
    steps: 1,
    velocity: 0.5000004768371582,
    frame: 0,
  },
  {
    scaleY: 0.125,
    drift: 33.984745025634766,
    steps: 2,
    velocity: 0.5,
    frame: 0,
  },
  {
    scaleY: 3,
    drift: 0.35159653425216675,
    steps: 1,
    velocity: -1.0000009536743164,
    frame: 1,
  },
])(
  "rounds gravity and drift at local scale $scaleY after $steps steps",
  ({ scaleY, drift, velocity, steps, frame }) => {
    const s = prewarmed(constant(2), 10);
    s.InitialModule.gravityModifier = constant(Math.fround(0.8));
    s.VelocityModule = localVelocity(constant(0), constant(drift), constant(0));
    s.UVModule = speedSheet(4, 2);
    const node = emitter();
    node.local.scale.y = Math.fround(scaleY);
    node.world = world(node.local);
    const draw = drawParticle(node, bindWeather(s), billboard);
    draw.draw();
    for (let i = 0; i < steps; i++) draw.advance(1 / 60);
    const p = draw.frame.particles[0];
    expect(p.velocity.y).toBe(velocity);
    expect(p.frame).toBe(frame);
  },
);

it.each([
  { mode: 0, kind: 0, x: -1.0996158123016357, y: -2.9688174724578857 },
  { mode: 1, kind: 1, x: -0.5177158117294312, y: -2.1468238830566406 },
  { mode: 0, kind: 2, x: -0.8940947651863098, y: -2.413938045501709 },
  { mode: 1, kind: 3, x: -0.5096688866615295, y: -2.1134555339813232 },
])(
  "transforms incremental gravity mode $kind with rotated scaling mode $mode",
  ({ mode, kind, x, y }) => {
    const s = prewarmed(constant(2), 10);
    s.autoRandomSeed = false;
    s.randomSeed = 609;
    s.scalingMode = mode;
    const gravity = keyedCurve(
      1,
      curveKey(0, 0.5),
      curveKey(1, Math.fround(0.8)),
    );
    const lower = keyedCurve(
      1,
      curveKey(0, Math.fround(0.2)),
      curveKey(1, Math.fround(0.6)),
    );
    s.InitialModule.gravityModifier = [
      constant(Math.fround(0.8)),
      gravity,
      betweenCurves(lower, gravity),
      randomRange(0.5, Math.fround(0.8)),
    ][kind];
    const node = emitter(vec(), vec(0, 0, 30));
    const parent = emitter(vec(), vec(0, 0, -15));
    parent.local.scale = vec(150, 75, 100);
    node.local.scale = vec(2, Math.fround(1.8), 1);
    node.world = world(node.local, world(parent.local));
    const sim = createParticleEmitter(node, bindWeather(s));
    for (const dt of [1 / 60, 0.02, 0.03]) sim.advanceTime(dt);
    expect(sim.frame.particles[0].velocity).toEqual(vec(x, y));
  },
);

// Simulate stops and clears at 0xAD3A15 when 0xAC8EAD rejects the far
// endpoint. The outer Play (0xACF1E5–0xACF1F0) re-enables emission on
// the active object, keeping the phase of 24 set at 0xAC8E39.
it("aborts an imprecise prewarm and resumes ordinary emission at the wrapped start", () => {
  const s = prewarmedBurst(50, 1, 609);
  s.lengthInSec = 100;
  s.InitialModule.startLifetime = constant(1048576);
  const sim = createParticleEmitter(emitter(), bindWeather(s));
  expect(sim.frame.particles).toHaveLength(0);
  sim.advanceTime(1 / 60);
  expect(sim.frame.particles).toHaveLength(0);
  sim.advanceTime(27);
  expect(sim.frame.particles).toHaveLength(1);
  expect(sim.frame.particles[0].agePercent).toBe(9.583744395058602e-5);
});

// At 0xAC8E0B ceilf(4e9 / 1.5) exceeds int32. The converted cycle
// count gives a start of -7221225472 and a signed remainder of -1.
it("resumes from the negative phase after a prewarm cycle overflow", () => {
  const s = prewarmedBurst(0, 1, 609);
  s.InitialModule.maxNumParticles = 3;
  s.lengthInSec = 1.5;
  s.InitialModule.startLifetime = constant(4_000_000_000);
  const sim = burst(bindWeather(s));
  expect(sim.particles).toHaveLength(0);
  sim.advanceTime(0.5);
  expect(sim.particles).toHaveLength(0);
  sim.advanceTime(0.6);
  expect(sim.particles).toHaveLength(1);
  expect(sim.particles[0].agePercent).toBe(2.3684201266860327e-9);
});

it("rounds the minimum prewarm speed before dividing the lifetime", () => {
  const s = prewarmedBurst(0.74, 1, 609);
  s.simulationSpeed = Math.fround(0.0006);
  s.InitialModule.startLifetime = constant(0.611110508441925);
  const sim = burst(bindWeather(s));
  expect(sim.particles).toHaveLength(0);
  sim.advanceTime(1 / 60);
  expect(sim.particles[0].agePercent).toBe(2.5499267578125);
});

// Update1b (0xAD7738) checks the selected fixed step. Even a 5 us
// prewarm delta is added to the next regular update in this case.
it("carries a sub-threshold fixed prewarm delta into the first frame", () => {
  const s = prewarmed(constant(70000), 10);
  s.simulationSpeed = Math.fround(0.00005);
  s.InitialModule.startLifetime = constant(Math.fround(0.0001));
  const sim = burst(bindWeather(s));
  expect(sim.particles).toHaveLength(0);
  sim.advanceTime(0.25);
  expect(sim.particles).toHaveLength(1);
  expect(sim.particles[0].agePercent).toBe(3.233659267425537);
});

// VelocityModule::UpdateProcedural (0xF81027) samples one float below
// the 0.8f key when it converts the stored 80% back to normalized time.
it("samples procedural velocity from the stored age at a stepped key", () => {
  const s = prewarmedBurst(0.21, 1, 609);
  s.InitialModule.startLifetime = constant(
    Math.fround(30 * Math.fround(0.0333333)),
  );
  s.VelocityModule = localVelocity(
    linearRamp(0),
    steppedCurve(0.8),
    linearRamp(0),
  );
  s.UVModule = speedSheet(4, 10);
  const p = burst(bindWeather(s)).particles[0];
  expect(p.agePercent).toBe(80);
  expect(p.velocity.y).toBe(0);
  expect(p.frame).toBe(0);
});

// PC 2801, 0xACEBA0. Repeating the second particle's age keeps the size
// sampler above the coincident keys until the first particle hits them.
it("pads the last prewarm group before sampling size", () => {
  const s = prewarmedBurst(0.91, 2, 1);
  s.InitialModule.startLifetime = randomRange(0.125, 1);
  s.SizeModule = {
    curve: clampedJump(1, 0.11603192239999771),
    y: constant(1),
    separateAxes: false,
  };
  const sim = burst(bindWeather(s));
  expect(sim.particles.map((p) => p.sizeX)).toEqual([0, 2]);
  sim.advanceTime(0.016);
  expect(sim.particles[0]).toMatchObject({ sizeX: 2, sizeY: 1 });
});

it("integrates signed rotation and constant local force during prewarm", () => {
  const s = prewarmed(constant(2), 4);
  s.InitialModule.startRotation = constant(2);
  s.InitialModule.randomizeRotationDirection = 1;
  s.RotationModule = {
    separateAxes: false,
    x: constant(0),
    y: constant(0),
    curve: linearRamp(12),
  };
  s.ForceModule = {
    inWorldSpace: false,
    randomizePerFrame: false,
    x: constant(0),
    y: constant(0),
    z: constant(4),
  };
  const p = burst(s).particles[0];
  expect(p.rotation).toBeCloseTo(-3.5, 4);
  expect(p.position.z).toBeCloseTo(0.5, 4);
  expect(p.velocity.z).toBeCloseTo(2, 4);
});

// Update1Incremental (0xAD6F40) consumes 26 long steps then 144 fixed steps.
it.each([0, 1])(
  "takes larger steps in a ten-second prewarm in space %i",
  (space) => {
    const s = prewarmed(linearRamp(10), 128);
    s.moveWithTransform = space;
    s.lengthInSec = 5;
    s.InitialModule.startLifetime = constant(10);
    expect(unsupportedModule(s)).toBeUndefined();
    expect(burst(s).particles.filter((p) => p.alive)).toHaveLength(51);
  },
);

it("retains the one-second prewarm step until the last five seconds", () => {
  const s = prewarmed(linearRamp(10), 128);
  s.lengthInSec = 5;
  s.InitialModule.startLifetime = constant(15);
  expect(burst(s).particles).toHaveLength(85);
});

// ParticleSystem::Play (0xACF090) skips CalculateStartDelay on prewarm.
it("does not subtract start delay from a looping prewarm", () => {
  const s = prewarmed(constant(8), 16);
  s.startDelay = constant(0.5);
  expect(unsupportedModule(s)).toBeUndefined();
  expect(burst(s).particles.filter((p) => p.alive)).toHaveLength(7);
});

// avg_50_sunlight_01 / xx, with the lifetime fixed at the upper endpoint.
it("keeps the two three-particle records at the start of sunlight prewarm", () => {
  const s = prewarmed(constant(15), 1000);
  s.lengthInSec = 5;
  s.InitialModule.startLifetime = constant(10);
  const live = burst(s).particles.filter((p) => p.alive);
  expect(live).toHaveLength(149);
  expect(live.slice(0, 6).map((p) => Math.round(p.agePercent * 10))).toEqual([
    980, 987, 993, 960, 967, 973,
  ]);
});

// avg_snowstorm_01 / chenai_da (2). Keep the five-key rate and the
// 1.5 s prewarm, fixing lifetime at its upper bound to isolate emission.
it("keeps the snowstorm birth on frame 2758 at 50 fps", () => {
  const s = prewarmed(
    keyedCurve(
      100,
      curveKey(0, 0.41147613525390625),
      curveKey(0.19290891289710999, 0.29547548294067383, -1.5631318092346191),
      curveKey(0.5047537088394165, 0.28983449935913086),
      curveKey(0.7551270723342896, 0.20821034908294678, 0.9103057384490967),
      curveKey(1, 0.4002113342285156),
    ),
    1000,
  );
  s.lengthInSec = 10;
  s.InitialModule.startLifetime = constant(1.5);
  const system = burst(bindWeather(s));
  const dt = 1 / 50;
  for (let i = 0; i < 2755; i++) system.advanceTime(dt);
  // StartParticles (0xAD5A00), frames 2756 through 2760.
  const births = Array.from({ length: 5 }, () => {
    system.advanceTime(dt);
    return system.particles.filter(
      (p) => p.alive && p.agePercent < (100 * dt) / 1.5,
    ).length;
  });
  expect(births).toEqual([0, 1, 1, 0, 1]);
});

// avg_043_yanchen_01 / smoke_02 (1), PC 2801 with automatic seeding disabled.
it("keeps the oldest 18 dust births before culling expired particles", () => {
  const s = prewarmed(
    keyedCurve(
      9,
      curveKey(0, 0.9051742553710938, 0.47739526629447937),
      curveKey(0.3950357437133789, 1, -0.19840480387210846),
      curveKey(1, 0.8228217363357544, 0),
    ),
    18,
  );
  s.lengthInSec = 5;
  s.autoRandomSeed = false;
  s.randomSeed = 609;
  s.InitialModule.size3D = false;
  s.InitialModule.startLifetime = randomRange(3, 2);
  expect(unsupportedModule(s)).toBeUndefined();
  const system = burst(s);
  expect(system.particles).toHaveLength(16);
  system.advanceTime(1 / 60);
  const live = system.particles.filter((p) => p.alive);
  const ages = live.map((p) => p.agePercent / 100 / p.inverseLifetime);
  expect.soft(live).toHaveLength(14);
  expect(Math.min(...ages)).toBeCloseTo(0.85701, 5);
});

// InitialModule::GenerateProcedural (0xB0EBA0) normalizes remaining lifetime
// before subtracting from one. A single float step changes the expiry tick.
it("releases the boundary lane on the second frame after prewarm", () => {
  const s = prewarmed(constant(120), 11);
  s.InitialModule.startLifetime = constant(2);
  const system = burst(s);
  const active = () => system.particles.filter((p) => p.alive);
  expect(active()).toHaveLength(11);
  expect.soft(active()[10].agePercent).toBe(Math.fround(96.66657257080078));
  system.advanceTime(1 / 30);
  expect(active()).toHaveLength(11);
  system.advanceTime(1 / 30);
  expect.soft(active()).toHaveLength(10);
  expect.soft(active()[2].agePercent).toBeCloseTo(1.2499993, 5);
});

it("keeps the last slot occupied at exactly 100% after two 25 ms steps", () => {
  const s = prewarmed(constant(20), 1);
  s.InitialModule.startLifetime = constant(Math.fround(0.07));
  // 0xB0F1E0 uses RCPPS and two corrections for the procedural inverse.
  const system = burst(bindWeather(s));
  system.advanceTime(0.025);
  system.advanceTime(0.025);
  expect(system.particles[0].agePercent).toBe(100);
  system.advanceTime(0.025);
  expect(system.particles.filter((p) => p.alive)).toHaveLength(0);
});

// CurvesSupportProcedural (0xAC9F70) also checks the infinity modes
// when a velocity curve ends before normalized time 1.
it.each([
  { post: 2, survivors: 0 },
  { post: 1, survivors: 2 },
  { post: 0, survivors: 2 },
])(
  "prewarms a partial velocity curve with post-infinity $post",
  ({ post, survivors }) => {
    const s = prewarmed(constant(8), 2);
    s.InitialModule.startLifetime = linearRamp(1);
    const y = linearRamp(12);
    y.maxCurve.m_Curve[1].time = 0.5;
    y.maxCurve.m_PostInfinity = post;
    s.VelocityModule = localVelocity(linearRamp(0), y, linearRamp(0));
    expect(unsupportedModule(s)).toBeUndefined();
    expect(burst(s).particles.filter((p) => p.alive)).toHaveLength(survivors);
  },
);

it.each([
  { start: 0.25, survivors: 2 },
  { start: 0, survivors: 0 },
])(
  "checks the lower rotation curve's looping prefix at $start",
  ({ start, survivors }) => {
    const s = prewarmed(constant(8), 2);
    s.InitialModule.startLifetime = linearRamp(1);
    const minCurve = linearRamp(1).maxCurve;
    minCurve.m_Curve[0].time = start;
    minCurve.m_PreInfinity = 1;
    s.RotationModule = {
      separateAxes: false,
      x: constant(0),
      y: constant(0),
      curve: { ...linearRamp(1), minMaxState: 2, minCurve },
    };
    expect(unsupportedModule(s)).toBeUndefined();
    expect(burst(s).particles.filter((p) => p.alive)).toHaveLength(survivors);
  },
);

it("reserves no continuous slots for a disabled rate alongside a burst", () => {
  const s = localBurst();
  s.InitialModule.maxNumParticles = 8;
  s.EmissionModule.rateOverTime = {
    ...constant(0),
    minMaxState: 3,
    minScalar: 100,
  };
  const vertices = () => particleFixture(emitter(), s, billboard).vertexCount;
  expect.soft(vertices()).toBe(4);
  s.looping = s.prewarm = true;
  expect(vertices()).toBe(32);
});

// ComputePrewarmStartParameters (0xAC8CC0) rounds 7.5 / 0.06f to 125
// before ceilf. Check both endpoints of the burst interval.
it.each([
  { end: false, count: 83 },
  { end: true, count: 124 },
])(
  "starts prewarm at phase zero with burst at end = $end",
  ({ end, count }) => {
    const s = prewarmed(constant(0), 200);
    s.lengthInSec = Math.fround(0.06);
    s.InitialModule.startLifetime = constant(7.5);
    s.EmissionModule.m_Bursts = localBurst().EmissionModule.m_Bursts;
    s.EmissionModule.m_Bursts[0].time = end ? s.lengthInSec : 0;
    expect(unsupportedModule(s)).toBeUndefined();
    expect(burst(s).particles.filter((p) => p.alive)).toHaveLength(count);
  },
);

// Play (0xACF090) tests prewarm before testing looping.
it("skips start delay even when prewarm is set on a non-looping emitter", () => {
  const s = localBurst();
  s.prewarm = true;
  s.startDelay = constant(0.5);
  expect(unsupportedModule(s)).toBeUndefined();
  const system = burst(s);
  expect(system.particles).toHaveLength(0);
  system.advanceTime(0.016);
  expect(system.particles).toHaveLength(1);
});

// FindMinMaxIntegrated (0xACC7E0) uses the generic polynomial curve
// for five keys. Its last segment extends to 1.01f (0x4908B0).
it("sorts by the full integrated bounds of a five-key Z velocity curve", () => {
  const z = linearRamp(10);
  const key = z.maxCurve.m_Curve[0];
  z.maxCurve.m_Curve = [0, 0.25, 0.5, 0.75, 1].map((time) => ({
    ...key,
    time,
    value: time,
  }));
  const s = localBurst();
  s.VelocityModule = localVelocity(linearRamp(0), linearRamp(0), z);
  expect(unsupportedModule(s)).toBeUndefined();
  const { advance, order } = drawBesideMesh(
    particleFixture(emitter(), s, billboard),
  );
  advance(0.016);
  expect(order(252)).toEqual(["particles", "mesh"]);
  expect(proceduralBoundsCenter(s)?.z).toBeCloseTo(2.55025, 4);
});

// ComputePrewarmStartParameters (0xAC8CC0) takes the upper bound from
// FindMinMax (0xACC4B0). A stepped polynomial ends at its left value.
it("excludes a terminal lifetime jump from the prewarm span", () => {
  const s = prewarmed(constant(16), 4);
  const life = linearRamp(1);
  const [a, b] = life.maxCurve.m_Curve;
  Object.assign(a, { value: 0.25, inSlope: 0, outSlope: Infinity });
  b.inSlope = b.outSlope = 0;
  s.InitialModule.startLifetime = life;
  expect(unsupportedModule(s)).toBeUndefined();
  expect.soft(curveRange(life)).toEqual([0.25, 0.25]);
  const system = burst(s);
  expect.soft(system.particles.filter((p) => p.alive)).toHaveLength(3);
  system.advanceTime(0.016);
  const live = system.particles.filter((p) => p.alive);
  expect(live.map((p) => Math.round(p.agePercent * 10))).toEqual([
    814, 564, 314, 64,
  ]);
});

// FindMinMax (0xACC4B0) stops at the last key even when the Hermite
// coefficient builder (0x48A9C0) had to widen the segment to 0.0001f.
it("prewarms from the reachable part of a short final lifetime segment", () => {
  const s = prewarmed(constant(16), 4);
  const life = linearRamp(1);
  life.maxCurve.m_Curve = [0, Math.fround(0.99999), 1].map((time) => ({
    time,
    value: time === 1 ? 1 : 0.25,
    inSlope: 0,
    outSlope: 0,
    weightedMode: 0,
  }));
  s.InitialModule.startLifetime = life;
  expect(unsupportedModule(s)).toBeUndefined();
  expect.soft(curveRange(life)[1]).toBeCloseTo(0.27105504, 6);
  expect.soft(sample(life, 1)).toBeCloseTo(0.27105504, 6);
  expect.soft(curveIntegral(life, 1, 0)).toBeCloseTo(0.25000007, 7);
  const live = burst(s).particles.filter((p) => p.alive);
  expect(live.map((p) => Math.round(p.agePercent * 100))).toEqual([
    8167, 5667, 3167, 667,
  ]);
});

// FindMinMax (0xAC7B10) visits the initial key, derivative roots and
// segment ends. A jump followed by a straight descent has no root at zero.
it("excludes an interior lifetime jump followed by a nonzero slope", () => {
  const s = prewarmed(constant(16), 4);
  const life = linearRamp(1);
  const [first, last] = life.maxCurve.m_Curve;
  const down = { ...last, inSlope: -1, outSlope: -1 };
  life.maxCurve.m_Curve = [
    { ...first, value: 0.25, outSlope: Infinity },
    { ...down, time: 0.5 },
    { ...down, value: 0.5 },
  ];
  s.InitialModule.startLifetime = life;
  expect(unsupportedModule(s)).toBeUndefined();
  expect.soft(curveRange(life)).toEqual([0.25, 0.5]);
  expect(burst(s).particles.filter((p) => p.alive)).toHaveLength(4);
});

// Torappu writes signed infinities as JSON strings. The coefficient
// builder (0x48A9C0) gives a positive infinity precedence over a negative.
it.each([
  { outgoing: "-Infinity", incoming: 0, held: 1 },
  { outgoing: 0, incoming: -Infinity, held: 1 },
  { outgoing: "-Infinity", incoming: "Infinity", held: 0.25 },
] as const)(
  "holds the correct endpoint for slopes $outgoing and $incoming",
  ({ outgoing, incoming, held }) => {
    const life = linearRamp(1);
    const [first, last] = life.maxCurve.m_Curve;
    first.value = 0.25;
    first.outSlope = outgoing;
    last.inSlope = incoming;
    expect.soft(sample(life, 0)).toBe(held);
    expect.soft(sample(life, 0.25)).toBe(held);
    expect.soft(curveIntegral(life, 0.25, 0)).toBe(held * 0.25);
    expect.soft(curveRange(life)).toEqual([0.25, held]);
    const s = prewarmed(constant(16), 4);
    s.InitialModule.startLifetime = life;
    expect(unsupportedModule(s)).toBeUndefined();
    expect(burst(s).particles.filter((p) => p.alive)).toHaveLength(
      held === 1 ? 4 : 3,
    );
  },
);

function drawTimedEffect(
  system: ParticleSystem,
  {
    kind,
    delayMs = 0,
    fadeMs = 0,
    nodeDelay = 0,
  }: {
    kind: "background" | "battle";
    delayMs?: number;
    fadeMs?: number;
    nodeDelay?: number;
  },
) {
  const url = `https://test.invalid/${kind}/timed.avgfx.tar`;
  const asset: EffectAsset = {
    durationMs: 1000,
    fadeType: 2,
    itemEnabled: true,
    fadeSystems: new Set([system]),
    meshes: new Map(),
    textures: new Map(),
    masks: new Map(),
    ranks: new Map([[0, 0]]),
    destroy() {},
    nodes: [
      {
        name: "root",
        parent: -1,
        active: true,
        local: emitter().local,
        delay: 0,
        draws: [],
      },
      {
        name: "emitter",
        parent: 0,
        active: true,
        local: emitter().local,
        delay: nodeDelay,
        particle: { mode: "simulate", system },
        draws: [billboardDraw()],
      },
    ],
  };
  Assets.cache.set(url, asset);
  const layers = new LayerGraph();
  layers.attach(new Container());
  const view = new BattleEffectView(layers);
  onTestFinished(() => {
    view.clear();
    layers.world.destroy({ children: true });
    Assets.cache.remove(url);
  });
  view.show({
    url,
    kind,
    fade: fadeMs > 0,
    fadeMs,
    x: 0,
    y: 0,
    rotationX: 0,
    rotationY: 0,
    rotationZ: 0,
    layer: 1,
    durationMs: 0,
    delayMs,
  });
  return (ms: number, timeScale = 1) => {
    view.advanceTime(ms, timeScale);
    const mesh = layers.battleEffects.children[0]?.children[0] as
      Mesh | undefined;
    if (!mesh?.visible) return 0;
    // These unit-scale billboards are centered at the origin. Unused
    // quads are collapsed to zero after the last live particle.
    const positions = mesh.geometry.getBuffer("aPosition").data;
    let count = 0;
    for (let i = 0; i < positions.length; i += 8) {
      if (positions[i] !== 0) count++;
    }
    return count;
  };
}

// Normal DOTween Update precedes BeginUpdateAll (UnityPlayer 0xAC76F0).
// The outer command delay never shortens the particle frame.
it.each([
  { kind: "battle", delayMs: 250, internalDelay: 0 },
  { kind: "background", delayMs: 242.1875, internalDelay: 1 / 64 },
] as const)(
  "advances particles for the full $kind activation frame after $delayMs ms",
  ({ kind, delayMs, internalDelay }) => {
    const s = localBurst();
    s.startDelay = constant(internalDelay);
    const advance = drawTimedEffect(s, { kind, delayMs });
    for (let i = 0; i < 7; i++) expect(advance(31.25)).toBe(0);
    expect(advance(31.25)).toBe(1);
  },
);

// FxDelay.OnEnable registers Invoke using the activation frame's clock.
it("starts FxDelay when the delayed Effect is instantiated", () => {
  const advance = drawTimedEffect(localBurst(), {
    kind: "battle",
    delayMs: 250,
    nodeDelay: 1 / 64,
  });
  for (let i = 0; i < 8; i++) expect(advance(31.25)).toBe(0);
  expect(advance(31.25)).toBe(1);
});

// _ProcessTween (0x184302DB0) starts a new ScaledStopwatch at activation.
// Model an initial read at the reset tick, then a 50 ms clock increment.
it("starts the BgEffect TWEEN emission cap at the activation callback", () => {
  const s = localBurst();
  s.InitialModule.maxNumParticles = 1000;
  s.EmissionModule.rateOverTime = constant(500);
  s.EmissionModule.m_Bursts = [];
  const advance = drawTimedEffect(s, { kind: "background", fadeMs: 1000 });
  expect([advance(50), advance(50)]).toEqual([0, 7]);
});

function rainEmitter(rate: number) {
  const s = localBurst();
  s.looping = true;
  s.InitialModule.maxNumParticles = 1000;
  s.EmissionModule.rateOverTime = constant(rate);
  s.EmissionModule.m_Bursts = [];
  return s;
}

// The check at 0x184246C8A skips _ProcessTimescale outside battle.
// Both avg_rain_02 emitters use scaled time. The resource kind alone
// does not imply that the scene contains a BattleController.
it.each([
  { kind: "background", rate: 150, ms: 400, count: 49 },
  { kind: "background", rate: 20, ms: 400, count: 6 },
  { kind: "background", rate: 150, ms: 1000, count: 49 },
  { kind: "background", rate: 20, ms: 1000, count: 6 },
  { kind: "battle", rate: 150, ms: 500, count: 49 },
] as const)(
  "keeps the prefab clock for active $kind particles at $rate/s over $ms ms",
  ({ kind, rate, ms, count }) => {
    const advance = drawTimedEffect(rainEmitter(rate), { kind });
    expect(advance(ms)).toBe(count);
  },
);

it.each([false, true])(
  "keeps the particle clock independent of paused tweens (useUnscaledTime=%s)",
  (useUnscaledTime) => {
    const system = rainEmitter(150);
    system.useUnscaledTime = useUnscaledTime;
    const advance = drawTimedEffect(system, { kind: "background" });
    expect(advance(16)).toBe(2);
    expect(advance(500, 0)).toBe(useUnscaledTime ? 77 : 2);
  },
);

it("floors unscaled particle frames at 10 µs even when the scene is paused", () => {
  const system = rainEmitter(250000);
  system.useUnscaledTime = true;
  const advance = drawTimedEffect(system, { kind: "background" });
  expect(advance(0.01)).toBe(2);
  expect(advance(0.0005, 0)).toBe(5);
});

it("keeps FxDelay on the scaled clock of a paused or accelerated scene", () => {
  const system = rainEmitter(150);
  system.useUnscaledTime = true;
  const advance = drawTimedEffect(system, {
    kind: "background",
    nodeDelay: 0.125,
  });
  expect(advance(16)).toBe(0);
  expect(advance(1000, 0)).toBe(0);
  expect(advance(125, 0.5)).toBe(0);
  expect(advance(31.25, 2)).toBe(4);
});

it("keeps the command delay scaled when the particle clock is unscaled", () => {
  const system = rainEmitter(150);
  system.useUnscaledTime = true;
  const advance = drawTimedEffect(system, {
    kind: "background",
    delayMs: 500,
  });
  expect(advance(1000)).toBe(0);
  expect(advance(500)).toBe(75);
});

it("keeps an explicitly unscaled system on its clock after the first frame", () => {
  const system = rainEmitter(150);
  system.useUnscaledTime = true;
  const advance = drawTimedEffect(system, { kind: "background" });
  expect(advance(16)).toBe(2);
  expect(advance(500)).toBe(77);
});

it.each([
  { useUnscaledTime: false, count: 49 },
  { useUnscaledTime: true, count: 149 },
])(
  "preserves useUnscaledTime=$useUnscaledTime on a child waiting for FxDelay",
  ({ useUnscaledTime, count }) => {
    const system = rainEmitter(150);
    system.useUnscaledTime = useUnscaledTime;
    const advance = drawTimedEffect(system, {
      kind: "background",
      nodeDelay: 0.5,
    });
    expect(advance(16)).toBe(0);
    expect(advance(1000)).toBe(0);
    expect(advance(1000)).toBe(count);
  },
);

// Invoke (UnityPlayer 0x355560, 0x3583D0) compares double scaled time to
// the registration time plus the float delay. Created on frame one.
it.each([
  { delay: 0.2, ms: 50, firstVisibleFrame: 6 },
  { delay: 1, ms: 1000 / 60, firstVisibleFrame: 61 },
])(
  "reveals FxDelay at the scaled-time deadline for $delay s",
  ({ delay, ms, firstVisibleFrame }) => {
    const advance = drawTimedEffect(localBurst(), {
      kind: "background",
      nodeDelay: delay,
    });
    for (let i = 1; i < firstVisibleFrame; i++) expect(advance(ms)).toBe(0);
    expect(advance(ms)).toBe(1);
  },
);

// $eb_sunlight_l uses a 3 s TWEEN and a 1000-particle limit. Use a
// higher rate here to make the cap observable on the 900 ms tick.
it("truncates the single-precision SmoothStep cap on the 900 ms tick", () => {
  const s = localBurst();
  s.looping = true;
  s.InitialModule.maxNumParticles = 1000;
  s.EmissionModule.rateOverTime = constant(500);
  s.EmissionModule.m_Bursts = [];
  const advance = drawTimedEffect(s, { kind: "background", fadeMs: 3000 });
  expect(advance(16)).toBe(0);
  for (let i = 0; i < 8; i++) advance(100);
  expect(advance(100)).toBe(215);
});
