import { Matrix, type Container } from "pixi.js";

import { geometryBatch, paint } from "./material";
import { createParticleSystem, type Particle } from "./particleSystem";
import { trails } from "./trails";
import { euler, vec, mul, rotate, add } from "./transform";

import type { EffectAsset, MeshData } from "./effectAsset";
import type { EffectNode } from "./effectInstance";
import type { Renderer, Surface } from "./effectPrefab";
import type { ParticleSystem, Vector3 } from "./particleModules";
const pixelsPerUnit = 100;
const cameraZ = -10;
const planeDistance = 100;

// ParticleSystemGeometryJob::RenderJobCommon -> 0xE9C7A0 -> 0xEB8A00.
// Non-freeform stretch with a speed term and
// a Y-only pivot. The U=0 edge starts at 2 * pivotY * sizeY along the
// 3D velocity. U=1 subtracts lengthScale * sizeY from that edge.
// The width axis uses the camera ray, so its projection can be skewed.
function stretchMatrix(
  matrix: Matrix,
  position: Vector3,
  velocity: Vector3,
  sizeX: number,
  sizeY: number,
  renderer: Renderer,
  texture: { width: number; height: number },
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
  const length =
    (-renderer.m_LengthScale * along -
      renderer.m_VelocityScale * pixelsPerUnit) /
    texture.width;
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

// View / Local billboard. Local space is projected at render time so
// already-emitted particles follow the current Animator transform.
function billboard(
  m: Matrix,
  p: Vector3,
  particle: Particle,
  r: Renderer,
  node: EffectNode,
) {
  const angle =
    r.m_RenderAlignment === 4
      ? particle.rotation - Math.atan2(particle.velocity.y, particle.velocity.x)
      : particle.rotation;
  const c = Math.cos(angle),
    s = Math.sin(angle);
  const tilt = euler(
    vec(
      (particle.rotationX * 180) / Math.PI,
      (particle.rotationY * 180) / Math.PI,
    ),
  );
  const axis = (v: Vector3) => {
    const tilted = rotate(tilt, v);
    return r.m_RenderAlignment === 2
      ? rotate(node.world.rotation, tilted)
      : tilted;
  };
  const right = mul(axis(vec(c, -s)), particle.sizeX * 100);
  const up = mul(axis(vec(s, c)), particle.sizeY * 100);
  const origin = add(
    mul(p, 100),
    add(mul(right, r.m_Pivot.x - 0.5), mul(up, r.m_Pivot.y)),
  );
  m.set(right.x, -right.y, -up.x, up.y, origin.x, -origin.y);
  return true;
}
export function attachParticleSystem(
  node: EffectNode,
  asset: EffectAsset,
  root: Container,
  system: ParticleSystem,
  renderer: Renderer,
  surface: Surface,
  meshes: MeshData[],
  births: Map<number, ReturnType<typeof vec>[]>,
  systemId?: number,
  shapeMesh?: MeshData,
  trailSurface?: Surface,
) {
  const queue = births.get(systemId ?? -1);
  const local = system.moveWithTransform === 0 && !queue;
  const drawTrails = system.TrailModule
    ? trails(
        root,
        asset,
        node,
        trailSurface ?? surface,
        renderer,
        system.TrailModule,
      )
    : undefined;
  let children: ReturnType<typeof createParticleSystem>[] = [];
  const origin = () =>
    add(
      mul(node.world.position, 1 / pixelsPerUnit),
      vec(0, 0, cameraZ + planeDistance),
    );
  const matrix = new Matrix();
  let instance: ReturnType<typeof createParticleSystem> | undefined;
  const groups = (meshes.length ? meshes : [undefined]).map((mesh) =>
    drawGroup(mesh),
  );
  return (time: number, seconds: number) => {
    if (!node.visible) {
      for (const group of groups) group([], time);
      instance = undefined;
      children = [];
      if (queue) queue.length = 0;
      drawTrails?.(time);
      return;
    }
    const project = (p: Particle) =>
      local
        ? add(origin(), rotate(node.world.rotation, p.position))
        : p.position;
    const create = (position?: Vector3) =>
      createParticleSystem(system, {
        shapeMesh,
        worldPosition: origin,
        birth(p) {
          for (const sub of system.SubModule?.subEmitters ?? [])
            if (
              sub.emitter &&
              sub.type === 0 &&
              Math.random() < sub.emitProbability
            )
              births.get(sub.emitter.$ref)?.push({ ...project(p) });
        },
        get position() {
          return position ?? (local ? vec() : origin());
        },
        get stopped() {
          return node.stopEmitting;
        },
        get scale() {
          return system.scalingMode === 0
            ? node.world.scale.x / 100
            : node.local.scale.x;
        },
        rotate: (v) => (local ? v : rotate(node.world.rotation, v)),
      });
    let live: Particle[] = [];
    if (queue) {
      for (const position of queue.splice(0)) children.push(create(position));
      for (const child of children) {
        child.advanceTime(seconds);
        live.push(...child.particles);
      }
      children = children.filter((child) => !child.finished);
    } else {
      instance ??= create();
      instance.advanceTime(seconds);
      if (instance.active) live = instance.particles;
    }
    drawTrails?.(time, live, (p) => mul(project(p), 100));
    if (
      renderer.m_RenderMode === 5 ||
      !renderer.m_Enabled ||
      node.materialVisible === false
    )
      live = [];
    // ParticleSystemSortMode: Distance, OldestInFront, YoungestInFront, Depth.
    if (renderer.m_SortMode === 1)
      live.sort(
        (a, b) =>
          Math.hypot(b.position.x, b.position.y, b.position.z - cameraZ) -
          Math.hypot(a.position.x, a.position.y, a.position.z - cameraZ),
      );
    if (renderer.m_SortMode === 2)
      live.sort((a, b) => a.normalizedAge - b.normalizedAge);
    if (renderer.m_SortMode === 3)
      live.sort((a, b) => b.normalizedAge - a.normalizedAge);
    if (renderer.m_SortMode === 4)
      live.sort((a, b) => b.position.z - a.position.z);
    groups.forEach((draw, i) =>
      draw(
        groups.length === 1
          ? live
          : live.filter((p) => Math.floor(p.meshRandom * groups.length) === i),
        time,
      ),
    );
  };
  function drawGroup(mesh?: MeshData) {
    let batch: ReturnType<typeof geometryBatch> | undefined;
    let capacity = 0;
    return (live: Particle[], time: number) => {
      if (!live.length) {
        if (batch) batch.mesh.visible = false;
        return;
      }
      if (!batch || capacity < live.length) {
        batch?.mesh.destroy();
        capacity = 2 ** Math.ceil(Math.log2(live.length));
        const unit = mesh?.indices[0] ?? new Uint32Array([0, 1, 2, 0, 2, 3]);
        const stride = mesh?.count ?? 4;
        const indices = new Uint32Array(capacity * unit.length);
        for (let i = 0; i < capacity; i++)
          for (let k = 0; k < unit.length; k++)
            indices[i * unit.length + k] = i * stride + unit[k];
        batch = geometryBatch(
          root,
          asset,
          surface,
          renderer.m_SortingOrder,
          capacity * stride,
          indices,
        );
      }
      batch.mesh.visible = true;
      const style = paint(node, surface, time);
      let j = 0;
      for (const p of live) {
        const position = local
          ? add(origin(), rotate(node.world.rotation, p.position))
          : p.position;
        const velocity = local
          ? rotate(node.world.rotation, p.velocity)
          : p.velocity;
        if (mesh) {
          const { positions, colors, uv } = mesh;
          const cs = Math.cos(p.rotation),
            sn = Math.sin(p.rotation);
          const tilt = euler(
            vec((p.rotationX * 180) / Math.PI, (p.rotationY * 180) / Math.PI),
          );
          for (let k = 0; k < mesh.count; k++) {
            const x = (positions[3 * k] + renderer.m_Pivot.x) * p.sizeX,
              y = (positions[3 * k + 1] + renderer.m_Pivot.y) * p.sizeY,
              z = (positions[3 * k + 2] + renderer.m_Pivot.z) * p.sizeZ;
            const vertex = rotate(
              tilt,
              vec(x * cs + y * sn, y * cs - x * sn, z),
            );
            const pos = mul(
              add(
                position,
                renderer.m_RenderAlignment === 2
                  ? rotate(node.world.rotation, vertex)
                  : vertex,
              ),
              100,
            );
            const c = p.color;
            batch.vertex(
              j++,
              pos,
              uv[k * 2],
              uv[k * 2 + 1],
              colors
                ? {
                    r: c.r * colors[k * 4],
                    g: c.g * colors[k * 4 + 1],
                    b: c.b * colors[k * 4 + 2],
                    a: c.a * colors[k * 4 + 3],
                  }
                : c,
              style,
              renderer.m_UseCustomVertexStreams ? p.custom : undefined,
              mesh.normals?.[k * 3 + 2],
            );
          }
          continue;
        }
        if (renderer.m_RenderMode === 1) {
          if (
            !stretchMatrix(
              matrix,
              position,
              velocity,
              p.sizeX,
              p.sizeY,
              renderer,
              { width: 1, height: 1 },
            )
          )
            continue;
        } else billboard(matrix, position, p, renderer, node);
        for (let i = 0; i < 4; i++) {
          const right = i === 1 || i === 2,
            top = i < 2;
          const flipX = p.meshRandom < renderer.m_Flip.x,
            flipY = (p.meshRandom * 157) % 1 < renderer.m_Flip.y;
          const u = right !== flipX ? 1 : 0,
            v = top !== flipY ? 1 : 0;
          const pos = vec(
            matrix.tx +
              matrix.a * (right ? 1 : 0) +
              matrix.c * (top ? -0.5 : 0.5),
            -(
              matrix.ty +
              matrix.b * (right ? 1 : 0) +
              matrix.d * (top ? -0.5 : 0.5)
            ),
          );
          const uv = system.UVModule;
          const tu = uv ? (u + (p.frame % uv.tilesX)) / uv.tilesX : u;
          const tv = uv
            ? 1 - (Math.floor(p.frame / uv.tilesX) + 1 - v) / uv.tilesY
            : v;
          batch.vertex(
            j++,
            pos,
            tu,
            tv,
            p.color,
            style,
            renderer.m_UseCustomVertexStreams ? p.custom : undefined,
          );
        }
      }
      batch.mesh.geometry.positions.fill(0, j * 2);
      batch.upload();
    };
  }
}
