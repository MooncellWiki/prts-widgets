import {
  channel,
  mix,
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
  normalize,
  rotate,
  euler,
  type Quaternion,
} from "./transform";

// PC 2801 globalgamemanagers, TimeManager.Maximum_Particle_Timestep.
const maxParticleStep = Math.fround(0.0333333);
// StartModules (0xAD557B–0xAD55FA) clamps the burst's birth fraction.
const birthFraction = 1e-6;

export interface EmitterSpace {
  position: Vector3;
  transformVector: (v: Vector3) => Vector3;
  rotate: (v: Vector3) => Vector3;
}

export interface Particle {
  position: Vector3;
  velocity: Vector3;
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
    mix(color.minColor[key], color.maxColor[key], factor);
  return { r: start("r"), g: start("g"), b: start("b"), a: start("a") };
}

function spawn(
  system: ParticleSystem,
  space: EmitterSpace,
  shapeRotation?: Quaternion,
) {
  const initial = system.InitialModule;
  const lifetime = sample(initial.startLifetime);
  const sizeX = sample(initial.startSize);
  const speed = sample(initial.startSpeed);
  const shape = system.ShapeModule;
  let offset = vec(),
    direction: Vector3;
  if (shape && shapeRotation) {
    const cone = startCone(shape, Math.random(), Math.random());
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
    const shapeDirection = normalize(
      rotate(shapeRotation, scale(cone.direction, shape.m_Scale)),
    );
    offset = space.transformVector(offset);
    direction = space.transformVector(shapeDirection);
  } else direction = space.rotate(vec(0, 0, 1));
  const sizeY = initial.size3D ? sample(initial.startSizeY) : sizeX;

  const force = system.ForceModule;
  const acceleration = space.rotate({
    x: 0,
    y: 0,
    z: force ? sample(force.z) : 0,
  });
  const color = initialColor(initial.startColor);
  const baseVelocity = mul(direction, speed);
  const position = add(space.position, offset);
  return {
    lifetime,
    acceleration,
    color,
    baseVelocity,
    particle: {
      position,
      velocity: { ...baseVelocity },
      startSizeX: sizeX,
      startSizeY: sizeY,
      sizeX,
      sizeY,
      // InitialModule::Start (0xB11010) stores particle angles in radians.
      rotationX: initial.rotation3D ? sample(initial.startRotationX) : 0,
      rotationY: initial.rotation3D ? sample(initial.startRotationY) : 0,
      rotation: sample(initial.startRotation),
      color: { ...color },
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
  const speed = Math.hypot(velocity.x, velocity.y, velocity.z);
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
  age: number,
  dt: number,
  scroll: number,
) {
  const { baseVelocity, acceleration, particle, lifetime } = state;
  const { position, velocity } = particle;
  const t = age / lifetime;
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
  velocity.x = baseVelocity.x + acceleration.x * dt + drift.x;
  velocity.y = baseVelocity.y + acceleration.y * dt + drift.y;
  velocity.z = baseVelocity.z + acceleration.z * dt + drift.z;
  if (limit)
    limitVelocity(velocity, sample(limit.magnitude, t), limit.dampen, dt);
  baseVelocity.x = velocity.x - drift.x;
  baseVelocity.y = velocity.y - drift.y;
  baseVelocity.z = velocity.z - drift.z;
  position.x += velocity.x * dt;
  position.y += velocity.y * dt;
  position.z += velocity.z * dt;
}

function updateAppearance(system: ParticleSystem, state: State, age: number) {
  const { color, particle, lifetime } = state;
  const t = age / lifetime;
  if (system.SizeModule) {
    const { curve, separateAxes, y } = system.SizeModule;
    // SizeModule::Update (0xB07BC0) clamps after curve interpolation.
    const xFactor = Math.max(0, sample(curve, t));
    const yFactor = separateAxes ? Math.max(0, sample(y, t)) : xFactor;
    particle.sizeX = particle.startSizeX * xFactor;
    particle.sizeY = particle.startSizeY * yFactor;
  }
  const gradient = system.ColorModule?.gradient.maxGradient;
  if (gradient) {
    particle.color.r = color.r * channel(gradient, "r", t);
    particle.color.g = color.g * channel(gradient, "g", t);
    particle.color.b = color.b * channel(gradient, "b", t);
    particle.color.a = color.a * channel(gradient, "a", t);
  }
}

/** The single burst at t=0 gives every particle the same age. */
export function createParticleSystem(
  system: ParticleSystem,
  emitter: () => EmitterSpace,
) {
  const count = system.EmissionModule.m_Bursts[0].countCurve.scalar;
  const noiseOrigin = noiseOffset(Math.floor(Math.random() * 0x100000000));
  const states: State[] = [];
  const particles: Particle[] = [];
  let delay = Math.fround(sample(system.startDelay));
  let systemTime = 0;
  let age = 0;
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

  function emit(space: EmitterSpace, rewind: number) {
    // StartModules (0xAD5320) offsets only the origin. Shape vectors use
    // the frame's current rotation and scale.
    if (emitterVelocity)
      space = {
        ...space,
        position: add(space.position, mul(emitterVelocity, -rewind)),
      };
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
      if (remaining <= 0) return;
      let pending = states.length ? undefined : emitter();
      if (pending && system.moveWithTransform === 1)
        trackEmitter(pending.position, remaining);
      const steps = Math.ceil(remaining / maxParticleStep);
      const step = Math.fround(remaining / steps);
      for (let i = 0; i < steps; i++) {
        const elapsed = Math.min(step, remaining);
        remaining = Math.fround(remaining - elapsed);
        const active = Math.fround(elapsed - delay);
        delay = Math.max(0, -active);
        if (active <= 0) continue;

        const birth = !!pending;
        // Update1Incremental (0xAD6F40) passes the remaining step count.
        // The first step can be shorter than the rest after the delay.
        if (pending) {
          emit(pending, active * (remaining / step + birthFraction));
          pending = undefined;
        }
        systemTime = Math.fround(systemTime + active);
        const dt = birth ? active * birthFraction : active;
        // StartModules (0xAD5320) disables scrolling on birth. NoiseModule::Update
        // (0xEF15F0) then integrates at the end of each regular step.
        const speed = system.NoiseModule?.scrollSpeed;
        if (!birth && speed) {
          const t = Math.min(1, systemTime / system.lengthInSec);
          scroll = Math.fround(scroll + dt * sample(speed, t));
        }
        const end = age + dt;
        for (const state of states) {
          if (!state.particle.alive) continue;
          if (end >= state.lifetime) {
            state.particle.alive = false;
            continue;
          }
          integrate(system, state, noiseOrigin, age, dt, scroll);
        }
        age = end;
      }
      for (const state of states)
        if (state.particle.alive) updateAppearance(system, state, age);
    },
  };
}
