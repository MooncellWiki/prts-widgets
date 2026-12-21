import { Matrix, Sprite, type Container } from "pixi.js";

import { noiseOffset, sparkNoise } from "./sparkNoise";

import type { BattleEffectInput } from "../../types";
import type {
  Color,
  Curve,
  Gradient,
  SparkEmitter,
  Vector3,
} from "./sparkAsset";

const radians = Math.PI / 180;
// PC 2801 sharedassets1.assets: AVGCamera_Scene #1708 (orthographic
// half-height 3.6 on a 720px canvas) and EffectCanvas #2492.
const pixelsPerUnit = 100;
const cameraZ = -10;
const planeDistance = 100;
// globalgamemanagers, TimeManager.Maximum_Particle_Timestep.
const maxParticleStep = Math.fround(0.0333333);

function mix(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** Constant, random between two constants, or Hermite curve over lifetime. */
function sample(curve: Curve, t = 0): number {
  if (curve.minMaxState === 0) return curve.scalar;
  if (curve.minMaxState === 3)
    return mix(curve.minScalar, curve.scalar, Math.random());
  const keys = curve.maxCurve.m_Curve;
  for (let i = 1; i < keys.length; i++) {
    const a = keys[i - 1],
      b = keys[i];
    if (t > b.time) continue;
    if (!Number.isFinite(a.outSlope) || !Number.isFinite(b.inSlope))
      return curve.scalar * a.value;
    const span = b.time - a.time;
    const u = (t - a.time) / span;
    return (
      curve.scalar *
      (mix(a.value, b.value, u * u * (3 - 2 * u)) +
        span * u * (1 - u) * ((1 - u) * a.outSlope - u * b.inSlope))
    );
  }
  return curve.scalar * keys[keys.length - 1].value;
}

function channel(gradient: Gradient, name: keyof Color, t: number): number {
  const count =
    name === "a" ? gradient.m_NumAlphaKeys : gradient.m_NumColorKeys;
  const prefix = name === "a" ? "atime" : "ctime";
  const time = t * 65535;
  for (let i = 1; i < count; i++) {
    const end = gradient[`${prefix}${i}`];
    if (time > end) continue;
    const start = gradient[`${prefix}${i - 1}`];
    return mix(
      gradient[`key${i - 1}`][name],
      gradient[`key${i}`][name],
      Math.max(0, (time - start) / (end - start)),
    );
  }
  return gradient[`key${count - 1}`][name];
}

// All four prefabs have identity ancestors and a rotated cone. Apply its
// quaternion first, then the command's Unity Euler angles in Z-X-Y order.
function rotate(input: BattleEffectInput, emitter: SparkEmitter, v: Vector3) {
  const q = emitter.transform.m_LocalRotation;
  const tx = 2 * (q.y * v.z - q.z * v.y);
  const ty = 2 * (q.z * v.x - q.x * v.z);
  const tz = 2 * (q.x * v.y - q.y * v.x);
  const x = v.x + q.w * tx + q.y * tz - q.z * ty;
  const y = v.y + q.w * ty + q.z * tx - q.x * tz;
  const z = v.z + q.w * tz + q.x * ty - q.y * tx;
  const rx = input.rotationX * radians;
  const ry = input.rotationY * radians;
  const rz = input.rotationZ * radians;
  const zx = x * Math.cos(rz) - y * Math.sin(rz);
  const zy = x * Math.sin(rz) + y * Math.cos(rz);
  const xz = zy * Math.sin(rx) + z * Math.cos(rx);
  return {
    x: zx * Math.cos(ry) + xz * Math.sin(ry),
    y: zy * Math.cos(rx) - z * Math.sin(rx),
    z: xz * Math.cos(ry) - zx * Math.sin(ry),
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
  const speed = Math.hypot(velocity.x, velocity.y, velocity.z);
  if (speed <= cap || dampen === 0) return;
  const retained = (1 - dampen) ** (30 * Math.abs(dt));
  const ratio = (cap + (speed - cap) * retained) / speed;
  velocity.x *= ratio;
  velocity.y *= ratio;
  velocity.z *= ratio;
}

// ParticleSystemGeometryJob::RenderJobCommon -> 0xE9C7A0 -> 0xEB8A00.
// The four 2801 sparks use non-freeform stretch, zero velocity scale and
// a Y-only pivot. Their U=0 edge starts at 2 * pivotY * sizeY along the
// 3D velocity. U=1 subtracts lengthScale * sizeY from that edge.
// The width axis uses the camera ray, so its projection can be skewed.
function stretchMatrix(
  matrix: Matrix,
  position: Vector3,
  velocity: Vector3,
  sizeX: number,
  sizeY: number,
  renderer: SparkEmitter["renderer"],
  texture: SparkEmitter["texture"],
) {
  const { x, y, z } = position;
  const { x: vx, y: vy, z: vz } = velocity;
  const speed = Math.hypot(vx, vy, vz);
  const depth = z - cameraZ;
  // XY of cross(camera-to-particle, velocity), before flipping screen Y.
  const sideX = y * vz - depth * vy;
  const sideY = depth * vx - x * vz;
  const sideLength = Math.hypot(sideX, sideY);
  if (speed <= 1e-15 || sideLength <= 1e-15) return false;
  const along = (pixelsPerUnit * sizeY) / speed;
  const pivot = 2 * renderer.m_Pivot.y * along;
  const length = (-renderer.m_LengthScale * along) / texture.width;
  const width =
    (Math.sign(renderer.m_LengthScale) * pixelsPerUnit * sizeX) /
    (texture.height * sideLength);
  matrix.set(
    length * vx,
    -length * vy,
    width * sideX,
    -width * sideY,
    pixelsPerUnit * x + pivot * vx,
    -(pixelsPerUnit * y + pivot * vy),
  );
  return true;
}

function particle(
  input: BattleEffectInput,
  emitter: SparkEmitter,
  parent: Container,
  noiseOrigin: Vector3,
) {
  const { system, texture, tint, renderer, transform } = emitter;
  const initial = system.InitialModule;
  const lifetime = sample(initial.startLifetime);
  const size = sample(initial.startSize);
  const speed = sample(initial.startSpeed);
  const radius = Math.sqrt(Math.random());
  const azimuth = Math.random() * Math.PI * 2;
  const dx = Math.cos(azimuth),
    dy = Math.sin(azimuth);
  const angle = system.ShapeModule.angle * radians * radius;
  const offset = system.ShapeModule.radius.value * radius;
  const origin = rotate(input, emitter, {
    x: offset * dx,
    y: offset * dy,
    z: 0,
  });
  const direction = rotate(input, emitter, {
    x: dx * Math.sin(angle),
    y: dy * Math.sin(angle),
    z: Math.cos(angle),
  });
  const force = system.ForceModule ? sample(system.ForceModule.z) : 0;
  const acceleration = rotate(input, emitter, { x: 0, y: 0, z: force });
  const color = initial.startColor;
  const factor = color.minMaxState === 2 ? Math.random() : 1;
  const gradient = system.ColorModule.gradient.maxGradient;
  const start = (key: keyof Color) =>
    mix(color.minColor[key], color.maxColor[key], factor) * 2 * tint[key];
  const red = start("r"),
    green = start("g"),
    blue = start("b"),
    alpha = start("a");

  const sprite = new Sprite({ texture, blendMode: "add", eventMode: "none" });
  sprite.anchor.set(0, 0.5);
  sprite.visible = false;
  parent.addChild(sprite);
  const matrix = new Matrix();
  const scale = transform.m_LocalScale.x;
  const position = {
    x: input.x / pixelsPerUnit + scale * origin.x,
    y: input.y / pixelsPerUnit + scale * origin.y,
    z: cameraZ + planeDistance + scale * origin.z,
  };
  const baseVelocity = {
    x: direction.x * speed,
    y: direction.y * speed,
    z: direction.z * speed,
  };
  const velocity = { ...baseVelocity };
  const limit = system.ClampVelocityModule;
  const noise = system.NoiseModule;
  const frequency = Math.max(noise.frequency, 1e-6);
  let age = 0;

  return (seconds: number) => {
    if (age >= lifetime) return;
    if (age + seconds >= lifetime) {
      age = lifetime;
      sprite.visible = false;
      return;
    }

    // Update1b (0xAD772F) divides a long frame into equal steps.
    // UpdateModulesPreSimulationIncremental (0xADAA50) adds noise and
    // force before limiting speed. Only the base velocity carries over.
    const steps = Math.ceil(seconds / maxParticleStep);
    const dt = steps ? seconds / steps : 0;
    for (let i = 0; i < steps; i++) {
      const t = age / lifetime;
      const strength =
        sample(noise.strength, t) / (noise.damping ? frequency : 1);
      const scroll = Math.fround((age + dt) * noise.scrollSpeed.scalar);
      const drift = sparkNoise(
        position,
        noiseOrigin,
        scroll,
        frequency,
        strength,
      );
      velocity.x = baseVelocity.x + acceleration.x * dt + drift.x;
      velocity.y = baseVelocity.y + acceleration.y * dt + drift.y;
      velocity.z = baseVelocity.z + acceleration.z * dt + drift.z;
      limitVelocity(velocity, sample(limit.magnitude, t), limit.dampen, dt);
      baseVelocity.x = velocity.x - drift.x;
      baseVelocity.y = velocity.y - drift.y;
      baseVelocity.z = velocity.z - drift.z;
      position.x += velocity.x * dt;
      position.y += velocity.y * dt;
      position.z += velocity.z * dt;
      age += dt;
    }

    const t = age / lifetime;
    sprite.visible = stretchMatrix(
      matrix,
      position,
      velocity,
      scale * size * sample(system.SizeModule.curve, t),
      scale * size * sample(system.SizeModule.y, t),
      renderer,
      texture,
    );
    if (!sprite.visible) return;
    sprite.setFromMatrix(matrix);
    sprite.tint = [
      Math.min(1, red * channel(gradient, "r", t)),
      Math.min(1, green * channel(gradient, "g", t)),
      Math.min(1, blue * channel(gradient, "b", t)),
    ];
    sprite.alpha = Math.min(1, alpha * channel(gradient, "a", t));
  };
}

/** Each supported emitter has one burst at t=0 and no continuous emission. */
export function emitSparks(
  input: BattleEffectInput,
  emitter: SparkEmitter,
  parent: Container,
) {
  const count = sample(emitter.system.EmissionModule.m_Bursts[0].countCurve);
  const noiseOrigin = noiseOffset(Math.floor(Math.random() * 0x100000000));
  return Array.from({ length: count }, () =>
    particle(input, emitter, parent, noiseOrigin),
  );
}
