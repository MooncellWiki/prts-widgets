import {
  colorByte,
  mix,
  normalizedAge,
  prepareGradient,
  sample,
  type Color,
  type ParticleSystem,
  type Vector3,
} from "./particleModules";
import { curlNoise, noiseOffset } from "./particleNoise";
import {
  vec,
  add,
  scale,
  mul,
  rotate,
  euler,
  type Quaternion,
} from "./transform";

// PC 2801 globalgamemanagers, TimeManager.Maximum_Particle_Timestep.
const maxParticleStep = Math.fround(0.0333333);
// Update1b (0xAD7530) checks the frame delta before splitting or consuming delay.
const minParticleStep = Math.fround(1e-5);
// StartModules (0xAD557B–0xAD55FA) clamps the burst's birth fraction.
const birthFraction = 1e-6;
// UnityPlayer RVA 0x1761560, shared by direction normalization and speed limits.
const minLengthSq = Math.fround(1e-30);

export interface EmitterSpace {
  position: Vector3;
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
  const azimuth = arcSample * Math.PI * 2;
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

function initialColor(
  color: ParticleSystem["InitialModule"]["startColor"],
): Color {
  const factor = color.minMaxState === 2 ? Math.random() : 1;
  const start = (key: keyof Color) =>
    colorByte(mix(color.minColor[key], color.maxColor[key], factor)) / 255;
  return { r: start("r"), g: start("g"), b: start("b"), a: start("a") };
}

function spawn(
  system: ParticleSystem,
  space: EmitterSpace,
  shapeRotation?: Quaternion,
) {
  const initial = system.InitialModule;
  // InitialModule::Start (0xB11010) bounds the sampled lifetime and sizes.
  const lifetime = Math.max(1e-5, Math.fround(sample(initial.startLifetime)));
  const sizeX = Math.max(0, sample(initial.startSize));
  const speed = sample(initial.startSpeed);
  const shape = system.ShapeModule;
  let offset = vec(),
    direction: Vector3;
  let alignX = 0,
    alignY = 0;
  if (shape && shapeRotation) {
    const cone = startCone(shape, Math.random(), Math.random());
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
    ? Math.max(0, sample(initial.startSizeY))
    : sizeX;

  const force = system.ForceModule;
  const forceZ = force ? sample(force.z) : 0;
  const startColor = initialColor(initial.startColor);
  const baseVelocity = mul(direction, speed);
  const position = add(space.position, offset);
  // InitialModule::Start picks one sign for all three start angles (radians).
  const reverse = initial.randomizeRotationDirection;
  const sign = reverse > 0 && Math.random() < reverse ? -1 : 1;
  return {
    forceZ,
    startColor,
    baseVelocity,
    particle: {
      position,
      velocity: { ...baseVelocity },
      agePercent: 0,
      inverseLifetime: Math.fround(1 / lifetime),
      startSizeX: sizeX,
      startSizeY: sizeY,
      sizeX,
      sizeY,
      rotationX:
        alignX +
        (initial.rotation3D ? sign * sample(initial.startRotationX) : 0),
      rotationY:
        alignY +
        (initial.rotation3D ? sign * sample(initial.startRotationY) : 0),
      rotation: sign * sample(initial.startRotation),
      color: { ...startColor },
      alive: true,
    },
  };
}

type State = ReturnType<typeof spawn>;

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

// UpdateModulesPreSimulationIncremental (0xADAA50). Only base velocity
// carries over. Force changes it permanently, noise is added for this step.
function integrate(
  system: ParticleSystem,
  state: State,
  noiseOrigin: Vector3,
  forceAxis: Vector3,
  dt: number,
  scroll: number,
) {
  const { baseVelocity, forceZ, particle } = state;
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
        sample(noise.strength, t) / (noise.damping ? frequency : 1),
      )
    : { x: 0, y: 0, z: 0 };
  const impulse = forceZ * dt;
  velocity.x = baseVelocity.x + forceAxis.x * impulse + drift.x;
  velocity.y = baseVelocity.y + forceAxis.y * impulse + drift.y;
  velocity.z = baseVelocity.z + forceAxis.z * impulse + drift.z;
  if (limit)
    limitVelocity(velocity, sample(limit.magnitude, t), limit.dampen, dt);
  baseVelocity.x = velocity.x - drift.x;
  baseVelocity.y = velocity.y - drift.y;
  baseVelocity.z = velocity.z - drift.z;
  position.x += velocity.x * dt;
  position.y += velocity.y * dt;
  position.z += velocity.z * dt;
}

function updateSize(
  size: NonNullable<ParticleSystem["SizeModule"]>,
  particle: Particle,
) {
  const t = normalizedAge(particle.agePercent);
  const { curve, separateAxes, y } = size;
  // SizeModule::Update (0xB07BC0) clamps after curve interpolation.
  const xFactor = Math.max(0, sample(curve, t));
  const yFactor = separateAxes ? Math.max(0, sample(y, t)) : xFactor;
  particle.sizeX = particle.startSizeX * xFactor;
  particle.sizeY = particle.startSizeY * yFactor;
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

/** A single burst at t=0, with an independently sampled lifetime per particle. */
export function createParticleSystem(
  system: ParticleSystem,
  emitter: () => EmitterSpace,
) {
  const count = system.EmissionModule.m_Bursts[0].countCurve.scalar;
  const updateColor =
    system.ColorModule &&
    prepareGradient(system.ColorModule.gradient.maxGradient);
  const noiseOrigin = noiseOffset(Math.floor(Math.random() * 0x100000000));
  const states: State[] = [];
  // States own particle identities. The renderer sees the compacted order,
  // including in sort mode 0. Dead particles stay behind the live prefix.
  const particles: Particle[] = [];
  let liveCount = count;
  let delay = Math.fround(sample(system.startDelay));
  let systemTime = 0;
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

  function emit(space: EmitterSpace) {
    const shapeRotation =
      system.ShapeModule && euler(system.ShapeModule.m_Rotation);
    for (let i = 0; i < count; i++) {
      const state = spawn(system, space, shapeRotation);
      states.push(state);
      particles.push(state.particle);
    }
  }
  return {
    particles,
    advanceTime(seconds: number) {
      // Update1b (0xAD772F) splits the whole frame. Update1Incremental
      // (0xAD6F40) consumes the float32 delay within each step.
      let remaining = Math.fround(seconds);
      if (remaining <= 0 || !liveCount) return;
      const space = emitter();
      if (!states.length && system.moveWithTransform === 1)
        trackEmitter(space.position, remaining);
      if (remaining < minParticleStep) return;
      // ForceModule::Update -> GetTransformationMatrix (0xAF2C90 -> 0xABA2D0).
      // Only local Z force is supported. The Animator updates its basis once
      // per frame, while the magnitude belongs to each particle.
      const forceAxis = system.ForceModule
        ? space.transformVector(vec(0, 0, 1))
        : vec();
      const steps = Math.ceil(remaining / maxParticleStep);
      const step = Math.fround(remaining / steps);
      for (let i = 0; i < steps; i++) {
        const elapsed = Math.min(step, remaining);
        remaining = Math.fround(remaining - elapsed);
        const active = Math.fround(elapsed - delay);
        delay = Math.max(0, -active);
        if (active <= 0) continue;

        const birth = states.length === 0;
        if (birth) emit(space);
        // StartModules (0xAD5320) samples noise and limits velocity at the
        // frame-end position before subtracting the remaining emitter motion.
        const rewind =
          birth && emitterVelocity
            ? mul(emitterVelocity, active * (remaining / step + birthFraction))
            : undefined;
        systemTime = Math.fround(systemTime + active);
        const dt = birth ? Math.fround(active * birthFraction) : active;
        // StartModules (0xAD5320) disables scrolling on birth. NoiseModule::Update
        // (0xEF15F0) then integrates at the end of each regular step.
        const speed = system.NoiseModule?.scrollSpeed;
        if (!birth && speed) {
          const t = Math.min(1, systemTime / system.lengthInSec);
          scroll = Math.fround(scroll + dt * sample(speed, t));
        }
        // SimulateParticles (0xAD3F00) accumulates float32 percentages.
        // At 100% the slot is still live, but the renderer masks its extent.
        const percent = Math.fround(dt * 100);
        let expired = false;
        for (const state of states) {
          const p = state.particle;
          if (!p.alive) continue;
          const end = Math.fround(
            p.agePercent + Math.fround(percent * p.inverseLifetime),
          );
          if (end > 100) {
            p.alive = false;
            expired = true;
            continue;
          }
          integrate(system, state, noiseOrigin, forceAxis, dt, scroll);
          if (rewind) {
            p.position.x -= rewind.x;
            p.position.y -= rewind.y;
            p.position.z -= rewind.z;
          }
          p.agePercent = end;
        }
        if (expired) liveCount = compactParticles(particles, liveCount);
      }
      for (const { particle, startColor } of states) {
        if (!particle.alive) continue;
        if (system.SizeModule) updateSize(system.SizeModule, particle);
        updateColor?.(particle.agePercent, startColor, particle.color);
      }
    },
  };
}
