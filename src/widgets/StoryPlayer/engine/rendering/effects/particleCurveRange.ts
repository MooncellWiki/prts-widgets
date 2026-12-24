import type { Curve } from "./particleModules";

// PC 2801 MinMaxCurve::FindMinMax (0xACC4B0). A single constant is paired
// with zero. Two constants keep their endpoints, even with the same sign.
export function curveRange(curve: Curve, integrate = false) {
  const { scalar, minMaxState } = curve;
  if (minMaxState === 0 || minMaxState === 3) {
    const other = minMaxState === 3 ? curve.minScalar : 0;
    return [Math.min(other, scalar), Math.max(other, scalar)] as const;
  }

  let min = Infinity,
    max = -Infinity;
  function include(value: number) {
    min = Math.min(min, value * scalar);
    max = Math.max(max, value * scalar);
  }

  function visit({ m_Curve: keys }: Curve["maxCurve"]) {
    const first = keys[0],
      last = keys[keys.length - 1];
    let area = first.time * first.value;
    if (integrate) include(0);
    include(integrate ? area : first.value);
    for (let i = 1; i < keys.length; i++) {
      const left = keys[i - 1],
        right = keys[i];
      const span = right.time - left.time;
      if (span <= 0) continue;
      // Same Hermite polynomial as sample(), in segment coordinates [0, 1].
      const d = left.value;
      const step =
        !Number.isFinite(left.outSlope) || !Number.isFinite(right.inSlope);
      const c = step ? 0 : left.outSlope * span;
      const b = step ? 0 : 3 * (right.value - d) - 2 * c - right.inSlope * span;
      const a = step ? 0 : right.value - d - c - b;
      const value = (x: number) => ((a * x + b) * x + c) * x + d;
      const integral = (x: number) =>
        area + span * x * ((((a * x) / 4 + b / 3) * x + c / 2) * x + d);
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
      const turns = roots.filter((x) => x > 0 && x < 1);
      if (integrate) {
        // FindMinMaxIntegrated (0xACC7E0). Each monotone segment can
        // cross zero once, giving an extremum of the displacement.
        let from = 0;
        for (const to of [...turns.sort((x, y) => x - y), 1]) {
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
        area = integral(1);
      } else {
        for (const x of turns) include(value(x));
        include(right.value);
      }
    }
    if (integrate) include(area + (1 - last.time) * last.value);
  }
  visit(curve.maxCurve);
  if (minMaxState === 2) visit(curve.minCurve);
  return [min, max] as const;
}
