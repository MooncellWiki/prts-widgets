import type { Vector3 } from "./particleModules";

export interface Quaternion extends Vector3 {
  w: number;
}
export interface Pose {
  position: Vector3;
  rotation: Quaternion;
  scale: Vector3;
}
export const vec = (x = 0, y = 0, z = 0) => ({ x, y, z });
export function add(a: Vector3, b: Vector3) {
  return vec(a.x + b.x, a.y + b.y, a.z + b.z);
}
export function mul(v: Vector3, s: number) {
  return vec(v.x * s, v.y * s, v.z * s);
}
export function scale(v: Vector3, s: Vector3) {
  return vec(v.x * s.x, v.y * s.y, v.z * s.z);
}
export function normalize(v: Vector3) {
  return mul(v, 1 / (Math.hypot(v.x, v.y, v.z) || 1));
}
export function cross(a: Vector3, b: Vector3) {
  return vec(
    a.y * b.z - a.z * b.y,
    a.z * b.x - a.x * b.z,
    a.x * b.y - a.y * b.x,
  );
}
export function rotate(q: Quaternion, v: Vector3) {
  const t = mul(cross(q, v), 2);
  return add(add(v, mul(t, q.w)), cross(q, t));
}
export function compose(a: Quaternion, b: Quaternion): Quaternion {
  const v = add(add(mul(a, b.w), mul(b, a.w)), cross(a, b));
  return { ...v, w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z };
}
// Unity Quaternion.Euler applies Z, X, Y in that order.
export function euler(degrees: Vector3): Quaternion {
  return eulerRadians(mul(degrees, Math.PI / 180));
}
export function eulerRadians({ x, y, z }: Vector3): Quaternion {
  return compose(
    { ...vec(0, Math.sin(y / 2)), w: Math.cos(y / 2) },
    compose(
      { ...vec(Math.sin(x / 2)), w: Math.cos(x / 2) },
      { ...vec(0, 0, Math.sin(z / 2)), w: Math.cos(z / 2) },
    ),
  );
}
// Keep the three basis columns. A rotated descendant of a nonuniformly
// scaled parent can be sheared, so a single TRS cannot represent world space.
export interface World extends Pose {
  right: Vector3;
  up: Vector3;
  forward: Vector3;
  rotationSigns?: Vector3;
}
export function direction(w: World, v: Vector3) {
  return add(add(mul(w.right, v.x), mul(w.up, v.y)), mul(w.forward, v.z));
}
function dot(a: Vector3, b: Vector3) {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}
// Invert the three basis columns together, retaining shear and reflections.
export function inverseDirection({ right, up, forward }: World, v: Vector3) {
  const x = cross(up, forward);
  const det = dot(right, x);
  if (!det) return vec();
  return vec(
    dot(v, x) / det,
    dot(v, cross(forward, right)) / det,
    dot(v, cross(right, up)) / det,
  );
}
// CalculateGlobalSM (0x3553D0) removes the world rotation before Unity
// reads the diagonal of the remaining scale matrix for particle sizes.
export function hierarchyScale({ right, up, forward, rotation }: World) {
  return vec(
    dot(right, rotate(rotation, vec(1))),
    dot(up, rotate(rotation, vec(0, 1))),
    dot(forward, rotate(rotation, vec(0, 0, 1))),
  );
}
export function point(w: World, v: Vector3) {
  return add(w.position, direction(w, v));
}

// PC 2801 (0x0FD510) flips each child quaternion component by the
// product of the other two scale signs. Accumulate those signs for
// descendants separately from the basis, which already carries the scale.
function rotationSigns(s: Vector3, inherited?: Vector3) {
  const sign = (n: number) => (n < 0 || Object.is(n, -0) ? -1 : 1);
  const x = sign(s.x),
    y = sign(s.y),
    z = sign(s.z);
  if (x === y && y === z) return inherited;
  const signs = vec(y * z, z * x, x * y);
  return inherited ? scale(inherited, signs) : signs;
}

export function world(local: Pose, parent?: World): World {
  const column = (v: Vector3) => {
    const axis = rotate(local.rotation, v);
    return parent ? direction(parent, axis) : axis;
  };
  const right = column(vec(local.scale.x)),
    up = column(vec(0, local.scale.y)),
    forward = column(vec(0, 0, local.scale.z));
  const length = (v: Vector3) => Math.hypot(v.x, v.y, v.z);
  const signs = parent?.rotationSigns;
  const rotation = signs
    ? { ...scale(local.rotation, signs), w: local.rotation.w }
    : local.rotation;
  return {
    right,
    up,
    forward,
    position: parent ? point(parent, local.position) : local.position,
    rotation: parent ? compose(parent.rotation, rotation) : rotation,
    rotationSigns: rotationSigns(local.scale, signs),
    scale: vec(length(right), length(up), length(forward)),
  };
}
