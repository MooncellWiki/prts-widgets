import { supportsShape } from "./particleShape";

import type { MeshShape } from "./meshShape";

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

// Torappu v1 writes non-finite floats as JSON strings.
type Slope = number | "Infinity" | "-Infinity" | "NaN";

interface Keyframe {
  time: number;
  value: number;
  inSlope: Slope;
  outSlope: Slope;
  weightedMode: number;
}

interface AnimationCurve {
  m_Curve: Keyframe[];
  m_PreInfinity?: number;
  m_PostInfinity?: number;
}

export type Curve = {
  scalar: number;
  minScalar: number;
  maxCurve: AnimationCurve;
} & ({ minMaxState: 0 | 1 | 3 } | { minMaxState: 2; minCurve: AnimationCurve });

export interface Gradient {
  m_Mode: number;
  m_NumColorKeys: number;
  m_NumAlphaKeys: number;
  [key: `key${number}`]: Color;
  [key: `${"c" | "a"}time${number}`]: number;
}

interface Shape {
  m_Mesh?: { $ref: number };
  placementMode?: number;
  m_MeshSpawn?: { mode: number; spread: number };
  m_MeshNormalOffset?: number;
  m_UseMeshMaterialIndex?: boolean;
  m_UseMeshColors?: boolean;
  mesh?: MeshShape;
  boxThickness?: Vector3;
  type: number;
  angle: number;
  length: number;
  radius: { value: number };
  radiusThickness: number;
  arc: { value: number; mode: number; spread: number; speed?: Curve };
  m_Position: Vector3;
  m_Rotation: Vector3;
  m_Scale: Vector3;
  m_Texture: { $ref: number } | null;
  m_TextureClipChannel?: number;
  m_TextureClipThreshold?: number;
  m_TextureUVChannel?: number;
  m_TextureAlphaAffectsParticles?: boolean;
  m_TextureColorAffectsParticles?: boolean;
  m_TextureBilinearFiltering?: boolean;
  texturePixels?: { width: number; height: number; data: Uint8ClampedArray };
  alignToDirection: boolean;
  randomDirectionAmount: number;
  sphericalDirectionAmount: number;
  randomPositionAmount: number;
}

export type ColorCurve =
  | { minMaxState: 0 | 2; minColor: Color; maxColor: Color }
  | { minMaxState: 1 | 4; maxGradient: Gradient }
  | { minMaxState: 3; minGradient: Gradient; maxGradient: Gradient };

type SheetTiming =
  | { timeMode?: 0 }
  | { timeMode: 1; speedRange: { x: number; y: number } }
  | { timeMode: 2; fps: number };

export interface ParticleSystem {
  CustomDataModule?: {
    mode0: number;
    mode1: number;
    vectorComponentCount0?: number;
    vectorComponentCount1?: number;
    [key: `vector${number}_${number}`]: Curve;
  };
  TrailModule?: {
    mode: number;
    ratio: number;
    lifetime: Curve;
    minVertexDistance: number;
    textureMode: number;
    ribbonCount: number;
    worldSpace: boolean;
    dieWithParticles: boolean;
    sizeAffectsLifetime: boolean;
    sizeAffectsWidth: boolean;
    inheritParticleColor: boolean;
    colorOverLifetime: ColorCurve;
    colorOverTrail: ColorCurve;
    widthOverTrail: Curve;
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
    orbitalOffsetX?: Curve;
    orbitalOffsetY?: Curve;
    orbitalOffsetZ?: Curve;
    radial: Curve;
  };
  RotationModule?: { curve: Curve; x: Curve; y: Curve; separateAxes: boolean };
  UVModule?: SheetTiming & {
    mode?: number;
    uvChannelMask?: number;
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
  stopAction?: number;
  ringBufferMode?: number;
  looping: boolean;
  prewarm: boolean;
  playOnAwake: boolean;
  simulationSpeed: number;
  useUnscaledTime?: boolean;
  startDelay: Curve;
  moveWithTransform: number;
  emitterVelocityMode: number;
  scalingMode: number;
  InitialModule: {
    maxNumParticles: number;
    customEmitterVelocity: Vector3;
    size3D: boolean;
    startSizeY: Curve;
    startSizeZ?: Curve;
    rotation3D: boolean;
    startRotationX: Curve;
    startRotationY: Curve;
    startRotation: Curve;
    randomizeRotationDirection: number;
    gravityModifier: Curve;
    startLifetime: Curve;
    startSize: Curve;
    startSpeed: Curve;
    startColor: ColorCurve;
  };
  SubModule?: {
    subEmitters: {
      emitter: { $ref: number } | null;
      type: number;
      properties?: number;
      emitProbability: number;
    }[];
  };
  EmissionModule: {
    rateOverTime: Curve;
    rateOverDistance: Curve;
    m_Bursts: {
      time: number;
      countCurve: Curve;
      cycleCount: number;
      repeatInterval?: number;
      probability: number;
    }[];
  };
  ShapeModule?: Shape;
  SizeModule?: { curve: Curve; y: Curve; z?: Curve; separateAxes: boolean };
  ColorModule?: { gradient: ColorCurve };
  ClampVelocityModule?: {
    magnitude: Curve;
    dampen: number;
    separateAxis: boolean;
    drag: Curve;
    multiplyDragByParticleSize?: boolean;
    multiplyDragByParticleVelocity?: boolean;
  };
  InheritVelocityModule?: { m_Mode: number; m_Curve: Curve };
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
    octaveScale?: number;
    octaveMultiplier?: number;
    separateAxes: boolean;
    remapEnabled: boolean;
    strength: Curve;
    strengthY?: Curve;
    strengthZ?: Curve;
    frequency: number;
    damping: boolean;
    scrollSpeed: Curve;
    positionAmount: Curve;
    rotationAmount: Curve;
    sizeAmount: Curve;
  };
}

// ParticleSystemReadOnlyState::Transfer (0xAE62E0) and UVModule::Transfer
// (0xF12960) clamp serialized fields before playback. Keep the manifest intact.
export function readParticleSystem(source: ParticleSystem): ParticleSystem {
  const system = {
    ...source,
    lengthInSec: Math.max(f32(0.05), Math.min(100000, source.lengthInSec)),
    simulationSpeed: Math.max(0, Math.min(100, source.simulationSpeed)),
  };
  const uv = source.UVModule;
  if (!uv) return system;
  // The supported billboard shaders read UV0. PrepareForRender (0xABB770)
  // and the quad jobs (0xED0B10) leave that channel alone unless bit 0 is set.
  if (((uv.uvChannelMask ?? -1) & 1) === 0) {
    delete system.UVModule;
    return system;
  }
  const timing = (n: number) => Math.max(f32(0.0001), Math.min(100000, n));
  const sheet = {
    ...uv,
    tilesX: Math.max(1, uv.tilesX),
    tilesY: Math.max(1, uv.tilesY),
    cycles: timing(uv.cycles),
  };
  if (sheet.timeMode === 2) sheet.fps = timing(sheet.fps);
  if (sheet.timeMode === 1 && sheet.speedRange)
    sheet.speedRange = {
      x: Math.max(0, sheet.speedRange.x),
      y: Math.max(0, sheet.speedRange.y),
    };
  system.UVModule = sheet;
  return system;
}

const modules = new Set<string>([
  "VelocityModule",
  "UVModule",
  "RotationModule",
  "InitialModule",
  "EmissionModule",
  "SubModule",
  "ShapeModule",
  "ForceModule",
  "NoiseModule",
  "ClampVelocityModule",
  "InheritVelocityModule",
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
  const valid = (keys: Keyframe[]) =>
    // Weighted handles have no effect on a held segment. The two AVG
    // weighted size curves consist entirely of these infinite-slope steps.
    keys.length > 0 &&
    keys.every(
      (key, i) =>
        !key.weightedMode ||
        ((!i || stepValue(keys[i - 1], key) !== undefined) &&
          (i + 1 === keys.length || stepValue(key, keys[i + 1]) !== undefined)),
    );
  return (
    startValue(curve) ||
    (valid(curve.maxCurve.m_Curve) &&
      (curve.minMaxState !== 2 || valid(curve.minCurve.m_Curve)))
  );
}

function supportedColor(curve: ColorCurve) {
  switch (curve.minMaxState) {
    case 0:
    case 2:
      return true;
    case 1:
    case 4:
      return curve.maxGradient.m_Mode === 0 || curve.maxGradient.m_Mode === 1;
    case 3:
      return curve.minGradient.m_Mode === 0 && curve.maxGradient.m_Mode === 0;
    default:
      return false;
  }
}

function supportedSheet(uv: NonNullable<ParticleSystem["UVModule"]>) {
  if (
    (uv.mode ?? 0) !== 0 ||
    !(uv.tilesX > 0 && uv.tilesY > 0) ||
    !overLifetime(uv.startFrame)
  )
    return false;
  switch (uv.timeMode) {
    case undefined:
    case 0:
      return overLifetime(uv.frameOverTime);
    case 1:
      return (
        Number.isFinite(uv.speedRange?.x) && Number.isFinite(uv.speedRange?.y)
      );
    case 2:
      return Number.isFinite(uv.fps);
    default:
      return false;
  }
}

// VelocityModule::Update and UpdateProcedural (0xF85940, 0xF86210)
// dispatch all three axes together. A mismatch skips only linear velocity.
export function linearVelocity({ VelocityModule: v }: ParticleSystem) {
  return v &&
    v.x.minMaxState === v.y.minMaxState &&
    v.y.minMaxState === v.z.minMaxState
    ? v
    : undefined;
}

export function hasOrbitalVelocity(
  v: NonNullable<ParticleSystem["VelocityModule"]>,
) {
  return (
    !constant(v.orbitalX, 0) ||
    !constant(v.orbitalY, 0) ||
    !constant(v.orbitalZ, 0)
  );
}

// EmitOverTime (0xAF19F0) gates sampling on the serialized scalar, even
// for a two-constant range with a positive minScalar.
export function emitsOverTime(rate: Curve) {
  return rate.scalar > 0;
}

// A one-shot burst only needs its own slots. Continuous or repeating
// emitters reuse the same batch up to the serialized particle limit.
export function particleCapacity(system: ParticleSystem) {
  const { rateOverTime, rateOverDistance, m_Bursts } = system.EmissionModule;
  const count = m_Bursts[0]?.countCurve;
  return !system.looping &&
    !emitsOverTime(rateOverTime) &&
    !emitsOverTime(rateOverDistance) &&
    m_Bursts.length === 1 &&
    m_Bursts[0].cycleCount === 1 &&
    count?.minMaxState === 0
    ? Math.min(Math.trunc(count.scalar), system.InitialModule.maxNumParticles)
    : system.InitialModule.maxNumParticles;
}

/** Return the missing Unity behavior, independent of prefab or object name. */
export function unsupportedModule(system: ParticleSystem): string | undefined {
  return unsupportedVisual(system) ?? unsupportedSimulation(system);
}

// Neither module changes an AVG parent's particle positions or births.
// Keep the missing draw capability explicit even for a disabled renderer.
const visualModules = new Set(["TrailModule", "CustomDataModule"]);
export function validTrail(
  t: ParticleSystem["TrailModule"],
): t is NonNullable<ParticleSystem["TrailModule"]> {
  return (
    !!t &&
    (t.mode === 0 || t.mode === 1) &&
    [0, 1, 2].includes(t.textureMode) &&
    t.ratio >= 0 &&
    t.ratio <= 1 &&
    Number.isFinite(t.minVertexDistance) &&
    !!t.lifetime &&
    !!t.widthOverTrail &&
    !!t.colorOverLifetime &&
    !!t.colorOverTrail &&
    Number.isInteger(t.ribbonCount) &&
    t.ribbonCount > 0 &&
    overLifetime(t.lifetime) &&
    overLifetime(t.widthOverTrail) &&
    supportedColor(t.colorOverLifetime) &&
    supportedColor(t.colorOverTrail)
  );
}
export function unsupportedVisual(system: ParticleSystem) {
  return Object.keys(system).find((k) => visualModules.has(k));
}
export function unsupportedSimulation(
  system: ParticleSystem,
): string | undefined {
  const extra = Object.keys(system).find(
    (k) => k.endsWith("Module") && !modules.has(k) && !visualModules.has(k),
  );
  if (extra) return extra;
  if (system.ShapeModule?.m_Texture) return "ShapeModule";
  if (system.ringBufferMode) return "ParticleSystem ring buffer";
  if (
    !(system.lengthInSec > 0) ||
    !system.playOnAwake ||
    !(system.simulationSpeed > 0) ||
    !startValue(system.startDelay)
  )
    return "ParticleSystem timing";
  if (
    ![0, 1].includes(system.moveWithTransform) ||
    ![0, 1].includes(system.scalingMode)
  )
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
    !Number.isInteger(initial.maxNumParticles) ||
    initial.maxNumParticles < 1 ||
    !overLifetime(initial.gravityModifier) ||
    ![
      initial.startLifetime,
      initial.startSize,
      initial.startSpeed,
      initial.startRotation,
    ].every(overLifetime) ||
    (initial.size3D && !overLifetime(initial.startSizeY)) ||
    (initial.rotation3D &&
      ![initial.startRotationX, initial.startRotationY].every(startValue)) ||
    !supportedColor(initial.startColor)
  )
    return "InitialModule";
  if (
    !emission ||
    !overLifetime(emission.rateOverTime) ||
    !overLifetime(emission.rateOverDistance) ||
    emission.m_Bursts.some(
      (burst) =>
        !Number.isFinite(burst.time) ||
        burst.time < 0 ||
        !Number.isInteger(burst.cycleCount) ||
        burst.cycleCount < 0 ||
        (burst.cycleCount !== 1 &&
          !(
            Number.isFinite(burst.repeatInterval) &&
            f32(burst.repeatInterval ?? 0) > 0
          )) ||
        !(burst.probability >= 0 && burst.probability <= 1) ||
        !overLifetime(burst.countCurve) ||
        (burst.countCurve.minMaxState === 0 &&
          (!Number.isFinite(burst.countCurve.scalar) ||
            burst.countCurve.scalar < 0)),
    )
  )
    return "EmissionModule";
  if (
    system.SubModule?.subEmitters.some(
      (link) =>
        link.emitter &&
        (link.type !== 0 ||
          link.properties ||
          !(link.emitProbability >= 0 && link.emitProbability <= 1)),
    )
  )
    return "SubModule";
  const inherit = system.InheritVelocityModule;
  // AVG Birth links use Initial. Current needs a fresh emitter sample
  // on every substep, not just the velocity passed at birth.
  if (inherit && (inherit.m_Mode !== 0 || !startValue(inherit.m_Curve)))
    return "InheritVelocityModule";
  const data = system.CustomDataModule;
  if (data) {
    for (const channel of [0, 1] as const) {
      const mode = data[`mode${channel}`];
      if (mode === 0) continue;
      const count = data[`vectorComponentCount${channel}`] ?? 4;
      if (mode !== 1 || !Number.isInteger(count) || count < 1 || count > 4)
        return "CustomDataModule";
      for (let i = 0; i < count; i++) {
        const curve = data[`vector${channel}_${i}`];
        if (!curve || !overLifetime(curve)) return "CustomDataModule";
      }
    }
  }
  const velocity = system.VelocityModule;
  if (
    velocity &&
    (![
      velocity.x,
      velocity.y,
      velocity.z,
      velocity.orbitalX,
      velocity.orbitalY,
      velocity.orbitalZ,
      velocity.radial,
      velocity.speedModifier,
    ].every(overLifetime) ||
      ![
        velocity.orbitalOffsetX,
        velocity.orbitalOffsetY,
        velocity.orbitalOffsetZ,
      ].every((c) => !c || overLifetime(c)))
  )
    return "VelocityModule";
  const rotation = system.RotationModule;
  if (
    rotation &&
    (!overLifetime(rotation.curve) ||
      (rotation.separateAxes && ![rotation.x, rotation.y].every(overLifetime)))
  )
    return "RotationModule";
  const uv = system.UVModule;
  if (uv && !supportedSheet(uv)) return "UVModule";
  if (shape && !supportsShape(shape)) return "ShapeModule";
  if (
    force &&
    (force.randomizePerFrame ||
      ![force.x, force.y, force.z].every(overLifetime))
  )
    return "ForceModule";
  if (
    noise &&
    (![0, 1, 2].includes(noise.quality) ||
      !(
        noise.octaves === 1 ||
        (noise.octaves === 2 &&
          Number.isFinite(noise.octaveScale) &&
          Number.isFinite(noise.octaveMultiplier))
      ) ||
      (noise.separateAxes &&
        (!noise.strengthY ||
          !noise.strengthZ ||
          !overLifetime(noise.strengthY) ||
          !overLifetime(noise.strengthZ))) ||
      noise.remapEnabled ||
      !overLifetime(noise.strength) ||
      !overLifetime(noise.scrollSpeed) ||
      ![noise.positionAmount, noise.rotationAmount, noise.sizeAmount].every(
        overLifetime,
      ))
  )
    return "NoiseModule";
  if (
    limit &&
    (limit.separateAxis ||
      !overLifetime(limit.drag) ||
      !overLifetime(limit.magnitude))
  )
    return "ClampVelocityModule";
  if (
    size &&
    (!overLifetime(size.curve) || (size.separateAxes && !overLifetime(size.y)))
  )
    return "SizeModule";
  if (color && !supportedColor(color.gradient)) return "ColorModule";
}

export function mix(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

// BuildOptimized (0xAC7A80 -> 0x490B00) has two polynomial slots.
// A jump on the last step or a clamped tail needs the generic path.
function canOptimize(keys: Keyframe[]) {
  if (!keys.length || keys.length > 3 || keys.some((key) => key.weightedMode))
    return false;
  if (keys.length === 1) return true;
  const last = keys[keys.length - 1];
  const prev = keys[keys.length - 2];
  return (
    Math.abs(keys[0].time) <= 1e-4 &&
    Math.abs(last.time - 1) <= 1e-4 &&
    (Math.abs(last.value - prev.value) <= 1e-9 ||
      (Number.isFinite(prev.outSlope) && Number.isFinite(last.inSlope)))
  );
}

export function usesOptimizedCurves(curve: Curve) {
  return (
    canOptimize(curve.maxCurve.m_Curve) &&
    (curve.minMaxState !== 2 || canOptimize(curve.minCurve.m_Curve))
  );
}

// MinMaxCurve::Evaluate (0xACBFE0, 0xACC270). Rounding only the result
// can move a random frame onto the next row of a texture sheet.
function mixFloat(low: number, high: number, t: number) {
  return f32(low + f32(f32(high - low) * t));
}

/** Sample a constant, a Hermite curve, or a range between two of either. */
export function sample(curve: Curve, t = 0, random?: number): number {
  if (curve.minMaxState === 0) return curve.scalar;
  if (curve.minMaxState === 3)
    return mixFloat(curve.minScalar, curve.scalar, random ?? Math.random());
  // Segment and wrap comparisons use the same float time as the polynomial.
  t = f32(t);
  const optimized = usesOptimizedCurves(curve);
  const max = evaluate(curve.maxCurve, t, optimized, curve.scalar);
  return curve.minMaxState === 2
    ? mixFloat(
        evaluate(curve.minCurve, t, optimized, curve.scalar),
        max,
        random ?? Math.random(),
      )
    : max;
}

// GetPreInfinity / GetPostInfinity (0x48E660 / 0x48E630). The serialized
// values for PingPong and Loop differ from the public WrapMode enum.
export function repeats(mode: number | undefined) {
  return mode === 0 || mode === 1;
}

// Hermite coefficients use at least 0.0001f, without moving either key.
export function hermiteSpan(left: Keyframe, right: Keyframe) {
  return Math.max(f32(1e-4), right.time - left.time);
}

// 0x48A9C0 checks positive infinity first, even on a mixed-sign step.
export function stepValue(a: Keyframe, b: Keyframe) {
  if (Number.isFinite(a.outSlope) && Number.isFinite(b.inSlope)) return;
  const outgoing = Number(a.outSlope),
    incoming = Number(b.inSlope);
  if (outgoing === Infinity || incoming === Infinity) return a.value;
  return outgoing === -Infinity || incoming === -Infinity ? b.value : a.value;
}

// 0x48A9C0 uses time relative to the left key. 0x490B00 scales each coefficient
// of the optimized polynomial. The generic path scales only the final value.
// EmitCommon accumulates these samples across frames, including across wraps.
export function hermiteCoefficients(a: Keyframe, b: Keyframe, scale = 1) {
  const held = stepValue(a, b);
  if (held !== undefined) return { c3: 0, c2: 0, c1: 0, c0: f32(held * scale) };
  const span = f32(hermiteSpan(a, b));
  const inv = f32(1 / span);
  const inv2 = f32(inv * inv);
  const delta = f32(b.value - a.value);
  const slope = Number(a.outSlope);
  const left = f32(slope * span);
  const right = f32(Number(b.inSlope) * span);
  const cubic = f32(f32(f32(right + left) - delta) - delta);
  const quadratic = f32(f32(f32(f32(3 * delta) - left) - left) - right);
  const c3 = f32(f32(f32(cubic * inv2) * inv) * scale);
  const c2 = f32(f32(quadratic * inv2) * scale);
  const c1 = f32(slope * scale);
  const c0 = f32(a.value * scale);
  return { c3, c2, c1, c0 };
}

export function evaluatePolynomial(
  { c3, c2, c1, c0 }: ReturnType<typeof hermiteCoefficients>,
  elapsed: number,
) {
  const x = f32(elapsed);
  const high = f32(f32(c3 * x) + c2);
  const low = f32(f32(high * x) + c1);
  return f32(f32(low * x) + c0);
}

function interpolate(a: Keyframe, b: Keyframe, elapsed: number, scale = 1) {
  return evaluatePolynomial(hermiteCoefficients(a, b, scale), elapsed);
}

function evaluate(
  curve: AnimationCurve,
  t: number,
  optimized: boolean,
  scale: number,
) {
  const keys = curve.m_Curve;
  if (keys.length < 2) return f32((keys[0]?.value ?? 0) * scale);
  const first = keys[0],
    last = keys[keys.length - 1];
  // 0xACBFE0 caps only the slot lookup at 0.99999f. The polynomial
  // still sees the full time, including the end of a looping interval.
  if (optimized) {
    const middle = keys[1];
    return keys.length === 3 && Math.min(t, f32(0.99999)) >= middle.time
      ? interpolate(middle, last, t - middle.time, scale)
      : interpolate(first, middle, t, scale);
  }
  // AnimationCurveTpl<float>::Evaluate (0x48BE80) wraps over the authored
  // interval. Loop maps the last key back to the first, PingPong reverses.
  if (t < first.time || t >= last.time) {
    const before = t < first.time;
    const mode = before ? curve.m_PreInfinity : curve.m_PostInfinity;
    const span = f32(last.time - first.time);
    if (!repeats(mode) || span <= 0)
      return f32((before ? first.value : last.value) * scale);
    // Loop (0x48BFE2, 0x48C0CE) rounds the quotient before floor.
    // A double quotient can select the previous cycle for 0.5 / 0.1f.
    const period = mode === 0 ? 2 * span : span;
    const elapsed = f32(t - first.time);
    const cycles = Math.floor(f32(elapsed / period));
    const offset = f32(elapsed - f32(cycles * period));
    if (mode === 0) {
      // PingPong (0x48F8B0) reflects the offset about the midpoint.
      t = f32(first.time + f32(span - Math.abs(f32(offset - span))));
    } else {
      t = f32(first.time + offset);
      if (!before) t = Math.max(first.time, Math.min(t, last.time));
    }
  }
  for (let i = 1; i < keys.length; i++) {
    const a = keys[i - 1],
      b = keys[i];
    // At a key, the following segment determines which endpoint is held.
    if (t >= b.time) continue;
    return f32(interpolate(a, b, t - a.time) * scale);
  }
  return f32(last.value * scale);
}

const f32 = Math.fround;

// Lifetime modules multiply by 0.01f before comparing with float key times.
export function normalizedAge(agePercent: number) {
  return f32(agePercent * f32(0.01));
}

export function colorByte(value: number) {
  return Math.round(f32(Math.min(1, Math.max(0, value)) * 255));
}

// Gradient::Evaluate (0xF8E50) samples the original RGB and alpha ramps
// independently at each merged key. A ramp without a segment defaults to 1.
export function channel(
  gradient: Gradient,
  name: keyof Color,
  time: number,
): number {
  const count =
    name === "a" ? gradient.m_NumAlphaKeys : gradient.m_NumColorKeys;
  if (count < 2) return 1;
  const prefix = name === "a" ? "atime" : "ctime";
  for (let i = 1; i < count; i++) {
    const end = gradient[`${prefix}${i}`];
    if (time > end) continue;
    const start = gradient[`${prefix}${i - 1}`];
    const a = gradient[`key${i - 1}`][name];
    const b = gradient[`key${i}`][name];
    if (gradient.m_Mode === 1) return time <= start ? a : b;
    const t = f32(Math.max(0, f32(time - start)) / Math.max(1, end - start));
    return f32(a + f32(f32(b - a) * t));
  }
  return gradient[`key${count - 1}`][name];
}

// OptimizedGradient::Evaluate (0xAE2000) interpolates bytes with a divisor of 256.
function mixByte(a: number, b: number, weight: number) {
  return a + (((b - a) * weight + 128) >> 8);
}

// Gradient::InitializeOptimized (0x482DC0). Compile once per system so all
// four channels share a segment and a single byte weight on each update.
function prepareGradient(gradient: Gradient) {
  if (gradient.m_Mode === 1) {
    // Fixed gradients switch at authored key boundaries. Interpolating a
    // compiled byte ramp would turn a held flash into a gradual fade.
    return (agePercent: number, out: Color) => {
      const tick = f32(normalizedAge(agePercent) * 65535);
      for (const name of ["r", "g", "b", "a"] as const)
        out[name] = colorByte(channel(gradient, name, tick));
    };
  }
  const times = new Set<number>();
  // 2801 uses a float reciprocal for RGB times and division for alpha.
  for (let i = 0; i < gradient.m_NumColorKeys; i++)
    times.add(f32(gradient[`ctime${i}`] * f32(1 / 65535)));
  for (let i = 0; i < gradient.m_NumAlphaKeys; i++)
    times.add(f32(gradient[`atime${i}`] / 65535));
  // The last of the 16 available slots is reserved for the endpoint.
  const sorted = [...times].sort((a, b) => a - b).slice(0, 15);
  sorted.push(1);
  const keys = sorted.map((time, i) => {
    const tick = f32(time * 65535);
    const span = i ? f32(time - sorted[i - 1]) : 0;
    return {
      time,
      inverseSpan: f32(1 / Math.max(span, 1e-6)),
      r: colorByte(channel(gradient, "r", tick)),
      g: colorByte(channel(gradient, "g", tick)),
      b: colorByte(channel(gradient, "b", tick)),
      a: colorByte(channel(gradient, "a", tick)),
    };
  });
  return (agePercent: number, out: Color) => {
    const t = normalizedAge(agePercent);
    let i = 0;
    while (i + 1 < keys.length && t >= keys[i + 1].time) i++;
    const left = keys[i];
    const right = keys[i + 1] ?? left;
    const delta = f32(Math.max(0, t - left.time));
    const weight = Math.trunc(f32(f32(delta * right.inverseSpan) * 255));
    out.r = mixByte(left.r, right.r, weight);
    out.g = mixByte(left.g, right.g, weight);
    out.b = mixByte(left.b, right.b, weight);
    out.a = mixByte(left.a, right.a, weight);
  };
}

// ColorModule::Update (0xAF2BC0) packs the sampled tint as Color32 before
// multiplying it by the particle's initial color. Reuse the output as scratch.
export function prepareLifetimeColor(g: ColorCurve) {
  const high =
    g.minMaxState === 1 || g.minMaxState === 3
      ? prepareGradient(g.maxGradient)
      : undefined;
  const low = g.minMaxState === 3 ? prepareGradient(g.minGradient) : undefined;
  const lower = { r: 0, g: 0, b: 0, a: 0 };
  return (age: number, random: number, start: Color, out: Color) => {
    if (high) {
      high(age, out);
      if (low) {
        // 0xAECE10 evaluates both optimized gradients before the byte lerp.
        low(age, lower);
        const w = Math.trunc(f32(random * 255));
        out.r = mixByte(lower.r, out.r, w);
        out.g = mixByte(lower.g, out.g, w);
        out.b = mixByte(lower.b, out.b, w);
        out.a = mixByte(lower.a, out.a, w);
      }
    } else {
      const c = sampleColor(g, age / 100, random);
      out.r = colorByte(c.r);
      out.g = colorByte(c.g);
      out.b = colorByte(c.b);
      out.a = colorByte(c.a);
    }
    out.r = Math.round(start.r * out.r) / 255;
    out.g = Math.round(start.g * out.g) / 255;
    out.b = Math.round(start.b * out.b) / 255;
    out.a = Math.round(start.a * out.a) / 255;
  };
}

export function sampleColor(g: ColorCurve, t: number, r: number): Color {
  const tick = f32(f32(g.minMaxState === 4 ? r : t) * 65535);
  const weight = g.minMaxState === 3 ? Math.trunc(f32(f32(r) * 255)) : 0;
  function get(k: keyof Color) {
    switch (g.minMaxState) {
      case 1:
      case 4:
        return channel(g.maxGradient, k, tick);
      case 2:
        return mixFloat(g.minColor[k], g.maxColor[k], r);
      case 3:
        // 0xAE2E40 packs each HDR gradient before interpolating bytes.
        return (
          mixByte(
            colorByte(channel(g.minGradient, k, tick)),
            colorByte(channel(g.maxGradient, k, tick)),
            weight,
          ) / 255
        );
      default:
        return g.maxColor[k];
    }
  }
  return { r: get("r"), g: get("g"), b: get("b"), a: get("a") };
}
