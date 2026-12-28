import { STORY_WIDTH } from "../../types";
import { setSceneDepth } from "../core/LayerGraph";

import { proceduralBoundsCenter } from "./particleBounds";
import {
  cameraZ,
  pixelsPerUnit,
  planeDistance,
  type ParticleFrame,
} from "./particleEmitter";
import {
  particleCapacity,
  type ParticleSystem,
  type Vector3,
} from "./particleModules";
import { prewarmBurstPadding, supportsProcedural } from "./particleProcedural";
import { sortParticles } from "./particleSort";
import { packParticleStreams } from "./particleStreams";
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

import type { MeshData } from "./effectAsset";
import type { Renderer } from "./effectPrefab";
import type { geometryBatch, Style } from "./material";
import type { Particle } from "./particleSystem";

type Batch = ReturnType<typeof geometryBatch>;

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
> &
  Partial<
    Pick<
      Renderer,
      "m_VelocityScale" | "m_UseCustomVertexStreams" | "m_VertexStreams"
    >
  >;
interface QuadBatch {
  batch: Batch;
  renderer: ParticleRenderer;
  style: Style;
  sizeScale: Vector3;
  firstUV: (particle: Particle) => FlipUV;
  uv: ParticleSystem["UVModule"];
}

const nearClip = Math.fround(0.3);

// ParticleSystemRenderer::Sort (0xABD820) uses the same depth key for
// Distance and Depth with an orthographic camera. The camera position
// and view axis both use the inverse emitter transform in local simulation.
function drawOrder(
  particles: readonly Particle[],
  mode: number,
  toSimulation: ((v: Vector3) => Vector3) | undefined,
  offset: Vector3,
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
  if (toSimulation) {
    const view = toSimulation(axis);
    const length = Math.hypot(view.x, view.y, view.z);
    axis = length > 1e-15 ? mul(view, 1 / length) : vec(0, 0, -1);
    fromCamera = toSimulation(add(fromCamera, offset));
  }
  // Unity compares the unsigned bits of negative float depths. Use their
  // magnitudes, retaining ties after adding the near-plane offset (0x30DFA0).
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
  if ((x === 0 || x === 1) && (y === 0 || y === 1)) {
    const uv = { u: x, v: 1 - y };
    return { firstUV: () => uv };
  }
  const flips = new WeakMap<Particle, FlipUV>();
  return {
    // Prepare once, even if rendering this frame is skipped or repeated.
    prepare(particles: readonly Particle[]) {
      for (const p of particles)
        if (p.alive && !flips.has(p))
          flips.set(p, {
            u: Math.random() < x ? 1 : 0,
            v: Math.random() < y ? 0 : 1,
          });
    },
    firstUV: (p: Particle) => flips.get(p)!,
  };
}

function writeQuad(
  { batch, style, firstUV, uv, renderer }: QuadBatch,
  first: number,
  particle: Particle,
  a: Vector3,
  b: Vector3,
  c: Vector3,
  d: Vector3,
) {
  const { u, v } = firstUV(particle);
  const { color, frame } = particle;
  const columns = uv?.tilesX ?? 1;
  const rows = uv?.tilesY ?? 1;
  const x = frame % columns;
  const y = rows - 1 - Math.floor(frame / columns);
  const u0 = (x + u) / columns,
    u1 = (x + 1 - u) / columns;
  const v0 = (y + v) / rows,
    v1 = (y + 1 - v) / rows;
  const extra = packParticleStreams(renderer, particle.custom);
  batch.vertex(first, a, u0, v0, color, style, extra);
  batch.vertex(first + 1, b, u1, v0, color, style, extra);
  batch.vertex(first + 2, c, u1, v1, color, style, extra);
  batch.vertex(first + 3, d, u0, v1, color, style, extra);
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
  const length =
    renderer.m_LengthScale * along * sizeScale.x +
    pixelsPerUnit * (renderer.m_VelocityScale ?? 0);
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
  velocity?: Vector3,
) {
  const { renderer, sizeScale } = quads;
  const { sizeX, sizeY, rotationX, rotationY } = particle;
  const z =
    particle.rotation - (velocity ? Math.atan2(velocity.y, velocity.x) : 0);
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

// All 2801 particle meshes have one submesh. Keep vertices and indices
// in particle sort order even when adjacent particles pick different meshes.
function writeMesh(
  quads: QuadBatch,
  first: number,
  p: Particle,
  mesh: MeshData,
  position: Vector3,
  rotation: Quaternion | undefined,
  sizeScale: Vector3,
) {
  const { batch, style, renderer, uv: sheet } = quads;
  const pivot = renderer.m_Pivot;
  const { positions, uv, colors, normals } = mesh;
  const spin = eulerRadians(vec(-p.rotationX, -p.rotationY, -p.rotation));
  const orient = (v: Vector3) => {
    const turned = rotate(spin, v);
    return rotation ? rotate(rotation, turned) : turned;
  };
  const columns = sheet?.tilesX ?? 1,
    rows = sheet?.tilesY ?? 1;
  const x = p.frame % columns,
    y = rows - 1 - Math.floor(p.frame / columns);
  const sampleUV2 = renderer.m_VertexStreams?.includes(5);
  const packed = sampleUV2
    ? undefined
    : packParticleStreams(renderer, p.custom);
  for (let i = 0; i < mesh.count; i++) {
    const j = 3 * i,
      k = 4 * i;
    const local = vec(
      (positions[j] + pivot.x) * p.sizeX,
      (positions[j + 1] + pivot.y) * p.sizeY,
      (positions[j + 2] + pivot.z) * (p.sizeZ ?? p.sizeX),
    );
    const vertex = add(position, scale(orient(local), sizeScale));
    const color = colors
      ? {
          r: p.color.r * colors[k],
          g: p.color.g * colors[k + 1],
          b: p.color.b * colors[k + 2],
          a: p.color.a * colors[k + 3],
        }
      : p.color;
    const normal =
      normals && orient(vec(normals[j], normals[j + 1], normals[j + 2]));
    batch.vertex(
      first + i,
      mul(vertex, pixelsPerUnit),
      (uv[2 * i] + x) / columns,
      (uv[2 * i + 1] + y) / rows,
      color,
      style,
      sampleUV2 ? packParticleStreams(renderer, p.custom, mesh.uv2, i) : packed,
      normal?.z,
    );
  }
}

// Allocate one fixed batch before the scene attaches its renderers, even for
// delayed bursts. Only the simulation restarts when the Animator reactivates it.
export function createParticleRenderer(
  frame: ParticleFrame,
  renderer: ParticleRenderer,
  meshes: MeshData[] = [],
  part = 0,
) {
  const { node, system, origin, toLocalVector, toWorldVector } = frame;
  const local = system.moveWithTransform === 0;
  const fixedCenter = frame.linked ? undefined : proceduralBoundsCenter(system);
  // PrepareForRender (0xABB770) forces Local alignment for a directional
  // Shape, even when the renderer specifies View and simulation is in World.
  const localBillboard =
    renderer.m_RenderAlignment === 2 || system.ShapeModule?.alignToDirection;
  const { firstUV, prepare } = quadUVs(renderer.m_Flip);
  const variants =
    meshes.length > 1 ? new WeakMap<Particle, MeshData>() : undefined;
  const meshFor = (p: Particle) => variants?.get(p) ?? meshes[0];
  const partIndices = (mesh: MeshData) =>
    mesh.indices[Math.min(mesh.indices.length - 1, part)];
  const prepareFrame =
    prepare || variants
      ? () => {
          prepare?.(frame.particles);
          if (variants)
            for (const p of frame.particles)
              if (p.alive && !variants.has(p))
                variants.set(
                  p,
                  meshes[Math.floor(Math.random() * meshes.length)],
                );
        }
      : undefined;
  // A serialized limit is a simulation budget, not a draw size. Some
  // looping systems allow 10 million particles but only emit two per second.
  const capacity = frame.linked
    ? system.InitialModule.maxNumParticles
    : particleCapacity(system) +
      (supportsProcedural(system) ? prewarmBurstPadding(system) : 0);
  let quadsAllocated = meshes.length ? 0 : Math.min(32, Math.max(1, capacity));
  const indices = new Uint32Array(meshes.length ? 3 : quadsAllocated * 6);
  function indexQuads(buffer: Uint32Array) {
    for (let i = 0; i < quadsAllocated; i++) {
      const v = 4 * i;
      buffer.set([v, v + 1, v + 2, v, v + 2, v + 3], 6 * i);
    }
  }
  indexQuads(indices);
  return {
    vertexCount: meshes.length ? 1 : quadsAllocated * 4,
    indices,
    prepare: prepareFrame,
    draw(batch: Batch, style: Style) {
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
        uv: system.UVModule,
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
      const particles = drawOrder(
        frame.particles,
        renderer.m_SortMode,
        local ? toLocalVector : undefined,
        offset,
      );
      let meshIndices: Uint32Array | undefined;
      let written = 0;
      if (meshes.length) {
        let vertices = 0,
          indices = 0;
        for (const p of particles) {
          if (!p.alive) continue;
          const mesh = meshFor(p);
          vertices += mesh.count;
          indices += partIndices(mesh).length;
        }
        if (!indices) {
          batch.mesh.visible = false;
          return;
        }
        meshIndices = batch.reserve(vertices, indices);
      } else if (frame.liveCount > quadsAllocated) {
        // Keep the scene leaf and grow only when this frame needs more slots.
        quadsAllocated = 2 ** Math.ceil(Math.log2(frame.liveCount));
        indexQuads(batch.reserve(quadsAllocated * 4, quadsAllocated * 6));
        batch.mesh.geometry.getIndex().update();
      }
      for (const p of particles) {
        if (!p.alive) continue;
        if (!fixedCenter) {
          // Dynamic UpdateBounds (0xAD837B) uses the initial X size for tails.
          include(p.position);
          if (renderer.m_RenderMode === 1) {
            const length =
              renderer.m_LengthScale * p.startSizeX +
              (renderer.m_VelocityScale ?? 0) *
                Math.hypot(p.velocity.x, p.velocity.y, p.velocity.z);
            include(add(p.position, mul(normalize(p.velocity), -length)));
          }
        }
        const position = toWorld(p.position);
        if (meshIndices) {
          const mesh = meshFor(p);
          writeMesh(quads, used, p, mesh, position, billboardRotation, s);
          for (const index of partIndices(mesh))
            meshIndices[written++] = used + index;
          used += mesh.count;
          continue;
        }
        if (renderer.m_RenderMode === 1) {
          const velocity = local ? toWorldVector(p.velocity) : p.velocity;
          if (!stretchQuad(quads, used, p, position, velocity)) continue;
        } else {
          billboardQuad(
            quads,
            used,
            p,
            position,
            billboardRotation,
            renderer.m_RenderAlignment === 4
              ? local
                ? toWorldVector(p.velocity)
                : p.velocity
              : undefined,
          );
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
      if (meshIndices) batch.mesh.geometry.getIndex().update();
      batch.upload(style);
    },
  };
}
