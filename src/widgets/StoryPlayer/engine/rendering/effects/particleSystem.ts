import { curveIntegral, curveRange } from "./particleCurveRange";
import { inverseLifetime, particleReciprocal } from "./particleLifetime";
import {
  colorByte,
  createCurveSampler,
  emitsOverTime,
  linearVelocity,
  mix,
  normalizedAge,
  prepareLifetimeColor,
  sample,
  sampleColor,
  type Color,
  type Curve,
  type ParticleSystem,
  type Vector3,
} from "./particleModules";
import { curlNoise, noiseOffset } from "./particleNoise";
import {
  maxParticleStep,
  particleStep,
  ProceduralPrewarm,
  supportsProcedural,
} from "./particleProcedural";
import {
  createParticleRandom,
  forceSamples,
  lifetimeSamples,
  type BirthSamples,
  type RandomStream,
} from "./particleRandom";
import { vec, add, scale, mul, rotate, euler } from "./transform";

const f32 = Math.fround;
const defaultSamples = lifetimeSamples(0);
// Update1b (0xAD7530) checks the frame delta before splitting or consuming delay.
const minParticleStep = Math.fround(1e-5);
// StartModules (0xAD557B–0xAD55FA) clamps the burst's birth fraction.
const birthFraction = f32(1e-6);
// UnityPlayer RVA 0x1761560, shared by direction normalization and speed limits.
const minLengthSq = Math.fround(1e-30);

export interface EmitterSpace {
  position: Vector3;
  gravity?: Vector3;
  transformVector: (v: Vector3) => Vector3;
}

export interface Particle {
  seed: number;
  position: Vector3;
  velocity: Vector3;
  agePercent: number;
  inverseLifetime: number;
  startSizeX: number;
  startSizeY: number;
  sizeX: number;
  sizeY: number;
  rotationX: number;
  rotationY: number;
  rotation: number;
  framePosition: number;
  frame: number;
  color: Color;
  alive: boolean;
}

// ShapeModule::Start -> StartCone (0xEFC190) -> EmitterStoreData (0xF0D6B0).
// The radial sample interpolates squared radii, with a 0.01 floor even at
// full thickness. Normalize the direction AFTER scaling its XY components.
function startCone(
  shape: NonNullable<ParticleSystem["ShapeModule"]>,
  arcSample: number,
  radiusSample: number,
) {
  const azimuth = (arcSample * shape.arc.value * Math.PI) / 180;
  const r = Math.sqrt(
    mix(1, Math.max(0.01, 1 - shape.radiusThickness), radiusSample),
  );
  const x = r * Math.cos(azimuth);
  const y = r * Math.sin(azimuth);
  const angle = (shape.angle * Math.PI) / 180;
  const sin = Math.sin(angle),
    cos = Math.cos(angle);
  const norm = Math.hypot(r * sin, cos);
  return {
    position: { x: shape.radius.value * x, y: shape.radius.value * y, z: 0 },
    direction: { x: (x * sin) / norm, y: (y * sin) / norm, z: cos / norm },
  };
}

interface State extends Particle {
  forceZ: number;
  rotationSign: 1 | -1;
  startColor: Color;
  baseVelocity: Vector3;
  random: ReturnType<typeof lifetimeSamples>;
}

function initialColor(
  color: ParticleSystem["InitialModule"]["startColor"],
  phase: number,
  random: number,
): Color {
  const { r, g, b, a } = sampleColor(color, phase, random);
  return {
    r: colorByte(r) / 255,
    g: colorByte(g) / 255,
    b: colorByte(b) / 255,
    a: colorByte(a) / 255,
  };
}

// InitialModule::Start (0xB11010) keeps a segment per property across
// batches. Two instances of the same prefab can be on different segments.
function prepareBirth({
  InitialModule: initial,
  ShapeModule: shape,
}: ParticleSystem) {
  return {
    lifetime: createCurveSampler(initial.startLifetime),
    size: createCurveSampler(initial.startSize),
    sizeY: initial.size3D ? createCurveSampler(initial.startSizeY) : undefined,
    rotation: createCurveSampler(initial.startRotation),
    speed: createCurveSampler(initial.startSpeed),
    shapeRotation: shape && euler(shape.m_Rotation),
  };
}

function normalizedAxis(axis: Vector3) {
  const lengthSq = axis.x * axis.x + axis.y * axis.y + axis.z * axis.z;
  return f32(lengthSq) > minLengthSq
    ? mul(axis, 1 / Math.sqrt(lengthSq))
    : undefined;
}

function spawn(
  system: ParticleSystem,
  space: EmitterSpace,
  phase: number,
  birthPhase: number,
  start: ReturnType<typeof prepareBirth>,
  samples: BirthSamples,
  lifetimeInverse: number,
): State {
  const initial = system.InitialModule;
  // InitialModule::Start (0xB11010) bounds the sampled sizes.
  const sizeX = Math.max(0, start.size(phase, samples.size));
  const sizeY = start.sizeY
    ? Math.max(0, start.sizeY(phase, samples.sizeY))
    : sizeX;
  // StartModules (0xAD5320) gives InitialModule the step endpoint.
  // Only StartVelocity (0xAD5F10) gets the interpolated birth phase.
  const speed = start.speed(birthPhase, samples.speed);
  const shape = system.ShapeModule;
  const { shapeRotation } = start;
  let offset = vec(),
    direction: Vector3;
  let alignX = 0,
    alignY = 0;
  if (shape && shapeRotation) {
    const cone =
      shape.type === 5
        ? {
            // StartBox draws Z, Y, X in that order.
            position: vec(
              0.5 - samples.shapeC,
              0.5 - samples.shapeB,
              0.5 - samples.shapeA,
            ),
            direction: vec(0, 0, 1),
          }
        : startCone(shape, samples.shapeA, samples.shapeB);
    // EmitterStoreData (0xF0D6B0) adds the untransformed cone angles to
    // the initial rotation, even when only the Z start curve is enabled.
    if (shape.alignToDirection) {
      const { x, y, z } = cone.direction;
      alignX = -Math.atan2(y, Math.hypot(x, z));
      alignY = Math.atan2(x, -z);
    }
    // PC ShapeModule::Start 0xF0FC13 selects ConeVolume for type 8.
    const depth = shape.type === 8 ? shape.length * samples.shapeC : 0;
    offset = add(
      shape.m_Position,
      rotate(
        shapeRotation,
        scale(add(cone.position, mul(cone.direction, depth)), shape.m_Scale),
      ),
    );
    offset = space.transformVector(offset);
    // EmitterStoreData (0xF0D6B0) normalizes in shape space. StartParticles
    // (0xAD5A00) supplies the full emitter basis for world-space shapes.
    const axis = rotate(shapeRotation, scale(cone.direction, shape.m_Scale));
    // A collapsed direction falls back to +Z before the emitter transform.
    direction = space.transformVector(normalizedAxis(axis) ?? vec(0, 0, 1));
  } else {
    // InitialModule::Start (0xB11010) normalizes the third column of
    // the birth matrix. A collapsed column yields zero initial velocity.
    direction = normalizedAxis(space.transformVector(vec(0, 0, 1))) ?? vec();
  }

  const force = system.ForceModule;
  // ForceModule::Update (0xAF2CF1) dispatches all three axes on x.minMaxState.
  const forceZ = force
    ? sample(
        { ...force.z, minMaxState: force.x.minMaxState === 3 ? 3 : 0 },
        0,
        forceSamples(samples.seed).z,
      )
    : 0;
  const startColor = initialColor(initial.startColor, phase, samples.color);
  const baseVelocity = mul(direction, speed);
  const position = add(space.position, offset);
  // InitialModule::Start (0xB1152D) and RotationModule (0xAFC929) test
  // reverse < random01 without guarding zero, so random01 === 0 flips even at 0.
  const reverse = Math.max(0, Math.min(1, initial.randomizeRotationDirection));
  const sign = samples.reverse <= reverse ? -1 : 1;
  return {
    seed: samples.seed,
    forceZ: f32(forceZ),
    rotationSign: sign,
    startColor,
    baseVelocity,
    random: defaultSamples,
    framePosition: 0,
    frame: 0,
    position,
    velocity: { ...baseVelocity },
    agePercent: 0,
    inverseLifetime: lifetimeInverse,
    startSizeX: sizeX,
    startSizeY: sizeY,
    sizeX,
    sizeY,
    rotationX:
      alignX +
      (initial.rotation3D
        ? sign * sample(initial.startRotationX, 0, samples.rotationX)
        : 0),
    rotationY:
      alignY +
      (initial.rotation3D
        ? sign * sample(initial.startRotationY, 0, samples.rotationY)
        : 0),
    rotation: sign * start.rotation(phase, samples.rotation),
    color: { ...startColor },
    alive: true,
  };
}

// ClampVelocityModule::Update (2801 RVA 0xB01470), MagnitudeUpdateTpl
// (0xAF8720). Dampen only the excess speed, relative to a 30 Hz step.
function limitVelocity(
  velocity: Vector3,
  cap: number,
  dampen: number,
  dt: number,
) {
  const { x, y, z } = velocity;
  const speedSq = x * x + y * y + z * z;
  // MagnitudeUpdateTpl (0xAF83B0) masks degenerate directions even when
  // a Hermite segment dips below zero. Moving particles keep the signed cap.
  if (Math.fround(speedSq) <= minLengthSq) {
    velocity.x = velocity.y = velocity.z = 0;
    return;
  }
  const speed = Math.sqrt(speedSq);
  if (speed <= cap || dampen === 0) return;
  const retained = (1 - dampen) ** (30 * Math.abs(dt));
  const ratio = (cap + (speed - cap) * retained) / speed;
  velocity.x *= ratio;
  velocity.y *= ratio;
  velocity.z *= ratio;
}

type CurveSampler = ReturnType<typeof createCurveSampler>;

function prepareNoise(
  noise: NonNullable<ParticleSystem["NoiseModule"]>,
  seed: number,
) {
  const frequency = Math.max(f32(1e-4), Math.min(100000, noise.frequency));
  return {
    origin: noiseOffset(seed),
    frequency,
    divisor: noise.damping ? frequency : 1,
    strength: createCurveSampler(noise.strength),
    scrollSpeed: createCurveSampler(noise.scrollSpeed),
    scroll: 0,
  };
}

// CalculateNoise (0xEE2C50) balances the live range over jobs of at most
// 500 particles. Each job starts on a four-particle boundary.
function noiseJobSize(count: number) {
  const jobs = Math.ceil(count / 500);
  return 4 * Math.ceil(count / (4 * jobs));
}

interface SimulationFrame {
  space: EmitterSpace;
  noise: ReturnType<typeof prepareNoise> | undefined;
  forceAxis: Vector3;
  gravity: Vector3;
  gravityModifier: CurveSampler | undefined;
  linear: ReturnType<typeof linearVelocity>;
  angular: CurveSampler | undefined;
  limit: { magnitude: CurveSampler; dampen: number } | undefined;
}

// ForceModule::Update (0xAF2C90 → 0xAEFBE0) rounds each multiply and
// stores the sum as a float before the next step or speed-based UV lookup.
function applyForce(speed: number, axis: number, force: number, dt: number) {
  const acceleration = f32(f32(axis) * force);
  return f32(f32(speed) + f32(acceleration * dt));
}

// UpdateProcedural (0xADAD10) reconstructs initial motion and gravity from
// the compacted emission record. Modules read the stored age percentage.
function integrateProcedural(
  system: ParticleSystem,
  p: State,
  { gravity, forceAxis, linear }: SimulationFrame,
  recordAge: number,
  remainingLifetime: number,
) {
  const remaining = f32(remainingLifetime * p.inverseLifetime);
  const elapsed = Math.max(0, Math.min(1, f32(1 - remaining)));
  p.agePercent = f32(100 * elapsed);
  // 0xF81027 multiplies by 0.01f again, which can change the sampled key.
  const t = normalizedAge(p.agePercent);
  const g = system.InitialModule.gravityModifier.scalar;
  for (const axis of ["x", "y", "z"] as const) {
    const delta = gravity[axis] * g * recordAge;
    p.position[axis] += (p.baseVelocity[axis] + 0.5 * delta) * recordAge;
    p.baseVelocity[axis] += delta;
    let drift = 0;
    if (linear && system.VelocityModule) {
      // VelocityModule::UpdateProcedural (0xF86210).
      const curve = system.VelocityModule[axis];
      const r = p.random[axis];
      p.position[axis] += curveIntegral(curve, t, r) / p.inverseLifetime;
      drift = linear[axis](t, r);
    }
    if (p.forceZ !== 0 && forceAxis[axis] !== 0) {
      // ForceModule::UpdateProcedural (0xAE99E0) integrates in normalized
      // time, then scales velocity by lifetime and distance by its square.
      const lifetime = particleReciprocal(p.inverseLifetime);
      const impulse = f32(p.forceZ * t);
      const speed = f32(impulse * lifetime);
      const distance = f32(f32(0.5 * impulse * t) * squareFloat(lifetime));
      p.baseVelocity[axis] = f32(
        f32(p.baseVelocity[axis]) + f32(forceAxis[axis] * speed),
      );
      p.position[axis] = f32(
        f32(p.position[axis]) + f32(forceAxis[axis] * distance),
      );
    }
    p.velocity[axis] = p.baseVelocity[axis] + drift;
  }
  if (system.RotationModule) {
    // RotationModule::UpdateProcedural (0xB01F80).
    const angle = curveIntegral(
      system.RotationModule.curve,
      t,
      p.random.rotation,
    );
    p.rotation += (p.rotationSign * angle) / p.inverseLifetime;
  }
}

// UpdateModulesPreSimulationIncremental (0xADAA50). Only base velocity
// carries over. Force changes it permanently, noise is added for this step.
function integrate(
  particle: State,
  {
    space,
    noise,
    forceAxis,
    gravity,
    gravityModifier,
    linear: v,
    angular,
    limit,
  }: SimulationFrame,
  phase: number,
  dt: number,
) {
  const { baseVelocity, forceZ, random } = particle;
  const { position, velocity } = particle;
  const t = normalizedAge(particle.agePercent);
  const drift = noise
    ? curlNoise(
        position,
        noise.origin,
        noise.scroll,
        noise.frequency,
        noise.strength(t, random.noise) / noise.divisor,
      )
    : { x: 0, y: 0, z: 0 };
  if (v) {
    // VelocityModule::Update (0xF85940) maps local velocity to simulation
    // space. Noise is already in that space.
    const extra = space.transformVector(
      vec(v.x(t, random.x), v.y(t, random.y), v.z(t, random.z)),
    );
    drift.x += extra.x;
    drift.y += extra.y;
    drift.z += extra.z;
  }
  if (gravityModifier) {
    const g = gravityModifier(phase, random.gravity) * dt;
    baseVelocity.x += gravity.x * g;
    baseVelocity.y += gravity.y * g;
    baseVelocity.z += gravity.z * g;
  }
  // RotationModule::Update (0xB01C10) reuses the initial direction.
  if (angular)
    particle.rotation +=
      particle.rotationSign * angular(t, random.rotation) * dt;
  if (forceZ !== 0) {
    baseVelocity.x = applyForce(baseVelocity.x, forceAxis.x, forceZ, dt);
    baseVelocity.y = applyForce(baseVelocity.y, forceAxis.y, forceZ, dt);
    baseVelocity.z = applyForce(baseVelocity.z, forceAxis.z, forceZ, dt);
  }
  velocity.x = baseVelocity.x + drift.x;
  velocity.y = baseVelocity.y + drift.y;
  velocity.z = baseVelocity.z + drift.z;
  if (limit)
    limitVelocity(velocity, limit.magnitude(t, random.limit), limit.dampen, dt);
  baseVelocity.x = velocity.x - drift.x;
  baseVelocity.y = velocity.y - drift.y;
  baseVelocity.z = velocity.z - drift.z;
  position.x += velocity.x * dt;
  position.y += velocity.y * dt;
  position.z += velocity.z * dt;
}

function sizeFactor(particle: State, curve: CurveSampler) {
  // SizeModule::Update (0xB07BC0) clamps after curve interpolation.
  return Math.max(
    0,
    curve(normalizedAge(particle.agePercent), particle.random.size),
  );
}

// SimulateParticles (0xAD3F00) saturates at the next float after 100.
// Expired slots can still be sampled as padding on a subsequent step.
function nextAge(age: number, dtPercent: number, inverseLifetime: number) {
  return Math.min(100 + 2 ** -17, f32(age + f32(dtPercent * inverseLifetime)));
}

// UpdateModulesPreSimulationIncremental (0xADAA50), SizeModule::Update
// (0xB07BC0) and UVModule::Update (0xF3F0C0) visit whole groups of four.
// Keep unused ages independently of copies moved into the live prefix.
function createCurvePadding(
  motion: (CurveSampler | undefined)[],
  size: (CurveSampler | undefined)[],
  frameAtAge?: (age: number, random: number) => number,
) {
  const needsPadding = (
    curve: CurveSampler | undefined,
  ): curve is CurveSampler => !!curve?.dependsOnHistory;
  const perStep = motion.filter(needsPadding);
  const sizeCurves = size.filter(needsPadding);
  const perFrame = frameAtAge ? [...sizeCurves, frameAtAge] : sizeCurves;
  if (!perStep.length && !perFrame.length) return;
  const ages = new Float32Array(4);
  const inverseLifetimes = new Float32Array(4);
  return {
    save(index: number, p: Particle) {
      const lane = index & 3;
      ages[lane] = p.agePercent;
      inverseLifetimes[lane] = p.inverseLifetime;
    },
    advance(count: number, dtPercent: number) {
      for (let i = count; i % 4 !== 0; i++) {
        const lane = i & 3;
        const t = normalizedAge(ages[lane]);
        // Both bounds are evaluated before the random blend. Discard its value.
        for (const curve of perStep) curve(t, 0);
        ages[lane] = nextAge(ages[lane], dtPercent, inverseLifetimes[lane]);
      }
    },
    // Sheet timing and size read the final ages. Only size repeats for Y and Z.
    updateAppearance(count: number, sizeOnly = false) {
      const curves = sizeOnly ? sizeCurves : perFrame;
      if (!curves.length) return;
      for (let i = count; i % 4 !== 0; i++) {
        const t = normalizedAge(ages[i & 3]);
        for (const curve of curves) curve(t, 0);
      }
    },
  };
}

// UVModule::Transfer (0xF12960, 0x1CEF90) bounds each serialized scalar.
// The later sum of start frame and animated progress can still wrap.
function sheetCurve(curve: Curve): Curve {
  // Transfer stores the clamped scalars as float32.
  const clamp = (n: number) => f32(Math.max(0, Math.min(f32(0.9999), n)));
  return {
    ...curve,
    scalar: clamp(curve.scalar),
    minScalar: clamp(curve.minScalar),
  };
}

function squareFloat(value: number) {
  const x = f32(value);
  return f32(x * x);
}

type Sheet = NonNullable<ParticleSystem["UVModule"]>;

// UVModule::Update (0xF40C90) dispatches to lifetime, speed or FPS timing.
function prepareSheetTiming(uv: Sheet): {
  progress: (particle: State) => number;
  padding?: (age: number, random: number) => number;
} {
  if (uv.timeMode === 2) {
    // UpdateSheetTpl<2> (0xF13FB0) advances by elapsed seconds, independent
    // of the lifetime curve and cycles. A single row loops after tilesX.
    const count = uv.animationType === 1 ? uv.tilesX : uv.tilesX * uv.tilesY;
    const rate = f32(f32(uv.fps) / count);
    return {
      progress({ agePercent, inverseLifetime }) {
        const age =
          inverseLifetime > 0
            ? f32(normalizedAge(agePercent) / inverseLifetime)
            : 0;
        return f32(age * rate);
      },
    };
  }
  if (uv.timeMode === 1) {
    // 0xAB7D70 constructs a linear speed remap, including reversed ranges.
    // UpdateSheetTpl<1> (0xF13580) keeps the upper endpoint on the last tile.
    const x = f32(uv.speedRange.x),
      y = f32(uv.speedRange.y);
    const span = f32(y - x);
    const scale = Math.abs(span) > 1e-9 ? f32(1 / span) : x;
    const offset = f32(-x * scale);
    const cycles = f32(f32(uv.cycles) * f32(0.999999));
    return {
      progress({ velocity }) {
        // 0xF392F0 rounds the speed product and offset separately.
        const yz = f32(squareFloat(velocity.y) + squareFloat(velocity.z));
        const speed = f32(Math.sqrt(f32(yz + squareFloat(velocity.x))));
        const mapped = f32(f32(speed * scale) + offset);
        return f32(Math.min(1, Math.max(0, mapped)) * cycles);
      },
    };
  }
  // UpdateSheetTpl<0> (0xF141F0) repeats the curve over each cycle.
  // Only the whole-sheet, two-single-constant fast path scales its value.
  const curve = sheetCurve(uv.frameOverTime);
  const cycles = f32(uv.cycles);
  if (
    uv.animationType === 0 &&
    curve.minMaxState === 0 &&
    uv.startFrame.minMaxState === 0
  ) {
    const progress = f32(curve.scalar * cycles);
    return { progress: () => progress };
  }
  // 0xF3F0C0 -> 0xACC270 keeps the segment across lanes and frames.
  const sampleFrame = createCurveSampler(curve);
  function frameAtAge(age: number, random: number) {
    const t = f32(age * cycles);
    return sampleFrame(t - Math.floor(t), random);
  }
  return {
    progress: (p) => frameAtAge(normalizedAge(p.agePercent), p.random.frame),
    padding: sampleFrame.dependsOnHistory ? frameAtAge : undefined,
  };
}

function prepareSheet(uv: Sheet) {
  const startFrame = createCurveSampler(sheetCurve(uv.startFrame));
  return { uv, startFrame, ...prepareSheetTiming(uv) };
}

function updateFrame(sheet: ReturnType<typeof prepareSheet>, particle: State) {
  const { uv, startFrame } = sheet;
  const { random } = particle;
  const frame = f32(
    startFrame(0, random.startFrame) + sheet.progress(particle),
  );
  const { tilesX, tilesY } = uv;
  let progress = f32(frame - Math.floor(frame));
  if (uv.animationType === 1) {
    // UpdateSingleRow2Tpl (0xF2F930). The mesh count passed to rowMode=2 is
    // zero unless RenderMode Mesh (4) fills it (0xED40C0 -> 0xABB060); admitted
    // RenderMode 0/1 renderers therefore select row 0 for any rowIndex.
    const height = f32(f32(1 / (tilesX * tilesY)) * tilesX);
    let row = 0;
    if (uv.rowMode === 0) {
      // The fixed row goes through normalized coordinates first. For a
      // 5 by 5 sheet, row 1 rounds just below 1 and selects row 0.
      const index = Math.max(0, Math.min(tilesY - 1, uv.rowIndex));
      row = Math.floor(f32(f32(index * height) * tilesY));
    } else if (uv.rowMode === 1)
      row = Math.min(tilesY - 1, Math.floor(f32(random.row * tilesY)));
    const bottom = f32(row * height);
    const span = f32(f32(bottom + height) - bottom);
    progress = f32(bottom + f32(span * progress));
  }
  // The quad jobs (0xEA8E10, 0xE9C7A0) pass the full product to 0xED0B10.
  particle.framePosition = f32(progress * (tilesX * tilesY));
  particle.frame = Math.floor(particle.framePosition);
}

// KillParticles (0xAC0550) scans four slots at a time, highest index first.
// KillParticle (0xABA7F0) fills each hole from the tail. Check the group
// again because a replacement may also have expired on this step.
function compactParticles(
  particles: Particle[],
  liveCount: number,
  padding: ReturnType<typeof createCurvePadding>,
) {
  let first = 0;
  while (first < liveCount) {
    const before = liveCount;
    for (let i = Math.min(first + 4, before) - 1; i >= first; i--) {
      const p = particles[i];
      if (p.alive) continue;
      liveCount--;
      // CopyParticle (0xADCEF0) leaves the source slot intact.
      padding?.save(liveCount, particles[liveCount]);
      particles[i] = particles[liveCount];
      particles[liveCount] = p;
    }
    if (liveCount === before) first += 4;
  }
  return liveCount;
}

// AccumulateBurst (0xAF0B80) draws an inclusive integer for two constants.
// A curve keeps its segment across loops independently of the rate curve.
function prepareBurstCount(curve: Curve, random: RandomStream) {
  if (curve.minMaxState === 0) return () => Math.trunc(f32(curve.scalar));
  if (curve.minMaxState !== 3) {
    const count = createCurveSampler(curve);
    return (phase: number) => Math.trunc(f32(count(phase, random.value())));
  }
  const lo = Math.trunc(Math.min(curve.minScalar, curve.scalar));
  const hi = Math.trunc(Math.max(curve.minScalar, curve.scalar));
  const width = hi - lo + 1;
  return () => lo + (random.word() % width);
}

// EmissionModule::EmitOverTime (2801 RVA 0xAF19F0). The fractional
// remainder and live particles survive the end of each loop.
export function createParticleSystem(
  system: ParticleSystem,
  emitter: () => EmitterSpace,
  initialCapacity = system.InitialModule.maxNumParticles,
) {
  const { rateOverTime, m_Bursts } = system.EmissionModule;
  const streams = createParticleRandom(system);
  const sampleRate = createCurveSampler(rateOverTime);
  const burst = m_Bursts[0];
  const burstCount =
    burst && prepareBurstCount(burst.countCurve, streams.emission);
  const duration = f32(system.lengthInSec);
  const inverseDuration = particleReciprocal(duration);
  const start = prepareBirth(system);
  // InitialModule::GetGravity (0xB0FF00) checks scalar before sampling
  // on the system clock, even for a two-constant range.
  const modifier = system.InitialModule.gravityModifier;
  const gravityModifier =
    modifier.scalar !== 0 ? createCurveSampler(modifier) : undefined;
  const linear = linearVelocity(system);
  const angular =
    system.RotationModule && createCurveSampler(system.RotationModule.curve);
  const { ClampVelocityModule: clamp, SizeModule: size } = system;
  // ClampVelocityModule::Update (0xB01470) skips MagnitudeUpdateTpl when dampen is 0.
  const limit =
    clamp && clamp.dampen > 0
      ? {
          magnitude: createCurveSampler(clamp.magnitude),
          dampen: clamp.dampen,
        }
      : undefined;
  const sizeX = size && createCurveSampler(size.curve);
  const sizeY = size?.separateAxes ? createCurveSampler(size.y) : undefined;
  // InitialModule.size3D enables all three axes (0xAC69C2) even with one
  // shared size curve. A later axis can inherit the previous axis's cache.
  const sharedSize3D =
    system.InitialModule.size3D && !sizeY && sizeX?.dependsOnHistory;
  const noise =
    system.NoiseModule && prepareNoise(system.NoiseModule, streams.seed);
  const sheet = system.UVModule && prepareSheet(system.UVModule);
  const padding = createCurvePadding(
    [linear?.x, linear?.y, linear?.z, angular, limit?.magnitude],
    [sizeX, sizeY],
    sheet?.padding,
  );
  const gradient = system.ColorModule?.gradient;
  const updateColor = gradient && prepareLifetimeColor(gradient);
  // Sample randomized lifetime curves once per particle, never once per frame.
  const randomize =
    system.UVModule ||
    system.RotationModule ||
    system.VelocityModule ||
    (gradient && gradient.minMaxState >= 2) ||
    [
      system.InitialModule.gravityModifier,
      system.SizeModule?.curve,
      system.SizeModule?.y,
      system.NoiseModule?.strength,
      limit && clamp?.magnitude,
    ].some((curve) => curve && curve.minMaxState >= 2);
  // Dead slots stay behind the compacted live prefix until the next emission.
  const particles: State[] = [];
  const births: State[] = [];
  let liveCount = 0;
  let carry = 0;
  // Play (0xACF090) skips CalculateStartDelay on the prewarm flag alone.
  let delay = system.prewarm
    ? 0
    : f32(sample(system.startDelay, 0, streams.delay));
  let systemTime = 0;
  let pending = 0;
  let previousPosition: Vector3 | undefined;
  let emitterVelocity: Vector3 | undefined;

  // Update1b (0xAD7530) tracks world motion even while waiting for the burst.
  // A new or reactivated system has no previous frame to interpolate from.
  function trackEmitter(position: Vector3, seconds: number) {
    if (seconds > 0.0001) {
      if (system.emitterVelocityMode === 2)
        emitterVelocity = system.InitialModule.customEmitterVelocity;
      else if (previousPosition)
        emitterVelocity = mul(
          add(position, mul(previousPosition, -1)),
          1 / seconds,
        );
    }
    previousPosition = { ...position };
  }

  // EmitBursts (0xAF0D60) includes the left endpoint only.
  function emitBurst(from: number, to: number) {
    if (!burst || burst.time < from || burst.time >= to) return 0;
    return burstCount(f32(to / duration));
  }

  // EmitOverTime samples the right endpoint of each part of a wrapped
  // interval. EmitCommon (0xAF17A0) carries only the fractional rate count.
  function emission(from: number, to: number) {
    // 0xAF19F0 consumes one draw even for a constant rate, before bursts.
    const random = streams.emission.value();
    const rate = (at: number) =>
      emitsOverTime(rateOverTime)
        ? f32(Math.max(0, sampleRate(f32(at / duration), random)))
        : 0;
    // 0xAF1AFD evaluates the new endpoint before the old tail (0xAF1B4A).
    // Even a zero-length head refreshes the shared segment cache.
    const endRate = rate(to);
    const wrap = from > to;
    const amount = wrap
      ? f32(f32(rate(duration) * f32(duration - from)) + f32(endRate * to))
      : f32(endRate * f32(to - from));
    const total = f32(carry + amount);
    const continuous = Math.floor(total);
    carry = f32(total - continuous);
    const spacing = amount >= 1e-4 ? f32(1 / amount) : 1;
    // On wrap, extend the tail to include a burst exactly at duration.
    const extra = wrap
      ? emitBurst(from, f32(duration + 1e-4)) + emitBurst(0, to)
      : emitBurst(from, to);
    // 0xAF1BFB -> 0xAC670E clips the unsigned request to free slots.
    return { count: (continuous + extra) >>> 0, continuous, spacing, carry };
  }

  function updateExisting(
    frame: SimulationFrame,
    phase: number,
    active: number,
  ) {
    if (!liveCount) return;
    // NoiseModule::Update (0xEF15F0) advances scroll once for the live
    // range. Births on this step sample the same offset.
    if (noise)
      noise.scroll = f32(
        noise.scroll + f32(active * noise.scrollSpeed(phase, 1)),
      );
    const jobSize = noise ? noiseJobSize(liveCount) : 0;
    // 0xAD9E4E updates motion before 0xAD9E7D advances age and kills
    // particles. Even the last step of a dying particle can change a cache.
    let expired = false;
    const dtPercent = f32(active * 100);
    for (let i = 0; i < liveCount; i++) {
      // CalculateNoiseJob (0xEECBF0) has its own pair of curve segments.
      if (noise && i % jobSize === 0) noise.strength.reset();
      const p = particles[i];
      integrate(p, frame, phase, active);
      p.agePercent = nextAge(p.agePercent, dtPercent, p.inverseLifetime);
      if (p.agePercent > 100) {
        p.alive = false;
        expired = true;
      }
    }
    padding?.advance(liveCount, dtPercent);
    if (expired) liveCount = compactParticles(particles, liveCount, padding);
  }

  function commitBirths(survivors: number) {
    let endLane = births.length;
    for (let i = 0; i < endLane;) {
      if (births[i].agePercent <= 100) i++;
      else {
        births[i] = births[--endLane];
        if (survivors) survivors--;
      }
    }
    // 0xAC98D0 fills the gap before the aligned batch from its tail.
    const gap = Math.min(survivors, -liveCount & 3);
    const remaining = survivors - gap;
    // If the births fit in the gap, the previous tail stays in place.
    if (padding) {
      for (let i = remaining; i % 4 !== 0; i++) padding.save(i, births[i]);
    }
    for (let i = remaining; i < survivors; i++)
      particles[liveCount++] = births[i];
    for (let i = 0; i < remaining; i++) particles[liveCount++] = births[i];
    births.length = 0;
  }

  function createParticle(
    space: EmitterSpace,
    phase: number,
    birthPhase: number,
    samples: BirthSamples,
    lifetimeInverse = inverseLifetime(start.lifetime(phase, samples.lifetime)),
  ) {
    const p = spawn(
      system,
      space,
      phase,
      birthPhase,
      start,
      samples,
      lifetimeInverse,
    );
    if (randomize) p.random = lifetimeSamples(p.seed);
    return p;
  }

  function startParticles(
    frame: SimulationFrame,
    phase: number,
    active: number,
    rest: number,
    born: number,
    continuous: number,
    spacing: number,
  ) {
    // StartParticles (0xAD5A00) multiplies by the reciprocal. This is
    // separate from EmitOverTime's division and the procedural path.
    const initialPhase = f32(systemTime * inverseDuration);
    // StartModules interpolates the normalized endpoints for StartVelocity.
    const fromPhase = f32(f32(systemTime - active) * inverseDuration);
    const phaseDelta = f32(fromPhase - initialPhase);
    // AddNewParticles (0xAC66A0) reserves whole SIMD groups. StartModules
    // checks all rate lanes for expiry, even if capacity clipped the count.
    const aligned = Math.ceil(born / 4) * 4;
    // Padded lanes also sample StartVelocity at their own birth phase.
    let lanes =
      padding || start.speed.dependsOnHistory
        ? aligned
        : Math.min(aligned, Math.max(born, continuous));
    for (let i = 0; i < lanes; i++) {
      // StartModules (0xAD5320) lays out rate births newest first, then
      // clamps the separate burst group to the end of the step.
      const fraction =
        i < continuous
          ? Math.max(birthFraction, Math.min(1, f32(f32(i + carry) * spacing)))
          : birthFraction;
      const dt = f32(active * fraction);
      const birthPhase = Math.max(
        0,
        Math.min(1, f32(initialPhase + f32(phaseDelta * fraction))),
      );
      const p = createParticle(
        frame.space,
        initialPhase,
        birthPhase,
        streams.birth(i),
      );
      // StartModules (0xAD5650) submits each group of four separately.
      if ((i & 3) === 0) noise?.strength.reset();
      integrate(p, frame, phase, dt);
      if (emitterVelocity) {
        const rewind = (active * (rest + fraction)) / system.simulationSpeed;
        p.position.x -= emitterVelocity.x * rewind;
        p.position.y -= emitterVelocity.y * rewind;
        p.position.z -= emitterVelocity.z * rewind;
      }
      p.agePercent = nextAge(0, f32(dt * 100), p.inverseLifetime);
      births[i] = p;
      // 0xAD5990 fills a hole from the aligned tail before truncation.
      // Even without curve history a replacement needs the full batch.
      if (p.agePercent > 100) lanes = aligned;
    }
    commitBirths(born);
  }

  function updateAppearance() {
    for (let i = 0; i < liveCount; i++) {
      const p = particles[i];
      if (sizeX) {
        const x = sizeFactor(p, sizeX);
        p.sizeX = p.startSizeX * x;
        if (!sharedSize3D)
          p.sizeY = p.startSizeY * (sizeY ? sizeFactor(p, sizeY) : x);
      }
      if (sheet) updateFrame(sheet, p);
      updateColor?.(p.agePercent, p.random.color, p.startColor, p.color);
    }
    padding?.updateAppearance(liveCount);
    if (!sharedSize3D) return;
    // SizeModule::Update finishes each axis, including its padded lanes,
    // before the next one. Z only contributes to the next frame's cache.
    for (let i = 0; i < liveCount; i++) {
      const p = particles[i];
      p.sizeY = p.startSizeY * sizeFactor(p, sizeX);
    }
    padding?.updateAppearance(liveCount, true);
    for (let i = 0; i < liveCount; i++)
      sizeX(normalizedAge(particles[i].agePercent), 0);
    padding?.updateAppearance(liveCount, true);
  }

  function simulate(frameSeconds: number, capacity: number, fixed: boolean) {
    // Update1b (0xAD7530) reads a float before multiplying by simulationSpeed.
    const seconds = f32(frameSeconds);
    const delta = f32(seconds * system.simulationSpeed);
    if (delta <= 0 || (!liveCount && !system.looping && systemTime >= duration))
      return;
    const space = emitter();
    if (system.moveWithTransform === 1) trackEmitter(space.position, seconds);
    if (delta < minParticleStep) return;
    const frame = {
      space,
      linear,
      angular,
      limit,
      noise,
      gravity: space.gravity ?? vec(0, -9.81),
      gravityModifier,
      forceAxis: system.ForceModule
        ? space.transformVector(vec(0, 0, 1))
        : vec(),
    };
    // Simulate (0xAD38C0) sets the procedural flag only for eligible systems.
    const procedural =
      fixed && supportsProcedural(system)
        ? new ProceduralPrewarm(capacity)
        : undefined;
    // Update1b (0xAD7530) leaves a partial fixed step for the next frame.
    const step = fixed
      ? maxParticleStep
      : f32(delta / Math.ceil(f32(delta / maxParticleStep)));
    pending = f32(pending + delta);
    let elapsed = step;
    while (pending >= (fixed ? step : f32(1e-6))) {
      elapsed = particleStep(pending, duration, step, elapsed);
      const rest = Math.max(0, f32(f32(pending / elapsed) - 1));
      const remaining = f32(pending - elapsed);
      if (remaining === pending) break;
      pending = remaining;
      const active = f32(elapsed - delay);
      delay = Math.max(0, -active);
      if (active <= 0) continue;

      const from = systemTime;
      const end = f32(from + active);
      systemTime = system.looping
        ? f32(end % duration)
        : Math.min(duration, end);
      const phase = f32(systemTime / duration);
      if (!procedural) updateExisting(frame, phase, active);
      // Update1Incremental (0xAD6F40) stops emitting on the terminal tick.
      if (!system.looping && systemTime >= duration) continue;

      // Update1Incremental nudges the left endpoint when a step spans an
      // entire cycle, distinguishing a wrap from an empty interval.
      const emitted = emission(
        elapsed >= duration ? f32(from + 1e-6) : from,
        systemTime,
      );
      if (procedural) {
        procedural.record(systemTime, active, emitted);
        continue;
      }
      const { count, continuous, spacing } = emitted;
      const born = Math.max(0, Math.min(count, capacity - liveCount));
      if (!born) continue;
      startParticles(frame, phase, active, rest, born, continuous, spacing);
    }
    procedural?.generate(
      duration,
      streams,
      start.lifetime,
      (phase, speedPhase, samples, lifetime, age, remainingLifetime) => {
        const p = createParticle(
          space,
          phase,
          speedPhase,
          samples,
          particleReciprocal(lifetime),
        );
        integrateProcedural(system, p, frame, age, remainingLifetime);
        particles[liveCount++] = p;
      },
    );
    // UpdateProcedural (0xADB103 → 0xACEBA0) repeats the last particle
    // across the unused lanes before the first size and UV samples.
    if (procedural && padding && liveCount) {
      for (let i = liveCount; i % 4 !== 0; i++)
        padding.save(i, particles[liveCount - 1]);
    }
    updateAppearance();
  }

  // Play -> Simulate -> ComputePrewarmStartParameters (0xAC8CC0).
  // At Play the requested time is zero. Walk back by the longest lifetime
  // and wrap the start into the loop before applying the fixed clock.
  if (system.looping && system.prewarm) {
    const max = curveRange(system.InitialModule.startLifetime)[1];
    const span = Number.isFinite(max) ? f32(Math.max(0, max)) : duration;
    // divss rounds before ceilf, including at exact cycle boundaries.
    const cycles = Math.ceil(f32(span / duration));
    systemTime = f32(f32(f32(cycles * duration) - span) % duration);
    simulate(
      f32(span / Math.max(0.001, system.simulationSpeed)),
      initialCapacity,
      true,
    );
  }

  function advanceTime(
    seconds: number,
    capacity = system.InitialModule.maxNumParticles,
  ) {
    simulate(seconds, capacity, false);
  }
  return { particles, advanceTime };
}
