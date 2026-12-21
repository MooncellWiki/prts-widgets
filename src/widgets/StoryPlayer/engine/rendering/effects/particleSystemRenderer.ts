import { Matrix, Sprite, type Container, type Texture } from "pixi.js";

import { createParticleSystem, type Particle } from "./particleSystem";

import type { BattleEffectInput } from "../../types";
import type { Renderer } from "./effectPrefab";
import type { ParticleSystem, Color, Vector3 } from "./particleModules";
import type { Quaternion } from "./transform";
interface LoadedEmitter {
  system: ParticleSystem;
  renderer: Renderer;
  texture: Texture;
  tint: Color;
  transform: { m_LocalRotation: Quaternion; m_LocalScale: Vector3 };
}

const radians = Math.PI / 180;
// PC 2801 sharedassets1.assets: AVGCamera_Scene #1708 (orthographic
// half-height 3.6 on a 720px canvas) and EffectCanvas #2492.
const pixelsPerUnit = 100;
const cameraZ = -10;
const planeDistance = 100;

// The bound transform has identity ancestors. Apply the emitter
// quaternion first, then the command's Unity Euler angles in Z-X-Y order.
function rotate(input: BattleEffectInput, emitter: LoadedEmitter, v: Vector3) {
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

// ParticleSystemGeometryJob::RenderJobCommon -> 0xE9C7A0 -> 0xEB8A00.
// Non-freeform stretch with zero velocity scale and
// a Y-only pivot. The U=0 edge starts at 2 * pivotY * sizeY along the
// 3D velocity. U=1 subtracts lengthScale * sizeY from that edge.
// The width axis uses the camera ray, so its projection can be skewed.
function stretchMatrix(
  matrix: Matrix,
  position: Vector3,
  velocity: Vector3,
  sizeX: number,
  sizeY: number,
  renderer: LoadedEmitter["renderer"],
  texture: Texture,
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

// Torappu/Particles/Additive. Pixi sprites multiply the texture by the
// particle color and twice the material tint before additive blending.
function draw(
  sprite: Sprite,
  matrix: Matrix,
  particle: Particle,
  emitter: LoadedEmitter,
) {
  const { renderer, tint } = emitter;
  const { position, velocity, sizeX, sizeY, color } = particle;
  sprite.visible =
    particle.alive &&
    stretchMatrix(
      matrix,
      position,
      velocity,
      sizeX,
      sizeY,
      renderer,
      sprite.texture,
    );
  if (!sprite.visible) return;
  sprite.setFromMatrix(matrix);
  sprite.tint = [
    Math.min(1, color.r * 2 * tint.r),
    Math.min(1, color.g * 2 * tint.g),
    Math.min(1, color.b * 2 * tint.b),
  ];
  sprite.alpha = Math.min(1, color.a * 2 * tint.a);
}

export function attachParticleSystem(
  input: BattleEffectInput,
  emitter: LoadedEmitter,
  parent: Container,
) {
  const instance = createParticleSystem(emitter.system, {
    position: {
      x: input.x / pixelsPerUnit,
      y: input.y / pixelsPerUnit,
      z: cameraZ + planeDistance,
    },
    scale: emitter.transform.m_LocalScale.x,
    rotate: (v) => rotate(input, emitter, v),
  });
  const sprites = instance.particles.map(() => {
    const sprite = new Sprite({
      texture: emitter.texture,
      blendMode: "add",
      eventMode: "none",
    });
    sprite.anchor.set(0, 0.5);
    return parent.addChild(sprite);
  });
  const matrix = new Matrix();
  return (seconds: number) => {
    instance.advanceTime(seconds);
    for (let i = 0; i < sprites.length; i++)
      draw(sprites[i], matrix, instance.particles[i], emitter);
  };
}
