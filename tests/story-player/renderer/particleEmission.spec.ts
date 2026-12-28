import { expect, it, onTestFinished, vi } from "vitest";

import {
  particleCapacity,
  unsupportedModule,
} from "@/widgets/StoryPlayer/engine/rendering/effects/particleModules";
import { createParticleSystem } from "@/widgets/StoryPlayer/engine/rendering/effects/particleSystem";
import { vec } from "@/widgets/StoryPlayer/engine/rendering/effects/transform";

import {
  constant,
  localBurst,
  burstSettings,
} from "../helpers/particleFixture";

function smoke() {
  const s = localBurst();
  s.InitialModule.maxNumParticles = 100;
  s.EmissionModule = {
    rateOverTime: constant(10),
    rateOverDistance: constant(0.5),
    m_Bursts: [],
  };
  return s;
}
function moving(s = smoke()) {
  let x = 0;
  const sim = createParticleSystem(s, () => ({
    position: s.moveWithTransform ? vec(x) : vec(),
    worldPosition: vec(x),
    rotate: (v) => v,
    transformVector: (v) => v,
  }));
  return {
    sim,
    step(dt: number, dx = 0, cap?: number) {
      x += dx;
      sim.advanceTime(dt, cap);
    },
  };
}

it.each([0, 1])(
  "combines distance and time remainders with moveWithTransform=%s",
  (mode) => {
    const s = smoke();
    s.moveWithTransform = mode;
    const { sim, step } = moving(s);
    step(0.025, 1.5);
    expect(sim.liveCount).toBe(1);
    expect(sim.carry).toBe(0);
    expect(sim.particles[0].agePercent).toBeCloseTo(0.0000025, 10);
    expect(sim.particles[0].position.x).toBeCloseTo(mode ? 1.5 : 0, 4);
    step(0.025);
    expect(sim.carry).toBeCloseTo(0.25, 6);
    expect(sim.phase).toBeCloseTo(0.05, 6);
  },
);
it("inserts distance births before all the old ranges of a long frame", () => {
  const { sim, step } = moving();
  step(0.0625, 2.75);
  expect(sim.liveCount).toBe(2);
  expect(sim.carry).toBe(0);
  expect(sim.particles[0].agePercent).toBeCloseTo(7.9545455, 6);
  expect(sim.particles[1].agePercent).toBeCloseTo(0.000003125, 10);
});
it("consumes delay without recovering distance and resets the relocation baseline", () => {
  const s = smoke();
  s.startDelay = constant(0.01);
  const { sim, step } = moving(s);
  step(0.0625, 2.75);
  expect(sim.carry).toBeCloseTo(0.525, 6);
  sim.resetPosition();
  step(0.025, 10);
  expect(sim.carry).toBeCloseTo(0.775, 6);
  expect(sim.totalBorn).toBe(0);
  step(0.025, 2);
  expect(sim.totalBorn).toBe(2);
});
it("measures unscaled emitter speed then applies the simulation clock to both rates", () => {
  const s = smoke();
  s.simulationSpeed = 0.5;
  const { sim, step } = moving(s);
  step(0.025, 1.5);
  expect(sim.carry).toBe(0.5);
  expect(sim.totalBorn).toBe(0);
});
it("allows terminal distance births but no terminal time emission", () => {
  const s = smoke();
  s.lengthInSec = 0.0625;
  s.EmissionModule.rateOverTime = constant(32);
  const { sim, step } = moving(s);
  step(1 / 32);
  step(1 / 32, 2);
  expect(sim.stopped).toBe(true);
  expect(sim.liveCount).toBe(2);
  step(1 / 32, 2);
  expect(sim.totalBorn).toBe(2);
  expect(sim.liveCount).toBe(2);
});
it("consumes whole counts even if the emitter has no capacity", () => {
  const { sim, step } = moving();
  step(0.025, 5, 0);
  expect(sim.totalBorn).toBe(0);
  expect(sim.carry).toBe(0.75);
  step(0.025);
  expect(sim.totalBorn).toBe(1);
  expect(sim.carry).toBe(0);
});
function schedule(time: number, count = 1, cycles = 1, interval = 1 / 128) {
  return {
    time,
    countCurve: constant(count),
    cycleCount: cycles,
    repeatInterval: interval,
    probability: 1,
  };
}
it("combines simultaneous entries but triggers each at most once per step", () => {
  const s = localBurst();
  s.InitialModule.maxNumParticles = 100;
  s.EmissionModule.m_Bursts = [
    schedule(0, 2, 6),
    schedule(1 / 32, 3),
    schedule(0, 1, 0),
  ];
  expect(unsupportedModule(s)).toBeUndefined();
  expect(particleCapacity(s)).toBe(100);
  const { sim, step } = moving(s);
  step(1 / 32);
  expect(sim.totalBorn).toBe(3);
  step(1 / 32);
  expect(sim.totalBorn).toBe(9);
  step(1 / 32);
  expect(sim.totalBorn).toBe(10);
});
it("restarts a schedule at the loop boundary and keeps a burst off the right endpoint", () => {
  const s = localBurst();
  s.InitialModule.maxNumParticles = 20;
  s.looping = true;
  s.lengthInSec = 0.0625;
  s.EmissionModule.m_Bursts = [schedule(0, 1), schedule(1 / 32, 2)];
  const { sim, step } = moving(s);
  for (const total of [1, 3, 4, 6]) {
    step(1 / 32);
    expect(sim.totalBorn).toBe(total);
  }
});
it("checks each burst's gate and truncates its constant count", () => {
  const random = vi.spyOn(Math, "random").mockReturnValue(0.6);
  onTestFinished(() => random.mockRestore());
  const s = localBurst();
  s.InitialModule.maxNumParticles = 100;
  s.EmissionModule.m_Bursts = [
    { ...schedule(0, 3), probability: 0.5 },
    { ...schedule(0, 48.89), probability: 0.75 },
  ];
  const { sim, step } = moving(s);
  step(0.025);
  expect(sim.totalBorn).toBe(48);
});
it("rejects invalid repeated schedules and non-Birth links", () => {
  const s = localBurst();
  s.EmissionModule.m_Bursts = [schedule(0, 3, 0, 0)];
  expect(unsupportedModule(s)).toBe("EmissionModule");
  s.EmissionModule.m_Bursts = [];
  s.SubModule = {
    subEmitters: [{ emitter: { $ref: 1 }, type: 1, emitProbability: 1 }],
  };
  expect(unsupportedModule(s)).toBe("SubModule");
});
it("advances a looping cone through the emitter delay, even when its pool is empty", () => {
  const s = burstSettings(),
    shape = s.ShapeModule!;
  shape.type = 8;
  shape.radius.value = 1;
  shape.radiusThickness = 0;
  shape.arc = { mode: 1, spread: 0, value: 360, speed: constant(4) };
  s.startDelay = constant(1 / 32);
  s.InitialModule.startSpeed = constant(0);
  expect(unsupportedModule(s)).toBeUndefined();
  const { sim, step } = moving(s);
  step(1 / 32);
  expect(sim.totalBorn).toBe(0);
  step(1 / 32);
  expect(sim.particles[0].position.x).toBeCloseTo(0, 6);
  expect(sim.particles[0].position.y).toBeCloseTo(1, 6);
});

it("counts a repeat on the right endpoint, before a first trigger at that time", () => {
  const s = localBurst();
  s.InitialModule.maxNumParticles = 16;
  s.EmissionModule.m_Bursts = [schedule(0, 1, 2, 1 / 16), schedule(1 / 16, 3)];
  const { sim, step } = moving(s);
  for (const total of [1, 2, 5, 5]) {
    step(1 / 32);
    expect(sim.totalBorn).toBe(total);
  }
});
it("checks the duration endpoint for a first trigger, suppressing repeats on the wrap tail", () => {
  const s = localBurst();
  s.InitialModule.maxNumParticles = 16;
  s.looping = true;
  s.lengthInSec = 1 / 16;
  s.EmissionModule.m_Bursts = [schedule(0, 1, 0, 1 / 16), schedule(1 / 16, 2)];
  const { sim, step } = moving(s);
  for (const total of [1, 3, 4, 6]) {
    step(1 / 32);
    expect(sim.totalBorn).toBe(total);
  }
});
