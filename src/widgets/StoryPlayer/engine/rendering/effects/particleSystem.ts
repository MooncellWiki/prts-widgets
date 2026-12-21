import {
  channel,
  mix,
  sample,
  type Color,
  type ParticleSystem,
  type Vector3,
} from "./particleModules";
import { curlNoise, noiseOffset } from "./particleNoise";
import { vec, add, scale, mul, rotate, euler } from "./transform";

// PC 2801 globalgamemanagers, TimeManager.Maximum_Particle_Timestep.
const maxParticleStep = Math.fround(0.0333333);

export interface EmitterSpace {
  position: Vector3;
  scale: number;
  rotate: (v: Vector3) => Vector3;
}

export interface Particle {
  position: Vector3;
  velocity: Vector3;
  sizeX: number;
  sizeY: number;
  rotation: number;
  color: Color;
  alive: boolean;
}

// ShapeModule::Start -> StartCone (0xEFC190) -> EmitterStoreData (0xF0D6B0).
// The radial sample interpolates squared radii, with a 0.01 floor even at
// full thickness. Normalize the direction AFTER scaling its XY components.
function startCone(
  shape: ParticleSystem["ShapeModule"],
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

function spawn(system: ParticleSystem, space: EmitterSpace) {
  const initial = system.InitialModule;
  const lifetime = sample(initial.startLifetime);
  const size = space.scale * sample(initial.startSize);
  const speed = sample(initial.startSpeed);
  const shape = system.ShapeModule;
  let offset = vec(),
    direction = vec(0, 0, 1);
  if (shape) {
    const cone = startCone(shape, Math.random(), Math.random());
    // PC ShapeModule::Start 0xF0FC13 selects ConeVolume for type 8.
    const depth = shape.type === 8 ? shape.length * Math.random() : 0;
    const q = euler(shape.m_Rotation);
    offset = add(
      shape.m_Position,
      rotate(
        q,
        scale(add(cone.position, mul(cone.direction, depth)), shape.m_Scale),
      ),
    );
    direction = rotate(q, cone.direction);
  }
  offset = space.rotate(offset);
  direction = space.rotate(direction);
  const sizeY = initial.size3D
    ? space.scale * sample(initial.startSizeY)
    : size;

  const force = system.ForceModule;
  const acceleration = space.rotate({
    x: 0,
    y: 0,
    z: force ? sample(force.z) : 0,
  });
  const color = initialColor(initial.startColor);
  const baseVelocity = {
    x: direction.x * speed,
    y: direction.y * speed,
    z: direction.z * speed,
  };
  const position = {
    x: space.position.x + space.scale * offset.x,
    y: space.position.y + space.scale * offset.y,
    z: space.position.z + space.scale * offset.z,
  };
  return {
    lifetime,
    size,
    sizeY,
    acceleration,
    color,
    baseVelocity,
    particle: {
      position,
      velocity: { ...baseVelocity },
      sizeX: size,
      sizeY,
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
  const { size, color, particle, lifetime } = state;
  const t = age / lifetime;
  if (system.SizeModule) {
    particle.sizeX = size * sample(system.SizeModule.curve, t);
    particle.sizeY =
      state.sizeY *
      sample(
        system.SizeModule.separateAxes
          ? system.SizeModule.y
          : system.SizeModule.curve,
        t,
      );
  }
  const gradient = system.ColorModule?.gradient.maxGradient;
  if (gradient) {
    particle.color.r = color.r * channel(gradient, "r", t);
    particle.color.g = color.g * channel(gradient, "g", t);
    particle.color.b = color.b * channel(gradient, "b", t);
    particle.color.a = color.a * channel(gradient, "a", t);
  }
}

/** One world-space system instance. The supported EmissionModule starts
 * all particles in a single burst, so they share the system's clock. */
export function createParticleSystem(
  system: ParticleSystem,
  space: EmitterSpace,
) {
  const count = system.EmissionModule.m_Bursts[0].countCurve.scalar;
  const noiseOrigin = noiseOffset(Math.floor(Math.random() * 0x100000000));
  const states = Array.from({ length: count }, () => spawn(system, space));
  let age = -sample(system.startDelay);
  let scroll = 0;
  return {
    particles: states.map((state) => state.particle),
    get active() {
      return age >= 0;
    },
    advanceTime(seconds: number) {
      // Update1b (0xAD772F) divides long frames into equal simulation steps.
      if (age < 0) {
        age += seconds;
        if (age < 0) return;
        seconds = age;
        age = 0;
      }
      const steps = Math.ceil(seconds / maxParticleStep);
      const dt = steps ? seconds / steps : 0;
      const end = age + seconds;
      for (let i = 0; i < steps; i++) {
        const t = age + i * dt;
        const noise = system.NoiseModule;
        if (noise)
          scroll = Math.fround(
            scroll +
              dt *
                sample(noise.scrollSpeed, Math.min(1, t / system.lengthInSec)),
          );
        for (const state of states)
          if (end < state.lifetime)
            integrate(system, state, noiseOrigin, t, dt, scroll);
      }
      for (const state of states) {
        state.particle.alive = end < state.lifetime;
        if (state.particle.alive) updateAppearance(system, state, end);
      }
      age = end;
    },
  };
}
