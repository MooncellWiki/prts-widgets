import {
  evaluatePolynomial,
  hermiteCoefficients,
  mixFloat,
  sample,
  usesOptimizedCurves,
  type Curve,
} from "./particleModules";

type Keys = Curve["maxCurve"]["m_Curve"];
const f32 = Math.fround;

// Build (0xAC7830 / 0xAC78C0) scales the polynomial before Integrate
// (0x492040 / 0x492060). Motion and bounds use the same coefficients.
function integratedCoefficients(
  left: Keys[number],
  right: Keys[number],
  scalar: number,
) {
  const p = hermiteCoefficients(left, right, scalar);
  p.c3 = f32(p.c3 * 0.25);
  p.c2 = f32(p.c2 * f32(1 / 3));
  p.c1 = f32(p.c1 * 0.5);
  return p;
}

// GenerateIntegrationCache (0x491ED0) rounds the accumulated area at
// each knot. A later segment can almost cancel the entire prefix.
function addArea(
  area: number,
  p: ReturnType<typeof integratedCoefficients>,
  elapsed: number,
) {
  return f32(area + f32(elapsed * evaluatePolynomial(p, elapsed)));
}

function areaUntil(keys: Keys, t: number, scalar: number, optimized: boolean) {
  const first = keys[0],
    last = keys[keys.length - 1];
  const start = optimized || keys.length === 1 ? 0 : first.time;
  const initial = f32(first.value * scalar);
  if (keys.length === 1 || t <= start) return f32(t * initial);
  let area = f32(start * initial);
  for (let i = 1; i < keys.length; i++) {
    const left = keys[i - 1],
      right = keys[i];
    const end = optimized && right === last ? 1 : right.time;
    const elapsed = f32(Math.min(t, end) - (i === 1 ? start : left.time));
    area = addArea(area, integratedCoefficients(left, right, scalar), elapsed);
    if (t <= end) return area;
  }
  return f32(area + f32(f32(t - last.time) * f32(last.value * scalar)));
}

export function curveIntegral(
  curve: Curve,
  t: number,
  random: number,
  optimized?: boolean,
) {
  if (curve.minMaxState === 0 || curve.minMaxState === 3)
    return f32(t * sample(curve, t, random));
  optimized ??= usesOptimizedCurves(curve);
  const max = areaUntil(curve.maxCurve.m_Curve, t, curve.scalar, optimized);
  return curve.minMaxState === 2
    ? mixFloat(
        areaUntil(curve.minCurve.m_Curve, t, curve.scalar, optimized),
        max,
        random,
      )
    : max;
}

// QuadraticPolynomialRootsGeneric (0x2CCD60), also inlined in 0xAC7B10.
function quadraticRoots(
  a: number,
  b: number,
  c: number,
  root: (x: number) => void,
) {
  if (Math.abs(a) < f32(1e-5)) {
    if (Math.abs(b) > f32(1e-5)) root(f32(-c / b));
    return;
  }
  const discriminant = f32(f32(b * b) - f32(f32(4 * a) * c));
  if (discriminant < 0) return;
  const d = f32(Math.sqrt(discriminant));
  const scale = f32(0.5 / a);
  root(f32(f32(d - b) * scale));
  root(f32(f32(-d - b) * scale));
}

// CubicPolynomialRootsGeneric (0x490E30) finds one root in double
// precision, rounds it to float, then solves the remaining quadratic.
function cubicRoots(
  a: number,
  b: number,
  c: number,
  d: number,
  root: (x: number) => void,
) {
  if (Math.abs(a) < f32(1e-4)) return quadraticRoots(b, c, d, root);
  const shift = (b / a) * (1 / 3);
  const p = (c / a) * (1 / 3) - shift * shift;
  const q = shift * shift * shift - (shift * (c / a)) / 2 + d / a / 2;
  const discriminant = q * q + p * p * p;
  let first: number;
  if (discriminant > 0) {
    const u = Math.cbrt(Math.sqrt(discriminant) - q);
    first = f32(-shift - p / u + u);
  } else {
    const radius = Math.sqrt(-p * p * p);
    const angle = Math.acos(-q / radius);
    const u = Math.cbrt(radius);
    const tau = f32(2 * Math.PI);
    const cosine = (offset: number) => Math.cos((angle + offset) * (1 / 3));
    const largest = Math.max(cosine(0), cosine(tau), cosine(2 * tau));
    first = f32((u - p / u) * largest - shift);
  }
  // A zero cube-root term leaves no usable roots (0x490F52).
  if (!Number.isFinite(first)) return;
  root(first);
  const ax = a * first;
  quadraticRoots(a, f32(ax + b), f32(b * first + c + first * ax), root);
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
    quadraticRoots(a, b, c, (x) => {
      if (x >= 0 && f32(left.time + x) < right.time)
        include(evaluatePolynomial(polynomial, x));
    });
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
    const initial = f32(first.value * scalar);
    let area = optimized ? 0 : f32(first.time * initial);
    include(0);
    if (keys.length === 1) {
      include(f32(end * initial));
      return;
    }
    include(area);
    let firstPart: ReturnType<typeof integratedCoefficients> | undefined;
    for (let i = 1; i < keys.length; i++) {
      const left = keys[i - 1],
        right = keys[i];
      // BuildCurve (0x4908B0, 0x490B00) can give coincident keys a
      // nonempty outer interval. Keep the authored span for coefficients.
      const startTime = optimized && i === 1 ? 0 : left.time;
      const endTime =
        right === last && (optimized || last.time === 1) ? end : right.time;
      if (!optimized && endTime <= startTime) continue;
      const p = integratedCoefficients(left, right, scalar);
      // The optimized split can lie just outside [0, 1]. Evaluate both
      // terms at the knot, roots and endpoint (0x491B69–0x491C07).
      const areaAt = (time: number) => {
        const elapsed = f32(time - startTime);
        if (!firstPart) return addArea(area, p, elapsed);
        const prefix = addArea(0, firstPart, Math.min(time, startTime));
        return addArea(prefix, p, Math.max(0, elapsed));
      };
      // FindMinMaxIntegrated (0x491980, 0x491CA0) differentiates the
      // rounded integral before solving in time relative to this segment.
      cubicRoots(f32(p.c3 * 4), f32(p.c2 * 3), f32(p.c1 * 2), p.c0, (x) => {
        const time = f32(startTime + x);
        if (time >= startTime && time < endTime) include(areaAt(time));
      });
      area = areaAt(endTime);
      include(area);
      if (optimized && i === 1) firstPart = p;
    }
    // BuildCurve (0x490AA7) appends 1.01f even beyond the nominal
    // domain. If an authored key comes later, EvaluateIntegrated
    // (0x49142F) still finds the first segment containing that time.
    if (!optimized && last.time !== 1)
      include(
        last.time > end
          ? areaUntil(keys, end, scalar, false)
          : f32(area + f32(f32(end - last.time) * f32(last.value * scalar))),
      );
  }
  visit(curve.maxCurve);
  if (minMaxState === 2) visit(curve.minCurve);
  // 0xACC4B0 preserves the slot order after applying a negative scalar.
  if (!integrate) return [f32(min * scalar), f32(max * scalar)] as const;
  return [min, max] as const;
}
