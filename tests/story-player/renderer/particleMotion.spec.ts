import { expect, it, onTestFinished, vi } from "vitest";

import { proceduralBoundsCenter } from "@/widgets/StoryPlayer/engine/rendering/effects/particleBounds";
import {
  unsupportedModule,
  type ParticleSystem,
} from "@/widgets/StoryPlayer/engine/rendering/effects/particleModules";
import * as noise from "@/widgets/StoryPlayer/engine/rendering/effects/particleNoise";
import { supportsProcedural } from "@/widgets/StoryPlayer/engine/rendering/effects/particleProcedural";
import {
  createParticleSystem,
  type EmitterSpace,
} from "@/widgets/StoryPlayer/engine/rendering/effects/particleSystem";
import { vec } from "@/widgets/StoryPlayer/engine/rendering/effects/transform";

import { constant, localBurst } from "../helpers/particleFixture";

const dt = 1 / 32;

function simulate(s: ParticleSystem, space: Partial<EmitterSpace> = {}) {
  expect(unsupportedModule(s)).toBeUndefined();
  return createParticleSystem(s, () => ({
    position: vec(),
    rotate: (v) => v,
    transformVector: (v) => v,
    ...space,
  }));
}

it("inherits the parent velocity on birth only, with a signed factor", () => {
  const s = localBurst();
  s.InheritVelocityModule = { m_Mode: 0, m_Curve: constant(-0.25) };
  const source = vec(12, -8, 4);
  const system = simulate(s, { velocity: source });
  system.advanceTime(dt);
  const p = system.particles[0];
  expect(p.velocity).toEqual(vec(-3, 2, -1));
  source.x = 100;
  system.advanceTime(dt);
  expect(p.velocity).toEqual(vec(-3, 2, -1));
  expect(p.position.x).toBeCloseTo(-3 * dt, 6);
});

it("inherits the tracked world displacement in emitter-local coordinates", () => {
  const s = localBurst();
  s.InheritVelocityModule = { m_Mode: 0, m_Curve: constant(0.25) };
  s.EmissionModule.m_Bursts[0].time = dt;
  const worldPosition = vec();
  const system = simulate(s, {
    worldPosition,
    worldToLocal: (v) => vec(v.y, -v.x, v.z),
  });
  system.advanceTime(dt);
  expect(system.particles).toHaveLength(0);
  worldPosition.x = 0.5;
  system.advanceTime(dt);
  expect(system.particles[0].velocity).toEqual(vec(0, -4, 0));
});

it("keeps Current inheritance unsupported", () => {
  const s = localBurst();
  s.InheritVelocityModule = { m_Mode: 1, m_Curve: constant(1) };
  expect(unsupportedModule(s)).toBe("InheritVelocityModule");
});

it("maps world force into local simulation space without reorienting the particle's base velocity", () => {
  const s = localBurst();
  s.ForceModule = {
    x: constant(3),
    y: constant(-2),
    z: constant(0),
    inWorldSpace: true,
    randomizePerFrame: false,
  };
  expect(supportsProcedural(s)).toBe(false);
  let sign = 1;
  const system = simulate(s, {
    worldToLocal: (v) => vec(sign * v.y, -sign * v.x, v.z),
  });
  system.advanceTime(dt);
  system.advanceTime(dt);
  const p = system.particles[0];
  expect(p.velocity.x).toBeCloseTo(-2 * dt, 6);
  expect(p.velocity.y).toBeCloseTo(-3 * dt, 6);
  sign = -1;
  system.advanceTime(dt);
  expect(p.velocity.x).toBeCloseTo(0, 6);
  expect(p.velocity.y).toBeCloseTo(0, 6);
});

it("reuses a sampled acceleration throughout the particle lifetime", () => {
  const s = localBurst();
  s.ForceModule = {
    x: { ...constant(4), minMaxState: 3, minScalar: 2 },
    y: constant(-1),
    z: constant(0),
    inWorldSpace: false,
    randomizePerFrame: false,
  };
  const random = vi.spyOn(Math, "random").mockReturnValue(0.5);
  onTestFinished(() => random.mockRestore());
  const system = simulate(s);
  system.advanceTime(dt);
  random.mockReturnValue(0);
  system.advanceTime(dt);
  system.advanceTime(dt);
  expect(system.particles[0].velocity.x).toBeCloseTo(3 * 2 * dt, 6);
  expect(system.particles[0].velocity.y).toBeCloseTo(-2 * dt, 6);
});

it("reconstructs three-axis local force, rotation and procedural bounds", () => {
  const s = localBurst();
  s.looping = s.prewarm = true;
  s.InitialModule.maxNumParticles = 5;
  s.InitialModule.randomizeRotationDirection = 1;
  s.EmissionModule.m_Bursts = [];
  s.EmissionModule.rateOverTime = constant(4);
  s.ForceModule = {
    x: constant(2),
    y: constant(-4),
    z: constant(0),
    inWorldSpace: false,
    randomizePerFrame: false,
  };
  s.RotationModule = {
    x: constant(3),
    y: constant(-2),
    curve: constant(1),
    separateAxes: true,
  };
  expect(supportsProcedural(s)).toBe(true);
  expect(proceduralBoundsCenter(s)).toEqual(vec(0.5, -1, 0));
  const system = simulate(s);
  const p = system.particles[0];
  const age = p.agePercent / 100;
  expect(age).toBeGreaterThan(0.5);
  expect(p.position.x).toBeCloseTo(age * age, 5);
  expect(p.position.y).toBeCloseTo(-2 * age * age, 5);
  expect(p.rotationX).toBeCloseTo(-3 * age, 5);
  expect(p.rotationY).toBeCloseTo(2 * age, 5);
  system.advanceTime(dt);
  const elapsed = p.agePercent / 100;
  expect(elapsed).toBeGreaterThan(age);
  expect(p.rotationX).toBeCloseTo(-3 * elapsed, 5);
  expect(p.rotationY).toBeCloseTo(2 * elapsed, 5);
  expect(p.rotation).toBeCloseTo(-elapsed, 5);
});

it("uses emitter-relative displacement for local orbital velocity", () => {
  const s = localBurst();
  s.InitialModule.startSpeed = constant(2);
  s.VelocityModule = {
    x: constant(0),
    y: constant(0),
    z: constant(0),
    orbitalX: constant(0),
    orbitalY: constant(0.5),
    orbitalZ: constant(0),
    radial: constant(0),
    speedModifier: constant(1),
    inWorldSpace: false,
  };
  expect(supportsProcedural(s)).toBe(false);
  const system = simulate(s, { position: vec(5, 3, -7) });
  system.advanceTime(dt);
  system.advanceTime(dt);
  const p = system.particles[0];
  const expected = Math.PI * (p.position.z + 7);
  system.advanceTime(dt);
  expect(p.velocity.x).toBeCloseTo(expected, 6);
  s.VelocityModule.orbitalOffsetX = constant(1);
  expect(unsupportedModule(s)).toBeUndefined();
  s.VelocityModule.orbitalOffsetX = { ...constant(1), minMaxState: 1 };
  expect(unsupportedModule(s)).toBe("VelocityModule");
});

it.each([
  [0.1, 0.975],
  [10, 0],
])(
  "applies drag %s to the dampened speed with both size and speed factors",
  (drag, factor) => {
    const s = localBurst();
    s.InitialModule.startSpeed = constant(8);
    s.ClampVelocityModule = {
      magnitude: constant(4),
      dampen: 1,
      separateAxis: false,
      drag: constant(drag),
      multiplyDragByParticleSize: true,
      multiplyDragByParticleVelocity: true,
    };
    const system = simulate(s);
    system.advanceTime(dt);
    system.advanceTime(dt);
    expect(system.particles[0].velocity.z).toBeCloseTo(4 * factor, 4);
  },
);

function splitNoise(): NonNullable<ParticleSystem["NoiseModule"]> {
  return {
    quality: 2,
    octaves: 1,
    frequency: 1,
    damping: false,
    separateAxes: true,
    strength: constant(2),
    strengthY: constant(-1),
    strengthZ: constant(0),
    remapEnabled: false,
    scrollSpeed: constant(0),
    positionAmount: constant(1),
    sizeAmount: constant(0),
    rotationAmount: constant(0),
  };
}

it("applies separate noise amplitudes once per step, without accumulating drift", () => {
  const s = localBurst();
  s.NoiseModule = splitNoise();
  const curl = vi
    .spyOn(noise, "curlNoise")
    .mockImplementation(() => vec(1, 2, 3));
  onTestFinished(() => curl.mockRestore());
  const system = simulate(s);
  system.advanceTime(dt);
  system.advanceTime(dt);
  expect(system.particles[0].velocity).toEqual(vec(2, -2, 0));
  delete s.NoiseModule.strengthY;
  expect(unsupportedModule(s)).toBe("NoiseModule");
});

it("adds a second octave at its own frequency and damping", () => {
  const s = localBurst();
  s.NoiseModule = {
    ...splitNoise(),
    octaves: 2,
    octaveScale: 2,
    octaveMultiplier: 0.5,
    frequency: 2,
    damping: true,
  };
  const curl = vi
    .spyOn(noise, "curlNoise")
    .mockImplementation((_, __, ___, frequency, amplitude) =>
      vec(frequency, amplitude),
    );
  onTestFinished(() => curl.mockRestore());
  const system = simulate(s);
  system.advanceTime(dt);
  expect(system.particles[0].velocity).toEqual(vec(12, -0.625, 0));
  s.NoiseModule.quality = 1;
  expect(unsupportedModule(s)).toBeUndefined();
  s.NoiseModule.quality = 3;
  expect(unsupportedModule(s)).toBe("NoiseModule");
});
