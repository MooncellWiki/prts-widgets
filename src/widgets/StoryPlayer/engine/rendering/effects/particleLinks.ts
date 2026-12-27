import { curveRange } from "./particleCurveRange";
import { sample, type ParticleSystem, type Vector3 } from "./particleModules";

import type { NodeData } from "./effectPrefab";
import type { EmissionState } from "./particleEmission";
import type { Particle } from "./particleSystem";

const f32 = Math.fround;

export class UnsupportedParticleLink extends Error {}

export interface ChildRequest {
  state: EmissionState;
  start: number;
  end: number;
  t0: number;
  t1: number;
  position: Vector3;
  velocity: Vector3;
  remaining: number;
  batch: { prewarm: boolean; pending: number };
}
interface Target {
  system: ParticleSystem;
  probability: number;
  storedCarry: boolean;
  queue: ChildRequest[];
}

export interface ParticleLinks {
  incoming?: ChildRequest[];
  targets?: Target[];
}

// Each 2801 AVG Birth target has a single source system. Bind by archive
// reference before creating any emitter, regardless of hierarchy/draw order.
export function bindParticleLinks(nodes: NodeData[]) {
  const sources = new Map<number, number>();
  const links: ParticleLinks[] = nodes.map((node, i) => {
    const id = node.particle?.id;
    if (id !== undefined) sources.set(id, i);
    return {};
  });
  for (const [i, node] of nodes.entries()) {
    const binding = node.particle;
    if (!binding) continue;
    for (const link of binding.system.SubModule?.subEmitters ?? []) {
      if (!link.emitter) continue;
      const index = sources.get(link.emitter.$ref);
      const child = index === undefined ? undefined : nodes[index].particle;
      if (
        binding.mode !== "simulate" ||
        index === undefined ||
        child?.mode !== "simulate" ||
        link.type !== 0 ||
        link.properties ||
        index === i ||
        links[index].incoming ||
        links[i].incoming ||
        links[index].targets
      ) {
        throw new UnsupportedParticleLink(
          `Unsupported Birth link ${binding.id} -> ${link.emitter.$ref}`,
        );
      }
      const queue: ChildRequest[] = [];
      links[index].incoming = queue;
      // B10010 sorts by type and runtime instance ID after removing empty
      // slots. The archive has no instance IDs, so keep valid links in file
      // order. Only the first two slots have persistent storage (AF0EE0).
      const targets = (links[i].targets ??= []);
      targets.push({
        system: child.system,
        probability: link.emitProbability,
        storedCarry: targets.length < 2,
        queue,
      });
    }
  }
  return links;
}

// B13D30 reconstructs overflow slots using *parent simulation* speed at
// the end of this interval. The actual distance batch uses world speed.
function estimateCarry(
  { rateOverTime, rateOverDistance }: ParticleSystem["EmissionModule"],
  { x, y, z }: Vector3,
  t1: number,
) {
  const yz = f32(f32(y * y) + f32(z * z));
  const speed = f32(Math.sqrt(f32(yz + f32(x * x))));
  const rate = f32(rateOverTime.scalar + f32(rateOverDistance.scalar * speed));
  const total = f32(rate * t1);
  return total - Math.floor(total);
}

export interface ParticleObserver {
  childLifetime: number;
  record: (particle: Particle, ageDelta: number, remaining: number) => void;
  finish: (pending: number, prewarm: boolean) => void;
}

// Sub.Update (0xB13D30) runs on birth and on each live post-simulation
// range. Keep the source fraction on its particle, never on the drawing slot.
export function observeChildren(
  targets: Target[],
  speed: number,
  project: (p: Vector3) => Vector3,
  projectVelocity: (v: Vector3) => Vector3,
): ParticleObserver {
  const sources = new WeakMap<
    Particle,
    { delay: number; carry: number; target: Target }[]
  >();
  let batch = { prewarm: false, pending: 0 };
  // 0xAC8270 includes the longest child's lifetime, excluding startDelay.
  const childLifetime = Math.max(
    0,
    ...targets.map(({ system }) => {
      const upper = curveRange(system.InitialModule.startLifetime)[1];
      return Number.isFinite(upper) ? upper : system.lengthInSec;
    }),
  );
  return {
    childLifetime,
    record(p, ageDelta, remaining) {
      let states = sources.get(p);
      if (!states) {
        // The gate and delay each reuse one draw for all slots on a particle.
        const gate = Math.random(),
          delay = Math.random();
        states = targets
          .filter((t) => t.probability > 0 && t.probability >= gate)
          .map((target) => ({
            target,
            carry: 0,
            delay: f32(sample(target.system.startDelay, 0, delay)),
          }));
        sources.set(p, states);
      }
      const inverse = p.inverseLifetime;
      const prev = f32(p.agePercent - ageDelta);
      for (const state of states) {
        const offset = f32(state.delay * inverse);
        const end = f32(f32(p.agePercent * f32(0.01)) - offset);
        if (end < 0 || end >= 1) continue;
        const start = f32(f32(prev * f32(0.01)) - offset);
        const t0 = f32(start / inverse),
          t1 = f32(end / inverse);
        const { system, queue } = state.target;
        if (!(t1 > t0) || (!system.looping && t1 >= system.lengthInSec))
          continue;
        // Snapshot now. The particle may have died or changed position
        // by the time the parent has finished this frame.
        const fraction = state.target.storedCarry
          ? state
          : { carry: estimateCarry(system.EmissionModule, p.velocity, t1) };
        queue.push({
          state: fraction,
          start,
          end,
          t0,
          t1,
          position: project(p.position),
          velocity: projectVelocity(p.velocity),
          remaining: remaining / speed,
          batch,
        });
      }
    },
    finish(pending, prewarm) {
      batch.prewarm = prewarm;
      batch.pending = pending / speed;
      batch = { prewarm: false, pending: 0 };
    },
  };
}
