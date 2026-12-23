// Torappu v1 serializes enabled Unity modules only. Check their modes when
// binding the prefab, before decoding textures or allocating any particles.
export interface Vector3 {
  x: number;
  y: number;
  z: number;
}
export interface Color {
  r: number;
  g: number;
  b: number;
  a: number;
}

interface Keyframe {
  time: number;
  value: number;
  inSlope: number;
  outSlope: number;
  weightedMode: number;
}

export interface Curve {
  minMaxState: 0 | 1 | 3;
  scalar: number;
  minScalar: number;
  maxCurve: { m_Curve: Keyframe[] };
}

export interface Gradient {
  m_Mode: number;
  m_NumColorKeys: number;
  m_NumAlphaKeys: number;
  [key: `key${number}`]: Color;
  [key: `${"c" | "a"}time${number}`]: number;
}

interface Shape {
  type: number;
  angle: number;
  length: number;
  radius: { value: number };
  radiusThickness: number;
  arc: { value: number; mode: number; spread: number };
  m_Position: Vector3;
  m_Rotation: Vector3;
  m_Scale: Vector3;
  m_Texture: unknown;
  alignToDirection: boolean;
  randomDirectionAmount: number;
  sphericalDirectionAmount: number;
  randomPositionAmount: number;
}

export interface ParticleSystem {
  lengthInSec: number;
  looping: boolean;
  prewarm: boolean;
  playOnAwake: boolean;
  simulationSpeed: number;
  startDelay: Curve;
  moveWithTransform: number;
  emitterVelocityMode: number;
  scalingMode: number;
  InitialModule: {
    maxNumParticles: number;
    customEmitterVelocity: Vector3;
    size3D: boolean;
    startSizeY: Curve;
    rotation3D: boolean;
    startRotationX: Curve;
    startRotationY: Curve;
    startRotation: Curve;
    randomizeRotationDirection: number;
    gravityModifier: Curve;
    startLifetime: Curve;
    startSize: Curve;
    startSpeed: Curve;
    startColor: { minMaxState: 0 | 2; minColor: Color; maxColor: Color };
  };
  EmissionModule: {
    rateOverTime: Curve;
    rateOverDistance: Curve;
    m_Bursts: {
      time: number;
      countCurve: Curve;
      cycleCount: number;
      probability: number;
    }[];
  };
  ShapeModule?: Shape;
  SizeModule?: { curve: Curve; y: Curve; separateAxes: boolean };
  ColorModule?: { gradient: { minMaxState: number; maxGradient: Gradient } };
  ClampVelocityModule?: {
    magnitude: Curve;
    dampen: number;
    separateAxis: boolean;
    drag: Curve;
  };
  ForceModule?: {
    x: Curve;
    y: Curve;
    z: Curve;
    inWorldSpace: boolean;
    randomizePerFrame: boolean;
  };
  NoiseModule?: {
    quality: number;
    octaves: number;
    separateAxes: boolean;
    remapEnabled: boolean;
    strength: Curve;
    frequency: number;
    damping: boolean;
    scrollSpeed: Curve;
    positionAmount: Curve;
    rotationAmount: Curve;
    sizeAmount: Curve;
  };
}

const modules = new Set<string>([
  "InitialModule",
  "EmissionModule",
  "ShapeModule",
  "ForceModule",
  "NoiseModule",
  "ClampVelocityModule",
  "SizeModule",
  "ColorModule",
]);

function constant(curve: Curve, value: number) {
  return (
    curve.scalar === value &&
    (curve.minMaxState === 0 ||
      (curve.minMaxState === 3 && curve.minScalar === value))
  );
}
function startValue(curve: Curve | undefined) {
  return curve?.minMaxState === 0 || curve?.minMaxState === 3;
}
function overLifetime(curve: Curve) {
  return (
    curve.minMaxState === 0 ||
    (curve.minMaxState === 1 &&
      curve.maxCurve.m_Curve.length > 0 &&
      curve.maxCurve.m_Curve.every((key) => !key.weightedMode))
  );
}

/** Return the missing Unity behavior, independent of prefab or object name. */
export function unsupportedModule(system: ParticleSystem): string | undefined {
  const extra = Object.keys(system).find(
    (k) => k.endsWith("Module") && !modules.has(k),
  );
  if (extra) return extra;
  if (
    system.looping ||
    system.prewarm ||
    !system.playOnAwake ||
    system.simulationSpeed !== 1 ||
    !startValue(system.startDelay)
  )
    return "ParticleSystem timing";
  if (![0, 1].includes(system.moveWithTransform) || system.scalingMode !== 1)
    return "ParticleSystem simulation space or scaling";
  const {
    InitialModule: initial,
    ShapeModule: shape,
    EmissionModule: emission,
    ForceModule: force,
    NoiseModule: noise,
    ClampVelocityModule: limit,
    ColorModule: color,
    SizeModule: size,
  } = system;
  if (
    !initial ||
    !constant(initial.gravityModifier, 0) ||
    ![
      initial.startLifetime,
      initial.startSize,
      initial.startSpeed,
      initial.startRotation,
    ].every(startValue) ||
    (initial.size3D && !startValue(initial.startSizeY)) ||
    (initial.rotation3D &&
      ![initial.startRotationX, initial.startRotationY].every(startValue)) ||
    ![0, 2].includes(initial.startColor.minMaxState)
  )
    return "InitialModule";
  const burst = emission?.m_Bursts[0];
  if (
    !burst ||
    emission.m_Bursts.length !== 1 ||
    burst.time !== 0 ||
    burst.cycleCount !== 1 ||
    burst.probability !== 1 ||
    !constant(emission.rateOverTime, 0) ||
    !constant(emission.rateOverDistance, 0) ||
    burst.countCurve.minMaxState !== 0 ||
    !Number.isInteger(burst.countCurve.scalar) ||
    burst.countCurve.scalar < 1 ||
    burst.countCurve.scalar > initial.maxNumParticles
  )
    return "EmissionModule (expected one burst at t=0)";
  if (
    shape &&
    (![4, 8].includes(shape.type) ||
      shape.arc.value !== 360 ||
      shape.arc.mode !== 0 ||
      shape.arc.spread !== 0 ||
      shape.m_Texture ||
      shape.randomDirectionAmount ||
      shape.sphericalDirectionAmount ||
      shape.randomPositionAmount)
  )
    return "ShapeModule";
  if (
    force &&
    (force.inWorldSpace ||
      force.randomizePerFrame ||
      !constant(force.x, 0) ||
      !constant(force.y, 0) ||
      !startValue(force.z))
  )
    return "ForceModule";
  if (
    noise &&
    (noise.quality !== 2 ||
      noise.octaves !== 1 ||
      noise.separateAxes ||
      noise.remapEnabled ||
      !overLifetime(noise.strength) ||
      !overLifetime(noise.scrollSpeed) ||
      !constant(noise.positionAmount, 1) ||
      !constant(noise.rotationAmount, 0) ||
      !constant(noise.sizeAmount, 0))
  )
    return "NoiseModule";
  if (
    limit &&
    (limit.separateAxis ||
      !constant(limit.drag, 0) ||
      !overLifetime(limit.magnitude))
  )
    return "ClampVelocityModule";
  if (
    size &&
    (!overLifetime(size.curve) || (size.separateAxes && !overLifetime(size.y)))
  )
    return "SizeModule";
  if (
    color &&
    (color.gradient.minMaxState !== 1 ||
      color.gradient.maxGradient.m_Mode !== 0)
  )
    return "ColorModule";
}

export function mix(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** Constant, random between two constants, or Hermite curve over lifetime. */
export function sample(curve: Curve, t = 0): number {
  if (curve.minMaxState === 0) return curve.scalar;
  if (curve.minMaxState === 3)
    return mix(curve.minScalar, curve.scalar, Math.random());
  const keys = curve.maxCurve.m_Curve;
  // AnimationCurveTpl<float>::Evaluate (2801 RVA 0x48BE80), clamp before the first key.
  if (t <= keys[0].time) return curve.scalar * keys[0].value;
  for (let i = 1; i < keys.length; i++) {
    const a = keys[i - 1],
      b = keys[i];
    if (t > b.time) continue;
    if (!Number.isFinite(a.outSlope) || !Number.isFinite(b.inSlope))
      return curve.scalar * a.value;
    const span = b.time - a.time;
    const u = (t - a.time) / span;
    return (
      curve.scalar *
      (mix(a.value, b.value, u * u * (3 - 2 * u)) +
        span * u * (1 - u) * ((1 - u) * a.outSlope - u * b.inSlope))
    );
  }
  return curve.scalar * keys[keys.length - 1].value;
}

export function channel(
  gradient: Gradient,
  name: keyof Color,
  t: number,
): number {
  const count =
    name === "a" ? gradient.m_NumAlphaKeys : gradient.m_NumColorKeys;
  const prefix = name === "a" ? "atime" : "ctime";
  const time = t * 65535;
  for (let i = 1; i < count; i++) {
    const end = gradient[`${prefix}${i}`];
    if (time > end) continue;
    const start = gradient[`${prefix}${i - 1}`];
    return mix(
      gradient[`key${i - 1}`][name],
      gradient[`key${i}`][name],
      Math.max(0, (time - start) / (end - start)),
    );
  }
  return gradient[`key${count - 1}`][name];
}
