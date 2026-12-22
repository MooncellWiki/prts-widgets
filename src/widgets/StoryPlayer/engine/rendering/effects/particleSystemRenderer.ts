import { STORY_WIDTH } from "../../types";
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
  | "m_Pivot"
  | "m_LengthScale"
  | "m_RenderMode"
  | "m_RenderAlignment"
  | "m_SortingFudge"
  | "m_MinParticleSize"
  | "m_MaxParticleSize"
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

// PrepareForRender (0xABB770) converts the orthographic camera width
// (0x2F0E10) to particle units. The billboard job limits the larger axis.
function billboardScale(
  { m_MinParticleSize = 0, m_MaxParticleSize = -1 }: ParticleRenderer,
  size: number,
  scaleX: number,
) {
  if (size <= 0) return 1;
  const width = STORY_WIDTH / (pixelsPerUnit * Math.max(scaleX, 1e-5));
  const min = m_MinParticleSize * width;
  const max = m_MaxParticleSize < 0 ? Infinity : m_MaxParticleSize * width;
  return Math.min(max, Math.max(min, size)) / size;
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
  const local = renderer.m_RenderAlignment === 2;
  const axis = (v: Vector3) =>
    scale(local ? rotate(rotation, v) : v, sizeScale);
  const right = mul(axis(vec(c, -s)), sizeX * pixelsPerUnit);
  const up = mul(axis(vec(s, c)), sizeY * pixelsPerUnit);
  // 0xEA8E10 offsets the center using the original dimensions, including
  // sizeX along the normal. Only the edges scale with the screen limits.
  const pivot = renderer.m_Pivot;
  let center = add(
    mul(position, pixelsPerUnit),
    add(mul(right, pivot.x), mul(up, pivot.y)),
  );
  if (pivot.z) {
    const normal = axis(vec(0, 0, local ? 1 : -1));
    center = add(center, mul(normal, pivot.z * sizeX * pixelsPerUnit));
  }
  const half =
    billboardScale(renderer, Math.max(sizeX, sizeY), sizeScale.x) / 2;
  const leftEdge = add(center, mul(right, -half));
  const rightEdge = add(center, mul(right, half));
  const top = mul(up, half);
  const bottom = mul(up, -half);
  batch.vertex(first, add(leftEdge, top), 0, 1, color, style);
  batch.vertex(first + 1, add(rightEdge, top), 1, 1, color, style);
  batch.vertex(first + 2, add(rightEdge, bottom), 1, 0, color, style);
  batch.vertex(first + 3, add(leftEdge, bottom), 0, 0, color, style);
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
  // UpdateLocalToWorldMatrixAndScales (0xAD9400), scalingMode=Local.
  // Apply the emitter's own scale at birth for world shapes and at draw
  // time for local particles. Neither inherits the parent's scale.
  const toWorldVector = (v: Vector3) =>
    rotate(node.world.rotation, scale(v, node.local.scale));
  const emitter = () => ({
    position: local ? vec() : origin(),
    transformVector: (v: Vector3) => (local ? v : toWorldVector(v)),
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
      const s = node.local.scale;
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
      // AddAsRenderNode (0xAB69B0) passes sortingFudge to the orthographic
      // sorter (0x3293C0). Web depth increases away from the camera.
      const depth =
        center.z - cameraZ - planeDistance + (renderer.m_SortingFudge ?? 0);
      setSceneDepth(batch.mesh, depth * pixelsPerUnit);
      // Collapse unused triangles so expired particles leave no stale quads.
      batch.mesh.geometry.positions.fill(0, used * 2);
      batch.upload();
    },
  };
}
