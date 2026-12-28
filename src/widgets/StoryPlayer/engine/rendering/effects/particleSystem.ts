import { curveIntegral, curveRange } from "./particleCurveRange";
import {
  colorByte,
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
  prewarmStep,
  ProceduralPrewarm,
  supportsProcedural,
} from "./particleProcedural";
import { lifetimeSamples } from "./particleRandom";
import {
  vec,
  add,
  scale,
  mul,
  rotate,
  euler,
  type Quaternion,
} from "./transform";

const f32 = Math.fround;
const defaultSamples = lifetimeSamples(0);
// Update1b (0xAD7530) checks the frame delta before splitting or consuming delay.
const minParticleStep = Math.fround(1e-5);
// StartModules (0xAD557B–0xAD55FA) clamps the burst's birth fraction.
const birthFraction = f32(1e-6);
// UnityPlayer RVA 0x1761560, shared by direction normalization and speed limits.
const minLengthSq = Math.fround(1e-30);

export interface EmitterSpace {
  stopped?: boolean;
  position: Vector3;
  gravity?: Vector3;
  transformVector: (v: Vector3) => Vector3;
  rotate: (v: Vector3) => Vector3;
}

export interface Particle {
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
): Color {
  const factor = color.minMaxState >= 2 ? Math.random() : 0;
  const { r, g, b, a } = sampleColor(color, phase, factor);
  return {
    r: colorByte(r) / 255,
    g: colorByte(g) / 255,
    b: colorByte(b) / 255,
    a: colorByte(a) / 255,
  };
}

function spawn(
  system: ParticleSystem,
  space: EmitterSpace,
  phase: number,
  birthPhase: number,
  shapeRotation: Quaternion | undefined,
  lifetime = Math.max(
    1e-5,
    f32(sample(system.InitialModule.startLifetime, phase)),
  ),
): State {
  const initial = system.InitialModule;
  // InitialModule::Start (0xB11010) bounds the sampled lifetime and sizes.
  const sizeX = Math.max(0, sample(initial.startSize, phase));
  // StartModules (0xAD5320) gives InitialModule the step endpoint.
  // Only StartVelocity (0xAD5F10) gets the interpolated birth phase.
  const speed = sample(initial.startSpeed, birthPhase);
  const shape = system.ShapeModule;
  let offset = vec(),
    direction: Vector3;
  let alignX = 0,
    alignY = 0;
  if (shape && shapeRotation) {
    const cone =
      shape.type === 5
        ? {
            position: vec(
              Math.random() - 0.5,
              Math.random() - 0.5,
              Math.random() - 0.5,
            ),
            direction: vec(0, 0, 1),
          }
        : startCone(shape, Math.random(), Math.random());
    // EmitterStoreData (0xF0D6B0) adds the untransformed cone angles to
    // the initial rotation, even when only the Z start curve is enabled.
    if (shape.alignToDirection) {
      const { x, y, z } = cone.direction;
      alignX = -Math.atan2(y, Math.hypot(x, z));
      alignY = Math.atan2(x, -z);
    }
    // PC ShapeModule::Start 0xF0FC13 selects ConeVolume for type 8.
    const depth = shape.type === 8 ? shape.length * Math.random() : 0;
    offset = add(
      shape.m_Position,
      rotate(
        shapeRotation,
        scale(add(cone.position, mul(cone.direction, depth)), shape.m_Scale),
      ),
    );
    // EmitterStoreData (0xF0D6B0) normalizes in shape space. StartParticles
    // (0xAD5A00) supplies the full emitter basis for world-space shapes.
    const axis = rotate(shapeRotation, scale(cone.direction, shape.m_Scale));
    const lengthSq = axis.x * axis.x + axis.y * axis.y + axis.z * axis.z;
    // A collapsed direction falls back to +Z before the emitter transform.
    const shapeDirection =
      Math.fround(lengthSq) > minLengthSq
        ? mul(axis, 1 / Math.sqrt(lengthSq))
        : vec(0, 0, 1);
    offset = space.transformVector(offset);
    direction = space.transformVector(shapeDirection);
  } else direction = space.rotate(vec(0, 0, 1));
  const sizeY = initial.size3D
    ? Math.max(0, sample(initial.startSizeY, phase))
    : sizeX;

  const force = system.ForceModule;
  const forceZ = force ? sample(force.z) : 0;
  const startColor = initialColor(initial.startColor, phase);
  const baseVelocity = mul(direction, speed);
  const position = add(space.position, offset);
  // InitialModule::Start picks one sign for all three start angles (radians).
  const reverse = initial.randomizeRotationDirection;
  const sign = reverse > 0 && Math.random() < reverse ? -1 : 1;
  return {
    forceZ,
    rotationSign: sign,
    startColor,
    baseVelocity,
    random: defaultSamples,
    frame: 0,
    position,
    velocity: { ...baseVelocity },
    agePercent: 0,
    inverseLifetime: Math.fround(1 / lifetime),
    startSizeX: sizeX,
    startSizeY: sizeY,
    sizeX,
    sizeY,
    rotationX:
      alignX + (initial.rotation3D ? sign * sample(initial.startRotationX) : 0),
    rotationY:
      alignY + (initial.rotation3D ? sign * sample(initial.startRotationY) : 0),
    rotation: sign * sample(initial.startRotation, phase),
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

interface SimulationFrame {
  space: EmitterSpace;
  noiseOrigin: Vector3;
  forceAxis: Vector3;
  gravity: Vector3;
  linear: ParticleSystem["VelocityModule"];
}

// UpdateProcedural (0xADAD10) reconstructs motion at the final age. Gravity
// and local force change base velocity. Velocity over lifetime only adds drift.
function integrateProcedural(
  system: ParticleSystem,
  p: State,
  { gravity, forceAxis, linear }: SimulationFrame,
  age: number,
  remainingLifetime: number,
) {
  const remaining = f32(remainingLifetime * p.inverseLifetime);
  const t = Math.max(0, Math.min(1, f32(1 - remaining)));
  p.agePercent = f32(100 * t);
  const g = system.InitialModule.gravityModifier.scalar;
  for (const axis of ["x", "y", "z"] as const) {
    const acceleration = gravity[axis] * g + forceAxis[axis] * p.forceZ;
    const delta = acceleration * age;
    p.position[axis] += (p.baseVelocity[axis] + 0.5 * delta) * age;
    p.baseVelocity[axis] += delta;
    p.velocity[axis] = p.baseVelocity[axis];
    if (linear) {
      // VelocityModule::UpdateProcedural (0xF86210).
      const curve = linear[axis],
        r = p.random[axis];
      p.position[axis] += curveIntegral(curve, t, r) / p.inverseLifetime;
      p.velocity[axis] += sample(curve, t, r);
    }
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
  system: ParticleSystem,
  particle: State,
  { space, noiseOrigin, forceAxis, gravity, linear: v }: SimulationFrame,
  phase: number,
  dt: number,
  scroll: number,
) {
  const { baseVelocity, forceZ, random } = particle;
  const { position, velocity } = particle;
  const t = normalizedAge(particle.agePercent);
  const noise = system.NoiseModule;
  const limit = system.ClampVelocityModule;
  const frequency = noise ? Math.max(noise.frequency, 1e-6) : 1;
  const drift = noise
    ? curlNoise(
        position,
        noiseOrigin,
        scroll,
        frequency,
        sample(noise.strength, t, random.noise) /
          (noise.damping ? frequency : 1),
      )
    : { x: 0, y: 0, z: 0 };
  if (v) {
    // VelocityModule::Update (0xF85940) maps local velocity to simulation
    // space. Noise is already in that space.
    const extra = space.transformVector(
      vec(
        sample(v.x, t, random.x),
        sample(v.y, t, random.y),
        sample(v.z, t, random.z),
      ),
    );
    drift.x += extra.x;
    drift.y += extra.y;
    drift.z += extra.z;
  }
  // InitialModule::GetGravity (0xB0FF00) checks scalar before sampling
  // on the system clock, even for a two-constant range.
  const modifier = system.InitialModule.gravityModifier;
  if (modifier.scalar !== 0) {
    const g = sample(modifier, phase, random.gravity) * dt;
    baseVelocity.x += gravity.x * g;
    baseVelocity.y += gravity.y * g;
    baseVelocity.z += gravity.z * g;
  }
  // RotationModule::Update (0xB01C10) reuses the initial direction.
  if (system.RotationModule)
    particle.rotation +=
      particle.rotationSign *
      sample(system.RotationModule.curve, t, random.rotation) *
      dt;
  const impulse = forceZ * dt;
  velocity.x = baseVelocity.x + forceAxis.x * impulse + drift.x;
  velocity.y = baseVelocity.y + forceAxis.y * impulse + drift.y;
  velocity.z = baseVelocity.z + forceAxis.z * impulse + drift.z;
  if (limit)
    limitVelocity(
      velocity,
      sample(limit.magnitude, t, random.limit),
      limit.dampen,
      dt,
    );
  baseVelocity.x = velocity.x - drift.x;
  baseVelocity.y = velocity.y - drift.y;
  baseVelocity.z = velocity.z - drift.z;
  position.x += velocity.x * dt;
  position.y += velocity.y * dt;
  position.z += velocity.z * dt;
}

function updateSize(
  size: NonNullable<ParticleSystem["SizeModule"]>,
  particle: State,
) {
  const t = normalizedAge(particle.agePercent);
  const { curve, separateAxes, y } = size;
  // SizeModule::Update (0xB07BC0) clamps after curve interpolation.
  const xFactor = Math.max(0, sample(curve, t, particle.random.size));
  const yFactor = separateAxes
    ? Math.max(0, sample(y, t, particle.random.size))
    : xFactor;
  particle.sizeX = particle.startSizeX * xFactor;
  particle.sizeY = particle.startSizeY * yFactor;
}

// UVModule::Transfer (0xF12960, 0x1CEF90) bounds each serialized scalar.
// The later sum of start frame and animated progress can still wrap.
function sheetCurve(curve: Curve): Curve {
  const clamp = (n: number) => Math.max(0, Math.min(f32(0.9999), n));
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

// UVModule::Update (0xF40C90) dispatches to lifetime, speed or FPS timing.
function sheetProgress(
  uv: NonNullable<ParticleSystem["UVModule"]>,
  particle: State,
) {
  const { agePercent, inverseLifetime, velocity } = particle;
  if (uv.timeMode === 2) {
    // UpdateSheetTpl<2> (0xF13FB0) advances by elapsed seconds, independent
    // of the lifetime curve and cycles. A single row loops after tilesX.
    const count = uv.animationType === 1 ? uv.tilesX : uv.tilesX * uv.tilesY;
    const age =
      inverseLifetime > 0
        ? f32(normalizedAge(agePercent) / inverseLifetime)
        : 0;
    return f32(age * f32(uv.fps / count));
  }
  if (uv.timeMode === 1) {
    // 0xAB7D70 constructs a linear speed remap, including reversed ranges.
    // UpdateSheetTpl<1> (0xF13580) keeps the upper endpoint on the last tile.
    const { x, y } = uv.speedRange;
    const span = f32(y - x);
    const scale = Math.abs(span) > 1e-9 ? f32(1 / span) : x;
    const offset = f32(-x * scale);
    // 0xF392F0 rounds the speed product and the precomputed offset
    // separately. Subtracting x first can select the previous tile.
    const yz = f32(squareFloat(velocity.y) + squareFloat(velocity.z));
    const speed = f32(Math.sqrt(f32(yz + squareFloat(velocity.x))));
    const mapped = f32(f32(speed * scale) + offset);
    const t = Math.min(1, Math.max(0, mapped));
    return f32(t * f32(uv.cycles * f32(0.999999)));
  }
  // UpdateSheetTpl<0> (0xF141F0) repeats the curve over each cycle.
  // Only the whole-sheet, two-single-constant fast path scales its value.
  if (
    uv.animationType === 0 &&
    uv.frameOverTime.minMaxState === 0 &&
    uv.startFrame.minMaxState === 0
  )
    return f32(uv.frameOverTime.scalar * uv.cycles);
  const t = f32(normalizedAge(agePercent) * uv.cycles);
  return sample(uv.frameOverTime, t - Math.floor(t), particle.random.frame);
}

function updateFrame(
  uv: NonNullable<ParticleSystem["UVModule"]>,
  particle: State,
) {
  const { random } = particle;
  const frame = f32(
    sample(uv.startFrame, 0, random.startFrame) + sheetProgress(uv, particle),
  );
  const { tilesX, tilesY } = uv;
  let progress = f32(frame - Math.floor(frame));
  if (uv.animationType === 1) {
    // UpdateSingleRow2Tpl (0xF2F930). Billboard renderers have no meshes,
    // so Mesh Index selects the first row regardless of the saved rowIndex.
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
  // The quad job (0xEA8E10) multiplies in float before the floor (0xED0B10).
  particle.frame = Math.floor(f32(progress * (tilesX * tilesY)));
}

// KillParticles (0xAC0550) scans four slots at a time, highest index first.
// KillParticle (0xABA7F0) fills each hole from the tail. Check the group
// again because a replacement may also have expired on this step.
function compactParticles(particles: Particle[], liveCount: number) {
  let first = 0;
  while (first < liveCount) {
    const before = liveCount;
    for (let i = Math.min(first + 4, before) - 1; i >= first; i--) {
      const p = particles[i];
      if (p.alive) continue;
      liveCount--;
      particles[i] = particles[liveCount];
      particles[liveCount] = p;
    }
    if (liveCount === before) first += 4;
  }
  return liveCount;
}

// AccumulateBurst (0xAF0B80) draws an inclusive integer for two constants.
// Curves are sampled at the emission interval's right endpoint.
function burstCount(curve: Curve, phase: number) {
  if (curve.minMaxState !== 3) return Math.trunc(f32(sample(curve, phase)));
  const lo = Math.trunc(Math.min(curve.minScalar, curve.scalar));
  const hi = Math.trunc(Math.max(curve.minScalar, curve.scalar));
  return lo + Math.floor(Math.random() * (hi - lo + 1));
}

// EmissionModule::EmitOverTime (2801 RVA 0xAF19F0). The fractional
// remainder and live particles survive the end of each loop.
export function createParticleSystem(
  system: ParticleSystem,
  emitter: () => EmitterSpace,
  initialCapacity = system.InitialModule.maxNumParticles,
) {
  const { rateOverTime, m_Bursts } = system.EmissionModule;
  const burst = m_Bursts[0];
  const duration = f32(system.lengthInSec);
  const inverseDuration = f32(1 / duration);
  const linear = linearVelocity(system);
  const sheet = system.UVModule && {
    ...system.UVModule,
    startFrame: sheetCurve(system.UVModule.startFrame),
    frameOverTime: system.UVModule.timeMode
      ? system.UVModule.frameOverTime
      : sheetCurve(system.UVModule.frameOverTime),
  };
  const gradient = system.ColorModule?.gradient;
  const updateColor = gradient && prepareLifetimeColor(gradient);
  const noiseOrigin = noiseOffset(Math.floor(Math.random() * 0x100000000));
  const shapeRotation =
    system.ShapeModule && euler(system.ShapeModule.m_Rotation);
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
      system.ClampVelocityModule?.magnitude,
    ].some((curve) => curve && curve.minMaxState >= 2);
  // Dead slots stay behind the compacted live prefix until the next emission.
  const particles: State[] = [];
  const births: State[] = [];
  let liveCount = 0;
  let totalBorn = 0;
  let carry = 0;
  let stopped = false;
  // Play (0xACF090) skips CalculateStartDelay on the prewarm flag alone.
  let delay = system.prewarm ? 0 : f32(sample(system.startDelay));
  let systemTime = 0;
  let pending = 0;
  let scroll = 0;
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
    return burstCount(burst.countCurve, f32(to / duration));
  }

  // EmitOverTime samples the right endpoint of each part of a wrapped
  // interval. EmitCommon (0xAF17A0) carries only the fractional rate count.
  function emission(from: number, to: number) {
    const random = rateOverTime.minMaxState >= 2 ? Math.random() : 0;
    const rate = (at: number) =>
      emitsOverTime(rateOverTime)
        ? f32(Math.max(0, sample(rateOverTime, f32(at / duration), random)))
        : 0;
    const wrap = from > to;
    const amount = wrap
      ? f32(f32(rate(duration) * f32(duration - from)) + f32(rate(to) * to))
      : f32(rate(to) * f32(to - from));
    const total = f32(carry + amount);
    const continuous = Math.floor(total);
    carry = f32(total - continuous);
    const spacing = amount >= 1e-4 ? f32(1 / amount) : 1;
    // On wrap, extend the tail to include a burst exactly at duration.
    const extra = wrap
      ? emitBurst(from, f32(duration + 1e-4)) + emitBurst(0, to)
      : emitBurst(from, to);
    return { count: continuous + extra, continuous, spacing, carry };
  }

  function updateExisting(
    frame: SimulationFrame,
    phase: number,
    active: number,
  ) {
    // Update1Incremental (0xAD6F40) frees expired slots before AddNewParticles.
    let expired = false;
    for (let i = 0; i < liveCount; i++) {
      const p = particles[i];
      const age = f32(
        p.agePercent + f32(f32(active * 100) * p.inverseLifetime),
      );
      if (age > 100) {
        p.alive = false;
        expired = true;
        continue;
      }
      integrate(system, p, frame, phase, active, scroll);
      p.agePercent = age;
    }
    if (expired) liveCount = compactParticles(particles, liveCount);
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
    for (let i = survivors - gap; i < survivors; i++)
      particles[liveCount++] = births[i];
    for (let i = 0; i < survivors - gap; i++)
      particles[liveCount++] = births[i];
    births.length = 0;
  }

  function createParticle(
    space: EmitterSpace,
    phase: number,
    birthPhase: number,
    lifetime?: number,
  ) {
    const p = spawn(system, space, phase, birthPhase, shapeRotation, lifetime);
    if (randomize)
      p.random = lifetimeSamples(Math.floor(Math.random() * 0x100000000));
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
    const lanes = Math.max(born, Math.min(continuous, Math.ceil(born / 4) * 4));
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
      const p = createParticle(frame.space, initialPhase, birthPhase);
      integrate(system, p, frame, phase, dt, scroll);
      if (emitterVelocity) {
        const rewind = (active * (rest + fraction)) / system.simulationSpeed;
        p.position.x -= emitterVelocity.x * rewind;
        p.position.y -= emitterVelocity.y * rewind;
        p.position.z -= emitterVelocity.z * rewind;
      }
      p.agePercent = f32(f32(dt * 100) * p.inverseLifetime);
      births[i] = p;
    }
    const previous = liveCount;
    commitBirths(born);
    totalBorn += liveCount - previous;
  }

  function updateAppearance() {
    for (let i = 0; i < liveCount; i++) {
      const p = particles[i];
      if (system.SizeModule) updateSize(system.SizeModule, p);
      if (sheet) updateFrame(sheet, p);
      updateColor?.(p.agePercent, p.random.color, p.startColor, p.color);
    }
  }

  function simulate(frameSeconds: number, capacity: number, fixed: boolean) {
    // Update1b (0xAD7530) reads a float before multiplying by simulationSpeed.
    const seconds = f32(frameSeconds);
    const delta = f32(seconds * system.simulationSpeed);
    if (delta <= 0 || (!liveCount && !system.looping && systemTime >= duration))
      return;
    const space = emitter();
    stopped = !!space.stopped;
    if (system.moveWithTransform === 1) trackEmitter(space.position, seconds);
    if (delta < minParticleStep) return;
    const frame = {
      space,
      linear,
      noiseOrigin,
      gravity: space.gravity ?? vec(0, -9.81),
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
      elapsed = fixed
        ? prewarmStep(pending, duration, elapsed)
        : Math.min(step, pending);
      const rest = Math.max(0, f32(pending / elapsed) - 1);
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
      const speed = system.NoiseModule?.scrollSpeed;
      // NoiseModule::Update (0xEF15F0) advances only for an existing
      // particle range. Births on this step sample the same offset.
      if (speed && liveCount > 0)
        scroll = f32(scroll + active * sample(speed, phase, 1));

      if (!procedural) updateExisting(frame, phase, active);
      // Update1Incremental (0xAD6F40) stops emitting on the terminal tick.
      if (stopped || (!system.looping && systemTime >= duration)) continue;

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
      system.InitialModule.startLifetime,
      duration,
      (phase, speedPhase, lifetime, age, remainingLifetime) => {
        const p = createParticle(space, phase, speedPhase, lifetime);
        integrateProcedural(system, p, frame, age, remainingLifetime);
        particles[liveCount++] = p;
        totalBorn++;
      },
    );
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
  return {
    particles,
    advanceTime,
    get totalBorn() {
      return totalBorn;
    },
    get liveCount() {
      return liveCount;
    },
    get stopped() {
      return stopped || (!system.looping && systemTime >= duration);
    },
  };
}
