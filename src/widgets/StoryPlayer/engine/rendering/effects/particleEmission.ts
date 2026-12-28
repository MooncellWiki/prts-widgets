import {
  emitsOverTime,
  sample,
  type Curve,
  type ParticleSystem,
  type Vector3,
} from "./particleModules";

const f32 = Math.fround;
type Emission = ParticleSystem["EmissionModule"];

// AccumulateBurst (0xAF0B80) draws an inclusive integer for two constants.
// Curves are sampled at the emission interval's right endpoint.
function burstCount(curve: Curve, phase: number) {
  if (curve.minMaxState !== 3)
    return Math.max(0, Math.trunc(f32(sample(curve, phase))));
  const lo = Math.trunc(Math.min(curve.minScalar, curve.scalar));
  const hi = Math.trunc(Math.max(curve.minScalar, curve.scalar));
  return Math.max(0, lo + Math.floor(Math.random() * (hi - lo + 1)));
}

// EmitBursts (0xAF0D60) makes at most one request per entry per
// segment. The first trigger belongs to [from, to). Subsequent triggers
// compare interval indices, so a repeat at the right endpoint counts.
function bursts(
  emission: Emission,
  from: number,
  to: number,
  duration: number,
  allowRepeat = true,
) {
  let count = 0;
  for (const burst of emission.m_Bursts) {
    const { cycleCount, repeatInterval, probability } = burst;
    const time = f32(burst.time);
    if (time >= to || probability <= 0) continue;
    if (time < from) {
      if (!allowRepeat || cycleCount === 1 || !repeatInterval) continue;
      const interval = f32(repeatInterval);
      const first = f32(f32(from - time) / interval);
      if (cycleCount && first >= cycleCount - 1) continue;
      const last = f32(f32(to - time) / interval);
      if (Math.trunc(last) <= Math.trunc(first)) continue;
    }
    if (probability >= 1 || Math.random() < probability)
      count += burstCount(burst.countCurve, f32(to / duration));
  }
  return count;
}

// EmitCommon (0xAF17A0). Distance and time use the same remainder. Bursts
// bypass it, and capacity only limits allocation after the count is consumed.
export interface EmissionState {
  carry: number;
}
function accumulate(state: EmissionState, amount: number, extra: number) {
  const total = f32(state.carry + amount);
  const continuous = Math.floor(total);
  state.carry = f32(total - continuous);
  return {
    count: continuous + extra,
    continuous,
    spacing: amount >= 1e-4 ? f32(1 / amount) : 1,
    carry: state.carry,
  };
}
export type EmissionBatch = ReturnType<typeof accumulate>;

export function emitDistance(
  state: EmissionState,
  rate: Curve,
  phase: number,
  seconds: number,
  velocity: Vector3,
) {
  const density = f32(Math.max(0, sample(rate, phase)));
  const { x, y, z } = velocity;
  const xy = f32(f32(x * x) + f32(y * y));
  const speed = f32(Math.sqrt(f32(xy + f32(z * z))));
  return accumulate(state, f32(speed * f32(density * seconds)), 0);
}

// EmitOverTime (0xAF19F0) samples each segment of a wrapped interval at
// its own right endpoint. Preserve a single batch through the wrap.
export function emitTime(
  state: EmissionState,
  system: ParticleSystem,
  from: number,
  to: number,
) {
  const duration = f32(system.lengthInSec);
  const emission = system.EmissionModule;
  const { rateOverTime } = emission;
  const random = rateOverTime.minMaxState >= 2 ? Math.random() : 0;
  const rate = (at: number) =>
    emitsOverTime(rateOverTime)
      ? f32(Math.max(0, sample(rateOverTime, f32(at / duration), random)))
      : 0;
  const wrap = from > to;
  const amount = wrap
    ? f32(f32(rate(duration) * f32(duration - from)) + f32(rate(to) * to))
    : f32(rate(to) * f32(to - from));
  const extra = wrap
    ? // Only the new cycle can repeat. Include an authored first trigger
      // exactly at duration in the old cycle.
      bursts(emission, 0, to, duration) +
      bursts(emission, from, f32(duration + 1e-4), duration, false)
    : bursts(emission, from, to, duration);
  return accumulate(state, amount, extra);
}
