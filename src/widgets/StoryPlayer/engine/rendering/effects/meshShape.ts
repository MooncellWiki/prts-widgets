import { vec, normalize, mul, add, cross } from "./transform";

import type { MeshData } from "./effectAsset";

// ShapeModule::Start (0xF0F89A): vertex, edge or triangle placement.
export function meshShape(mesh: MeshData, mode: number) {
  const get = (i: number) =>
    vec(
      mesh.positions[3 * i],
      mesh.positions[3 * i + 1],
      mesh.positions[3 * i + 2],
    );
  const indices = mesh.indices[0];
  const k = 3 * Math.floor(Math.random() * Math.floor(indices.length / 3));
  const a = get(indices[k]),
    b = get(indices[k + 1]),
    c = get(indices[k + 2]);
  const ab = add(b, mul(a, -1)),
    ac = add(c, mul(a, -1));
  const r = Math.sqrt(Math.random()),
    s = Math.random();
  const position =
    mode === 0
      ? get(Math.floor(Math.random() * mesh.count))
      : mode === 1
        ? add(a, mul(ab, s))
        : add(a, add(mul(ab, r * (1 - s)), mul(ac, r * s)));
  return { position, direction: normalize(cross(ab, ac)) };
}
