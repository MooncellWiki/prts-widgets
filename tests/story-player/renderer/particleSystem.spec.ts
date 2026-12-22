import { Container } from "pixi.js";
import { expect, it, onTestFinished, vi } from "vitest";

import {
  LayerGraph,
  setSceneDepth,
} from "@/widgets/StoryPlayer/engine/rendering/core/LayerGraph";
import { geometryBatch } from "@/widgets/StoryPlayer/engine/rendering/effects/material";
import {
  sample,
  unsupportedModule,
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

function constant(scalar: number): Curve {
  return {
    minMaxState: 0,
    scalar,
    minScalar: scalar,
    maxCurve: { m_Curve: [] },
  };
}

// A zero-angle cone at the origin moves at one unit per second along Z.
// The alpha ramp independently exposes normalized particle age.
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
    scalingMode: 1,
    InitialModule: {
      maxNumParticles: 1,
      size3D: false,
      startSizeY: constant(1),
      startRotation: constant(0),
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

function drawBurst(particles: ReturnType<typeof createParticleRenderer>) {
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
    advance(seconds: number) {
      particles.advanceTime(seconds);
      particles.draw(batch, style);
    },
  };
}

const stretch = {
  m_Pivot: vec(),
  m_LengthScale: 1,
  m_RenderMode: 1,
  m_RenderAlignment: 0,
};
const billboard = { ...stretch, m_RenderMode: 0 };

function drawBesideMesh(particles: ReturnType<typeof createParticleRenderer>) {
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
  const particles = createParticleRenderer(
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
  expect(geometry.getBuffer("aTint").data[3]).toBeCloseTo(1.5);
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
  expect(particle.color.a).toBeCloseTo(1e-6 / 60 / 0.04, 10);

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
  expect(particle.color.a).toBeCloseTo(age / 0.04, 10);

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
    createParticleRenderer(node, settings, stretch),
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
    createParticleRenderer(node, settings, stretch),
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
    createParticleRenderer(node, settings, billboard),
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
  const particles = createParticleRenderer(node, settings, {
    m_RenderMode: 0,
    m_RenderAlignment: 2,
    m_Pivot: vec(0.5, 0),
    m_LengthScale: 1,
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
  expect(geometry.getBuffer("aTint").data[3]).toBeCloseTo(0.5);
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
    createParticleRenderer(emitter(vec(), vec(0, -60)), settings, {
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
      createParticleRenderer(node, settings, {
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
  const particles = createParticleRenderer(node, settings, {
    m_RenderMode: 0,
    m_RenderAlignment: 0,
    m_Pivot: vec(),
    m_LengthScale: 1,
  });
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

it.each([0, 1])(
  "sorts Stretch by the initial size and tail in simulation space %i",
  (space) => {
    const settings = burstSettings();
    settings.moveWithTransform = space;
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
      createParticleRenderer(node, settings, stretch),
    );
    advance(0.016);
    // Center at +5 px, tail at 5 - 0.8 * 30 = -19 px. Bounds center is -7 px.
    expect(order()).toEqual(["mesh", "particles"]);
    expect(order(-7.01)).toEqual(["particles", "mesh"]);
    expect(order(-6.99)).toEqual(["mesh", "particles"]);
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
      createParticleRenderer(node, burstSettings(), {
        ...stretch,
        m_SortingFudge: fudge,
      }),
    );
    advance(0.016);
    expect(order(depth - 0.01)).toEqual(["particles", "mesh"]);
    expect(order(depth + 0.01)).toEqual(["mesh", "particles"]);
  },
);

it("rotates the local bounds center after combining all live particles", () => {
  const settings = burstSettings();
  settings.moveWithTransform = 0;
  settings.InitialModule.maxNumParticles = 3;
  settings.EmissionModule.m_Bursts[0].countCurve = constant(3);
  settings.InitialModule.startSpeed = constant(0);
  settings.ShapeModule!.radius.value = 1;
  settings.ShapeModule!.radiusThickness = 0;
  // One system seed, then azimuth and radius for (+X, +Y, -X).
  const random = vi.spyOn(Math, "random");
  for (const value of [0, 0, 0, 0.25, 0, 0.5, 0])
    random.mockReturnValueOnce(value);
  onTestFinished(() => random.mockRestore());
  const node = emitter(vec(0, 0, -10), vec(45, 45));
  const { advance, order } = drawBesideMesh(
    createParticleRenderer(node, settings, { ...stretch, m_RenderMode: 0 }),
  );
  advance(0.016);
  // Local center (0, 0.5, 0) projects to +15 px. World Z extrema average to -10 px.
  expect(order(14.99)).toEqual(["particles", "mesh"]);
  expect(order(15.01)).toEqual(["mesh", "particles"]);
});

it("keeps a delayed particle batch in the layer and reorders it as it crosses another draw at the same order", () => {
  const settings = burstSettings();
  settings.moveWithTransform = 0;
  settings.startDelay = constant(0.01);
  settings.InitialModule.startSpeed = constant(0);
  const node = emitter(vec(0, 0, 10));
  const particles = createParticleRenderer(node, settings, {
    m_RenderMode: 0,
    m_RenderAlignment: 0,
    m_Pivot: vec(),
    m_LengthScale: 1,
  });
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
