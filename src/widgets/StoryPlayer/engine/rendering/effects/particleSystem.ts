import { meshShape } from "./meshShape";
import {
  sampleColor,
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
  rotate,
  euler,
  normalize,
  cross,
} from "./transform";

import type { MeshData } from "./effectAsset";

// PC 2801 globalgamemanagers, TimeManager.Maximum_Particle_Timestep.
const maxParticleStep = Math.fround(0.0333333);

export interface EmitterSpace {
  position: Vector3;
  scale: number;
  shapeMesh?: MeshData;
  worldPosition?: () => Vector3;
  birth?: (p: Particle) => void;
  readonly stopped?: boolean;
  rotate: (v: Vector3) => Vector3;
}

export interface Particle {
  position: Vector3;
  velocity: Vector3;
  sizeX: number;
  sizeY: number;
  rotation: number;
  rotationX: number;
  rotationY: number;
  sizeZ: number;
  meshRandom: number;
  frame: number;
  noiseSize: number;
  lifetime: number;
  normalizedAge: number;
  custom: number[];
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

// ShapeModule::Start sphere branch (2801 RVA 0xF0F95B).
function sphere(shape: ParticleSystem["ShapeModule"]) {
  const z = shape.type === 2 ? Math.random() : 2 * Math.random() - 1,
    angle = Math.random() * Math.PI * 2,
    r = Math.sqrt(1 - z * z);
  const direction = vec(Math.cos(angle) * r, Math.sin(angle) * r, z);
  const radius =
    shape.radius.value *
    Math.cbrt(mix((1 - shape.radiusThickness) ** 3, 1, Math.random()));
  return { direction, position: mul(direction, radius) };
}
function spawn(system: ParticleSystem, space: EmitterSpace, phase: number) {
  const initial = system.InitialModule;
  const lifetime = Math.max(0.00001, sample(initial.startLifetime, phase));
  const size = space.scale * sample(initial.startSize, phase);
  const speed = sample(initial.startSpeed, phase);
  const shape = system.ShapeModule;
  let offset = vec(),
    direction = vec(0, 0, 1);
  if (shape) {
    const cone =
      shape.type === 6 && space.shapeMesh
        ? meshShape(space.shapeMesh, shape.placementMode)
        : shape.type === 0 || shape.type === 2
          ? sphere(shape)
          : shape.type === 5 || shape.type === 15 || shape.type === 16
            ? {
                position: vec(
                  Math.random() - 0.5,
                  Math.random() - 0.5,
                  Math.random() - 0.5,
                ),
                direction: vec(0, 0, 1),
              }
            : startCone(shape, Math.random(), Math.random());
    if (shape.type === 12)
      cone.position = vec((Math.random() * 2 - 1) * shape.radius.value);
    if (shape.type === 16) {
      const axis = Math.floor(Math.random() * 3);
      for (const [i, k] of (["x", "y", "z"] as const).entries())
        if (i !== axis) cone.position[k] = Math.random() < 0.5 ? -0.5 : 0.5;
    }
    if (shape.type === 15) {
      const axis = (["x", "y", "z"] as const)[Math.floor(Math.random() * 3)];
      cone.position[axis] = Math.random() < 0.5 ? -0.5 : 0.5;
    }
    if (shape.type === 10) {
      const a = (Math.random() * shape.arc.value * Math.PI) / 180;
      cone.direction = vec(Math.cos(a), Math.sin(a));
      cone.position = mul(
        cone.direction,
        shape.radius.value *
          Math.sqrt(mix((1 - shape.radiusThickness) ** 2, 1, Math.random())),
      );
    }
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
    const randomUnit = () =>
      normalize(
        vec(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5),
      );
    if (shape.randomPositionAmount)
      offset = add(offset, mul(randomUnit(), shape.randomPositionAmount));
    const blend = (target: Vector3, t: number) =>
      normalize(add(mul(direction, 1 - t), mul(target, t)));
    if (shape.randomDirectionAmount)
      direction = blend(randomUnit(), shape.randomDirectionAmount);
    if (shape.sphericalDirectionAmount)
      direction = blend(normalize(offset), shape.sphericalDirectionAmount);
  }
  offset = space.rotate(offset);
  direction = space.rotate(direction);
  const sizeY = initial.size3D
    ? space.scale * sample(initial.startSizeY)
    : size;

  const force = system.ForceModule;
  const acceleration = space.rotate({
    x: force ? sample(force.x) : 0,
    y: force ? sample(force.y) : 0,
    z: force ? sample(force.z) : 0,
  });
  const color = sampleColor(initial.startColor, phase, Math.random());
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
    age: 0,
    random: Math.random(),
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
      rotationX: initial.rotation3D ? sample(initial.startRotationX) : 0,
      rotationY: initial.rotation3D ? sample(initial.startRotationY) : 0,
      sizeZ: initial.size3D ? space.scale * sample(initial.startSizeZ) : size,
      meshRandom: Math.random(),
      frame: 0,
      normalizedAge: 0,
      lifetime,
      noiseSize: 0,
      custom: new Array<number>(8).fill(0),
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
  origin: Vector3,
  emitterVelocity: Vector3,
) {
  const { baseVelocity, acceleration, particle, lifetime } = state;
  const { position, velocity } = particle;
  const t = age / lifetime;
  const noise = system.NoiseModule;
  const limit = system.ClampVelocityModule;
  const frequency = noise ? Math.max(noise.frequency, 1e-6) : 1;
  let drift = noise
    ? curlNoise(
        position,
        noiseOrigin,
        scroll,
        frequency,
        (noise.separateAxes ? 1 : sample(noise.strength, t, state.random)) /
          (noise.damping ? frequency : 1),
      )
    : { x: 0, y: 0, z: 0 };
  const v = system.VelocityModule;
  const r = state.random;
  if (noise) {
    for (let i = 1; i < noise.octaves; i++) {
      const octave = curlNoise(
        position,
        noiseOrigin,
        scroll,
        frequency * noise.octaveScale ** i,
        noise.octaveMultiplier ** i * sample(noise.strength, t, r),
      );
      drift = add(drift, octave);
    }
    if (noise.quality < 2) drift.z = 0;
    if (noise.quality === 0) drift.y = 0;
    const amplitude = Math.hypot(drift.x, drift.y, drift.z);
    particle.rotation += sample(noise.rotationAmount, t, r) * amplitude * dt;
    particle.noiseSize = sample(noise.sizeAmount, t, r) * amplitude;
    drift = mul(drift, sample(noise.positionAmount, t, r));
  }
  if (noise?.separateAxes) {
    drift.x *= sample(noise.strength, t, r);
    drift.y *= sample(noise.strengthY, t, r);
    drift.z *= sample(noise.strengthZ, t, r);
  }
  const inherit = system.InheritVelocityModule;
  if (inherit?.m_Mode === 1)
    drift = add(drift, mul(emitterVelocity, sample(inherit.m_Curve, t, r)));
  if (v) {
    const radial = add(
      add(position, mul(origin, -1)),
      vec(
        -sample(v.orbitalOffsetX, t, r),
        -sample(v.orbitalOffsetY, t, r),
        -sample(v.orbitalOffsetZ, t, r),
      ),
    );
    const omega = mul(
      vec(
        sample(v.orbitalX, t, r),
        sample(v.orbitalY, t, r),
        sample(v.orbitalZ, t, r),
      ),
      Math.PI * 2,
    );
    drift = add(
      drift,
      add(cross(omega, radial), mul(normalize(radial), sample(v.radial, t, r))),
    );
    drift.x += sample(v.x, t, r);
    drift.y += sample(v.y, t, r);
    drift.z += sample(v.z, t, r);
  }
  baseVelocity.y -=
    9.81 * sample(system.InitialModule.gravityModifier, t, r) * dt;
  if (system.RotationModule?.separateAxes) {
    particle.rotationX += sample(system.RotationModule.x, t, r) * dt;
    particle.rotationY += sample(system.RotationModule.y, t, r) * dt;
  }
  if (system.RotationModule)
    particle.rotation += sample(system.RotationModule.curve, t, r) * dt;
  velocity.x = baseVelocity.x + acceleration.x * dt + drift.x;
  velocity.y = baseVelocity.y + acceleration.y * dt + drift.y;
  velocity.z = baseVelocity.z + acceleration.z * dt + drift.z;
  if (limit) {
    limitVelocity(velocity, sample(limit.magnitude, t, r), limit.dampen, dt);
    let drag = sample(limit.drag, t, r);
    if (limit.multiplyDragByParticleSize) drag *= particle.sizeX;
    if (limit.multiplyDragByParticleVelocity)
      drag *= Math.hypot(velocity.x, velocity.y, velocity.z);
    const factor = Math.max(0, 1 - drag * dt);
    velocity.x *= factor;
    velocity.y *= factor;
    velocity.z *= factor;
  }
  baseVelocity.x = velocity.x - drift.x;
  baseVelocity.y = velocity.y - drift.y;
  baseVelocity.z = velocity.z - drift.z;
  if (v) {
    const speed = sample(v.speedModifier, t, r);
    velocity.x *= speed;
    velocity.y *= speed;
    velocity.z *= speed;
  }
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
  if (system.NoiseModule) {
    if (!system.SizeModule) {
      particle.sizeX = size;
      particle.sizeY = state.sizeY;
    }
    particle.sizeX += particle.noiseSize;
    particle.sizeY += particle.noiseSize;
  }
  const gradient = system.ColorModule?.gradient;
  if (gradient) {
    const c = sampleColor(gradient, t, state.random);
    particle.color = {
      r: c.r * color.r,
      g: c.g * color.g,
      b: c.b * color.b,
      a: c.a * color.a,
    };
  }
  particle.normalizedAge = t;
  const data = system.CustomDataModule;
  if (data) {
    for (const channel of [0, 1] as const)
      if (data[`mode${channel}`] === 1)
        for (let i = 0; i < 4; i++)
          particle.custom[channel * 4 + i] = sample(
            data[`vector${channel}_${i}`],
            t,
            state.random,
          );
  }
  const uv = system.UVModule;
  if (uv) {
    const frame =
      sample(uv.startFrame, 0, state.random) +
      uv.cycles * sample(uv.frameOverTime, t, state.random);
    const cols = uv.tilesX,
      rows = uv.tilesY;
    const row =
      uv.rowMode === 1 ? Math.floor(state.random * rows) : uv.rowIndex;
    particle.frame =
      uv.animationType === 1
        ? row * cols + Math.floor((frame % 1) * cols)
        : Math.floor((frame % 1) * rows * cols);
  }
}

// EmissionModule::EmitOverTime (2801 RVA 0xAF19F0). Fractional emission
// survives frame boundaries. Existing particles also survive a loop wrap.
export function createParticleSystem(
  system: ParticleSystem,
  space: EmitterSpace,
) {
  const states: State[] = [];
  const noiseOrigin = noiseOffset(Math.floor(Math.random() * 0x100000000));
  const emission = system.EmissionModule;
  const duration = Math.max(0.001, system.lengthInSec);
  const rateRandom = Math.random();
  let clock = -sample(system.startDelay),
    carry = 0,
    scroll = 0;
  let previous = space.worldPosition?.() ?? space.position;
  function step(dt: number, travel: Vector3) {
    const emitterVelocity = dt > 0 ? mul(travel, 1 / dt) : vec();
    const from = clock;
    clock += dt;
    if (clock < 0) return;
    dt = clock - Math.max(0, from);
    const elapsed = Math.max(0, from);
    const phase = (elapsed % duration) / duration;
    if (emission && !space.stopped && (elapsed < duration || system.looping)) {
      carry +=
        Math.max(0, sample(emission.rateOverTime, phase, rateRandom)) * dt;
      carry +=
        Math.hypot(travel.x, travel.y, travel.z) *
        sample(emission.rateOverDistance, phase, rateRandom);
      let count = Math.floor(carry);
      carry -= count;
      // AccumulateBurst (0xAF0B80). Half-open windows also handle loop
      // boundaries and multiple repeats inside one simulation step.
      const lastCycle = system.looping ? Math.floor(clock / duration) : 0;
      for (
        let cycle = Math.floor(elapsed / duration);
        cycle <= lastCycle;
        cycle++
      ) {
        for (const burst of emission.m_Bursts) {
          const start = duration * cycle + burst.time;
          const interval =
            burst.repeatInterval > 0 ? burst.repeatInterval : duration;
          const first = Math.max(0, Math.ceil((elapsed - start) / interval));
          const stop = Math.min(
            burst.cycleCount || Infinity,
            Math.ceil(
              (Math.min(clock, (cycle + 1) * duration) - start) / interval,
            ),
          );
          for (let i = first; i < stop; i++)
            if (burst.probability >= 1 || Math.random() < burst.probability)
              count += Math.round(
                sample(
                  burst.countCurve,
                  (burst.time + i * interval) / duration,
                ),
              );
        }
      }
      count = Math.min(
        count,
        system.InitialModule.maxNumParticles - states.length,
      );
      for (let i = 0; i < count; i++) {
        const state = spawn(system, space, phase),
          inherit = system.InheritVelocityModule;
        if (inherit?.m_Mode === 0)
          state.baseVelocity = add(
            state.baseVelocity,
            mul(emitterVelocity, sample(inherit.m_Curve, phase, state.random)),
          );
        states.push(state);
        space.birth?.(state.particle);
      }
    }
    const noise = system.NoiseModule;
    if (noise)
      scroll = Math.fround(
        scroll + dt * sample(noise.scrollSpeed, phase, rateRandom),
      );
    let write = 0;
    for (const state of states) {
      if (state.age + dt >= state.lifetime) continue;
      integrate(
        system,
        state,
        noiseOrigin,
        state.age,
        dt,
        scroll,
        space.position,
        emitterVelocity,
      );
      state.age += dt;
      states[write++] = state;
    }
    states.length = write;
  }
  function advanceTime(seconds: number) {
    const span = seconds * system.simulationSpeed,
      steps = Math.ceil(span / maxParticleStep);
    const current = space.worldPosition?.() ?? space.position;
    const travel = mul(add(current, mul(previous, -1)), 1 / (steps || 1));
    previous = current;
    for (let i = 0; i < steps; i++) step(span / steps, travel);
    for (const state of states) updateAppearance(system, state, state.age);
  }
  if (system.prewarm && system.looping && system.simulationSpeed > 0)
    advanceTime(duration / system.simulationSpeed);
  return {
    get particles() {
      return states.map((s) => s.particle);
    },
    get finished() {
      return !system.looping && clock >= duration && !states.length;
    },
    get active() {
      return clock >= 0;
    },
    advanceTime,
  };
}
