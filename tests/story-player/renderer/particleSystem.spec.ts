import { Container } from "pixi.js";
import { expect, it, onTestFinished, vi } from "vitest";

import { LayerGraph } from "@/widgets/StoryPlayer/engine/rendering/core/LayerGraph";
import { geometryBatch } from "@/widgets/StoryPlayer/engine/rendering/effects/material";
import {
  unsupportedModule,
  type Curve,
  type ParticleSystem,
} from "@/widgets/StoryPlayer/engine/rendering/effects/particleModules";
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
    scale: 1,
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

it("projects a stretched quad and preserves alpha above one through the vertex buffer", () => {
  const particles = createParticleRenderer(
    emitter(vec(), vec(0, 90)),
    burstSettings(),
    {
      m_Pivot: vec(),
      m_LengthScale: -2,
      m_RenderMode: 1,
      m_RenderAlignment: 0,
    },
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
  system.advanceTime(0); // The delay expired exactly at the frame boundary.
  system.advanceTime(1 / 60);
  const particle = system.particles[0];
  expect(particle.position.z).toBeCloseTo(1e-6 / 60, 12);
  expect(particle.color.a).toBeCloseTo(1e-6 / 60 / 0.04, 10);

  system.advanceTime(1 / 60);
  expect(particle.position.z).toBeCloseTo((1 + 1e-6) / 60, 12);
});

it("ages the burst for the full second substep of a 50 ms frame", () => {
  const system = burst();
  system.advanceTime(0.05);
  const particle = system.particles[0];
  expect(particle.alive).toBe(true);
  expect(particle.position.z).toBeCloseTo(0.025 * (1 + 1e-6), 12);
  expect(particle.color.a).toBeCloseTo((0.025 * (1 + 1e-6)) / 0.04, 10);

  system.advanceTime(0.016);
  expect(particle.alive).toBe(false);
});

it("starts a delayed burst at the frame boundary without consuming its first positive step", () => {
  const settings = burstSettings();
  settings.startDelay = constant(0.03);
  const system = burst(settings);
  system.advanceTime(0.03);
  expect(system.particles[0].position.z).toBe(0);
  system.advanceTime(0.01);
  expect(system.particles[0].position.z).toBeCloseTo(1e-8, 12);
});

it("substeps only the part of a frame that follows the burst delay", () => {
  const settings = burstSettings();
  settings.startDelay = constant(0.03);
  const system = burst(settings);
  system.advanceTime(0.01);
  expect(system.particles).toHaveLength(0);
  system.advanceTime(0.07);
  expect(system.particles[0].position.z).toBeCloseTo(0.025 * (1 + 1e-6), 12);
});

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
  system.advanceTime(0);
  const { position, velocity } = system.particles[0];
  expect(position.x).toBeCloseTo(7);
  expect(position.y).toBeCloseTo(2);
  expect(position.z).toBeCloseTo(3);
  expect(velocity.x).toBeCloseTo(1);
  expect(velocity.z).toBeCloseTo(0);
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
  expect(root.children).toHaveLength(1);
  root.destroy({ children: true });
});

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
  const { root, batch, advance } = drawBurst(particles);
  const layers = new LayerGraph();
  layers.attach(new Container());
  layers.battleEffects.addChild(root);
  const other = root.addChild(new Container({ zIndex: batch.mesh.zIndex }));
  layers.sceneDraw.attach(other, batch.mesh);
  function order() {
    layers.sceneDraw.sortRenderLayerChildren();
    return layers.sceneDraw.renderLayerChildren
      .filter((draw) => draw.parent === root)
      .map((draw) => (draw === other ? "mesh" : "particles"));
  }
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
  layers.world.destroy({ children: true });
});
