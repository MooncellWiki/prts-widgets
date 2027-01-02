import {
  hasEmissionRate,
  repeats,
  type Curve,
  type ParticleSystem,
} from "./particleModules";

import type { EmissionBatch } from "./particleEmission";
import type { BirthSamples, ParticleRandom } from "./particleRandom";

const f32 = Math.fround;
// PC 2801 globalgamemanagers, both Fixed Timestep and Maximum Particle Timestep.
export const maxParticleStep = f32(0.0333333);

// Web budget per prewarm, including folded bursts. At 216 bytes per
// quad this bounds the replay's geometry at 13.5 MiB before GPU upload.
const maxReplayParticles = 65_536;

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

// PC 2801 DetermineSupportsProcedural (0xACA0E0). Prewarm and bounds
// both use incremental simulation for per-particle trails.
export function supportsProcedural(system: ParticleSystem) {
  const {
    InitialModule: initial,
    ShapeModule: shape,
    VelocityModule: velocity,
    RotationModule: rotation,
  } = system;
  return !(
    system.moveWithTransform !== 0 ||
    hasEmissionRate(system.EmissionModule.rateOverDistance) ||
    system.stopAction ||
    system.TrailModule?.mode === 0 ||
    (velocity && ![velocity.x, velocity.y, velocity.z].every(procedural)) ||
    (rotation && !procedural(rotation.curve)) ||
    (shape && shape.type !== 5 && shape.arc.mode !== 0) ||
    system.NoiseModule ||
    system.ClampVelocityModule ||
    initial.gravityModifier.minMaxState !== 0 ||
    initial.startLifetime.scalar === Infinity
  );
}

// AddNewParticles (0xAC66FB) and StartParticlesProcedural (0xAD5D60)
// add the signed burst and wide rate count to occupied slots before an
// unsigned comparison. A still-negative sum exceeds any particle limit.
export function clippedBirths(
  occupied: number,
  capacity: number,
  requested: number,
) {
  if (occupied >= capacity) return 0;
  const free = capacity - occupied;
  return occupied + requested < 0 ? free : Math.min(free, requested);
}

interface BirthGroup {
  time: number;
  count: number;
  rateCount: number;
  birthStep: number;
  age: number;
  carry: number;
  spacing: number;
}

// Update1Incremental -> StartParticlesProcedural (0xAD6F40 -> 0xAD5BF0).
// Capacity belongs to recorded births until the entire prewarm has finished.
export class ProceduralPrewarm {
  private readonly groups: BirthGroup[] = [];
  private step = 0;
  private steps = 0;
  private firstGroup = 0;
  private recorded = 0;

  constructor(private readonly capacity: number) {}

  // 0xAD7180 adds the current step to each earlier record in float32.
  // Within an equal-step run all groups share one suffix age table.
  // Walk it backwards, storing only entries that have births.
  private finishRun() {
    let age = 0;
    let step = this.steps;
    for (let i = this.groups.length - 1; i >= this.firstGroup; i--) {
      const group = this.groups[i];
      while (step > group.birthStep) {
        age = f32(age + this.step);
        step--;
      }
      group.age = age;
    }
    // Only the final five seconds can follow a coarser run. Earlier
    // groups need each of those additions rounded onto their own age.
    for (let i = 0; i < this.firstGroup; i++) {
      let age = this.groups[i].age;
      for (let j = 0; j < this.steps; j++) age = f32(age + this.step);
      this.groups[i].age = age;
    }
    this.firstGroup = this.groups.length;
    this.steps = 0;
  }

  record(time: number, dt: number, emission: EmissionBatch) {
    if (dt !== this.step) {
      this.finishRun();
      this.step = dt;
    }
    this.steps++;
    const { continuous, carry } = emission;
    const requested = continuous + emission.burst;
    const added = clippedBirths(this.recorded, this.capacity, requested);
    if (added <= 0) return;
    const spacing = f32(dt * emission.spacing);

    // A burst occupies the beginning of the step. The continuous group
    // follows it, newest first, with offsets from the end of the step.
    // A negative rate count represents a wide unsigned rate request.
    // Only a negative burst can fill the burst group by wrapping.
    const burst =
      requested < 0 && continuous >= 0
        ? added
        : Math.min(added, Math.max(0, emission.burst));
    if (burst > 0) {
      // At the exact capacity boundary 0xAD5BF0 folds every rate birth
      // into the burst. Only the replay field (0xAD5DFE) is 32-bit.
      const count =
        burst === added ? (burst + (continuous >>> 0)) >>> 0 : burst;
      // The next step sums the stored replay counts (0xAD5D30).
      this.recorded += count;
      this.groups.push({
        time,
        count,
        rateCount: 0,
        birthStep: this.steps - 1,
        age: 0,
        carry,
        spacing,
      });
    }
    const count = added - burst;
    if (count > 0) {
      this.recorded += count;
      this.groups.push({
        time,
        count,
        rateCount: count,
        birthStep: this.steps,
        age: 0,
        carry,
        spacing,
      });
    }
  }

  // InitialModule::GenerateProcedural (0xB0EBA0) discards fully expired
  // four-lane groups. In a surviving group expired lanes stay at 100%
  // until the next regular step, including the last partial group.
  generate(
    duration: number,
    streams: ParticleRandom,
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
    // Skip the whole replay before allocating particles or advancing
    // their random streams. Regular frames can still emit normally.
    if (this.recorded > maxReplayParticles) return;
    this.finishRun();
    const lifetimes = new Float32Array(4);
    const remaining = new Float32Array(4);
    const inverseDuration = f32(1 / duration);
    let slot = 0;
    for (const group of this.groups) {
      const { time, count, rateCount, age, carry, spacing } = group;
      // GenerateProcedural divides for the initial attributes. UpdateProcedural
      // (0xADAD10) rebuilds the speed phase using a rounded reciprocal.
      const phase = f32(time / duration);
      const speedPhase = f32(time * inverseDuration);
      let written = 0;
      let motionIndex = carry;
      for (let first = 0; first < count; first += 4) {
        let expired = true;
        for (let i = 0; i < 4; i++) {
          // GenerateProcedural (0xB0EF9B) tests the unshifted lane.
          const index = first + i;
          const offset =
            index < rateCount ? f32(f32(index + carry) * spacing) : 0;
          // 0xB0F1CC skips all draws after lifetime if the whole group expires.
          const random = streams.prewarmLifetime(i);
          lifetimes[i] = Math.max(1e-6, lifetimeAt(phase, random));
          // GenerateProcedural subtracts before rounding the per-lane age.
          remaining[i] = f32(lifetimes[i] - age) - offset;
          if (remaining[i] > 0) expired = false;
        }
        if (expired) continue;
        // 0xB0F1F6 only consumes output slots for surviving groups. After
        // a skip, even the zero-offset padding of the tail can be committed.
        const lanes = Math.min(count - written, 4);
        for (let i = 0; i < lanes; i++) {
          // UpdateProcedural (0xADB380) includes carry in the comparison.
          // Negative carry shortens motion even for the first burst slot.
          const offset =
            motionIndex < rateCount ? f32(motionIndex * spacing) : 0;
          emit(
            phase,
            speedPhase,
            streams.prewarmBirth(i, slot++),
            lifetimes[i],
            f32(age + offset),
            remaining[i],
          );
          motionIndex = f32(motionIndex + 1);
        }
        written += lanes;
      }
    }
  }
}
