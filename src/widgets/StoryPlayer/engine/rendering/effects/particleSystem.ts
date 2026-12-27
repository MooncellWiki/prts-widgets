import { curveIntegral, curveRange } from "./particleCurveRange";
import { emitDistance, emitTime, type EmissionBatch } from "./particleEmission";
import {
  colorByte,
  emitsOverTime,
  linearVelocity,
  hasOrbitalVelocity,
  normalizedAge,
  prepareLifetimeColor,
  sample,
  sampleColor,
  validTrail,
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
import { sampleShape } from "./particleShape";
import { createParticleTrails, type TrailStrip } from "./particleTrails";
import {
  vec,
  add,
  cross,
  scale,
  mul,
  normalize,
  rotate,
  euler,
  type Quaternion,
} from "./transform";

import type { ChildRequest, ParticleObserver } from "./particleLinks";

const f32 = Math.fround;
const defaultSamples = lifetimeSamples(0);
// Update1b (0xAD7530) checks the frame delta before splitting or consuming delay.
const minParticleStep = Math.fround(1e-5);
// StartModules (0xAD557B–0xAD55FA) clamps the burst's birth fraction.
const birthFraction = f32(1e-6);
// UnityPlayer RVA 0x1761560, shared by direction normalization and speed limits.
const minLengthSq = Math.fround(1e-30);

export interface EmitterSpace {
  worldPosition?: Vector3;
  stopped?: boolean;
  position: Vector3;
  gravity?: Vector3;
  // Supplied by a parent particle in the child's simulation space.
  velocity?: Vector3;
  worldToLocal?: (v: Vector3) => Vector3;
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
  startSizeZ?: number;
  sizeZ?: number;
  custom?: number[];
  sizeX: number;
  sizeY: number;
  rotationX: number;
  rotationY: number;
  rotation: number;
  frame: number;
  color: Color;
  alive: boolean;
}

interface State extends Particle {
  noiseSize?: number;
  force?: Vector3;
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
  emitterVelocity?: Vector3,
  birthIndex = 0,
  birthCount = 1,
  arcTurns = 0,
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
  let meshColor: Color | undefined;
  let clipped = false;
  if (shape && shapeRotation) {
    const point = sampleShape(shape, birthIndex, birthCount, arcTurns);
    meshColor = point.color;
    clipped = !!point.clipped;
    // EmitterStoreData (0xF0D6B0) adds the untransformed cone angles to
    // the initial rotation, even when only the Z start curve is enabled.
    if (shape.alignToDirection) {
      const { x, y, z } = point.direction;
      alignX = -Math.atan2(y, Math.hypot(x, z));
      alignY = Math.atan2(x, -z);
    }
    // PC ShapeModule::Start 0xF0FC13 selects ConeVolume for type 8.
    const depth = shape.type === 8 ? shape.length * Math.random() : 0;
    offset = add(
      shape.m_Position,
      rotate(
        shapeRotation,
        scale(add(point.position, mul(point.direction, depth)), shape.m_Scale),
      ),
    );
    // EmitterStoreData (0xF0D6B0) normalizes in shape space. StartParticles
    // (0xAD5A00) supplies the full emitter basis for world-space shapes.
    const axis = rotate(shapeRotation, scale(point.direction, shape.m_Scale));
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

  const sizeZ =
    initial.size3D && initial.startSizeZ
      ? Math.max(0, sample(initial.startSizeZ, phase))
      : sizeX;
  const force = system.ForceModule;
  // Preserve the existing Z draw for spark prefabs. Disabled X/Y axes
  // serialized as a zero-width range need no additional random draw.
  const acceleration = force
    ? vec(
        force.x.scalar || force.x.minScalar ? sample(force.x) : 0,
        force.y.scalar || force.y.minScalar ? sample(force.y) : 0,
        sample(force.z),
      )
    : undefined;
  const startColor = initialColor(initial.startColor, phase);
  if (meshColor) {
    startColor.r *= meshColor.r;
    startColor.g *= meshColor.g;
    startColor.b *= meshColor.b;
    startColor.a *= meshColor.a;
  }
  let baseVelocity = mul(direction, speed);
  // InheritVelocityModule, Initial. Snapshot the birth velocity once.
  // A child has the parent's instantaneous velocity even on its first tick.
  const inherit = system.InheritVelocityModule;
  if (inherit?.m_Mode === 0) {
    // Frame-to-frame emitter motion is measured in world units. A parent
    // sample has already been mapped into the child's simulation space.
    const source =
      space.velocity ??
      (emitterVelocity &&
        (space.worldToLocal?.(emitterVelocity) ?? emitterVelocity));
    if (source)
      baseVelocity = add(
        baseVelocity,
        mul(source, sample(inherit.m_Curve, phase)),
      );
  }
  const position = add(space.position, offset);
  // InitialModule::Start picks one sign for all three start angles (radians).
  const reverse = initial.randomizeRotationDirection;
  const sign = reverse > 0 && Math.random() < reverse ? -1 : 1;
  return {
    force: acceleration,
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
    startSizeZ: sizeZ,
    sizeZ,
    custom: system.CustomDataModule ? new Array<number>(8).fill(0) : undefined,
    sizeX,
    sizeY,
    rotationX:
      alignX + (initial.rotation3D ? sign * sample(initial.startRotationX) : 0),
    rotationY:
      alignY + (initial.rotation3D ? sign * sample(initial.startRotationY) : 0),
    rotation: sign * sample(initial.startRotation, phase),
    color: { ...startColor },
    alive: !clipped,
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
  orbital: ParticleSystem["VelocityModule"];
  gravity: Vector3;
  linear: ParticleSystem["VelocityModule"];
}

// UpdateProcedural (0xADAD10) reconstructs motion at the final age. Gravity
// and local force change base velocity. Velocity over lifetime only adds drift.
function integrateProcedural(
  system: ParticleSystem,
  p: State,
  { gravity, linear }: SimulationFrame,
  age: number,
  remainingLifetime: number,
) {
  const remaining = f32(remainingLifetime * p.inverseLifetime);
  const t = Math.max(0, Math.min(1, f32(1 - remaining)));
  p.agePercent = f32(100 * t);
  const g = system.InitialModule.gravityModifier.scalar;
  for (const axis of ["x", "y", "z"] as const) {
    const acceleration = gravity[axis] * g + (p.force?.[axis] ?? 0);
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
    if (system.RotationModule.separateAxes) {
      const factor = p.rotationSign / p.inverseLifetime;
      p.rotationX +=
        factor * curveIntegral(system.RotationModule.x, t, p.random.rotation);
      p.rotationY +=
        factor * curveIntegral(system.RotationModule.y, t, p.random.rotation);
    }
  }
}

// UpdateModulesPreSimulationIncremental (0xADAA50). Only base velocity
// carries over. Force changes it permanently, noise is added for this step.
function integrate(
  system: ParticleSystem,
  particle: State,
  { space, noiseOrigin, orbital, gravity, linear: v }: SimulationFrame,
  phase: number,
  dt: number,
  scroll: number,
) {
  const { baseVelocity, force, random } = particle;
  const { position, velocity } = particle;
  const t = normalizedAge(particle.agePercent);
  const noise = system.NoiseModule;
  const limit = system.ClampVelocityModule;
  let drift = vec();
  if (noise) {
    const frequency = Math.max(noise.frequency, 1e-6);
    const strength = noise.separateAxes
      ? 1
      : sample(noise.strength, t, random.noise);
    drift = curlNoise(
      position,
      noiseOrigin,
      scroll,
      frequency,
      strength / (noise.damping ? frequency : 1),
    );
    // Two-octave high-quality noise in the lightning assets. Reuse the
    // same per-system offset and damp each octave at its own frequency.
    if (noise.octaves === 2) {
      const high = Math.max(frequency * noise.octaveScale!, 1e-6);
      drift = add(
        drift,
        curlNoise(
          position,
          noiseOrigin,
          scroll,
          high,
          (strength * noise.octaveMultiplier!) / (noise.damping ? high : 1),
        ),
      );
    }
    if (noise.separateAxes) {
      drift.x *= sample(noise.strength, t, random.noise);
      drift.y *= sample(noise.strengthY!, t, random.noise);
      drift.z *= sample(noise.strengthZ!, t, random.noise);
    }
    // Lower quality paths in the AVG assets reduce the noise domain.
    // Approximate these with the corresponding components of the curl.
    if (noise.quality < 2) drift.z = 0;
    if (noise.quality === 0) drift.y = 0;
    if (noise.rotationAmount.scalar || noise.sizeAmount.scalar) {
      const power = Math.hypot(drift.x, drift.y, drift.z);
      particle.rotation +=
        (power * sample(noise.rotationAmount, t, random.noise) * dt * Math.PI) /
        180;
      particle.noiseSize = power * sample(noise.sizeAmount, t, random.noise);
    }
    const amount = sample(noise.positionAmount, t, random.noise);
    if (amount !== 1) drift = mul(drift, amount);
  }
  const toSimulation = (value: Vector3) =>
    system.VelocityModule?.inWorldSpace
      ? (space.worldToLocal?.(value) ?? value)
      : space.transformVector(value);
  if (orbital) {
    const omega = mul(
      vec(
        sample(orbital.orbitalX, t, random.x),
        sample(orbital.orbitalY, t, random.y),
        sample(orbital.orbitalZ, t, random.z),
      ),
      2 * Math.PI,
    );
    const offset = (curve: Curve | undefined, r: number) =>
      curve ? sample(curve, t, r) : 0;
    const center = add(
      space.position,
      toSimulation(
        vec(
          offset(orbital.orbitalOffsetX, random.x),
          offset(orbital.orbitalOffsetY, random.y),
          offset(orbital.orbitalOffsetZ, random.z),
        ),
      ),
    );
    const relative = add(position, mul(center, -1));
    const angular = orbital.inWorldSpace
      ? (space.worldToLocal?.(omega) ?? omega)
      : space.rotate(omega);
    drift = add(drift, cross(angular, relative));
    const speed = sample(orbital.radial, t, random.z);
    if (speed) drift = add(drift, mul(normalize(relative), speed));
  }
  if (v) {
    const extra = toSimulation(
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
  const rotation = system.RotationModule;
  if (rotation) {
    const step = particle.rotationSign * dt;
    particle.rotation += sample(rotation.curve, t, random.rotation) * step;
    if (rotation.separateAxes) {
      particle.rotationX += sample(rotation.x, t, random.rotation) * step;
      particle.rotationY += sample(rotation.y, t, random.rotation) * step;
    }
  }
  // ForceModule::Update (0xAF2C90) transforms the force each step.
  // Random constants belong to each particle, not to each update.
  const module = system.ForceModule;
  if (force && module) {
    for (const axis of ["x", "y", "z"] as const) {
      if (module[axis].minMaxState === 1 || module[axis].minMaxState === 2)
        force[axis] = sample(module[axis], t, random[axis]);
    }
    const acceleration = module.inWorldSpace
      ? (space.worldToLocal?.(force) ?? force)
      : space.transformVector(force);
    baseVelocity.x += acceleration.x * dt;
    baseVelocity.y += acceleration.y * dt;
    baseVelocity.z += acceleration.z * dt;
  }
  velocity.x = baseVelocity.x + drift.x;
  velocity.y = baseVelocity.y + drift.y;
  velocity.z = baseVelocity.z + drift.z;
  if (limit) {
    limitVelocity(
      velocity,
      sample(limit.magnitude, t, random.limit),
      limit.dampen,
      dt,
    );
    // Web approximation for the fire assets. Drag acts on the clamped
    // speed and cannot reverse the velocity on a long step.
    let drag = sample(limit.drag, t, random.limit);
    if (drag) {
      if (limit.multiplyDragByParticleSize) drag *= particle.sizeX;
      if (limit.multiplyDragByParticleVelocity)
        drag *= Math.hypot(velocity.x, velocity.y, velocity.z);
      const factor = Math.max(0, 1 - drag * dt);
      velocity.x *= factor;
      velocity.y *= factor;
      velocity.z *= factor;
    }
  }
  baseVelocity.x = velocity.x - drift.x;
  baseVelocity.y = velocity.y - drift.y;
  baseVelocity.z = velocity.z - drift.z;
  // The speed modifier belongs to this step, not the persistent base.
  if (system.VelocityModule) {
    const factor = sample(system.VelocityModule.speedModifier, t, random.z);
    velocity.x *= factor;
    velocity.y *= factor;
    velocity.z *= factor;
  }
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
  const zFactor =
    separateAxes && size.z
      ? Math.max(0, sample(size.z, t, particle.random.size))
      : xFactor;
  particle.sizeZ = (particle.startSizeZ ?? particle.startSizeX) * zFactor;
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

// EmissionModule::EmitOverTime (2801 RVA 0xAF19F0). The fractional
// remainder and live particles survive the end of each loop.
export function createParticleSystem(
  system: ParticleSystem,
  emitter: () => EmitterSpace,
  initialCapacity = system.InitialModule.maxNumParticles,
  options: {
    linked?: boolean;
    observer?: ParticleObserver;
    project?: (p: Vector3) => Vector3;
  } = {},
) {
  const { rateOverDistance } = system.EmissionModule;
  const distance = !options.linked && emitsOverTime(rateOverDistance);
  const { observer } = options;
  const tracks = validTrail(system.TrailModule)
    ? createParticleTrails(
        system.TrailModule,
        options.project ?? ((p) => ({ ...p })),
      )
    : undefined;
  let trails: TrailStrip[] = [];
  const trailSample = (p: Particle) => (p as State).random.row;
  function finishTrails() {
    if (tracks) trails = tracks.finish(trailSample);
  }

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
    tracks ||
    system.UVModule ||
    system.CustomDataModule ||
    system.ForceModule?.x.minMaxState === 2 ||
    system.ForceModule?.y.minMaxState === 2 ||
    system.ForceModule?.z.minMaxState === 2 ||
    system.RotationModule ||
    system.VelocityModule ||
    (gradient && gradient.minMaxState >= 2) ||
    [
      system.InitialModule.gravityModifier,
      system.SizeModule?.curve,
      system.SizeModule?.y,
      system.NoiseModule?.strength,
      system.NoiseModule?.strengthY,
      system.NoiseModule?.strengthZ,
      system.ClampVelocityModule?.drag,
      system.ClampVelocityModule?.magnitude,
    ].some((curve) => curve && curve.minMaxState >= 2);
  // Dead slots stay behind the compacted live prefix until the next emission.
  const particles: State[] = [];
  const births: State[] = [];
  let liveCount = 0;
  let totalBorn = 0;
  const emission = { carry: 0 };
  let stopped = false;
  // Play (0xACF090) skips CalculateStartDelay on the prewarm flag alone.
  let delay =
    system.prewarm || options.linked ? 0 : f32(sample(system.startDelay));
  let systemTime = 0;
  let pending = 0;
  let scroll = 0;
  const arc = system.ShapeModule?.arc;
  const arcSpeed =
    arc?.mode === 1 || arc?.mode === 2 ? arc.speed?.scalar : undefined;
  let arcTurns = 0,
    previousTurns = 0;
  let previousPosition: Vector3 | undefined;
  let emitterVelocity: Vector3 | undefined;
  // A caller supplying an existing transform can move it before the first tick.
  if (distance) {
    const initial = emitter();
    previousPosition = { ...(initial.worldPosition ?? initial.position) };
  }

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

  function updateExisting(
    frame: SimulationFrame,
    phase: number,
    active: number,
    remaining: number,
  ) {
    // Update1Incremental (0xAD6F40) frees expired slots before AddNewParticles.
    let expired = false;
    for (let i = 0; i < liveCount; i++) {
      const p = particles[i];
      const ageDelta = f32(f32(active * 100) * p.inverseLifetime);
      const age = f32(p.agePercent + ageDelta);
      if (age > 100) {
        p.alive = false;
        expired = true;
        continue;
      }
      integrate(system, p, frame, phase, active, scroll);
      p.agePercent = age;
      tracks?.record(p, trailSample(p));
      observer?.record(p, ageDelta, remaining);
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
    index = 0,
    count = 1,
    turns = 0,
  ) {
    const p = spawn(
      system,
      space,
      phase,
      birthPhase,
      shapeRotation,
      lifetime,
      emitterVelocity,
      index,
      count,
      turns,
    );
    if (randomize)
      p.random = lifetimeSamples(Math.floor(Math.random() * 0x100000000));
    return p;
  }

  function startParticles(
    frame: SimulationFrame,
    phase: number,
    active: number,
    rest: number,
    capacity: number,
    { count, continuous, spacing, carry }: EmissionBatch,
    remaining: number,
    initialPhase = f32(systemTime * inverseDuration),
    fromPhase = f32(f32(systemTime - active) * inverseDuration),
  ) {
    const born = Math.max(0, Math.min(count, capacity - liveCount));
    if (!born) return;
    // StartModules interpolates the phase endpoints for StartVelocity.
    const phaseDelta = f32(fromPhase - initialPhase);
    // AddNewParticles (0xAC66A0) reserves whole SIMD groups. StartModules
    // checks all rate lanes for expiry, even if capacity clipped the count.
    const lanes = Math.max(born, Math.min(continuous, Math.ceil(born / 4) * 4));
    for (let i = 0; i < lanes; i++) {
      // StartModules (0xAD5320) lays out rate births newest first, then
      // clamps the separate burst group to the end of the step.
      const offset = Math.min(1, f32(f32(i + carry) * spacing));
      const fraction =
        i < continuous ? Math.max(birthFraction, offset) : birthFraction;
      // Loop arcs interpolate the whole batch, including its burst lanes.
      const turns = arcTurns * (1 - offset) + previousTurns * offset;
      const dt = f32(active * fraction);
      const birthPhase = Math.max(
        0,
        Math.min(1, f32(initialPhase + f32(phaseDelta * fraction))),
      );
      const p = createParticle(
        frame.space,
        initialPhase,
        birthPhase,
        undefined,
        i,
        born,
        turns,
      );
      if (!p.alive) {
        p.agePercent = Infinity;
        births[i] = p;
        continue;
      }
      integrate(system, p, frame, phase, dt, scroll);
      if (
        emitterVelocity &&
        (system.moveWithTransform === 1 || options.linked)
      ) {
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
    if (observer || tracks)
      for (let i = previous; i < liveCount; i++) {
        const p = particles[i];
        // A birth starts at zero. Converting its age back to seconds and
        // rounding twice can move the left endpoint past a child burst at 0.
        tracks?.record(p, trailSample(p));
        observer?.record(p, p.agePercent, remaining);
      }
  }

  function updateAppearance() {
    for (let i = 0; i < liveCount; i++) {
      const p = particles[i];
      if (system.SizeModule) updateSize(system.SizeModule, p);
      if (p.noiseSize !== undefined) {
        const size = system.SizeModule;
        p.sizeX = Math.max(0, (size ? p.sizeX : p.startSizeX) + p.noiseSize);
        p.sizeY = Math.max(0, (size ? p.sizeY : p.startSizeY) + p.noiseSize);
        p.sizeZ = Math.max(
          0,
          ((size ? p.sizeZ : p.startSizeZ) ?? p.startSizeX) + p.noiseSize,
        );
      }
      const data = system.CustomDataModule;
      if (data && p.custom) {
        const t = normalizedAge(p.agePercent);
        for (const channel of [0, 1] as const) {
          if (data[`mode${channel}`] !== 1) continue;
          const count = data[`vectorComponentCount${channel}`] ?? 4;
          for (let i = 0; i < count; i++)
            p.custom[channel * 4 + i] = sample(
              data[`vector${channel}_${i}`],
              t,
              p.random.color,
            );
        }
      }
      if (sheet) updateFrame(sheet, p);
      updateColor?.(p.agePercent, p.random.color, p.startColor, p.color);
    }
    finishTrails();
  }

  function simulationFrame(space: EmitterSpace): SimulationFrame {
    return {
      space,
      linear,
      noiseOrigin,
      gravity: space.gravity ?? vec(0, -9.81),
      orbital:
        system.VelocityModule &&
        (hasOrbitalVelocity(system.VelocityModule) ||
          system.VelocityModule.radial.scalar !== 0)
          ? system.VelocityModule
          : undefined,
    };
  }

  // Sub.Update (0xB13D30) emits into the child's existing particle pool.
  // The two batch counts share the source's fraction, not its particle slots.
  function emitFromParent(
    request: ChildRequest,
    space: EmitterSpace,
    capacity: number,
  ) {
    const { state, start, end, t0, t1 } = request;
    const span = f32(t1 - t0);
    const frame = simulationFrame(space);
    const phase = f32(t1 / duration);
    emitterVelocity = space.velocity;
    if (emitterVelocity && emitsOverTime(rateOverDistance)) {
      // 0xABC5B0 supplies world speed to AF1840 before converting to the
      // child basis for inheritance and birth interpolation.
      const batch = emitDistance(
        state,
        rateOverDistance,
        phase,
        span,
        request.velocity,
      );
      startParticles(frame, phase, span, 0, capacity, batch, 0, end, start);
    }
    const from = Math.max(0, t0);
    if (t1 > from) {
      const batch = emitTime(state, system, from, t1);
      startParticles(frame, phase, span, 0, capacity, batch, 0, end, start);
    }
  }

  function simulate(frameSeconds: number, capacity: number, fixed: boolean) {
    // Update1b (0xAD7530) reads a float before multiplying by simulationSpeed.
    const seconds = f32(frameSeconds);
    const delta = f32(seconds * system.simulationSpeed);
    if (delta <= 0) return;
    if (!liveCount && !system.looping && systemTime >= duration) {
      tracks?.step(delta);
      finishTrails();
      return;
    }
    const space = emitter();
    stopped = !!space.stopped;
    if (
      !options.linked &&
      (system.moveWithTransform === 1 ||
        distance ||
        system.InheritVelocityModule)
    )
      trackEmitter(space.worldPosition ?? space.position, seconds);
    if (delta < minParticleStep) return;
    const frame = simulationFrame(space);
    // EmitOverDistance (0xAF1840) sees the full frame before any expiry
    // or delay consumption. Distance births participate in the first old range.
    if (
      distance &&
      !stopped &&
      delay === 0 &&
      emitterVelocity &&
      (system.looping || systemTime < duration)
    ) {
      const end = f32(systemTime + delta);
      const phase = f32(
        (system.looping ? end % duration : Math.min(duration, end)) / duration,
      );
      const batch = emitDistance(
        emission,
        rateOverDistance,
        phase,
        delta,
        emitterVelocity,
      );
      startParticles(
        frame,
        phase,
        delta,
        0,
        capacity,
        batch,
        delta,
        phase,
        f32(systemTime * inverseDuration),
      );
    }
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
      tracks?.step(elapsed);
      // ShapeModule::Update (0xF10E30) runs even while waiting for startDelay.
      if (arcSpeed !== undefined) {
        previousTurns = arcTurns;
        arcTurns += f32(arcSpeed * elapsed);
      }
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

      if (!procedural) updateExisting(frame, phase, active, remaining);
      // Update1Incremental (0xAD6F40) stops emitting on the terminal tick.
      if (
        options.linked ||
        stopped ||
        (!system.looping && systemTime >= duration)
      )
        continue;

      // Update1Incremental nudges the left endpoint when a step spans an
      // entire cycle, distinguishing a wrap from an empty interval.
      const emitted = emitTime(
        emission,
        system,
        elapsed >= duration ? f32(from + 1e-6) : from,
        systemTime,
      );
      if (procedural) {
        procedural.record(systemTime, active, emitted);
        continue;
      }
      startParticles(frame, phase, active, rest, capacity, emitted, remaining);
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
    observer?.finish(pending, fixed);
    if (!options.linked) updateAppearance();
  }
  // Play -> Simulate -> ComputePrewarmStartParameters (0xAC8CC0).
  // At Play the requested time is zero. Walk back by the longest lifetime
  // and wrap the start into the loop before applying the fixed clock.
  if (!options.linked && system.looping && system.prewarm) {
    const max = curveRange(system.InitialModule.startLifetime)[1];
    const own = Number.isFinite(max) ? f32(Math.max(0, max)) : duration;
    const span = f32(own + (observer?.childLifetime ?? 0));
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
    get trails() {
      return trails;
    },
    advanceTime,
    emitFromParent,
    updateAppearance,
    get totalBorn() {
      return totalBorn;
    },
    get liveCount() {
      return liveCount;
    },
    get carry() {
      return emission.carry;
    },
    get phase() {
      return systemTime;
    },
    get stopped() {
      return stopped || (!system.looping && systemTime >= duration);
    },
    resetPosition() {
      previousPosition = undefined;
      emitterVelocity = undefined;
    },
  };
}
