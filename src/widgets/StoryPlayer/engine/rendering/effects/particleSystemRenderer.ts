import { setSceneDepth } from "../core/LayerGraph";

import { createParticleSystem, type Particle } from "./particleSystem";
import {
  add,
  mul,
  normalize,
  rotate,
  scale,
  vec,
  type Quaternion,
} from "./transform";

import type { EffectNode } from "./effectInstance";
import type { Renderer } from "./effectPrefab";
import type { geometryBatch, paint } from "./material";
import type { ParticleSystem, Vector3 } from "./particleModules";

type Batch = ReturnType<typeof geometryBatch>;
type Style = ReturnType<typeof paint>;
type ParticleRenderer = Pick<
  Renderer,
  "m_Pivot" | "m_LengthScale" | "m_RenderMode" | "m_RenderAlignment"
>;
interface QuadBatch {
  batch: Batch;
  renderer: ParticleRenderer;
  style: Style;
  sizeScale: Vector3;
}

// PC 2801 sharedassets1.assets: AVGCamera_Scene #1708 (orthographic
// half-height 3.6 on a 720px canvas) and EffectCanvas #2492.
const pixelsPerUnit = 100;
const cameraZ = -10;
const planeDistance = 100;

// ParticleSystemGeometryJob::RenderJobCommon -> 0xE9C7A0 -> 0xEB8A00.
// Non-freeform stretch with zero velocity scale and
// a Y-only pivot. The U=0 edge starts at 2 * pivotY * sizeY along the
// 3D velocity. U=1 subtracts lengthScale * sizeY * scaleX from that edge.
// The width axis uses the camera ray, so its projection can be skewed.
function stretchQuad(
  { batch, renderer, style, sizeScale }: QuadBatch,
  first: number,
  particle: Particle,
  position: Vector3,
  velocity: Vector3,
) {
  const { sizeX, sizeY, color } = particle;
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
  const length = -renderer.m_LengthScale * along * sizeScale.x;
  const halfWidth =
    (Math.sign(renderer.m_LengthScale) * pixelsPerUnit * sizeX) /
    (2 * sideLength);
  const sx = halfWidth * sideX * sizeScale.x;
  const sy = halfWidth * sideY * sizeScale.y;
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

// View faces the camera. Local rotates the quad with the emitter, independently
// of whether the particle's position is simulated in local or world space.
function billboardQuad(
  { batch, renderer, style, sizeScale }: QuadBatch,
  first: number,
  particle: Particle,
  position: Vector3,
  rotation: Quaternion,
) {
  const { sizeX, sizeY, color } = particle;
  const c = Math.cos(particle.rotation),
    s = Math.sin(particle.rotation);
  const axis = (v: Vector3) =>
    scale(
      renderer.m_RenderAlignment === 2 ? rotate(rotation, v) : v,
      sizeScale,
    );
  const right = mul(axis(vec(c, -s)), sizeX * pixelsPerUnit);
  const up = mul(axis(vec(s, c)), sizeY * pixelsPerUnit);
  const pivot = renderer.m_Pivot;
  const bottomLeft = add(
    mul(position, pixelsPerUnit),
    add(mul(right, pivot.x - 0.5), mul(up, pivot.y - 0.5)),
  );
  const topLeft = add(bottomLeft, up);
  batch.vertex(first, topLeft, 0, 1, color, style);
  batch.vertex(first + 1, add(topLeft, right), 1, 1, color, style);
  batch.vertex(first + 2, add(bottomLeft, right), 1, 0, color, style);
  batch.vertex(first + 3, bottomLeft, 0, 0, color, style);
}

// Allocate one fixed batch before the scene attaches its renderers, even for
// delayed bursts. Only the simulation restarts when the Animator reactivates it.
export function createParticleRenderer(
  node: Pick<EffectNode, "local" | "world" | "visible">,
  system: ParticleSystem,
  renderer: ParticleRenderer,
) {
  const local = system.moveWithTransform === 0;
  const origin = () =>
    add(
      mul(node.world.position, 1 / pixelsPerUnit),
      vec(0, 0, cameraZ + planeDistance),
    );
  const emitter = () => ({
    position: local ? vec() : origin(),
    scale: local ? 1 : node.local.scale.x,
    rotate: (v: Vector3) => (local ? v : rotate(node.world.rotation, v)),
  });
  let instance: ReturnType<typeof createParticleSystem> | undefined;
  const count = system.EmissionModule.m_Bursts[0].countCurve.scalar;
  const indices = new Uint32Array(count * 6);
  for (let i = 0; i < count; i++) {
    const v = 4 * i;
    indices.set([v, v + 1, v + 2, v, v + 2, v + 3], 6 * i);
  }
  return {
    vertexCount: count * 4,
    indices,
    advanceTime(seconds: number) {
      if (!node.visible) {
        instance = undefined;
        return;
      }
      instance ??= createParticleSystem(system, emitter);
      instance.advanceTime(seconds);
    },
    draw(batch: Batch, style: Style) {
      const { rotation } = node.world;
      const offset = origin();
      // UpdateLocalToWorldMatrixAndScales (0xAD9400), scalingMode=Local.
      // Use the current emitter scale without inheriting its parent's scale.
      const s = node.local.scale;
      const toWorldVector = (v: Vector3) => rotate(rotation, scale(v, s));
      const toWorld = (v: Vector3) =>
        local ? add(offset, toWorldVector(v)) : v;
      // PrepareForRender (0xABB770). The quad jobs (0xE9C7A0, 0xEA8E10)
      // apply the X/Z scales to the projected horizontal/vertical axes.
      const quads = { batch, renderer, style, sizeScale: vec(s.x, s.z, s.y) };
      const min = vec(Infinity, Infinity, Infinity);
      const max = vec(-Infinity, -Infinity, -Infinity);
      function include(v: Vector3) {
        min.x = Math.min(min.x, v.x);
        min.y = Math.min(min.y, v.y);
        min.z = Math.min(min.z, v.z);
        max.x = Math.max(max.x, v.x);
        max.y = Math.max(max.y, v.y);
        max.z = Math.max(max.z, v.z);
      }
      let used = 0;
      for (const p of instance?.particles ?? []) {
        if (!p.alive) continue;
        // UpdateBounds (0xAD7C30) includes each live center and stretch tail
        // in simulation space, using the initial X size even with SizeModule.
        include(p.position);
        const position = toWorld(p.position);
        if (renderer.m_RenderMode === 1) {
          const length = renderer.m_LengthScale * p.startSizeX;
          include(add(p.position, mul(normalize(p.velocity), -length)));
          const velocity = local ? toWorldVector(p.velocity) : p.velocity;
          if (!stretchQuad(quads, used, p, position, velocity)) continue;
        } else {
          billboardQuad(quads, used, p, position, rotation);
        }
        used += 4;
      }
      batch.mesh.visible = used > 0;
      if (!used) return;
      // CalculateWorldBounds (0xAC8410) transforms the completed AABB.
      const center = toWorld(mul(add(min, max), 0.5));
      setSceneDepth(
        batch.mesh,
        (center.z - cameraZ - planeDistance) * pixelsPerUnit,
      );
      // Collapse unused triangles so expired particles leave no stale quads.
      batch.mesh.geometry.positions.fill(0, used * 2);
      batch.upload();
    },
  };
}
