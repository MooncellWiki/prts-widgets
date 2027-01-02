import { particleReciprocal } from "./particleLifetime";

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

export type ColorCurve =
  | { minMaxState: 0 | 2; minColor: Color; maxColor: Color }
  | { minMaxState: 1 | 4; maxGradient: Gradient }
  | { minMaxState: 3; minGradient: Gradient; maxGradient: Gradient };

type SheetTiming =
  | { timeMode?: 0 }
  | { timeMode: 1; speedRange: { x: number; y: number } }
  | { timeMode: 2; fps: number };

export interface ParticleSystem {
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
  autoRandomSeed?: boolean;
  randomSeed?: number;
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
  TrailModule?: {
    mode: number;
    dieWithParticles: boolean;
    sizeAffectsLifetime?: boolean;
  };
  SizeModule?: { curve: Curve; y: Curve; separateAxes: boolean };
  ColorModule?: { gradient: ColorCurve };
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

// Clamp one serialized scalar against the bounds enforced by Unity's Transfer.
// Native Transfer uses `v >= min ? min(max, v) : min`, mapping NaN to min.
function clampValue(value: number, min: number, max = Infinity) {
  return value >= min ? Math.min(max, value) : min;
}

// Transfer clamps the two scalars independently, before random sampling
// or curve evaluation. Keep their order and the serialized keys intact.
function clampScalars(curve: Curve, min = 0, max = Infinity): Curve {
  return {
    ...curve,
    scalar: clampValue(curve.scalar, min, max),
    minScalar: clampValue(curve.minScalar, min, max),
  };
}

const f32 = Math.fround;
// UnityPlayer RVA 0x1796430 (1e-4f) and 0x179644C (100000 deg in radians).
const minPositive = f32(1e-4);
const maxAngle = f32(1745.3292236328125);

// Gradient::Transfer (0x48091F–0x480980) expands short ramps using the
// first inline key. RGB and alpha share key1 but have independent times.
function readGradient(g: Gradient): Gradient {
  if (!g?.key0) return g;
  const rgb = g.m_NumColorKeys === 0 || g.m_NumColorKeys === 1;
  const alpha = g.m_NumAlphaKeys === 0 || g.m_NumAlphaKeys === 1;
  if (!rgb && !alpha) return g;
  return {
    ...g,
    ...(rgb ? { m_NumColorKeys: 2, ctime0: 0, ctime1: 65535 } : {}),
    ...(alpha ? { m_NumAlphaKeys: 2, atime0: 0, atime1: 65535 } : {}),
    key1: {
      ...(rgb ? g.key0 : g.key1),
      a: alpha ? g.key0.a : g.key1?.a,
    },
  };
}

function readColorCurve(curve: ColorCurve): ColorCurve {
  switch (curve?.minMaxState) {
    case 1:
    case 4:
      return { ...curve, maxGradient: readGradient(curve.maxGradient) };
    case 3:
      return {
        ...curve,
        minGradient: readGradient(curve.minGradient),
        maxGradient: readGradient(curve.maxGradient),
      };
    default:
      return curve;
  }
}

// Apply PC 2801 Transfer<StreamedBinaryRead> and CheckConsistency (0xAC8520)
// bounds for every admitted module without mutating the source manifest.
export function readParticleSystem(source: ParticleSystem): ParticleSystem {
  const lengthInSec = clampValue(source.lengthInSec, f32(0.05), 100000);
  const system: ParticleSystem = {
    ...source,
    lengthInSec,
    // ParticleSystemReadOnlyState::Transfer (0xAE62E0) clamps enum fields.
    ...(source.stopAction !== undefined
      ? { stopAction: clampValue(source.stopAction, 0, 3) }
      : {}),
    ...(source.ringBufferMode !== undefined
      ? { ringBufferMode: clampValue(source.ringBufferMode, 0, 2) }
      : {}),
    // ParticleSystemReadOnlyState::CheckConsistency (0xAF1760) clears
    // prewarm whenever looping is disabled.
    prewarm: source.looping ? source.prewarm : false,
    simulationSpeed: clampValue(source.simulationSpeed, 0, 100),
    moveWithTransform: clampValue(source.moveWithTransform, 0, 2),
    emitterVelocityMode: clampValue(source.emitterVelocityMode, 0, 2),
    scalingMode: clampValue(source.scalingMode, 0, 2),
  };
  // TrailModule::Transfer (0xB0B5D6) reads an integer. Truncate fractional
  // manifest values after clamping so both trail checks see the same enum.
  if (source.TrailModule)
    system.TrailModule = {
      ...source.TrailModule,
      mode: Math.trunc(clampValue(source.TrailModule.mode, 0, 1)),
    };
  // CheckConsistency (0xAF1760 -> 0xAD08E0) resets a looping prewarm's
  // delay to a single zero before checking the supported timing modes.
  if (system.prewarm)
    system.startDelay = {
      minMaxState: 0,
      scalar: 0,
      minScalar: 0,
      maxCurve: { m_Curve: [] },
    };
  else if (source.startDelay)
    system.startDelay = clampScalars(source.startDelay);
  const initial = source.InitialModule;
  if (initial) {
    // InitialModule::Transfer (0xB0B130).
    system.InitialModule = {
      ...initial,
      maxNumParticles: clampValue(initial.maxNumParticles, 0),
      startColor: readColorCurve(initial.startColor),
      startLifetime: initial.startLifetime
        ? clampScalars(initial.startLifetime, minPositive)
        : initial.startLifetime,
      startSpeed: initial.startSpeed
        ? clampScalars(initial.startSpeed, -100000, 100000)
        : initial.startSpeed,
      startSize: initial.startSize
        ? clampScalars(initial.startSize, 0, 100000)
        : initial.startSize,
      startSizeY: initial.startSizeY
        ? clampScalars(initial.startSizeY, 0, 100000)
        : initial.startSizeY,
      startRotation: initial.startRotation
        ? clampScalars(initial.startRotation, -maxAngle, maxAngle)
        : initial.startRotation,
      startRotationX: initial.startRotationX
        ? clampScalars(initial.startRotationX, -maxAngle, maxAngle)
        : initial.startRotationX,
      startRotationY: initial.startRotationY
        ? clampScalars(initial.startRotationY, -maxAngle, maxAngle)
        : initial.startRotationY,
      randomizeRotationDirection: clampValue(
        initial.randomizeRotationDirection,
        0,
        1,
      ),
      gravityModifier: initial.gravityModifier
        ? clampScalars(initial.gravityModifier, -100000, 100000)
        : initial.gravityModifier,
    };
  }
  const color = source.ColorModule;
  if (color)
    system.ColorModule = { ...color, gradient: readColorCurve(color.gradient) };
  const emission = source.EmissionModule;
  if (emission) {
    // EmissionModule::Transfer (0xAE5FA0, 0xAE7630) and CheckConsistency
    // (0xAF14D0) cap rates at ten million, keep at most 8 bursts, and clamp
    // burst times to [0, duration].
    system.EmissionModule = {
      ...emission,
      rateOverTime: emission.rateOverTime
        ? clampScalars(emission.rateOverTime, 0, 10_000_000)
        : emission.rateOverTime,
      rateOverDistance: emission.rateOverDistance
        ? clampScalars(emission.rateOverDistance, 0, 10_000_000)
        : emission.rateOverDistance,
      m_Bursts: emission.m_Bursts
        ? emission.m_Bursts.slice(0, 8).map((burst) => ({
            ...burst,
            time: clampValue(burst.time, 0, lengthInSec),
            countCurve: burst.countCurve
              ? clampScalars(burst.countCurve)
              : burst.countCurve,
            cycleCount: clampValue(burst.cycleCount, 0),
            probability: clampValue(burst.probability, 0, 1),
          }))
        : emission.m_Bursts,
    };
  }
  const limit = source.ClampVelocityModule;
  if (limit) {
    // ClampVelocityModule::Transfer (0xAFA620).
    system.ClampVelocityModule = {
      ...limit,
      magnitude: limit.magnitude
        ? clampScalars(limit.magnitude)
        : limit.magnitude,
      dampen: clampValue(limit.dampen, 0, 1),
      drag: limit.drag ? clampScalars(limit.drag, 0, 100000) : limit.drag,
    };
  }
  const noise = source.NoiseModule;
  if (noise) {
    // NoiseModule::Transfer (0xEEE5B0).
    system.NoiseModule = {
      ...noise,
      quality: clampValue(noise.quality, 0, 2),
      octaves: clampValue(noise.octaves, 1, 4),
      strength: noise.strength
        ? clampScalars(noise.strength, -100000, 100000)
        : noise.strength,
      frequency: clampValue(noise.frequency, minPositive, 100000),
      scrollSpeed: noise.scrollSpeed
        ? clampScalars(noise.scrollSpeed, -100000, 100000)
        : noise.scrollSpeed,
    };
  }
  const shape = source.ShapeModule;
  if (shape) {
    // ShapeModule::Transfer (0xF09200).
    system.ShapeModule = {
      ...shape,
      type: clampValue(shape.type, 0, 20),
      angle: clampValue(shape.angle, 0, 90),
      length: clampValue(shape.length, 0),
      radiusThickness: clampValue(shape.radiusThickness, 0, 1),
      radius: shape.radius
        ? {
            ...shape.radius,
            value: clampValue(shape.radius.value, minPositive),
          }
        : shape.radius,
      arc: shape.arc
        ? {
            ...shape.arc,
            value: clampValue(shape.arc.value, 0, 360),
            mode: clampValue(shape.arc.mode, 0, 3),
            spread: clampValue(shape.arc.spread, 0, 1),
          }
        : shape.arc,
      randomDirectionAmount: clampValue(shape.randomDirectionAmount, 0, 1),
      sphericalDirectionAmount: clampValue(
        shape.sphericalDirectionAmount,
        0,
        1,
      ),
      randomPositionAmount: clampValue(shape.randomPositionAmount, 0),
    };
  }
  // UVModule::Transfer (0xF12960) bounds the grid and its timing.
  const uv = source.UVModule;
  if (!uv) return system;
  // PrepareForRender (0xABB770) enables sprite geometry for any of the
  // six UV channels. Grid mode only affects the UV0 our shaders sample.
  const channels = (uv.uvChannelMask ?? -1) & 0x3f;
  const mode = clampValue(uv.mode ?? 0, 0, 1);
  if (channels === 0 || (mode === 0 && (channels & 1) === 0)) {
    delete system.UVModule;
    return system;
  }
  const timing = (n: number) => Math.max(minPositive, Math.min(100000, n));
  const sheet = {
    ...uv,
    mode,
    animationType: clampValue(uv.animationType, 0, 1),
    rowMode: clampValue(uv.rowMode, 0, 2),
    tilesX: Math.max(1, uv.tilesX),
    tilesY: Math.max(1, uv.tilesY),
    cycles: timing(uv.cycles),
  };
  // The serialized integer can be outside the SheetTiming union.
  if (sheet.timeMode !== undefined)
    sheet.timeMode = clampValue(sheet.timeMode, 0, 2) as 0 | 1 | 2;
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
  const valid = (keys: Keyframe[]) =>
    keys.length > 0 && keys.every((key) => !key.weightedMode);
  return (
    startValue(curve) ||
    (valid(curve.maxCurve.m_Curve) &&
      (curve.minMaxState !== 2 || valid(curve.minCurve.m_Curve)))
  );
}

function supportedColor32(c: Color | undefined) {
  return (
    !!c &&
    c.r !== undefined &&
    c.g !== undefined &&
    c.b !== undefined &&
    c.a !== undefined
  );
}

function supportedTimeSlot(t: number | undefined) {
  return typeof t === "number" && Number.isInteger(t) && t >= 0 && t <= 0xffff;
}

// Callers can check a raw system or one already normalized by Transfer.
function supportedGradient(raw: Gradient | undefined) {
  if (!raw || raw.m_Mode !== 0) return false;
  const g = readGradient(raw);
  if (
    !Number.isInteger(g.m_NumColorKeys) ||
    g.m_NumColorKeys < 2 ||
    g.m_NumColorKeys > 8 ||
    !Number.isInteger(g.m_NumAlphaKeys) ||
    g.m_NumAlphaKeys < 2 ||
    g.m_NumAlphaKeys > 8
  )
    return false;
  // Post-Transfer time slots are UInt16 integers and key structs are always
  // present (0x480800, 0x480840); 0xF8E50 and 0x482DC0 read ctime[0..nc) and
  // atime[0..na). Missing/non-UInt16 JSON times would evaluate differently.
  for (let i = 0; i < g.m_NumColorKeys; i++)
    if (!supportedColor32(g[`key${i}`]) || !supportedTimeSlot(g[`ctime${i}`]))
      return false;
  for (let i = 0; i < g.m_NumAlphaKeys; i++)
    if (!supportedColor32(g[`key${i}`]) || !supportedTimeSlot(g[`atime${i}`]))
      return false;
  return true;
}

function supportedColor(curve: ColorCurve) {
  switch (curve?.minMaxState) {
    case 0:
    case 2:
      // MinMaxGradient::Transfer (0xAB4280) always fills both inline colors.
      return (
        supportedColor32(curve.minColor) && supportedColor32(curve.maxColor)
      );
    case 1:
    case 4:
      return supportedGradient(curve.maxGradient);
    case 3:
      return (
        supportedGradient(curve.minGradient) &&
        supportedGradient(curve.maxGradient)
      );
    default:
      return false;
  }
}

function supportedSheet(uv: NonNullable<ParticleSystem["UVModule"]>) {
  // PrepareForRender (0xABB770) packs tilesX into 10 bits and tilesY into
  // 9 bits for the quad jobs (0xEA8E10 total tiles, 0xED0B10 row/column
  // reciprocals), while UVModule::Update reads the full fields. Only admit
  // grids where both representations agree.
  if (
    (uv.mode ?? 0) !== 0 ||
    !(uv.tilesX > 0 && uv.tilesY > 0) ||
    uv.tilesX > 0x3ff ||
    uv.tilesY > 0x1ff ||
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
  if (!v) return;
  const { x, y, z } = v;
  if (x.minMaxState !== y.minMaxState || y.minMaxState !== z.minMaxState)
    return;
  // Incremental Update (0xF85D07) and the procedural integral share one
  // kernel. The instantaneous Evaluate calls (0xF82364–0xF823A2) check
  // each axis separately. Keep the same cache for genuinely generic axes.
  const curves = !startValue(x);
  const optimized = curves && [x, y, z].every(usesOptimizedCurves);
  const incremental = {
    x: createCurveSampler(x, optimized),
    y: createCurveSampler(y, optimized),
    z: createCurveSampler(z, optimized),
  };
  const instant = (axis: "x" | "y" | "z") =>
    curves && !optimized && usesOptimizedCurves(v[axis])
      ? createCurveSampler(v[axis], true)
      : incremental[axis];
  return {
    ...incremental,
    optimized,
    procedural: { x: instant("x"), y: instant("y"), z: instant("z") },
  };
}

// cvttss2si eax returns INT_MIN for an invalid or out-of-range float.
export function truncateInt32(value: number) {
  const x = f32(value);
  return x >= -0x80000000 && x < 0x80000000 ? Math.trunc(x) : -0x80000000;
}

// EmitOverTime (0xAF19F0) gates sampling on the serialized scalar, even
// for a two-constant range with a positive minScalar.
export function hasEmissionRate(rate: Curve) {
  return rate.scalar > 0;
}

// A one-shot burst only needs its own slots. Continuous or repeating
// emitters reuse the same batch up to the serialized particle limit.
export function particleCapacity(system: ParticleSystem) {
  const { rateOverTime, rateOverDistance, m_Bursts } = system.EmissionModule;
  const count = m_Bursts[0]?.countCurve;
  const max = system.InitialModule.maxNumParticles;
  if (
    !system.looping &&
    !hasEmissionRate(rateOverTime) &&
    !hasEmissionRate(rateOverDistance) &&
    m_Bursts.length === 1 &&
    m_Bursts[0].cycleCount === 1
  ) {
    if (count.minMaxState === 0)
      return Math.min(max, Math.max(0, Math.trunc(f32(count.scalar))));
    if (count.minMaxState === 3)
      return Math.min(
        max,
        Math.max(0, Math.trunc(f32(Math.max(count.minScalar, count.scalar)))),
      );
  }
  return max;
}

/** Return the missing Unity behavior, independent of prefab or object name. */
export function unsupportedModule(system: ParticleSystem): string | undefined {
  return unsupportedVisual(system) ?? unsupportedSimulation(system);
}

// Keep missing draw capabilities explicit even for a disabled renderer.
// Some trail configurations also affect the simulation below.
const visualModules = new Set(["TrailModule", "CustomDataModule"]);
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
  // AddNewParticles (0xAC66A0) clips only mode 0. Other modes revisit
  // occupied slots with a ring cursor when committing births (0xAC98D0).
  if ((system.ringBufferMode ?? 0) !== 0) return "ParticleSystem ring buffer";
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
    TrailModule: trail,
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
  const velocity = system.VelocityModule;
  if (
    velocity &&
    (velocity.inWorldSpace ||
      ![velocity.x, velocity.y, velocity.z].every(overLifetime) ||
      ![
        velocity.orbitalX,
        velocity.orbitalY,
        velocity.orbitalZ,
        velocity.radial,
      ].every((curve) => constant(curve, 0)) ||
      !constant(velocity.speedModifier, 1))
  )
    return "VelocityModule";
  const rotation = system.RotationModule;
  if (rotation && (rotation.separateAxes || !overLifetime(rotation.curve)))
    return "RotationModule";
  const uv = system.UVModule;
  if (uv && !supportedSheet(uv)) return "UVModule";
  if (
    shape &&
    (![4, 5, 8].includes(shape.type) ||
      (shape.type !== 5 && (shape.arc.mode !== 0 || shape.arc.spread !== 0)) ||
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
  if (color && !supportedColor(color.gradient)) return "ColorModule";
  // SimulateParticles (0xAD3F00) and KillParticles (0xAC0659) retain the
  // slot of a dead particle until its last trail point has expired.
  if (trail?.mode === 0 && !trail.dieWithParticles) return "TrailModule";
  // RequiresIncrementalSize (0xAD0870) makes StartModules and each
  // incremental step sample SizeModule. Web samples it once per frame.
  if (trail?.sizeAffectsLifetime && size) return "TrailModule";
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
export function mixFloat(low: number, high: number, t: number) {
  return f32(low + f32(f32(high - low) * t));
}

interface CurveCache {
  initialKey?: number;
  segment?: {
    keyIndex: number;
    start: number;
    end: number;
    coefficients: ReturnType<typeof hermiteCoefficients>;
  };
}

type CurveCaches = { min: CurveCache; max: CurveCache };

// Transfer (0xAC21E0) -> InvalidateCache (0x48F570) leaves key zero
// selected but no usable interval (native start = +Infinity).
function transferredCaches(): CurveCaches {
  return { min: { initialKey: 0 }, max: { initialKey: 0 } };
}

// A padded lane can shift a Loop interval or change which of two
// coincident keys is selected by a cached index of zero.
function dependsOnHistory(curve: AnimationCurve) {
  const { m_Curve: keys, m_PreInfinity: pre, m_PostInfinity: post } = curve;
  return (
    pre === 1 ||
    post === 1 ||
    (keys.length > 1 && f32(keys[0].time) === f32(keys[1].time))
  );
}

// Each emitter, module and axis has its own curve history, even if the
// prefab shares curve objects. Only the generic path caches segments.
export function createCurveSampler(
  curve: Curve,
  optimized = !startValue(curve) && usesOptimizedCurves(curve),
) {
  const cache =
    !startValue(curve) && !optimized ? transferredCaches() : undefined;
  const sampler = (t: number, random: number) =>
    sample(curve, t, random, optimized, cache);
  // CalculateNoiseJob (0xEECD59–0xEECD8D) starts each temporary cache
  // at key zero with no valid interval, independently of earlier jobs.
  sampler.resetForJob = () => {
    if (!cache) return;
    cache.min.segment = cache.max.segment = undefined;
    cache.min.initialKey = cache.max.initialKey = 0;
  };
  sampler.dependsOnHistory =
    !!cache &&
    (dependsOnHistory(curve.maxCurve) ||
      (curve.minMaxState === 2 && dependsOnHistory(curve.minCurve)));
  return sampler;
}

// UVModule::Update (0xF3F317 -> 0xACC270) uses the transferred curve's
// own cache. InvalidateCache (0x48F570) sets its initial key index to 0.
// A preview can borrow the last rendered segments as evaluate() replaces
// each segment as a whole. Only a render pass writes back to that history.
export function createSheetSampler(curve: Curve) {
  const sampler = createCurveSampler(curve);
  if (!sampler.dependsOnHistory) return { evaluate: sampler };
  const rendered = transferredCaches();
  const preview = transferredCaches();
  let cache = preview;
  return {
    begin(render: boolean) {
      cache = render ? rendered : preview;
      if (!render) {
        preview.min.segment = rendered.min.segment;
        preview.max.segment = rendered.max.segment;
      }
    },
    evaluate: (t: number, random: number) =>
      sample(curve, t, random, false, cache),
  };
}

/** Sample a constant, a Hermite curve, or a range between two of either. */
export function sample(
  curve: Curve,
  t = 0,
  random?: number,
  optimized?: boolean,
  cache?: CurveCaches,
): number {
  if (curve.minMaxState === 0) return curve.scalar;
  if (curve.minMaxState === 3)
    return mixFloat(curve.minScalar, curve.scalar, random ?? Math.random());
  // Segment and wrap comparisons use the same float time as the polynomial.
  t = f32(t);
  optimized ??= usesOptimizedCurves(curve);
  const max = evaluate(curve.maxCurve, t, optimized, curve.scalar, cache?.max);
  return curve.minMaxState === 2
    ? mixFloat(
        evaluate(curve.minCurve, t, optimized, curve.scalar, cache?.min),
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

// After a PingPong reflection, 0x48F030 uses the Hermite basis directly.
// The actual key span and float operation order both affect burst truncation.
function interpolateReflected(a: Keyframe, b: Keyframe, t: number) {
  const held = stepValue(a, b);
  if (held !== undefined) return held;
  const span = f32(b.time - a.time);
  if (span === 0) return a.value;
  const u = f32(f32(t - a.time) / span);
  const u2 = f32(u * u);
  const u3 = f32(u2 * u);
  const h01 = f32(f32(3 * u2) - 2 * u3);
  const h00 = f32(1 - h01);
  const h10 = f32(f32(u3 - 2 * u2) + u);
  const h11 = f32(u3 - u2);
  const left = f32(span * Number(a.outSlope));
  const right = f32(span * Number(b.inSlope));
  const start = f32(f32(h10 * left) + f32(h00 * a.value));
  return f32(f32(start + f32(h11 * right)) + f32(h01 * b.value));
}

function evaluate(
  curve: AnimationCurve,
  t: number,
  optimized: boolean,
  scale: number,
  cache?: CurveCache,
) {
  const keys = curve.m_Curve;
  if (keys.length < 2) return f32((keys[0]?.value ?? 0) * scale);
  const first = keys[0],
    last = keys[keys.length - 1];
  const firstTime = f32(first.time),
    lastTime = f32(last.time);
  // 0xACBFE0 caps only the slot lookup at 0.99999f. The polynomial
  // still sees the full time, including the end of a looping interval.
  if (optimized) {
    const middle = keys[1];
    const middleTime = f32(middle.time);
    return keys.length === 3 && Math.min(t, f32(0.99999)) >= middleTime
      ? interpolate(middle, last, t - middleTime, scale)
      : interpolate(first, middle, t, scale);
  }
  // 0x48BEC7 tests the previous half-open interval before wrapping.
  const segment = cache?.segment;
  if (segment && t >= segment.start && t < segment.end)
    return f32(
      evaluatePolynomial(segment.coefficients, t - segment.start) * scale,
    );
  const input = t;
  let reflected = false;
  // AnimationCurveTpl<float>::Evaluate (0x48BE80) wraps over the authored
  // interval. Loop maps the last key back to the first, PingPong reverses.
  if (t < firstTime || t >= lastTime) {
    const before = t < firstTime;
    const mode = before ? curve.m_PreInfinity : curve.m_PostInfinity;
    const span = f32(lastTime - firstTime);
    if (!repeats(mode) || span <= 0) {
      // Clamp caches a constant segment and its endpoint index. The left
      // interval starts 1000 units before the sample (0x48C092, 0x48BFA9).
      // A zero-span post-Loop reuses the cached index (initially zero)
      // at the shared key time (0x48C02A). Pre-Loop skips that clamp,
      // leaving a NaN sample and the last index selected (0x48C114).
      let keyIndex = before ? 0 : keys.length - 1;
      if (mode === 1)
        keyIndex = before ? keys.length - 1 : (segment?.keyIndex ?? 0);
      const value = before && mode === 1 ? NaN : keys[keyIndex].value;
      if (cache)
        cache.segment = {
          keyIndex,
          start: before ? f32(t - 1000) : lastTime,
          end: before ? firstTime : Infinity,
          coefficients: { c3: 0, c2: 0, c1: 0, c0: value },
        };
      return f32(value * scale);
    }
    // Loop (0x48BFE2, 0x48C0CE) rounds the quotient before floor.
    // A double quotient can select the previous cycle for 0.5 / 0.1f.
    const period = mode === 0 ? 2 * span : span;
    const elapsed = f32(t - firstTime);
    const cycles = Math.floor(f32(elapsed / period));
    const offset = f32(elapsed - f32(cycles * period));
    if (mode === 0) {
      // PingPong (0x48F8B0) reflects the offset without caching a segment.
      reflected = true;
      const distance = f32(span - Math.abs(f32(offset - span)));
      // Rounding across many short periods can put the result before the first key.
      t = f32(firstTime + Math.max(0, distance));
    } else {
      t = f32(firstTime + offset);
      if (!before) t = Math.max(firstTime, Math.min(t, lastTime));
    }
  }
  for (let i = 1; i < keys.length; i++) {
    const a = keys[i - 1],
      b = keys[i];
    const aTime = f32(a.time),
      bTime = f32(b.time);
    // 0x48C220 reuses the cached left key on an exact hit, even for a
    // zero-width pair. A fresh lookup skips all coincident keys (0x48C290).
    const atCachedKey =
      (segment?.keyIndex ?? cache?.initialKey) === i - 1 && t === aTime;
    if (t >= bTime && !atCachedKey) continue;
    if (reflected) return f32(interpolateReflected(a, b, t) * scale);
    if (!cache) return f32(interpolate(a, b, t - aTime) * scale);
    // 0x48A9C0 shifts each key by the difference between the input and
    // wrapped times. Rounding the two endpoints can change the next lookup.
    const shift = f32(input - t);
    const start = f32(aTime + shift);
    const coefficients = hermiteCoefficients(a, b);
    cache.segment = {
      keyIndex: i - 1,
      start,
      end: f32(bTime + shift),
      coefficients,
    };
    return f32(evaluatePolynomial(coefficients, input - start) * scale);
  }
  if (cache && !reflected) cache.segment = undefined;
  return f32(last.value * scale);
}

// Lifetime modules multiply by 0.01f before comparing with float key times.
export function normalizedAge(agePercent: number) {
  return f32(agePercent * f32(0.01));
}

export function colorByte(value: number) {
  // Gradient Color32 packing (0xAE1D2F mulps 255, 0xAE1D36 addps 0.5,
  // 0xAE1D3D cvttps2dq; same sequence in 0x482DC0, 0xAE2E40, 0x4821C0 and
  // 0xAEDB60) truncates after a float32 +0.5f; rounding the product alone
  // differs for c = 0x3B008080f whose scaled float32 is 0.49999997f.
  const v = f32(Math.min(1, Math.max(0, value)));
  // cvttps2dq(NaN) produces 0x80000000 whose packed low byte is 0 (0xAE1D00,
  // 0x482DC0, 0xAE2E40, 0xAEDB60); returning NaN would poison mixByte and vertex colors.
  if (Number.isNaN(v)) return 0;
  return Math.trunc(f32(f32(v * 255) + 0.5));
}

// Gradient::Evaluate (0xF8E50) samples the original RGB and alpha ramps
// independently at each merged key.
function channel(gradient: Gradient, name: keyof Color, time: number): number {
  const count =
    name === "a" ? gradient.m_NumAlphaKeys : gradient.m_NumColorKeys;
  if (count < 2) return f32(gradient.key0[name]);
  const prefix = name === "a" ? "atime" : "ctime";
  // 0xF8E50 clamps tick to the ramp's own time range before picking the
  // first segment whose right endpoint is >= tick.
  const tick = Math.min(
    Math.max(time, gradient[`${prefix}0`]),
    gradient[`${prefix}${count - 1}`],
  );
  for (let i = 1; i < count; i++) {
    const end = gradient[`${prefix}${i}`];
    if (tick > end) continue;
    const start = gradient[`${prefix}${i - 1}`];
    // Gradient keys are float32 fields in memory (0xF8E50 loads 32-bit RGBA).
    const a = f32(gradient[`key${i - 1}`][name]);
    const b = f32(gradient[`key${i}`][name]);
    const u = Math.min(
      1,
      f32(f32(tick - start) / Math.max(f32(1e-6), f32(end - start))),
    );
    return f32(a + f32(u * f32(b - a)));
  }
  return f32(gradient[`key${count - 1}`][name]);
}

// OptimizedGradient::Evaluate (0xAE2000) interpolates bytes with a divisor of 256.
function mixByte(a: number, b: number, weight: number) {
  return a + (((b - a) * weight + 128) >> 8);
}

// Gradient::InitializeOptimized (0x482DC0). Compile once per system so all
// four channels share a segment and a single byte weight on each update.
function prepareGradient(raw: Gradient) {
  const gradient = readGradient(raw);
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
      // 0x48333D refines RCPPS twice before the byte weight is truncated.
      inverseSpan: particleReciprocal(Math.max(span, f32(1e-6))),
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
        return mixFloat(f32(g.minColor[k]), f32(g.maxColor[k]), r);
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
        return f32(g.maxColor[k]);
    }
  }
  return { r: get("r"), g: get("g"), b: get("b"), a: get("a") };
}
