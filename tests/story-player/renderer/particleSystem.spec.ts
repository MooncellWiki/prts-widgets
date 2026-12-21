import { expect, it } from "vitest";

import type { Curve } from "@/widgets/StoryPlayer/engine/rendering/effects/particleModules";
import { createParticleSystem } from "@/widgets/StoryPlayer/engine/rendering/effects/particleSystem";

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
function burst() {
  const origin = { x: 0, y: 0, z: 0 };
  const white = { r: 1, g: 1, b: 1, a: 1 };
  return createParticleSystem(
    {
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
    },
    { position: origin, scale: 1, rotate: (v) => v },
  );
}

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
