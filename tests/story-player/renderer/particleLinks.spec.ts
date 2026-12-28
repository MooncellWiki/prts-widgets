import { expect, it, onTestFinished, vi } from "vitest";

import type { NodeData } from "@/widgets/StoryPlayer/engine/rendering/effects/effectPrefab";
import { createEffectSimulation } from "@/widgets/StoryPlayer/engine/rendering/effects/effectSimulation";
import { bindParticleLinks } from "@/widgets/StoryPlayer/engine/rendering/effects/particleLinks";
import { vec } from "@/widgets/StoryPlayer/engine/rendering/effects/transform";

import { constant, localBurst } from "../helpers/particleFixture";

const input = {
  url: "test.avgfx.tar",
  kind: "battle" as const,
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
const dt = 1 / 32;

function node(id: number, system = localBurst(), parent = -1): NodeData {
  return {
    name: String(id),
    parent,
    active: true,
    local: {
      position: vec(),
      scale: vec(1, 1, 1),
      rotation: { ...vec(), w: 1 },
    },
    draws: [],
    delay: 0,
    particle: { id, mode: "simulate", system },
  };
}
function target(id: number, emitProbability = 1) {
  return { emitter: { $ref: id }, type: 0, emitProbability };
}

function family() {
  const parent = localBurst(),
    child = localBurst();
  parent.SubModule = { subEmitters: [target(86)] };
  parent.InitialModule.maxNumParticles = 8;
  child.InitialModule.maxNumParticles = 16;
  const nodes = [node(56, parent), node(86, child, 0)];
  const simulate = () =>
    createEffectSimulation(input, { nodes, fadeSystems: new Set([child]) });
  return { parent, child, nodes, simulate };
}

it("measures placement motion before the first frame of an active distance emitter", () => {
  const s = localBurst();
  s.EmissionModule.rateOverDistance = constant(2);
  s.EmissionModule.m_Bursts = [];
  const sim = createEffectSimulation(
    { ...input, move: { x: 100, y: 0, duration: 0, delay: 0 } },
    { nodes: [node(1, s)], fadeSystems: new Set() },
  );
  sim.advanceTime(dt);
  expect(sim.nodes[0].particle!.emitter!.totalBorn).toBe(1);
});

it("preserves a hidden parent's births even when it dies before the end of the frame", () => {
  const { parent, simulate } = family();
  parent.InitialModule.startLifetime = constant(0.01);
  const sim = simulate();
  sim.advanceTime(2 * dt);
  expect(sim.nodes[0].particle!.emitter!.liveCount).toBe(0);
  const child = sim.nodes[1].particle!.emitter!;
  expect(child.liveCount).toBe(1);
  expect(child.particles[0].agePercent).toBeCloseTo(100 * dt, 4);
});
it("runs sources before earlier targets and does not start a disconnected burst", () => {
  const { parent, child } = family();
  parent.startDelay = constant(dt);
  const sim = createEffectSimulation(input, {
    nodes: [node(86, child), node(56, parent)],
    fadeSystems: new Set(),
  });
  const emitter = sim.nodes[0].particle!.emitter!;
  sim.advanceTime(dt);
  expect(emitter.totalBorn).toBe(0);
  sim.advanceTime(dt);
  expect(emitter.totalBorn).toBe(1);
  expect(emitter.pendingRequests).toBe(0);
});
it("shares a child pool and advances it only once per substep across sibling particles", () => {
  const { parent, child, simulate } = family();
  parent.EmissionModule.m_Bursts[0].countCurve = constant(3);
  child.EmissionModule.m_Bursts[0].countCurve = constant(2);
  const first = simulate(),
    second = simulate();
  first.advanceTime(dt * 2, { capacity: 0.25 });
  const pool = first.nodes[1].particle!.emitter!;
  expect(pool.liveCount).toBe(4);
  for (const p of pool.particles) expect(p.agePercent).toBeCloseTo(100 * dt, 4);
  expect(second.nodes[1].particle!.emitter!.totalBorn).toBe(0);
  second.advanceTime(dt);
  expect(second.nodes[1].particle!.emitter!.liveCount).toBe(6);
  first.advanceTime(dt);
  expect(pool.totalBorn).toBe(4);
});
it("keeps fractional emission per source particle instead of pooling across siblings", () => {
  const { parent, child, simulate } = family();
  parent.EmissionModule.m_Bursts[0].countCurve = constant(2);
  child.EmissionModule.m_Bursts = [];
  child.EmissionModule.rateOverTime = constant(16);
  const sim = simulate(),
    pool = sim.nodes[1].particle!.emitter!;
  sim.advanceTime(dt * 2);
  expect(pool.totalBorn).toBe(0);
  sim.advanceTime(dt);
  expect(pool.totalBorn).toBe(2);
});
it("uses world speed for distance but transforms the inherited velocity and position into child space", () => {
  const { parent, child, nodes, simulate } = family();
  parent.InitialModule.startSpeed = constant(2);
  child.InheritVelocityModule = { m_Mode: 0, m_Curve: constant(0.5) };
  child.EmissionModule.m_Bursts = [];
  child.EmissionModule.rateOverDistance = constant(16);
  nodes[1].local.position = vec(100);
  nodes[1].local.scale = vec(100, 100, 100);
  const sim = simulate(),
    pool = sim.nodes[1].particle!.emitter!;
  sim.advanceTime(2 * dt);
  expect(pool.totalBorn).toBe(1);
  const p = pool.particles[0];
  expect(p.position.x).toBeCloseTo(-0.01, 7);
  expect(p.position.z).toBeCloseTo((2 * dt) / 100, 7);
  expect(p.velocity.z).toBeCloseTo(0.01, 7);
  expect(p.agePercent).toBeLessThan(0.0001);
});
it("samples the gate once, shares delay quantiles, and preserves reversed endpoints", () => {
  const { parent, child, nodes, simulate } = family();
  parent.SubModule = { subEmitters: [target(86, 0.75), target(87, 0.75)] };
  const other = localBurst();
  child.startDelay = { ...constant(0.125), minScalar: 0, minMaxState: 3 };
  other.startDelay = { ...constant(0), minScalar: 0.125, minMaxState: 3 };
  nodes.push(node(87, other, 0));
  const random = vi.spyOn(Math, "random").mockReturnValue(0.25);
  onTestFinished(() => random.mockRestore());
  const sim = simulate();
  sim.advanceTime(dt);
  random.mockReturnValue(0.95);
  const counts = () =>
    sim.nodes.slice(1).map((n) => n.particle!.emitter!.totalBorn);
  expect(counts()).toEqual([0, 0]);
  sim.advanceTime(dt);
  expect(counts()).toEqual([1, 0]);
  sim.advanceTime(2 * dt);
  expect(counts()).toEqual([1, 1]);
  const rejected = simulate();
  rejected.advanceTime(dt);
  random.mockReturnValue(0);
  rejected.advanceTime(4 * dt);
  for (const n of rejected.nodes.slice(1))
    expect(n.particle!.emitter!.totalBorn).toBe(0);
});
it("drains existing particles on stop, clears the hierarchy on hide, and restarts without stale requests", () => {
  const { parent, child, simulate } = family();
  parent.EmissionModule.m_Bursts[0].cycleCount = 0;
  parent.EmissionModule.m_Bursts[0].repeatInterval = dt;
  child.InitialModule.startLifetime = constant(0.04);
  const sim = simulate(),
    root = sim.nodes[0],
    pool = sim.nodes[1].particle!.emitter!;
  sim.advanceTime(dt);
  root.particle!.stopEmitting = true;
  sim.advanceTime(dt);
  expect(pool.liveCount).toBe(1);
  sim.advanceTime(dt);
  expect(pool.liveCount).toBe(0);
  root.activeSelf = false;
  sim.advanceTime(dt);
  expect(pool.totalBorn).toBe(0);
  expect(pool.pendingRequests).toBe(0);
  root.particle!.stopEmitting = false;
  root.activeSelf = true;
  sim.advanceTime(dt);
  expect(pool.totalBorn).toBe(1);
});
it("prewarms the parent through the longest child's lifetime, aging the queued births", () => {
  const { parent, child, simulate } = family();
  parent.looping = parent.prewarm = true;
  parent.InitialModule.startLifetime = constant(0.1);
  parent.EmissionModule.m_Bursts[0].time = 0.5;
  child.InitialModule.startLifetime = constant(0.6);
  const sim = simulate();
  sim.advanceTime(dt);
  const pool = sim.nodes[1].particle!.emitter!;
  expect(sim.nodes[0].particle!.emitter!.liveCount).toBe(0);
  expect(pool.liveCount).toBe(1);
  expect(pool.particles[0].agePercent).toBeGreaterThan(70);
  expect(pool.pendingRequests).toBe(0);
});
it("rejects missing, recursive and shared targets before stepping", () => {
  const { parent, child, nodes } = family();
  expect(() => bindParticleLinks(nodes.slice(0, 1))).toThrow("56 -> 86");
  child.SubModule = { subEmitters: [target(56)] };
  expect(() => bindParticleLinks(nodes)).toThrow("86 -> 56");
  delete child.SubModule;
  expect(() => bindParticleLinks([...nodes, node(99, parent)])).toThrow(
    "99 -> 86",
  );
});

it("estimates the third valid slot from the current endpoint even if the first gate failed", () => {
  const { parent, child, nodes, simulate } = family();
  child.EmissionModule.m_Bursts = [];
  child.EmissionModule.rateOverTime = constant(16);
  parent.SubModule = {
    subEmitters: [
      { emitter: null, type: 0, emitProbability: 1 },
      target(86, 0),
      target(87),
      target(88),
    ],
  };
  nodes.push(
    node(87, structuredClone(child), 0),
    node(88, structuredClone(child), 0),
  );
  const sim = simulate();
  const born = () =>
    sim.nodes.slice(1).map((n) => n.particle!.emitter!.totalBorn);
  sim.advanceTime(2 * dt);
  expect(born()).toEqual([0, 0, 1]);
  sim.advanceTime(dt);
  expect(born()).toEqual([0, 1, 1]);
  const long = simulate();
  long.advanceTime(3 * dt);
  expect(long.nodes[3].particle!.emitter!.particles[0].agePercent).toBeCloseTo(
    100 * dt,
    4,
  );
});
it("starts the child interval exactly at zero for a non-binary parent lifetime", () => {
  const { parent, simulate } = family();
  parent.InitialModule.startLifetime = constant(0.511);
  const sim = simulate();
  sim.advanceTime(dt);
  expect(sim.nodes[1].particle!.emitter!.totalBorn).toBe(1);
});
