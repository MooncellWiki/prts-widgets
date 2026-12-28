import {
  evaluatePolynomial,
  hermiteCoefficients,
  hermiteSpan,
  mix,
  sample,
  stepValue,
  usesOptimizedCurves,
  type Curve,
} from "./particleModules";

type Keys = Curve["maxCurve"]["m_Curve"];
const f32 = Math.fround;

// Integration uses the Hermite polynomial in segment coordinates [0, 1].
function segment(left: Keys[number], right: Keys[number]) {
  const span = hermiteSpan(left, right);
  const held = stepValue(left, right);
  const d = held ?? left.value;
  const step = held !== undefined;
  const c = step ? 0 : Number(left.outSlope) * span;
  const b = step
    ? 0
    : 3 * (right.value - d) - 2 * c - Number(right.inSlope) * span;
  const a = step ? 0 : right.value - d - c - b;
  return {
    span,
    a,
    b,
    c,
    d,
    value: (x: number) => ((a * x + b) * x + c) * x + d,
    area: (x: number) =>
      span * x * ((((a * x) / 4 + b / 3) * x + c / 2) * x + d),
  };
}

// VelocityModule and RotationModule integrate in normalized lifetime.
// Each side of a two-curve range can have its own key times.
function areaUntil(keys: Keys, t: number) {
  const first = keys[0];
  let area = Math.min(t, first.time) * first.value;
  for (let i = 1; i < keys.length; i++) {
    const left = keys[i - 1],
      right = keys[i];
    if (t <= left.time) return area;
    if (right.time <= left.time) continue;
    const part = segment(left, right);
    area += part.area((Math.min(t, right.time) - left.time) / part.span);
  }
  const last = keys[keys.length - 1];
  return area + Math.max(0, t - last.time) * last.value;
}

export function curveIntegral(curve: Curve, t: number, random: number) {
  if (curve.minMaxState === 0 || curve.minMaxState === 3)
    return t * sample(curve, t, random);
  const max = areaUntil(curve.maxCurve.m_Curve, t);
  return (
    curve.scalar *
    (curve.minMaxState === 2
      ? mix(areaUntil(curve.minCurve.m_Curve, t), max, random)
      : max)
  );
}

// In 0x490E30 a zero cube-root term leads to division by zero and
// no usable roots. Only the integrated bounds use this solver. Keep
// integrating the actual velocity even if the bounds miss its reversal.
function dropsCubicRoots(
  left: Keys[number],
  right: Keys[number],
  scalar: number,
) {
  // The solver sees the scaled float polynomial in time coordinates.
  // Integration (0x492040, 0x492060) multiplies c2 by 1/3f. Differentiating
  // for the solver (0x491980, 0x491CA0) multiplies it by 3, rounding again.
  const { c3: a, c2, c1: c, c0: d } = hermiteCoefficients(left, right, scalar);
  if (Math.abs(a) < f32(1e-4)) return false;
  const b = f32(f32(c2 * f32(1 / 3)) * 3);
  const shift = (b / a) * (1 / 3);
  const p = (c / a) * (1 / 3) - shift * shift;
  const q = shift * shift * shift - (shift * (c / a)) / 2 + d / a / 2;
  return q >= 0 && Math.sqrt(q * q + p * p * p) === q;
}

// 0xAC7B10 uses time relative to the left key. Evaluating the polynomial
// at the right endpoint in float32 can shift the prewarm window.
function includeExtrema(keys: Keys, include: (value: number) => void) {
  include(keys[0].value);
  for (let i = 1; i < keys.length; i++) {
    const left = keys[i - 1],
      right = keys[i];
    // Even coincident keys contribute the polynomial at elapsed time zero.
    if (right.time < left.time) continue;
    const polynomial = hermiteCoefficients(left, right);
    const a = f32(3 * polynomial.c3);
    const b = f32(2 * polynomial.c2);
    const c = polynomial.c1;
    const root = (x: number) => {
      if (x >= 0 && f32(left.time + x) < right.time)
        include(evaluatePolynomial(polynomial, x));
    };
    if (Math.abs(a) >= f32(1e-5)) {
      const discriminant = f32(f32(b * b) - f32(f32(4 * a) * c));
      if (discriminant >= 0) {
        const d = f32(Math.sqrt(discriminant));
        const scale = f32(0.5 / a);
        root(f32(f32(d - b) * scale));
        root(f32(f32(-d - b) * scale));
      }
    } else if (Math.abs(b) > f32(1e-5)) {
      root(f32(-c / b));
    }
    include(evaluatePolynomial(polynomial, right.time - left.time));
  }
}

// PC 2801 MinMaxCurve::FindMinMax (0xACC4B0). A single constant is paired
// with zero. Two constants keep their endpoints, even with the same sign.
export function curveRange(curve: Curve, integrate = false) {
  const { scalar, minMaxState } = curve;
  if (minMaxState === 0 || minMaxState === 3) {
    const other = minMaxState === 3 ? curve.minScalar : 0;
    return [Math.min(other, scalar), Math.max(other, scalar)] as const;
  }

  // FindMinMaxIntegrated (0xACC7E0) selects one representation for both
  // curves. Only the generic bounds extend the last segment to 1.01f.
  const optimized = integrate && usesOptimizedCurves(curve);
  const end = optimized ? 1 : f32(1.01);
  let min = Infinity,
    max = -Infinity;
  function include(value: number) {
    min = Math.min(min, value);
    max = Math.max(max, value);
  }

  function visit({ m_Curve: keys }: Curve["maxCurve"]) {
    if (!integrate) return includeExtrema(keys, include);
    const first = keys[0],
      last = keys[keys.length - 1];
    let area = optimized ? 0 : first.time * first.value;
    include(0);
    if (keys.length === 1) {
      include(end * first.value);
      return;
    }
    include(area);
    for (let i = 1; i < keys.length; i++) {
      const left = keys[i - 1],
        right = keys[i];
      if (right.time <= left.time) continue;
      const part = segment(left, right);
      const { span, a, b, c, value } = part;
      const integral = (x: number) => area + part.area(x);
      const discriminant = b * b - 3 * a * c;
      const roots =
        a === 0
          ? b === 0
            ? []
            : [-c / (2 * b)]
          : discriminant < 0
            ? []
            : [
                (-b - Math.sqrt(discriminant)) / (3 * a),
                (-b + Math.sqrt(discriminant)) / (3 * a),
              ];
      // The optimized builder snaps the outer times to 0 and 1. The
      // generic builder (0x4908B0) adds a constant tail if the last key
      // precedes 1, otherwise it extrapolates the final polynomial.
      const startTime = optimized && i === 1 ? 0 : left.time;
      const endTime =
        right === last && (optimized || last.time === 1) ? end : right.time;
      const limit = (endTime - startTime) / span;
      const turns = roots.filter((x) => x >= 0 && x < limit);
      if (dropsCubicRoots(left, right, scalar)) {
        area = integral(limit);
        include(area);
        continue;
      }
      // FindMinMaxIntegrated (0xACC7E0). Each monotone segment can
      // cross zero once, giving an extremum of the displacement.
      let from = 0;
      for (const to of [...turns.sort((x, y) => x - y), limit]) {
        const start = value(from);
        if (start * value(to) < 0) {
          let lo = from,
            hi = to;
          for (let j = 0; j < 24; j++) {
            const mid = (lo + hi) / 2;
            if (start * value(mid) > 0) lo = mid;
            else hi = mid;
          }
          include(integral(hi));
        }
        include(integral(to));
        from = to;
      }
      area = integral(limit);
    }
    if (!optimized && last.time !== 1)
      include(area + (end - last.time) * last.value);
  }
  visit(curve.maxCurve);
  if (minMaxState === 2) visit(curve.minCurve);
  // 0xACC4B0 preserves the slot order after applying a negative scalar.
  if (!integrate) return [f32(min * scalar), f32(max * scalar)] as const;
  if (scalar < 0) return [max * scalar, min * scalar] as const;
  return [min * scalar, max * scalar] as const;
}
