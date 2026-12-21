import {
  colorByte,
  mix,
  prepareGradient,
  sample,
  sampleColor,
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
  startColor: Color;
  baseVelocity: Vector3;
  random: number;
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
  shapeRotation?: Quaternion,
): State {
  const initial = system.InitialModule;
  // InitialModule::Start (0xB11010) bounds the sampled lifetime and sizes.
  const lifetime = Math.max(
    1e-5,
    Math.fround(sample(initial.startLifetime, phase)),
  );
  const sizeX = Math.max(0, sample(initial.startSize, phase));
  const speed = sample(initial.startSpeed, phase);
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
    startColor,
    baseVelocity,
    random: 0,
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

// UpdateModulesPreSimulationIncremental (0xADAA50). Only base velocity
// carries over. Force changes it permanently, noise is added for this step.
function integrate(
  system: ParticleSystem,
  particle: State,
  noiseOrigin: Vector3,
  forceAxis: Vector3,
  dt: number,
  scroll: number,
) {
  const { baseVelocity, forceZ, random } = particle;
  const { position, velocity } = particle;
  const t = particle.agePercent / 100;
  const noise = system.NoiseModule;
  const limit = system.ClampVelocityModule;
  const frequency = noise ? Math.max(noise.frequency, 1e-6) : 1;
  const drift = noise
    ? curlNoise(
        position,
        noiseOrigin,
        scroll,
        frequency,
        sample(noise.strength, t, random) / (noise.damping ? frequency : 1),
      )
    : { x: 0, y: 0, z: 0 };
  const v = system.VelocityModule;
  if (v) {
    drift.x += sample(v.x, t, random);
    drift.y += sample(v.y, t, random);
    drift.z += sample(v.z, t, random);
  }
  baseVelocity.y -=
    9.81 * sample(system.InitialModule.gravityModifier, t, random) * dt;
  if (system.RotationModule)
    particle.rotation += sample(system.RotationModule.curve, t, random) * dt;
  const impulse = forceZ * dt;
  velocity.x = baseVelocity.x + forceAxis.x * impulse + drift.x;
  velocity.y = baseVelocity.y + forceAxis.y * impulse + drift.y;
  velocity.z = baseVelocity.z + forceAxis.z * impulse + drift.z;
  if (limit)
    limitVelocity(
      velocity,
      sample(limit.magnitude, t, random),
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
  const t = particle.agePercent / 100;
  const { curve, separateAxes, y } = size;
  // SizeModule::Update (0xB07BC0) clamps after curve interpolation.
  const xFactor = Math.max(0, sample(curve, t, particle.random));
  const yFactor = separateAxes
    ? Math.max(0, sample(y, t, particle.random))
    : xFactor;
  particle.sizeX = particle.startSizeX * xFactor;
  particle.sizeY = particle.startSizeY * yFactor;
}

function updateFrame(
  uv: NonNullable<ParticleSystem["UVModule"]>,
  particle: State,
) {
  const { random, agePercent } = particle;
  const frame =
    sample(uv.startFrame, 0, random) +
    uv.cycles * sample(uv.frameOverTime, agePercent / 100, random);
  const { tilesX, tilesY } = uv;
  const progress = frame - Math.floor(frame);
  if (uv.animationType === 1) {
    const row = uv.rowMode === 1 ? Math.floor(random * tilesY) : uv.rowIndex;
    particle.frame = row * tilesX + Math.floor(progress * tilesX);
  } else particle.frame = Math.floor(progress * tilesX * tilesY);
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
) {
  const { rateOverTime, m_Bursts } = system.EmissionModule;
  const burst = m_Bursts[0];
  const duration = system.lengthInSec;
  const gradient = system.ColorModule?.gradient;
  const updateColor =
    gradient?.minMaxState === 1
      ? prepareGradient(gradient.maxGradient)
      : undefined;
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
  const rateRandom =
    rateOverTime.minMaxState >= 2 ||
    (system.NoiseModule?.scrollSpeed.minMaxState ?? 0) >= 2
      ? Math.random()
      : 0;
  // Dead slots stay behind the compacted live prefix until the next emission.
  const particles: State[] = [];
  let liveCount = 0;
  let carry = 0;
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

  function emit(space: EmitterSpace, from: number, to: number) {
    if (!system.looping) to = Math.min(to, duration);
    if (from >= to) return;
    const phase = (from % duration) / duration;
    carry += Math.max(0, sample(rateOverTime, phase, rateRandom)) * (to - from);
    let count = Math.floor(carry);
    carry -= count;
    if (burst) {
      // Include the left endpoint only, even when a step ends on a loop boundary.
      const cycle = system.looping
        ? Math.ceil((from - burst.time) / duration)
        : 0;
      const at = cycle * duration + burst.time;
      if (at >= from && at < to)
        count += Math.round(sample(burst.countCurve, phase));
    }
    count = Math.min(count, system.InitialModule.maxNumParticles - liveCount);
    for (let i = 0; i < count; i++) {
      const p = spawn(system, space, phase, shapeRotation);
      if (randomize) p.random = Math.random();
      particles[liveCount++] = p;
    }
  }

  function advanceTime(seconds: number) {
    // Update1b (0xAD772F) splits the whole frame. Update1Incremental
    // (0xAD6F40) consumes the float32 delay within each step.
    let remaining = Math.fround(seconds * system.simulationSpeed);
    if (
      remaining <= 0 ||
      (!liveCount && !system.looping && systemTime >= duration)
    )
      return;
    const space = emitter();
    if (system.moveWithTransform === 1) trackEmitter(space.position, remaining);
    if (remaining < minParticleStep) return;
    // ForceModule::Update -> GetTransformationMatrix (0xAF2C90 -> 0xABA2D0).
    // Only local Z force is supported. The Animator updates its basis once
    // per frame, while the magnitude belongs to each particle.
    const forceAxis = system.ForceModule
      ? space.transformVector(vec(0, 0, 1))
      : vec();
    // Keep substep rounding from losing the last emission of a full prewarm.
    const frameEnd = systemTime + Math.max(0, remaining - delay);
    const steps = Math.ceil(remaining / maxParticleStep);
    const step = Math.fround(remaining / steps);
    for (let i = 0; i < steps; i++) {
      const elapsed = Math.min(step, remaining);
      remaining = Math.fround(remaining - elapsed);
      const active = Math.fround(elapsed - delay);
      delay = Math.max(0, -active);
      if (active <= 0) continue;

      const existing = liveCount;
      const endTime = i + 1 === steps ? frameEnd : systemTime + active;
      emit(space, systemTime, endTime);
      const born = liveCount > existing;
      // StartModules (0xAD5320) samples noise and limits velocity at the
      // frame-end position before subtracting the remaining emitter motion.
      const rewind =
        born && emitterVelocity
          ? mul(emitterVelocity, active * (remaining / step + birthFraction))
          : undefined;
      const speed = system.NoiseModule?.scrollSpeed;
      if (speed && (!born || existing)) {
        const t = system.looping
          ? (endTime % duration) / duration
          : Math.min(1, endTime / duration);
        scroll = Math.fround(scroll + active * sample(speed, t, rateRandom));
      }
      systemTime = endTime;
      // SimulateParticles (0xAD3F00) accumulates float32 percentages.
      // Only particles born in this step use the clamped birth fraction.
      let expired = false;
      for (let j = 0; j < liveCount; j++) {
        const p = particles[j];
        const birth = j >= existing;
        const dt = birth ? Math.fround(active * birthFraction) : active;
        const percent = Math.fround(dt * 100);
        const end = Math.fround(
          p.agePercent + Math.fround(percent * p.inverseLifetime),
        );
        if (end > 100) {
          p.alive = false;
          expired = true;
          continue;
        }
        integrate(system, p, noiseOrigin, forceAxis, dt, birth ? 0 : scroll);
        if (birth && rewind) {
          p.position.x -= rewind.x;
          p.position.y -= rewind.y;
          p.position.z -= rewind.z;
        }
        p.agePercent = end;
      }
      if (expired) liveCount = compactParticles(particles, liveCount);
    }
    for (let i = 0; i < liveCount; i++) {
      const p = particles[i];
      if (system.SizeModule) updateSize(system.SizeModule, p);
      if (system.UVModule) updateFrame(system.UVModule, p);
      if (updateColor) updateColor(p.agePercent, p.startColor, p.color);
      else if (gradient) {
        const c = sampleColor(gradient, p.agePercent / 100, p.random);
        p.color.r = c.r * p.startColor.r;
        p.color.g = c.g * p.startColor.g;
        p.color.b = c.b * p.startColor.b;
        p.color.a = c.a * p.startColor.a;
      }
    }
  }
  if (system.prewarm && system.looping)
    advanceTime(duration / system.simulationSpeed);
  return { particles, advanceTime };
}
