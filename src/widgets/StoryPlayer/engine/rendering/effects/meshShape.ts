import { add, cross, mul, normalize, vec } from "./transform";

import type { MeshData } from "./effectAsset";
import type { ParticleSystem } from "./particleModules";

type SourceMesh = Pick<
  MeshData,
  "positions" | "count" | "indices" | "colors"
> & { uv?: Float32Array };
export interface MeshShape {
  source: SourceMesh;
  normals: Float32Array;
  mode: number;
  indices: number[];
  cumulative: number[];
}

function get(values: Float32Array, i: number) {
  return vec(values[i * 3], values[i * 3 + 1], values[i * 3 + 2]);
}

// ShapeModule::Start (2801 0xF0F89A) selects vertices, edges or faces.
// Web approximation: sample unique edges by length and triangles by area.
// The distribution is immutable and shared across instances of the prefab.
export function prepareMeshShape(
  source: SourceMesh,
  normals: Float32Array,
  mode: number,
): MeshShape {
  const { positions, count } = source;
  if (!count || positions.length !== 3 * count || normals.length !== 3 * count)
    throw new Error("Invalid particle shape mesh");
  const indices: number[] = [];
  const cumulative: number[] = [];
  const shape = { source, normals, mode, indices, cumulative };
  if (mode === 0) return shape;
  if (mode !== 1 && mode !== 2)
    throw new Error("Invalid particle shape mesh placement");
  const edges = new Set<number>();
  let total = 0;
  function edge(i: number, j: number) {
    const key = Math.min(i, j) * count + Math.max(i, j);
    if (edges.has(key)) return;
    edges.add(key);
    const diff = add(get(positions, i), mul(get(positions, j), -1));
    const length = Math.hypot(diff.x, diff.y, diff.z);
    if (!length) return;
    indices.push(i, j);
    total += length;
    cumulative.push(total);
  }
  for (const part of source.indices) {
    if (part.length % 3 || part.some((i) => i >= count))
      throw new Error("Invalid particle shape indices");
    for (let offset = 0; offset < part.length; offset += 3) {
      const i = part[offset],
        j = part[offset + 1],
        k = part[offset + 2];
      if (mode === 1) {
        edge(i, j);
        edge(j, k);
        edge(k, i);
      } else {
        const minusA = mul(get(positions, i), -1);
        const normal = cross(
          add(get(positions, j), minusA),
          add(get(positions, k), minusA),
        );
        const area = Math.hypot(normal.x, normal.y, normal.z);
        if (!area) continue;
        indices.push(i, j, k);
        total += area;
        cumulative.push(total);
      }
    }
  }
  if (!(total > 0) || !Number.isFinite(total))
    throw new Error("Degenerate particle shape mesh");
  return shape;
}

export function sampleMesh(
  mesh: MeshShape,
  useColors: boolean,
  shape?: ParticleSystem["ShapeModule"],
) {
  const { source, normals, mode, indices, cumulative } = mesh;
  let i: number,
    j: number,
    k: number,
    u = 0,
    v = 0;
  if (mode === 0) {
    i = j = k = Math.floor(Math.random() * source.count);
  } else {
    let left = 0,
      right = cumulative.length - 1;
    const target = Math.random() * cumulative[right];
    while (left < right) {
      const mid = (left + right) >>> 1;
      if (target < cumulative[mid]) right = mid;
      else left = mid + 1;
    }
    const index = left * (mode + 1);
    i = indices[index];
    j = indices[index + 1];
    if (mode === 1) {
      k = j;
      u = Math.random();
    } else {
      k = indices[index + 2];
      const r = Math.sqrt(Math.random());
      v = r * Math.random();
      u = r - v;
    }
  }
  const w = 1 - u - v;
  const blend = (data: Float32Array, n: number, stride = 3) =>
    w * data[i * stride + n] +
    u * data[j * stride + n] +
    v * data[k * stride + n];
  const vector = (data: Float32Array) =>
    vec(blend(data, 0), blend(data, 1), blend(data, 2));
  const colors = useColors && source.colors;
  // The textured AVG mesh uses UV0, point sampling and a red-channel
  // cutoff. Interpolate UV in the chosen triangle before the V flip.
  let alpha = 1,
    clipped = false;
  if (shape?.m_Texture) {
    const pixels = shape.texturePixels;
    if (!pixels || !source.uv) throw new Error("Missing shape texture or UV0");
    const { width, height, data } = pixels;
    const pixel = (t: number, n: number) =>
      Math.min(n - 1, Math.max(0, Math.floor(t * n)));
    const x = pixel(blend(source.uv, 0, 2), width);
    const y = pixel(1 - blend(source.uv, 1, 2), height);
    const at = 4 * (y * width + x);
    clipped = data[at] / 255 < (shape.m_TextureClipThreshold ?? 0);
    if (shape.m_TextureAlphaAffectsParticles) alpha = data[at + 3] / 255;
  }
  return {
    position: vector(source.positions),
    direction: normalize(vector(normals)),
    ...(clipped ? { clipped } : {}),
    color: colors
      ? {
          r: blend(colors, 0, 4),
          g: blend(colors, 1, 4),
          b: blend(colors, 2, 4),
          a: blend(colors, 3, 4) * alpha,
        }
      : shape?.m_TextureAlphaAffectsParticles
        ? { r: 1, g: 1, b: 1, a: alpha }
        : undefined,
  };
}
