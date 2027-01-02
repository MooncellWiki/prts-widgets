import {
  createCurveSampler,
  hasEmissionRate,
  truncateInt32,
  type ParticleSystem,
  type Vector3,
} from "./particleModules";
import { maxParticleStep } from "./particleProcedural";
import { createRandomStream, type RandomStream } from "./particleRandom";

const f32 = Math.fround;
type Burst = ParticleSystem["EmissionModule"]["m_Bursts"][number];

// EmitCommon (0xAF17A0) shares the fractional remainder between distance
// and time. Capacity only limits allocation after the count is consumed.
function accumulate(carry: number, amount: number, burst = 0) {
  const total = f32(carry + amount);
  // EmitCommon (0xAF17D5) truncates toward zero even for a negative
  // wrap tail. Keep the low bits for clipping, then subtract the
  // unsigned count rounded back to float (0xAF17EC–0xAF180E).
  const continuous =
    total >= -(2 ** 63) && total < 2 ** 64 ? Math.trunc(total) : 2 ** 63;
  const emitted = continuous < 0 ? f32(2 ** 64 + continuous) : continuous;
  carry = f32(total - emitted);
  const spacing = amount >= f32(1e-4) ? f32(1 / amount) : 1;
  // 0xAF1BFB sign-extends the burst. Keep it separate until clipping
  // so even a rate above 2^53 cannot lose small burst groups.
  return { burst, continuous, spacing, carry };
}
export type EmissionBatch = ReturnType<typeof accumulate>;

function prepareBurst(burst: Burst) {
  const { countCurve: curve, cycleCount, probability } = burst;
  const time = f32(burst.time);
  const interval = f32(burst.repeatInterval ?? 0);
  const sampleCount = createCurveSampler(curve);

  // EmitBursts (0xAF0D60) makes at most one request per entry per
  // segment. The first trigger belongs to [from, to). Subsequent triggers
  // compare interval indices, so a repeat at the right endpoint counts.
  function triggers(from: number, to: number, allowRepeat: boolean) {
    if (time >= to || probability <= 0) return false;
    if (time >= from) return true;
    if (!allowRepeat || cycleCount === 1 || !interval) return false;
    const first = f32(f32(from - time) / interval);
    if (cycleCount && first >= cycleCount - 1) return false;
    const last = f32(f32(to - time) / interval);
    return Math.trunc(last) > Math.trunc(first);
  }

  // AccumulateBurst (0xAF0B80) draws an inclusive integer for two constants.
  function count(phase: number, stream: RandomStream) {
    if (probability < 1 && stream.value() >= probability) return 0;
    if (curve.minMaxState === 0) return truncateInt32(curve.scalar);
    if (curve.minMaxState === 3) {
      const lo = truncateInt32(Math.min(curve.minScalar, curve.scalar));
      const hi = truncateInt32(Math.max(curve.minScalar, curve.scalar));
      // An overflowing upper endpoint can reverse the draw (0xAF0C8A).
      const width = hi + 1 - lo;
      if (!width) return lo;
      return lo + Math.sign(width) * (stream.word() % Math.abs(width));
    }
    return truncateInt32(sampleCount(phase, stream.value()));
  }
  return { triggers, count, dependsOnHistory: sampleCount.dependsOnHistory };
}

// Each burst has its own curve history across trial, live simulation and
// reactivation. The fractional remainder and random stream belong to Play.
export function prepareEmission(system: ParticleSystem) {
  const { rateOverTime, rateOverDistance, m_Bursts } = system.EmissionModule;
  const duration = f32(system.lengthInSec);
  const sampleRate = hasEmissionRate(rateOverTime)
    ? createCurveSampler(rateOverTime)
    : undefined;
  const sampleDistance = hasEmissionRate(rateOverDistance)
    ? createCurveSampler(rateOverDistance)
    : undefined;
  const bursts = m_Bursts.map(prepareBurst);

  function emitBursts(
    from: number,
    to: number,
    stream: RandomStream,
    allowRepeat = true,
  ) {
    let count = 0;
    for (const burst of bursts) {
      if (burst.triggers(from, to, allowRepeat))
        count += burst.count(f32(to / duration), stream);
    }
    return count;
  }

  // EmitOverDistance (0xAF1840) uses speed in world units per second.
  const emitDistance =
    sampleDistance &&
    ((
      phase: number,
      seconds: number,
      velocity: Vector3,
      carry: number,
      stream: RandomStream,
    ) => {
      const value = sampleDistance(phase, stream.value());
      const density = value > 0 ? f32(value) : 0;
      const { x, y, z } = velocity;
      const xy = f32(f32(x * x) + f32(y * y));
      const speed = f32(Math.sqrt(f32(xy + f32(z * z))));
      return accumulate(carry, f32(speed * f32(density * seconds)));
    });

  // EmitOverTime samples the right endpoint of each part of a wrapped
  // interval. The two segments share one batch.
  function emitTime(
    from: number,
    to: number,
    carry: number,
    stream: RandomStream,
  ) {
    // A rounded prewarm start can be negative. Clamp the interval for
    // rates and bursts (0xAF1AB8, 0xAF1B9F) without changing the clock.
    from = Math.max(0, from);
    to = Math.max(0, to);
    // 0xAF19F0 consumes one draw even for a constant rate, before bursts.
    const random = stream.value();
    const rate = (at: number) => {
      const value = sampleRate?.(f32(at / duration), random) ?? 0;
      // Both 0xAF1B06 and 0xAF1B77 select zero for a NaN sample.
      return value > 0 ? f32(value) : 0;
    };
    // 0xAF1AFD evaluates the new endpoint before the old tail (0xAF1B4A).
    // Even a zero-length head refreshes the shared segment cache.
    const endRate = rate(to);
    const wrap = from > to;
    const amount = wrap
      ? f32(f32(rate(duration) * f32(duration - from)) + f32(endRate * to))
      : f32(endRate * f32(to - from));
    // Only the new cycle can repeat. Include an authored first trigger
    // exactly at duration in the old cycle.
    const extra = wrap
      ? emitBursts(0, to, stream) +
        emitBursts(from, f32(duration + 1e-4), stream, false)
      : emitBursts(from, to, stream);
    return accumulate(carry, amount, extra);
  }

  // ComputePrewarmStartParameters (0xAC8EF1–0xAC8F9C) steps on the
  // unwrapped clock. Only the sampled segments escape the trial.
  function trial(from: number, to: number, seed: number) {
    if (
      !sampleRate?.dependsOnHistory &&
      !bursts.some((b) => b.dependsOnHistory)
    )
      return;
    const stream = createRandomStream(seed);
    for (let t = from; f32(t + f32(1e-4)) < to;) {
      const next = f32(t + maxParticleStep);
      emitTime(f32(t % duration), f32(next % duration), 0, stream);
      t = next;
    }
  }
  return { emitTime, emitDistance, trial };
}
