import { STORY_WIDTH } from "../../types";
import { setSceneDepth } from "../core/LayerGraph";

import { proceduralBoundsCenter } from "./particleBounds";
import {
  cameraZ,
  pixelsPerUnit,
  planeDistance,
  type ParticleFrame,
} from "./particleEmitter";
import { particleReciprocal } from "./particleLifetime";
import { particleCapacity, type Vector3 } from "./particleModules";
import { flipSamples } from "./particleRandom";
import { sortParticles } from "./particleSort";
import {
  add,
  eulerRadians,
  mul,
  normalize,
  rotate,
  scale,
  vec,
  type Quaternion,
} from "./transform";

import type { Renderer } from "./effectPrefab";
import type { geometryBatch, paint } from "./material";
import type { Particle } from "./particleSystem";

type Batch = ReturnType<typeof geometryBatch>;
type Style = ReturnType<typeof paint>;
type FlipUV = { u: number; v: number };
type ParticleRenderer = Pick<
  Renderer,
  | "m_Pivot"
  | "m_Flip"
  | "m_LengthScale"
  | "m_RenderMode"
  | "m_RenderAlignment"
  | "m_SortMode"
  | "m_SortingFudge"
  | "m_MinParticleSize"
  | "m_MaxParticleSize"
>;
interface QuadBatch {
  batch: Batch;
  renderer: ParticleRenderer;
  style: Style;
  sizeScale: Vector3;
  firstUV: (particle: Particle) => FlipUV;
  sheet?: { columns: number; width: number; height: number };
}

const nearClip = Math.fround(0.3);

// ParticleSystemRenderer::Sort (0xABD820) uses the same depth key for
// Distance and Depth with an orthographic camera. The camera position
// and view axis both use the inverse emitter transform in local simulation.
function drawOrder(
  particles: readonly Particle[],
  mode: number,
  createSortInverse: (() => (v: Vector3) => Vector3) | undefined,
  translation: Vector3,
) {
  if (!mode || particles.length < 2) return particles;
  const f32 = Math.fround;
  if (mode === 2 || mode === 3) {
    // OldestInFront and YoungestInFront compare time left, not age fractions.
    const sign = mode === 2 ? 1 : -1;
    return sortParticles(
      particles,
      (p) => (sign * f32(100 - p.agePercent)) / p.inverseLifetime,
    );
  }

  let axis = vec(0, 0, 1);
  let fromCamera = vec(0, 0, -cameraZ);
  if (createSortInverse) {
    const toLocal = createSortInverse();
    const view = toLocal(axis);
    const lengthSq = f32(view.x * view.x + view.y * view.y + view.z * view.z);
    axis =
      lengthSq > f32(1e-30)
        ? mul(view, 1 / Math.sqrt(lengthSq))
        : vec(0, 0, -1);
    // Sort negates the dot product of the local view axis with v59 (the camera
    // position in local space) plus the near plane. Since axis = -v75 here,
    // projecting L^-1 * (translation - cameraWorld) gives the matching offset.
    fromCamera = toLocal(add(translation, fromCamera));
  }
  // Native computes min(dot(v75, pos - v59) + near, -1e-6f) and sorts ascending
  // (0xABDDE3–0xABDE89). Our key is its negation, max(1e-6f, ...), sorted descending.
  const depth = ({ x, y, z }: Vector3) => {
    const xy = f32(f32(axis.x * x) + f32(axis.y * y));
    return f32(xy + f32(axis.z * z));
  };
  const originDepth = f32(depth(fromCamera) - nearClip);
  return sortParticles(particles, (p) =>
    Math.max(1e-6, depth(p.position) + originDepth),
  );
}

// Both quad jobs use the same per-particle UV flips (0xED1170 -> 0xED1490).
// Surviving particles can change buffer slots, so retain the choice by identity.
function quadUVs({ x, y }: Vector3 = vec()) {
  // PrepareForRender (0xABBE66) tests every nonzero flip. Random01 can
  // equal 1, and both comparisons in 0xED1170 are strict (cmpltps).
  if (x === 0 && y === 0) {
    const uv = { u: 0, v: 1 };
    return { firstUV: () => uv };
  }
  const flips = new WeakMap<Particle, FlipUV>();
  // A visible prewarmed system can draw before the first advanceTime.
  function firstUV(p: Particle) {
    let uv = flips.get(p);
    if (!uv) {
      const { u, v } = flipSamples(p.seed);
      uv = { u: u < x ? 1 : 0, v: v < y ? 0 : 1 };
      flips.set(p, uv);
    }
    return uv;
  }
  return {
    // Prepare once, even if rendering this frame is skipped or repeated.
    prepare(particles: readonly Particle[]) {
      for (const p of particles) if (p.alive) firstUV(p);
    },
    firstUV,
  };
}

function writeQuad(
  { batch, style, firstUV, sheet }: QuadBatch,
  first: number,
  particle: Particle,
  a: Vector3,
  b: Vector3,
  c: Vector3,
  d: Vector3,
) {
  const { u, v } = firstUV(particle);
  const { color } = particle;
  let left = 0,
    right = 1,
    bottom = 0,
    top = 1;
  if (sheet) {
    // 0xED0B10 floors the tile and row independently. At seven columns
    // the refined reciprocal times seven is just below one.
    const f32 = Math.fround;
    const { columns, width, height } = sheet;
    const row = Math.floor(f32(particle.framePosition * width));
    left = f32((particle.frame - row * columns) * width);
    right = f32(left + width);
    bottom = f32(f32(1 - height) - f32(row * height));
    top = f32(bottom + height);
  }
  const u0 = u ? right : left,
    u1 = u ? left : right;
  const v0 = v ? top : bottom,
    v1 = v ? bottom : top;
  batch.vertex(first, a, u0, v0, color, style);
  batch.vertex(first + 1, b, u1, v0, color, style);
  batch.vertex(first + 2, c, u1, v1, color, style);
  batch.vertex(first + 3, d, u0, v1, color, style);
}

// ParticleSystemGeometryJob::RenderJobCommon -> 0xE9C7A0 -> 0xEB8A00.
// Non-freeform stretch with zero velocity scale. Before UV flips,
// the U=0 edge starts at 2 * pivotY * sizeY along the
// 3D velocity. U=1 subtracts lengthScale * sizeY * scaleX from that edge.
// The width axis uses the camera ray, so its projection can be skewed.
function stretchQuad(
  quads: QuadBatch,
  first: number,
  particle: Particle,
  position: Vector3,
  velocity: Vector3,
) {
  const { renderer, sizeScale } = quads;
  const { sizeX, sizeY } = particle;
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
  // 0xEB8A00 takes the cross product of the two end positions. Mirroring
  // the signed length also reverses the width axis and its pivot.
  const length = renderer.m_LengthScale * along * sizeScale.x;
  // Only the width is limited. Both pivots precede the emitter's axis scales.
  const limit = billboardScale(renderer, particle, sizeScale.x);
  const halfWidth =
    (Math.sign(length) * pixelsPerUnit * sizeX * limit) / (2 * sideLength);
  const crossPivot = -2 * renderer.m_Pivot.x * halfWidth;
  const x0 = pixelsPerUnit * x + pivot * vx + crossPivot * sideX;
  const y0 = pixelsPerUnit * y + pivot * vy + crossPivot * sideY;
  const x1 = x0 - length * vx;
  const y1 = y0 - length * vy;
  const sx = halfWidth * sideX * sizeScale.x;
  const sy = halfWidth * sideY * sizeScale.y;
  writeQuad(
    quads,
    first,
    particle,
    vec(x0 - sx, y0 - sy),
    vec(x1 - sx, y1 - sy),
    vec(x1 + sx, y1 + sy),
    vec(x0 + sx, y0 + sy),
  );
  return true;
}

// PrepareForRender (0xABB770) converts the orthographic camera width
// (0x2F0E10) to particle units. The billboard job limits the larger axis.
function billboardScale(
  { m_MinParticleSize = 0, m_MaxParticleSize = -1 }: ParticleRenderer,
  { sizeX, sizeY, agePercent }: Particle,
  scaleX: number,
) {
  // 0xEA8E10, 0xEA4C10 and 0xE9C7A0 mask the half extents at 100%.
  // Keep the particle's slot and bounds through its last simulation step.
  if (agePercent >= 100) return 0;
  // Both quad jobs floor the reference size (RVA 0x1761590), keeping
  // the original dimensions for the vertices and pivot.
  const reference = Math.max(sizeX, sizeY, 1e-6);
  const width = STORY_WIDTH / (pixelsPerUnit * Math.max(scaleX, 1e-5));
  const min = m_MinParticleSize * width;
  const max = m_MaxParticleSize < 0 ? Infinity : m_MaxParticleSize * width;
  return Math.min(max, Math.max(min, reference)) / reference;
}

// View faces the camera. Local rotates the quad with the emitter, independently
// of whether the particle's position is simulated in local or world space.
function billboardQuad(
  quads: QuadBatch,
  first: number,
  particle: Particle,
  position: Vector3,
  rotation: Quaternion | undefined,
) {
  const { renderer, sizeScale } = quads;
  const { sizeX, sizeY, rotationX, rotationY, rotation: z } = particle;
  // RenderJobCommon -> 0xEA4C10 -> 0xEB7310. Apply negative Z, X, Y
  // angles before the Local emitter rotation and the projected axis scales.
  const spin =
    rotationX || rotationY || z
      ? eulerRadians(vec(-rotationX, -rotationY, -z))
      : undefined;
  const axis = (v: Vector3) => {
    const oriented = spin ? rotate(spin, v) : v;
    return scale(rotation ? rotate(rotation, oriented) : oriented, sizeScale);
  };
  const right = mul(axis(vec(1)), sizeX * pixelsPerUnit);
  const up = mul(axis(vec(0, 1)), sizeY * pixelsPerUnit);
  // 0xEA8E10 offsets the center using the original dimensions, including
  // sizeX along the normal. Only the edges scale with the screen limits.
  const pivot = renderer.m_Pivot;
  let center = add(
    mul(position, pixelsPerUnit),
    add(mul(right, pivot.x), mul(up, pivot.y)),
  );
  if (pivot.z) {
    const normal = axis(vec(0, 0, 1));
    center = add(center, mul(normal, pivot.z * sizeX * pixelsPerUnit));
  }
  const half = billboardScale(renderer, particle, sizeScale.x) / 2;
  const leftEdge = add(center, mul(right, -half));
  const rightEdge = add(center, mul(right, half));
  const top = mul(up, half);
  const bottom = mul(up, -half);
  writeQuad(
    quads,
    first,
    particle,
    add(leftEdge, top),
    add(rightEdge, top),
    add(rightEdge, bottom),
    add(leftEdge, bottom),
  );
}

function quadIndices(count: number) {
  const indices = new Uint32Array(count * 6);
  for (let i = 0; i < count; i++) {
    const v = 4 * i;
    indices.set([v, v + 1, v + 2, v, v + 2, v + 3], 6 * i);
  }
  return indices;
}

// Allocate one batch before the scene attaches its renderers, even for
// delayed bursts. Only the simulation restarts when the Animator reactivates it.
export function createParticleRenderer(
  frame: ParticleFrame,
  renderer: ParticleRenderer,
) {
  const { node, system, origin, sortInverse, toWorldVector } = frame;
  const local = system.moveWithTransform === 0;
  const fixedCenter = proceduralBoundsCenter(system);
  // PrepareForRender (0xABB770) forces Local alignment for a directional
  // Shape, even when the renderer specifies View and simulation is in World.
  const localBillboard =
    renderer.m_RenderAlignment === 2 || system.ShapeModule?.alignToDirection;
  const { firstUV, prepare } = quadUVs(renderer.m_Flip);
  const uv = system.UVModule;
  const sheet = uv && {
    columns: uv.tilesX,
    width: particleReciprocal(uv.tilesX),
    height: particleReciprocal(uv.tilesY),
  };
  const count = Math.max(particleCapacity(system), frame.particles.length);
  return {
    vertexCount: count * 4,
    indices: quadIndices(count),
    prepare: prepare && (() => prepare(frame.particles)),
    draw(batch: Batch, style: Style) {
      // A delayed prewarm can fold the entire rate group into a full burst
      // (0xAD5BF0). FindMinMax can miss jumps, so use the actual slot count.
      const slots = frame.particles.length;
      if (slots * 6 > batch.mesh.geometry.indices.length)
        batch.resize(slots * 4, quadIndices(slots));
      const { rotation } = node.world;
      const billboardRotation = localBillboard ? rotation : undefined;
      const offset = origin();
      const s = frame.sizeScale;
      const toWorld = (v: Vector3) =>
        local ? add(offset, toWorldVector(v)) : v;
      // PrepareForRender (0xABB770). The quad jobs (0xE9C7A0, 0xEA8E10)
      // apply the X/Z scales to the projected horizontal/vertical axes.
      const quads = {
        batch,
        renderer,
        style,
        firstUV,
        sheet,
        sizeScale: vec(s.x, s.z, s.y),
      };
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
      // AlignCanvasRectTransformWithCamera (0xC54F30) places EffectCanvas
      // at cameraZ + planeDistance. SetMatrices (0xABD2C0) receives that
      // parent translation in the same world matrix used for the vertices.
      const particles = drawOrder(
        frame.particles,
        renderer.m_SortMode,
        local ? sortInverse : undefined,
        offset,
      );
      // PrepareForRenderThreaded sorts indices first (0xABBF92), then
      // updates UVs in simulation slot order (0xABBFBD).
      frame.prepareForRender();
      for (const p of particles) {
        if (!p.alive) continue;
        if (!fixedCenter) {
          // Dynamic UpdateBounds (0xAD837B) uses the initial X size for tails.
          include(p.position);
          if (renderer.m_RenderMode === 1) {
            const length = renderer.m_LengthScale * p.startSizeX;
            include(add(p.position, mul(normalize(p.velocity), -length)));
          }
        }
        const position = toWorld(p.position);
        if (renderer.m_RenderMode === 1) {
          const velocity = local ? toWorldVector(p.velocity) : p.velocity;
          if (!stretchQuad(quads, used, p, position, velocity)) continue;
        } else {
          billboardQuad(quads, used, p, position, billboardRotation);
        }
        used += 4;
      }
      batch.mesh.visible = used > 0;
      if (!used) return;
      // CalculateWorldBounds (0xAC8410) transforms the completed AABB.
      const center = toWorld(fixedCenter ?? mul(add(min, max), 0.5));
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
