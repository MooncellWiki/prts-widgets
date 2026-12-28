import { Assets, Container, type Mesh } from "pixi.js";
import { expect, it, onTestFinished, vi } from "vitest";

import {
  LayerGraph,
  setSceneDepth,
} from "@/widgets/StoryPlayer/engine/rendering/core/LayerGraph";
import { propertyId } from "@/widgets/StoryPlayer/engine/rendering/effects/animation";
import type { EffectAsset } from "@/widgets/StoryPlayer/engine/rendering/effects/effectAsset";
import { instantiateEffect } from "@/widgets/StoryPlayer/engine/rendering/effects/effectInstance";
import { readEffectPrefab } from "@/widgets/StoryPlayer/engine/rendering/effects/effectPrefab";
import { createEffectSimulation } from "@/widgets/StoryPlayer/engine/rendering/effects/effectSimulation";
import { geometryBatch } from "@/widgets/StoryPlayer/engine/rendering/effects/material";
import { proceduralBoundsCenter } from "@/widgets/StoryPlayer/engine/rendering/effects/particleBounds";
import {
  curveIntegral,
  curveRange,
} from "@/widgets/StoryPlayer/engine/rendering/effects/particleCurveRange";
import { createParticleEmitter } from "@/widgets/StoryPlayer/engine/rendering/effects/particleEmitter";
import {
  sample,
  unsupportedModule,
  type ColorCurve,
  type Curve,
  type ParticleSystem,
} from "@/widgets/StoryPlayer/engine/rendering/effects/particleModules";
import * as noise from "@/widgets/StoryPlayer/engine/rendering/effects/particleNoise";
import { createParticleSystem } from "@/widgets/StoryPlayer/engine/rendering/effects/particleSystem";
import { createParticleRenderer } from "@/widgets/StoryPlayer/engine/rendering/effects/particleSystemRenderer";
import {
  euler,
  vec,
  world,
} from "@/widgets/StoryPlayer/engine/rendering/effects/transform";
import { BattleEffectView } from "@/widgets/StoryPlayer/engine/rendering/panels/BattleEffectView";
import type { BattleEffectInput } from "@/widgets/StoryPlayer/engine/types";

function constant(scalar: number): Curve {
  return {
    minMaxState: 0,
    scalar,
    minScalar: scalar,
    maxCurve: { m_Curve: [] },
  };
}

// A zero-angle cone at the origin moves at one unit per second along Z.
// The linear alpha ramp is quantized to a Color32 before material tinting.
function burstSettings(): ParticleSystem {
  const origin = { x: 0, y: 0, z: 0 };
  const white = { r: 1, g: 1, b: 1, a: 1 };
  return {
    lengthInSec: 1,
    looping: false,
    prewarm: false,
    playOnAwake: true,
    simulationSpeed: 1,
    startDelay: constant(0),
    moveWithTransform: 1,
    emitterVelocityMode: 0,
    scalingMode: 1,
    InitialModule: {
      maxNumParticles: 1,
      customEmitterVelocity: origin,
      size3D: false,
      startSizeY: constant(1),
      rotation3D: false,
      startRotationX: constant(0),
      startRotationY: constant(0),
      startRotation: constant(0),
      randomizeRotationDirection: 0,
      gravityModifier: constant(0),
      startLifetime: constant(0.04),
      startSize: constant(1),
      startSpeed: constant(1),
      startColor: { minMaxState: 0, minColor: white, maxColor: white },
    },
    EmissionModule: {
      rateOverTime: constant(0),
      rateOverDistance: constant(0),
      m_Bursts: [
        { time: 0, countCurve: constant(1), cycleCount: 1, probability: 1 },
      ],
    },
    ShapeModule: {
      type: 4,
      length: 0,
      angle: 0,
      radius: { value: 0 },
      radiusThickness: 1,
      arc: { value: 360, mode: 0, spread: 0 },
      m_Position: origin,
      m_Rotation: origin,
      m_Scale: { x: 1, y: 1, z: 1 },
      m_Texture: null,
      alignToDirection: false,
      randomDirectionAmount: 0,
      sphericalDirectionAmount: 0,
      randomPositionAmount: 0,
    },
    ColorModule: {
      gradient: {
        minMaxState: 1,
        maxGradient: {
          m_Mode: 0,
          m_NumColorKeys: 1,
          m_NumAlphaKeys: 2,
          key0: { ...white, a: 0 },
          key1: white,
          ctime0: 0,
          atime0: 0,
          atime1: 65535,
        },
      },
    },
  };
}

function burst(settings = burstSettings()) {
  return createParticleSystem(settings, () => ({
    position: vec(),
    transformVector: (v) => v,
    rotate: (v) => v,
  }));
}

function emitter(position = vec(), angles = vec()) {
  const local = { position, rotation: euler(angles), scale: vec(1, 1, 1) };
  return { local, world: world(local), visible: true };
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
    settings.NoiseModule = {
      quality: 2,
      octaves: 1,
      separateAxes: false,
      remapEnabled: false,
      strength: constant(1),
      frequency: 1,
      damping: false,
      scrollSpeed: speed,
      positionAmount: constant(1),
      rotationAmount: constant(0),
      sizeAmount: constant(0),
    };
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
  const random = vi.spyOn(Math, "random").mockReturnValue(0.5);
  onTestFinished(() => random.mockRestore());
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
  const random = vi.spyOn(Math, "random").mockReturnValue(0);
  onTestFinished(() => random.mockRestore());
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
  const random = vi.spyOn(Math, "random").mockReturnValue(0);
  onTestFinished(() => random.mockRestore());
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
    // One system seed, then azimuth and radius for (+X, +Y, -X).
    const random = vi.spyOn(Math, "random");
    for (const value of [0, 0, 0, 0.25, 0, 0.5, 0])
      random.mockReturnValueOnce(value);
    onTestFinished(() => random.mockRestore());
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
  node.visible = false;
  advance(0.02);
  node.visible = true;
  advance(0.005);
  expect(batch.mesh.visible).toBe(false);
  advance(0.01);
  expect(batch.mesh.visible).toBe(true);
  expect(order()).toEqual(["mesh", "particles"]);
});

function localBurst() {
  const s = burstSettings();
  delete s.ShapeModule;
  delete s.ColorModule;
  s.moveWithTransform = 0;
  s.InitialModule.startLifetime = constant(1);
  s.InitialModule.startSpeed = constant(0);
  s.InitialModule.size3D = true;
  s.InitialModule.startSize = constant(2);
  return s;
}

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
  node.visible = false;
  draw.advance(0.016);
  node.world = emitter(vec(90)).world;
  node.visible = true;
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

it("mirrors local billboard U coordinates when flip X is certain", () => {
  // 0xEA8E10 -> 0xED1170 -> 0xED1490.
  const renderer = { ...billboard, m_RenderAlignment: 2, m_Flip: vec(1) };
  const draw = drawParticle(emitter(), localBurst(), renderer);
  draw.advance(0.016);
  expect(Array.from(draw.batch.mesh.geometry.uvs)).toEqual([
    1, 1, 0, 1, 0, 0, 1, 0,
  ]);
});

it("keeps a surviving stretch particle's UV flips when it changes slots", () => {
  const s = localBurst();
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
  const random = vi.spyOn(Math, "random").mockReturnValue(0.9);
  onTestFinished(() => random.mockRestore());
  // Noise seed, two lifetimes, then a U/V pair for each particle.
  for (const r of [0, 0, 0.9, 0.1, 0.9, 0.9, 0.1])
    random.mockReturnValueOnce(r);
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
  const s = localBurst();
  s.moveWithTransform = 1;
  s.startDelay = constant(0.03);
  s.NoiseModule = {
    quality: 2,
    octaves: 1,
    separateAxes: false,
    remapEnabled: false,
    strength: constant(1),
    frequency: 0.5,
    damping: true,
    scrollSpeed: constant(0),
    positionAmount: constant(1),
    rotationAmount: constant(0),
    sizeAmount: constant(0),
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
  const random = vi.spyOn(Math, "random").mockReturnValue(195 / 0x100000000);
  onTestFinished(() => random.mockRestore());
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
  const s = localBurst();
  s.InitialModule.maxNumParticles = 2;
  s.EmissionModule.m_Bursts[0].countCurve = constant(2);
  s.InitialModule.randomizeRotationDirection = 0.5;
  s.InitialModule.startRotation = constant(1);
  s.InitialModule.rotation3D = true;
  s.InitialModule.startRotationX = constant(0.5);
  const random = vi.spyOn(Math, "random").mockReturnValue(0.75);
  onTestFinished(() => random.mockRestore());
  random.mockReturnValueOnce(0).mockReturnValueOnce(0.25);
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
  // Noise seed, then the arc, radius and depth samples from PC 2801.
  const random = vi.spyOn(Math, "random");
  onTestFinished(() => random.mockRestore());
  for (const r of [0, 0.36893897, 0.77185878, 0.3852704])
    random.mockReturnValueOnce(r);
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
    const draw = drawParticle(node, s, { ...billboard, m_SortMode });
    const random = vi.spyOn(Math, "random").mockReturnValue(0);
    onTestFinished(() => random.mockRestore());
    // Size identifies the particles at (0, 1, 0.25) and (1, 0, 0.75).
    for (const r of [0, 0, 0.25, 0, 0.25, 0.9, 0, 0, 0.75])
      random.mockReturnValueOnce(r);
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
    const draw = drawParticle(emitter(), s, { ...billboard, m_SortMode: mode });
    const random = vi.spyOn(Math, "random");
    onTestFinished(() => random.mockRestore());
    // One seed, then lifetime and size per particle. All three share a birth time.
    for (const r of [0, 0.5, 0, 0.75, 0.5, 0.25, 0.25])
      random.mockReturnValueOnce(r);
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
  const draw = drawParticle(emitter(), s, { ...billboard, m_SortMode });
  const random = vi.spyOn(Math, "random").mockReturnValue(0);
  onTestFinished(() => random.mockRestore());
  random.mockReturnValueOnce(0); // Noise seed
  for (let i = 0; i < count; i++) {
    if (alternateLifetimes) random.mockReturnValueOnce((i % 2) / 2);
    random.mockReturnValueOnce(i / count);
  }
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
  { z: 0, length: 1e-6 }, // Both depths round to the same float at the canvas.
  { z: -10000, length: 0.25 }, // Both are inside the camera's near distance.
])(
  "preserves ties in camera-relative depth at emitter z=$z",
  ({ z, length }) => {
    const s = sortedBurst(2);
    s.ShapeModule = { ...burstSettings().ShapeModule!, type: 8, length };
    const draw = drawParticle(emitter(vec(0, 0, z)), s, {
      ...billboard,
      m_SortMode: 4,
    });
    const random = vi.spyOn(Math, "random");
    onTestFinished(() => random.mockRestore());
    // One seed, then size, azimuth, radius and depth for each particle.
    for (const r of [0, 0, 0, 0, 0.25, 0.5, 0, 0, 0.75])
      random.mockReturnValueOnce(r);
    draw.advance(0.016);
    const p = draw.batch.mesh.geometry.positions;
    expect([p[2] - p[0], p[10] - p[8]]).toEqual([100, 150]);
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
  const draw = drawParticle(emitter(), s, billboard);
  const random = vi.spyOn(Math, "random").mockReturnValue(0.5);
  onTestFinished(() => random.mockRestore());
  // One seed followed by three pairs of lifetime and width samples.
  for (const r of [0, 0, 0, 0.5, 0.25, 0.75, 0.75])
    random.mockReturnValueOnce(r);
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
  const random = vi.spyOn(Math, "random");
  onTestFinished(() => random.mockRestore());
  random.mockReturnValueOnce(0); // Noise seed
  for (const r of [0, 0.75, 0, 0.75, 0, 0.75, 0.75, 0.75, 0, 0.25])
    random.mockReturnValueOnce(r);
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
          clip: {
            m_Name: "activate",
            m_ClipBindingConstant: {
              genericBindings: [
                {
                  typeID: 1,
                  path: propertyId(animateParent ? "gate" : "gate/blade"),
                  attribute: propertyId("m_IsActive"),
                  isPPtrCurve: 0,
                },
              ],
            },
            m_MuscleClip: {
              m_StartTime: 0,
              m_StopTime: 1,
              m_LoopTime: false,
              m_Clip: {
                data: {
                  m_DenseClip: { m_CurveCount: 0 },
                  m_ConstantClip: { data: [] },
                  m_StreamedClip: {
                    curveCount: 1,
                    frames: activation.map(([time, value]) => ({
                      time,
                      keys: [[0, 0, 0, 0, value]],
                    })),
                  },
                },
              },
            },
          },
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
          system,
          draws: [billboardDraw(flip)],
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
  const a = first.nodes[2].particle!;
  const b = second.nodes[2].particle!;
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

// DelayedCallManager::Update (0x3583D0) dispatches the parent at 281.25 ms.
it("starts the child wait when the delayed parent actually becomes active", () => {
  const advance = delayedEmitter({
    parentDelay: 1 / 8,
    activation: [
      [0, 0],
      [1 / 16, 1],
    ],
  });
  expect(advance(0)).toBe(false);
  expect(advance(1 / 16)).toBe(false); // Child enabled under an inactive parent.
  expect(advance(7 / 32)).toBe(false); // Parent callback. Child wait starts now.
  expect(advance(1 / 16)).toBe(false);
  expect(advance(1 / 16)).toBe(true); // Child callback at 406.25 ms.
  expect(advance(1 / 32)).toBe(true);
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

it("waits for the parent, then FxDelay, then the particle start delay", () => {
  const advance = delayedEmitter({ parentDelay: 0.375, startDelay: 6 / 32 });
  expect(advance(0.25)).toBe(false);
  expect(advance(0.125)).toBe(false); // Parent callback starts the child wait.
  expect(advance(5 / 32)).toBe(false); // Child callback leaves 1/32 s of startDelay.
  expect(advance(1 / 32)).toBe(false);
  expect(advance(1 / 64)).toBe(true);
});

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
  { start: 0.1, end: 0.14, age: 2, size: 0 },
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
function bindWeather(system: ParticleSystem) {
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
  const prefab = readEffectPrefab(
    { objects, root, schemaVersion: 1, key: "background/weather" },
    "https://example.org/background/weather.avgfx.tar",
  );
  const bound = prefab.nodes[0].system!;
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
    s.NoiseModule = {
      quality: 2,
      octaves: 1,
      separateAxes: false,
      remapEnabled: false,
      strength: constant(1),
      frequency: 1,
      damping: false,
      scrollSpeed: constant(2),
      positionAmount: constant(1),
      rotationAmount: constant(0),
      sizeAmount: constant(0),
    };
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
    rotate: ({ x, y, z }) => vec(-y, x, z),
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
  { draw: 0.3, expected: 3 },
  { draw: 0.5, expected: 4 },
  { draw: 0.7, expected: 5 },
])(
  "selects equal-width integer burst buckets at $draw",
  ({ draw, expected }) => {
    const s = localBurst();
    s.InitialModule.maxNumParticles = 8;
    s.EmissionModule.m_Bursts[0].countCurve = {
      ...constant(5),
      minMaxState: 3,
      minScalar: 3,
    };
    const system = burst(s);
    const random = vi.spyOn(Math, "random").mockReturnValue(draw);
    onTestFinished(() => random.mockRestore());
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
  const parent = world({ ...emitter().local, scale: vec(2, 1, 1) });
  node.world = world(node.local, parent);
  const draw = drawParticle(node, s, billboard);
  draw.advance(0.016);
  const p = draw.batch.mesh.geometry.positions;
  expect((p[0] + p[4]) / 2).toBeCloseTo(141.4214, 3);
  expect((p[1] + p[5]) / 2).toBeCloseTo(-70.7107, 3);
  // The diagonal of the rotated scale matrix gives 1.5 on X.
  expect(p[2] - p[0]).toBeCloseTo(300, 3);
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
    const s = localBurst();
    s.InitialModule.maxNumParticles = 8;
    s.EmissionModule.m_Bursts.length = count;
    s.EmissionModule.rateOverTime = {
      ...constant(scalar),
      minMaxState: 3,
      minScalar: 100,
    };
    expect(unsupportedModule(s)).toBeUndefined();
    const random = vi.spyOn(Math, "random").mockReturnValue(0.5);
    onTestFinished(() => random.mockRestore());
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
  const random = vi.spyOn(Math, "random").mockReturnValue(0.5);
  onTestFinished(() => random.mockRestore());
  const s = localBurst();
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

it("flips the UVs inside the selected weather tile", () => {
  const s = localBurst();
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

// PC 2801 avg_066_leaves_falling, yezi_z and yezi_z (1).
it("rounds the random frame product before adding the lower sheet bound", () => {
  const random = vi
    .spyOn(Math, "random")
    .mockReturnValue(8768020 / 0x100000000);
  onTestFinished(() => random.mockRestore());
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
    const random = vi
      .spyOn(Math, "random")
      .mockReturnValue(9053514 / 0x100000000);
    onTestFinished(() => random.mockRestore());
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
  const random = vi
    .spyOn(Math, "random")
    .mockReturnValueOnce(0)
    .mockReturnValueOnce(2986698944 / 0x100000000)
    .mockReturnValue(0.1);
  onTestFinished(() => random.mockRestore());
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

it("rejects non-grid sheets or missing frame rates before binding", () => {
  const s = localBurst();
  s.UVModule = { ...grid(), mode: 1 };
  expect(unsupportedModule(s)).toBe("UVModule");
  s.UVModule = { ...grid(), timeMode: 2, fps: NaN };
  expect(unsupportedModule(s)).toBe("UVModule");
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
  const random = vi
    .spyOn(Math, "random")
    .mockReturnValue(Math.fround(1772857 / 0x7fffff));
  onTestFinished(() => random.mockRestore());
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
    const random = vi
      .spyOn(Math, "random")
      .mockReturnValue(Math.fround(4194304 / 0x7fffff));
    onTestFinished(() => random.mockRestore());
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
  const random = vi
    .spyOn(Math, "random")
    .mockReturnValueOnce(0)
    .mockReturnValue(seed / 0x100000000);
  onTestFinished(() => random.mockRestore());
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
  const random = vi.spyOn(Math, "random").mockReturnValue(118491 / 0x100000000);
  onTestFinished(() => random.mockRestore());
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
  const random = vi
    .spyOn(Math, "random")
    .mockReturnValue(Math.fround(6790969 / 0x7fffff));
  onTestFinished(() => random.mockRestore());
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
it("mixes the two optimized shuihua ramps at 75 percent lifetime", () => {
  const random = vi
    .spyOn(Math, "random")
    .mockReturnValueOnce(0)
    .mockReturnValue(42 / 0x100000000);
  onTestFinished(() => random.mockRestore());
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
  const system = burst(s);
  system.advanceTime(0.016);
  for (let i = 0; i < 24; i++) system.advanceTime(1 / 32);
  const p = system.particles[0];
  expect(p.agePercent).toBe(75);
  const { r, g, b, a } = p.color;
  expect([r, g, b, a]).toEqual([143, 227, 255, 159].map((c) => c / 255));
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
    const random = vi.spyOn(Math, "random").mockReturnValue(0.5);
    onTestFinished(() => random.mockRestore());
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

  node.visible = false;
  advance(0.016, 0);
  node.visible = true;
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
  node.visible = false;
  const draw = drawParticle(node, s, billboard);
  node.visible = true;
  draw.advance(0);
  const positions = draw.batch.mesh.geometry.positions;
  expect(positions[63 * 8]).toBeCloseTo(-100);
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

// avg_043_yanchen_01 / smoke_02 (1). Both sides use the midpoint lifetime.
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
  s.InitialModule.startLifetime = {
    ...constant(2),
    minMaxState: 3,
    minScalar: 3,
  };
  const random = vi.spyOn(Math, "random").mockReturnValue(0.5);
  onTestFinished(() => random.mockRestore());
  expect(unsupportedModule(s)).toBeUndefined();
  const system = burst(s);
  system.advanceTime(0.016);
  const live = system.particles.filter((p) => p.alive);
  const ages = live.map((p) => p.agePercent / 100 / p.inverseLifetime);
  expect.soft(live).toHaveLength(14);
  expect(Math.min(...ages)).toBeCloseTo(0.856343, 5);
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
        system,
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
  return (ms: number) => {
    view.advanceTime(ms);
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
