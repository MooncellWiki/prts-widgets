import { curveRange } from "./particleCurveRange";
import {
  emitsOverTime,
  repeats,
  type Curve,
  type ParticleSystem,
} from "./particleModules";

import type { BirthSamples } from "./particleRandom";

const f32 = Math.fround;
// PC 2801 globalgamemanagers, both Fixed Timestep and Maximum Particle Timestep.
export const maxParticleStep = f32(0.0333333);

// Update1Incremental (0xAD705F) coarsens both fixed and regular steps.
// Keep a longer step across the ten-second boundary, until the final five.
export function particleStep(
  pending: number,
  duration: number,
  step = maxParticleStep,
  previous = step,
) {
  if (pending <= 5) return Math.min(step, pending);
  const limit = pending > 10 ? 1 : f32(0.2);
  return previous <= limit ? Math.min(duration, limit) : previous;
}

// A burst filling the remaining slots can include the full rate group
// from the same step. Reserve room for it even on delayed activation.
export function prewarmBurstPadding(system: ParticleSystem) {
  const { m_Bursts, rateOverTime } = system.EmissionModule;
  if (
    !system.looping ||
    !system.prewarm ||
    !emitsOverTime(rateOverTime) ||
    !m_Bursts.length ||
    !supportsProcedural(system) ||
    curveRange(m_Bursts[0].countCurve)[1] <= 0
  )
    return 0;
  const rate = curveRange(rateOverTime)[1];
  if (rate <= 0) return 0;
  const span = curveRange(system.InitialModule.startLifetime)[1];
  const step = Math.max(
    maxParticleStep,
    particleStep(span, system.lengthInSec),
  );
  // Allow one extra slot for rounding the float interval and carry.
  return Math.ceil(rate * step) + 1;
}

// CurvesSupportProcedural (0xAC9F70 -> 0x4921D0) accepts at most eight
// polynomial segments. Only clamped tails can add a constant segment.
function procedural(curve: Curve) {
  const fits = ({
    m_Curve: keys,
    m_PreInfinity,
    m_PostInfinity,
  }: Curve["maxCurve"]) => {
    let segments = keys.length - 1;
    if (keys[0].time !== 0) {
      if (repeats(m_PreInfinity)) return false;
      segments++;
    }
    if (keys[keys.length - 1].time !== 1) {
      if (repeats(m_PostInfinity)) return false;
      segments++;
    }
    return segments <= 8;
  };
  return (
    curve.minMaxState === 0 ||
    curve.minMaxState === 3 ||
    (fits(curve.maxCurve) && (curve.minMaxState !== 2 || fits(curve.minCurve)))
  );
}

// PC 2801 DetermineSupportsProcedural (0xACA0E0) for modules admitted by
// unsupportedModule. Prewarm and bounds use the same predicate.
export function supportsProcedural(system: ParticleSystem) {
  const {
    InitialModule: initial,
    ShapeModule: shape,
    VelocityModule: velocity,
    RotationModule: rotation,
  } = system;
  return !(
    system.moveWithTransform !== 0 ||
    system.stopAction ||
    (velocity && ![velocity.x, velocity.y, velocity.z].every(procedural)) ||
    (rotation && !procedural(rotation.curve)) ||
    (shape && shape.type !== 5 && shape.arc.mode !== 0) ||
    system.NoiseModule ||
    system.ClampVelocityModule ||
    initial.gravityModifier.minMaxState !== 0 ||
    initial.startLifetime.scalar === Infinity
  );
}

interface BirthGroup {
  time: number;
  count: number;
  age: number;
  carry: number;
  spacing: number;
}

// Update1Incremental -> StartParticlesProcedural (0xAD6F40 -> 0xAD5BF0).
// Capacity belongs to recorded births until the entire prewarm has finished.
export class ProceduralPrewarm {
  private readonly groups: BirthGroup[] = [];

  constructor(private remaining: number) {}

  record(
    time: number,
    dt: number,
    emission: {
      count: number;
      continuous: number;
      spacing: number;
      carry: number;
    },
  ) {
    for (const group of this.groups) group.age = f32(group.age + dt);
    if (this.remaining <= 0 || !emission.count) return;

    // A burst occupies the beginning of the step. The continuous group
    // follows it, newest first, with offsets from the end of the step.
    const burst = Math.min(
      this.remaining,
      emission.count - emission.continuous,
    );
    if (burst > 0) {
      // At the exact capacity boundary 0xAD5BF0 folds every rate birth
      // into the burst record and gives them all the age of the burst.
      const count =
        burst === this.remaining ? burst + emission.continuous : burst;
      this.groups.push({ time, count, age: dt, carry: 0, spacing: 0 });
      this.remaining -= burst;
    }
    const count = Math.min(this.remaining, emission.continuous);
    if (count > 0) {
      this.groups.push({
        time,
        count,
        age: 0,
        carry: emission.carry,
        spacing: f32(dt * emission.spacing),
      });
      this.remaining -= count;
    }
  }

  // InitialModule::GenerateProcedural (0xB0EBA0) discards fully expired
  // four-lane groups. In a surviving group expired lanes stay at 100%
  // until the next regular step, including the last partial group.
  generate(
    duration: number,
    birth: (index: number) => BirthSamples,
    lifetimeAt: (phase: number, random: number) => number,
    emit: (
      phase: number,
      speedPhase: number,
      samples: BirthSamples,
      lifetime: number,
      age: number,
      remainingLifetime: number,
    ) => void,
  ) {
    const samples: BirthSamples[] = [];
    const lifetimes = new Float32Array(4);
    const ages = new Float32Array(4);
    const remaining = new Float32Array(4);
    const inverseDuration = f32(1 / duration);
    for (const group of this.groups) {
      const { time, count, age, carry, spacing } = group;
      // GenerateProcedural divides for the initial attributes. UpdateProcedural
      // (0xADAD10) rebuilds the speed phase using a rounded reciprocal.
      const phase = f32(time / duration);
      const speedPhase = f32(time * inverseDuration);
      for (let first = 0; first < count; first += 4) {
        const lanes = Math.min(count - first, 4);
        let expired = true;
        for (let i = 0; i < 4; i++) {
          const offset = i < lanes ? f32(f32(first + i + carry) * spacing) : 0;
          // Advance all four seeded lanes even when this group expires.
          samples[i] = birth(first + i);
          lifetimes[i] = Math.max(1e-6, lifetimeAt(phase, samples[i].lifetime));
          ages[i] = age + offset;
          // GenerateProcedural subtracts before rounding the per-lane age.
          // Reusing ages[i] here can delay expiry by a whole frame.
          remaining[i] = f32(lifetimes[i] - age) - offset;
          if (remaining[i] > 0) expired = false;
        }
        if (expired) continue;
        for (let i = 0; i < lanes; i++)
          emit(
            phase,
            speedPhase,
            samples[i],
            lifetimes[i],
            ages[i],
            remaining[i],
          );
      }
    }
  }
}
