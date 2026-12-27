import { expect, it } from "vitest";

import { prepareMeshShape } from "@/widgets/StoryPlayer/engine/rendering/effects/meshShape";
import {
  unsupportedSimulation,
  validTrail,
  type ParticleSystem,
} from "@/widgets/StoryPlayer/engine/rendering/effects/particleModules";
import {
  sampleShape,
  supportsShape,
} from "@/widgets/StoryPlayer/engine/rendering/effects/particleShape";
import { createParticleSystem } from "@/widgets/StoryPlayer/engine/rendering/effects/particleSystem";
import { vec } from "@/widgets/StoryPlayer/engine/rendering/effects/transform";

import {
  burstSettings,
  constant,
  localBurst,
} from "../helpers/particleFixture";

const dt = 1 / 32;
function simulate(s: ParticleSystem) {
  expect(unsupportedSimulation(s)).toBeUndefined();
  return createParticleSystem(s, () => ({
    position: vec(),
    transformVector: (v) => v,
    rotate: (v) => v,
  }));
}

it("samples both vector channels without borrowing components from the next stream", () => {
  const s = localBurst();
  s.InitialModule.startSizeZ = constant(4);
  s.CustomDataModule = {
    mode0: 1,
    vectorComponentCount0: 2,
    vector0_0: constant(2),
    vector0_1: constant(-1),
    mode1: 1,
    vectorComponentCount1: 1,
    vector1_0: constant(6),
  };
  const instance = simulate(s);
  instance.advanceTime(dt);
  expect(instance.particles[0].sizeZ).toBe(4);
  expect(instance.particles[0].custom).toEqual([2, -1, 0, 0, 6, 0, 0, 0]);
  s.CustomDataModule.vectorComponentCount0 = 3;
  expect(unsupportedSimulation(s)).toBe("CustomDataModule");
  s.CustomDataModule.mode0 = 2;
  expect(unsupportedSimulation(s)).toBe("CustomDataModule");
});

function trailSettings(mode: number) {
  const s = localBurst();
  s.InitialModule.startLifetime = constant(3 * dt);
  s.InitialModule.startSpeed = constant(2);
  s.TrailModule = {
    mode,
    ratio: 1,
    worldSpace: false,
    ribbonCount: 1,
    textureMode: 0,
    dieWithParticles: false,
    minVertexDistance: 0,
    lifetime: constant(3),
    sizeAffectsLifetime: false,
    sizeAffectsWidth: false,
    inheritParticleColor: true,
    widthOverTrail: constant(1),
    colorOverLifetime: s.InitialModule.startColor,
    colorOverTrail: s.InitialModule.startColor,
  };
  expect(validTrail(s.TrailModule)).toBe(true);
  return s;
}
it("keeps a timed strip after the particle dies and expires it on the simulation clock", () => {
  const system = simulate(trailSettings(0));
  for (let i = 0; i < 3; i++) system.advanceTime(dt);
  expect(system.trails[0]).toHaveLength(3);
  system.trails[0].forEach((point, i) =>
    expect(point.position.z).toBeCloseTo(2 * i * dt, 6),
  );
  for (let i = 0; i < 3; i++) system.advanceTime(dt);
  expect(system.liveCount).toBe(0);
  expect(system.trails).toHaveLength(1);
  system.advanceTime(12 * dt);
  expect(system.trails).toHaveLength(0);
});

it("splits ribbons by birth order and drops dead particles even with persistent trails", () => {
  const s = trailSettings(1);
  s.InitialModule.maxNumParticles = 5;
  s.EmissionModule.m_Bursts[0].countCurve = constant(5);
  s.TrailModule!.ribbonCount = 2;
  const system = simulate(s);
  system.advanceTime(dt);
  expect(system.trails.map((r) => r.length)).toEqual([3, 2]);
  system.advanceTime(5 * dt);
  expect(system.trails).toHaveLength(0);
});

it("reflects Circle arc travel at both ends, including reverse travel", () => {
  const shape = burstSettings().ShapeModule!;
  shape.type = 10;
  shape.arc = { value: 90, mode: 2, spread: 0, speed: constant(-1) };
  expect(supportsShape(shape)).toBe(true);
  expect(sampleShape(shape, 0, 1, 0.25).direction.y).toBeCloseTo(1);
  for (const t of [0.125, 0.375, -0.125])
    expect(sampleShape(shape, 0, 1, t).direction.x).toBeCloseTo(Math.SQRT1_2);
});

it("clips mesh births on the red channel and reads alpha at the flipped UV", () => {
  const shape = burstSettings().ShapeModule!;
  const uv = new Float32Array([0, 0]);
  shape.type = 6;
  shape.placementMode = 0;
  shape.mesh = prepareMeshShape(
    { count: 1, positions: new Float32Array(3), indices: [], uv },
    new Float32Array([0, 0, 1]),
    0,
  );
  shape.m_Mesh = { $ref: 1 };
  shape.m_Texture = { $ref: 2 };
  shape.m_TextureClipChannel = 0;
  shape.m_TextureUVChannel = 0;
  shape.m_TextureAlphaAffectsParticles = true;
  shape.m_TextureClipThreshold = 0.5;
  shape.texturePixels = {
    width: 1,
    height: 2,
    data: new Uint8ClampedArray([0, 255, 255, 255, 255, 0, 0, 64]),
  };
  expect(supportsShape(shape)).toBe(true);
  expect(sampleShape(shape).color?.a).toBeCloseTo(64 / 255);
  uv[1] = 1;
  expect(sampleShape(shape).clipped).toBe(true);
  shape.m_TextureClipChannel = 2;
  expect(supportsShape(shape)).toBe(false);
});
