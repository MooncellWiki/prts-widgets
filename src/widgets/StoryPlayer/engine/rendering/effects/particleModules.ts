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
  minMaxState: 0 | 1 | 2 | 3;
  minCurve: { m_Curve: Keyframe[] };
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
  m_Mesh?: { $ref: number };
  placementMode: number;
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
  randomDirectionAmount: number;
  sphericalDirectionAmount: number;
  randomPositionAmount: number;
}

export interface ColorCurve {
  minMaxState: number;
  minColor: Color;
  maxColor: Color;
  minGradient: Gradient;
  maxGradient: Gradient;
}
export interface ParticleSystem {
  CustomDataModule?: {
    mode0: number;
    mode1: number;
    [key: `vector${number}_${number}`]: Curve;
  };
  VelocityModule?: {
    x: Curve;
    y: Curve;
    z: Curve;
    inWorldSpace: boolean;
    speedModifier: Curve;
    orbitalX: Curve;
    orbitalY: Curve;
    orbitalZ: Curve;
    radial: Curve;
    orbitalOffsetX: Curve;
    orbitalOffsetY: Curve;
    orbitalOffsetZ: Curve;
  };
  RotationModule?: { curve: Curve; x: Curve; y: Curve; separateAxes: boolean };
  UVModule?: {
    tilesX: number;
    tilesY: number;
    cycles: number;
    frameOverTime: Curve;
    startFrame: Curve;
    animationType: number;
    rowMode: number;
    rowIndex: number;
  };

  lengthInSec: number;
  looping: boolean;
  prewarm: boolean;
  playOnAwake: boolean;
  simulationSpeed: number;
  startDelay: Curve;
  moveWithTransform: number;
  scalingMode: number;
  InitialModule: {
    maxNumParticles: number;
    size3D: boolean;
    startSizeY: Curve;
    startSizeZ: Curve;
    startRotation: Curve;
    startRotationX: Curve;
    startRotationY: Curve;
    rotation3D: boolean;
    gravityModifier: Curve;
    startLifetime: Curve;
    startSize: Curve;
    startSpeed: Curve;
    startColor: ColorCurve;
  };
  TrailModule?: {
    mode: number;
    ratio: number;
    lifetime: Curve;
    minVertexDistance: number;
    textureMode: number;
    ribbonCount: number;
    dieWithParticles: boolean;
    sizeAffectsLifetime: boolean;
    sizeAffectsWidth: boolean;
    inheritParticleColor: boolean;
    colorOverLifetime: ColorCurve;
    colorOverTrail: ColorCurve;
    widthOverTrail: Curve;
  };
  SubModule?: {
    subEmitters: {
      emitter: { $ref: number };
      type: number;
      emitProbability: number;
    }[];
  };
  InheritVelocityModule?: { m_Mode: number; m_Curve: Curve };
  EmissionModule?: {
    rateOverTime: Curve;
    rateOverDistance: Curve;
    m_Bursts: {
      time: number;
      countCurve: Curve;
      cycleCount: number;
      repeatInterval: number;
      probability: number;
    }[];
  };
  ShapeModule: Shape;
  SizeModule?: { curve: Curve; y: Curve; separateAxes: boolean };
  ColorModule?: { gradient: ColorCurve };
  ClampVelocityModule?: {
    magnitude: Curve;
    dampen: number;
    separateAxis: boolean;
    drag: Curve;
    multiplyDragByParticleSize: boolean;
    multiplyDragByParticleVelocity: boolean;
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
    octaveMultiplier: number;
    octaveScale: number;
    separateAxes: boolean;
    remapEnabled: boolean;
    strength: Curve;
    strengthY: Curve;
    strengthZ: Curve;
    frequency: number;
    damping: boolean;
    scrollSpeed: Curve;
    positionAmount: Curve;
    rotationAmount: Curve;
    sizeAmount: Curve;
  };
}

const modules = new Set<string>([
  "TrailModule",
  "SubModule",
  "InheritVelocityModule",
  "CustomDataModule",
  "VelocityModule",
  "UVModule",
  "RotationModule",
  "InitialModule",
  "EmissionModule",
  "ShapeModule",
  "ForceModule",
  "NoiseModule",
  "ClampVelocityModule",
  "SizeModule",
  "ColorModule",
]);

export function unsupportedModule(system: ParticleSystem) {
  const extra = Object.keys(system).find(
    (k) => k.endsWith("Module") && !modules.has(k),
  );
  if (extra) return extra;
  if (system.moveWithTransform > 1 || system.scalingMode > 1)
    return "ParticleSystem";
  if (
    system.ShapeModule &&
    ![0, 2, 4, 5, 6, 8, 10, 12, 15, 16].includes(system.ShapeModule.type)
  )
    return "ShapeModule";

  if (system.NoiseModule?.remapEnabled) return "NoiseModule";
}
export function mix(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** Constant, random between two constants, or Hermite curve over lifetime. */
export function sample(curve: Curve, t = 0, random?: number): number {
  if (curve.minMaxState === 0) return curve.scalar;
  if (curve.minMaxState === 3)
    return mix(curve.minScalar, curve.scalar, random ?? Math.random());
  const max = evaluate(curve.maxCurve.m_Curve, t);
  return (
    curve.scalar *
    (curve.minMaxState === 2
      ? mix(evaluate(curve.minCurve.m_Curve, t), max, random ?? Math.random())
      : max)
  );
}
export function evaluate(keys: Keyframe[], t: number) {
  if (!keys.length) return 0;
  if (t <= keys[0].time) return keys[0].value;
  for (let i = 1; i < keys.length; i++) {
    const a = keys[i - 1],
      b = keys[i];
    if (t > b.time) continue;
    if (!Number.isFinite(a.outSlope) || !Number.isFinite(b.inSlope))
      return a.value;
    const span = b.time - a.time;
    const u = (t - a.time) / span;
    return (
      mix(a.value, b.value, u * u * (3 - 2 * u)) +
      span * u * (1 - u) * ((1 - u) * a.outSlope - u * b.inSlope)
    );
  }
  return keys[keys.length - 1].value;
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

export function sampleColor(g: ColorCurve, t: number, r: number): Color {
  function get(k: keyof Color) {
    switch (g.minMaxState) {
      case 1:
        return channel(g.maxGradient, k, t);
      case 2:
        return mix(g.minColor[k], g.maxColor[k], r);
      case 3:
        return mix(
          channel(g.minGradient, k, t),
          channel(g.maxGradient, k, t),
          r,
        );
      case 4:
        return channel(g.maxGradient, k, r);
      default:
        return g.maxColor[k];
    }
  }
  return { r: get("r"), g: get("g"), b: get("b"), a: get("a") };
}
