import { createParticleSystem, type Particle } from "./particleSystem";
import { vec, type Pose, type Quaternion } from "./transform";

import type { BattleEffectInput } from "../../types";
import type { Renderer } from "./effectPrefab";
import type { geometryBatch, paint } from "./material";
import type { ParticleSystem, Vector3 } from "./particleModules";

type Batch = ReturnType<typeof geometryBatch>;
type Style = ReturnType<typeof paint>;
type StretchRenderer = Pick<Renderer, "m_Pivot" | "m_LengthScale">;

const radians = Math.PI / 180;
// PC 2801 sharedassets1.assets: AVGCamera_Scene #1708 (orthographic
// half-height 3.6 on a 720px canvas) and EffectCanvas #2492.
const pixelsPerUnit = 100;
const cameraZ = -10;
const planeDistance = 100;

// The bound transform has identity ancestors. Apply the emitter
// quaternion first, then the command's Unity Euler angles in Z-X-Y order.
function rotate(input: BattleEffectInput, q: Quaternion, v: Vector3) {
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
function stretchQuad(
  batch: Batch,
  first: number,
  particle: Particle,
  renderer: StretchRenderer,
  style: Style,
) {
  const { position, velocity, sizeX, sizeY, color } = particle;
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
  const length = -renderer.m_LengthScale * along;
  const halfWidth =
    (Math.sign(renderer.m_LengthScale) * pixelsPerUnit * sizeX) /
    (2 * sideLength);
  const sx = halfWidth * sideX;
  const sy = halfWidth * sideY;
  const x0 = pixelsPerUnit * x + pivot * vx;
  const y0 = pixelsPerUnit * y + pivot * vy;
  const x1 = x0 + length * vx;
  const y1 = y0 + length * vy;
  batch.vertex(first, vec(x0 - sx, y0 - sy), 0, 1, color, style);
  batch.vertex(first + 1, vec(x1 - sx, y1 - sy), 1, 1, color, style);
  batch.vertex(first + 2, vec(x1 + sx, y1 + sy), 1, 0, color, style);
  batch.vertex(first + 3, vec(x0 + sx, y0 + sy), 0, 0, color, style);
  return true;
}

// A burst has fixed capacity. All quads share one Torappu/Particles draw,
// so the fragment shader applies tint and opacity after sampling the texture.
export function createParticleRenderer(
  input: BattleEffectInput,
  system: ParticleSystem,
  renderer: StretchRenderer,
  local: Pose,
) {
  const instance = createParticleSystem(system, {
    position: {
      x: input.x / pixelsPerUnit,
      y: input.y / pixelsPerUnit,
      z: cameraZ + planeDistance,
    },
    scale: local.scale.x,
    rotate: (v) => rotate(input, local.rotation, v),
  });
  const count = instance.particles.length;
  const indices = new Uint32Array(count * 6);
  for (let i = 0; i < count; i++) {
    const v = 4 * i;
    indices.set([v, v + 1, v + 2, v, v + 2, v + 3], 6 * i);
  }
  return {
    vertexCount: count * 4,
    indices,
    advanceTime: instance.advanceTime,
    draw(batch: Batch, style: Style) {
      let used = 0;
      for (const particle of instance.particles) {
        if (
          particle.alive &&
          stretchQuad(batch, used, particle, renderer, style)
        )
          used += 4;
      }
      batch.mesh.visible = used > 0;
      if (!used) return;
      // Collapse unused triangles so expired particles leave no stale quads.
      batch.mesh.geometry.positions.fill(0, used * 2);
      batch.upload();
    },
  };
}
