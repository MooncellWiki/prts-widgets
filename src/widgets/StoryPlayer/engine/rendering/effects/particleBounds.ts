import { euler, rotate, vec } from "./transform";

import type { Curve, ParticleSystem, Vector3 } from "./particleModules";

// MinMaxCurve::FindMinMax (0xACC4B0) pairs a single constant with zero.
// Two constants use their own endpoints, even if they have the same sign.
function range({ minMaxState, scalar, minScalar }: Curve) {
  const other = minMaxState === 3 ? minScalar : 0;
  return [Math.min(other, scalar), Math.max(other, scalar)] as const;
}

// ShapeModule::CalculateProceduralBounds (0xF0BF90) transforms two boxes.
// Positions use the shape's TRS. Directions use only its rotation.
function coneCenter(
  shape: NonNullable<ParticleSystem["ShapeModule"]>,
  minTravel: number,
  maxTravel: number,
) {
  const { m_Position: position, m_Scale: scale } = shape;
  const rotation = euler(shape.m_Rotation);
  const right = rotate(rotation, vec(1));
  const up = rotate(rotation, vec(0, 1));
  const forward = rotate(rotation, vec(0, 0, 1));
  const angle = (shape.angle * Math.PI) / 180;
  const spread = Math.sin(angle);
  const length = shape.type === 8 ? shape.length : 0;
  const radius = shape.radius.value + length * spread;
  const depth = length * Math.cos(angle);

  function center(axis: keyof Vector3) {
    const x = right[axis],
      y = up[axis],
      z = forward[axis];
    // Project the two boxes onto one simulation axis. Both start at Z=0.
    const width = radius * (Math.abs(x * scale.x) + Math.abs(y * scale.y));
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
  } = system;
  if (
    system.moveWithTransform !== 0 ||
    system.stopAction ||
    system.VelocityModule ||
    shape?.type === 5 ||
    (shape && shape.arc.value !== 360) ||
    initial.gravityModifier.scalar !== 0 ||
    [initial.startSpeed, initial.startLifetime].some(
      (curve) => curve.minMaxState === 1 || curve.minMaxState === 2,
    ) ||
    system.NoiseModule ||
    system.ClampVelocityModule ||
    initial.gravityModifier.minMaxState !== 0 ||
    initial.startLifetime.scalar === Infinity
  )
    return;

  // UpdateBounds (0xAD7C30) uses the longest lifetime. Particle size and
  // Stretch padding expand both sides equally, leaving the center unchanged.
  const [, lifetime] = range(initial.startLifetime);
  const [minSpeed, maxSpeed] = range(initial.startSpeed);
  const a = minSpeed * lifetime,
    b = maxSpeed * lifetime;
  const center = shape
    ? coneCenter(shape, a, b)
    : vec(0, 0, (Math.min(0, a, b) + Math.max(0, a, b)) / 2);
  if (force) {
    // ForceModule::CalculateProceduralBounds (0xAF1330) adds the range
    // of 0.5 * acceleration * lifetime², including zero displacement.
    const [min, max] = range(force.z);
    center.z += ((Math.min(0, min) + Math.max(0, max)) * lifetime ** 2) / 4;
  }
  return center;
}
