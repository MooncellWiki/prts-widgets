import { Container } from "pixi.js";
import { expect, it } from "vitest";

import { geometryBatch } from "@/widgets/StoryPlayer/engine/rendering/effects/material";
import type {
  Curve,
  ParticleSystem,
} from "@/widgets/StoryPlayer/engine/rendering/effects/particleModules";
import { createParticleSystem } from "@/widgets/StoryPlayer/engine/rendering/effects/particleSystem";
import { createParticleRenderer } from "@/widgets/StoryPlayer/engine/rendering/effects/particleSystemRenderer";
import { vec } from "@/widgets/StoryPlayer/engine/rendering/effects/transform";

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

function burst() {
  return createParticleSystem(burstSettings(), {
    position: vec(),
    scale: 1,
    rotate: (v) => v,
  });
}

it("projects a stretched quad and preserves alpha above one through the vertex buffer", () => {
  const root = new Container();
  const particles = createParticleRenderer(
    {
      url: "",
      x: 0,
      y: 0,
      rotationX: 0,
      rotationY: 90,
      rotationZ: 0,
      layer: 1,
      delayMs: 0,
      durationMs: 0,
    },
    burstSettings(),
    { m_Pivot: vec(), m_LengthScale: -2 },
    { position: vec(), rotation: { ...vec(), w: 1 }, scale: vec(1, 1, 1) },
  );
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
  particles.advanceTime(0.06);
  particles.draw(batch, style);
  const { geometry } = batch.mesh;
  expect(batch.mesh.blendMode).toBe("add");
  expect(Array.from(geometry.positions, Math.round)).toEqual([
    3, -50, 203, -50, 203, 50, 3, 50,
  ]);
  expect(Array.from(geometry.uvs)).toEqual([0, 1, 1, 1, 1, 0, 0, 0]);
  expect(geometry.getBuffer("aTint").data[3]).toBeCloseTo(1.5);
  particles.advanceTime(0.02);
  particles.draw(batch, style);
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
