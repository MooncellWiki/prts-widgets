import { curveRange } from "./particleCurveRange";
import { euler, rotate, vec } from "./transform";

import type { Curve, ParticleSystem, Vector3 } from "./particleModules";

// CurvesSupportProcedural (0xAC9F70) needs at most eight polynomial
// segments, including the clamped portions before/after the authored keys.
function procedural(curve: Curve) {
  const fits = ({ m_Curve: keys }: Curve["maxCurve"]) => {
    let segments = keys.length - 1;
    if (keys[0].time !== 0) segments++;
    if (keys[keys.length - 1].time !== 1) segments++;
    return segments <= 8;
  };
  return (
    curve.minMaxState === 0 ||
    curve.minMaxState === 3 ||
    (fits(curve.maxCurve) && (curve.minMaxState !== 2 || fits(curve.minCurve)))
  );
}

// ShapeModule::CalculateProceduralBounds (0xF0BF90) transforms two boxes.
// Positions use the shape's TRS. Directions use only its rotation.
function shapeCenter(
  shape: NonNullable<ParticleSystem["ShapeModule"]>,
  minTravel: number,
  maxTravel: number,
) {
  const { m_Position: position, m_Scale: scale } = shape;
  const rotation = euler(shape.m_Rotation);
  const right = rotate(rotation, vec(1));
  const up = rotate(rotation, vec(0, 1));
  const forward = rotate(rotation, vec(0, 0, 1));
  const box = shape.type === 5;
  const angle = box ? 0 : (shape.angle * Math.PI) / 180;
  const spread = Math.sin(angle);
  const length = shape.type === 8 ? shape.length : 0;
  const radius = box ? 0.5 : shape.radius.value + length * spread;
  const depth = length * Math.cos(angle);

  function center(axis: keyof Vector3) {
    const x = right[axis],
      y = up[axis],
      z = forward[axis];
    // Box spans ±0.5 on all axes. Cone and ConeVolume start at Z=0.
    const width =
      radius *
      (Math.abs(x * scale.x) +
        Math.abs(y * scale.y) +
        (box ? Math.abs(z * scale.z) : 0));
    const end = z * scale.z * depth;
    const lo = position[axis] - width + Math.min(0, end);
    const hi = position[axis] + width + Math.max(0, end);
    const side = spread * (Math.abs(x) + Math.abs(y));
    const dirMin = Math.min(0, z) - side;
    const dirMax = Math.max(0, z) + side;

    // Unity extends the emission box by the maximum travel, then includes
    // both minimum-travel endpoints measured from the system origin.
    const a = dirMin * minTravel,
      b = dirMax * minTravel;
    const min = Math.min(lo, lo + dirMin * maxTravel, a, b);
    const max = Math.max(hi, hi + dirMax * maxTravel, a, b);
    return (min + max) / 2;
  }
  return vec(center("x"), center("y"), center("z"));
}

// PC 2801 DetermineSupportsProcedural (0xACA0E0) for modules admitted by
// unsupportedModule. Undefined selects UpdateBounds' live-particle path.
export function proceduralBoundsCenter(system: ParticleSystem) {
  const {
    InitialModule: initial,
    ShapeModule: shape,
    ForceModule: force,
    VelocityModule: velocity,
    RotationModule: rotation,
  } = system;
  if (
    system.moveWithTransform !== 0 ||
    system.stopAction ||
    (velocity && ![velocity.x, velocity.y, velocity.z].every(procedural)) ||
    (rotation && !procedural(rotation.curve)) ||
    (shape && shape.arc.mode !== 0) ||
    system.NoiseModule ||
    system.ClampVelocityModule ||
    initial.gravityModifier.minMaxState !== 0 ||
    initial.startLifetime.scalar === Infinity
  )
    return;

  // UpdateBounds (0xAD7C30) uses the longest lifetime. Particle size and
  // Stretch padding expand both sides equally, leaving the center unchanged.
  const [, lifetime] = curveRange(initial.startLifetime);
  const [minSpeed, maxSpeed] = curveRange(initial.startSpeed);
  const a = minSpeed * lifetime,
    b = maxSpeed * lifetime;
  const center = shape
    ? shapeCenter(shape, a, b)
    : vec(0, 0, (Math.min(0, a, b) + Math.max(0, a, b)) / 2);
  if (velocity) {
    // VelocityModule::CalculateProceduralBounds (0xF85670).
    for (const axis of ["x", "y", "z"] as const) {
      const [min, max] = curveRange(velocity[axis], true);
      center[axis] += ((Math.min(0, min) + Math.max(0, max)) * lifetime) / 2;
    }
  }
  if (force) {
    // ForceModule::CalculateProceduralBounds (0xAF1330) adds the range
    // of 0.5 * acceleration * lifetime², including zero displacement.
    const [min, max] = curveRange(force.z);
    center.z += ((Math.min(0, min) + Math.max(0, max)) * lifetime ** 2) / 4;
  }
  return center;
}
