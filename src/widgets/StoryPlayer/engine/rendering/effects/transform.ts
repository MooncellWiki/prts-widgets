import type { Vector3 } from "./particleModules";

const f32 = Math.fround;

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
interface Basis {
  right: Vector3;
  up: Vector3;
  forward: Vector3;
}
// Keep the three basis columns. A rotated descendant of a nonuniformly
// scaled parent can be sheared, so a single TRS cannot represent world space.
export interface World extends Pose, Basis {
  localBasis: Basis;
  localRotation: Quaternion;
  parent?: World;
  localRotationSigns?: Vector3;
}
export function direction(w: World, v: Vector3) {
  return add(add(mul(w.right, v.x), mul(w.up, v.y)), mul(w.forward, v.z));
}
function dot(a: Vector3, b: Vector3) {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

// Round the rotation matrix before applying scale. Near the inverse
// threshold even a unit quaternion can produce a determinant just below 1.
export function scaledBasis(q: Quaternion, s: Vector3): Basis {
  const x = f32(q.x),
    y = f32(q.y),
    z = f32(q.z),
    w = f32(q.w);
  const xx = f32(2 * x * x),
    yy = f32(2 * y * y),
    zz = f32(2 * z * z);
  const xy = f32(2 * x * y),
    xz = f32(2 * x * z),
    yz = f32(2 * y * z);
  const wx = f32(2 * w * x),
    wy = f32(2 * w * y),
    wz = f32(2 * w * z);
  const column = (a: number, b: number, c: number, k: number) =>
    vec(f32(f32(a) * k), f32(f32(b) * k), f32(f32(c) * k));
  return {
    right: column(1 - f32(yy + zz), xy + wz, xz - wy, f32(s.x)),
    up: column(xy - wz, 1 - f32(xx + zz), yz + wx, f32(s.y)),
    forward: column(xz + wy, yz - wx, 1 - f32(xx + yy), f32(s.z)),
  };
}

// 0x0FCC12–0x0FCC3A adds the Y and Z products first.
function basisRow(a: number, b: number, c: number, v: Vector3) {
  return f32(f32(a * v.x) + f32(f32(b * v.y) + f32(c * v.z)));
}

// 0x0FCA00 walks from the leaf to the root. Multiplying by the parent's
// combined basis would regroup the float operations before inversion.
function worldColumn(v: Vector3, parent?: World) {
  if (!parent) return v;
  const column = vec(v.x, v.y, v.z);
  while (parent) {
    const { right, up, forward } = parent.localBasis;
    const x = basisRow(right.x, up.x, forward.x, column);
    const y = basisRow(right.y, up.y, forward.y, column);
    const z = basisRow(right.z, up.z, forward.z, column);
    column.x = x;
    column.y = y;
    column.z = z;
    parent = parent.parent;
  }
  return column;
}

// The affine inverse (2801 RVA 0x483CE0) accumulates the six
// products in this order. A one-ULP change can switch the entire inverse
// between zero and a nonzero matrix at 0x483D94.
function determinant(a: Vector3, b: Vector3, c: Vector3) {
  const product = (x: number, y: number, z: number) => f32(f32(x * y) * z);
  let d = product(a.x, b.y, c.z);
  d = f32(d + product(a.y, b.z, c.x));
  d = f32(d + product(a.z, b.x, c.y));
  d = f32(d - product(a.z, b.y, c.x));
  d = f32(d - product(a.y, b.x, c.z));
  return f32(d - product(a.x, b.z, c.y));
}

// Invert the three basis columns together, retaining shear and reflections.
export function inverseDirection(w: Basis, v: Vector3, basisScale = 1) {
  // Round each column in world units before testing the determinant.
  const s = f32(basisScale);
  const column = ({ x, y, z }: Vector3) =>
    vec(f32(x * s), f32(y * s), f32(z * s));
  const right = column(w.right),
    up = column(w.up),
    forward = column(w.forward);
  const det = determinant(right, up, forward);
  // The squared float is promoted for comparison with a double at 0x17D1880.
  if (f32(det * det) < 1e-25) return vec();
  const inv = f32(1 / det);
  const minor = (a: number, b: number, c: number, d: number) =>
    f32(f32(f32(a * b) - f32(c * d)) * inv);
  const project = (a: Vector3, b: Vector3) =>
    v.x * minor(a.y, b.z, a.z, b.y) +
    v.y * minor(a.z, b.x, a.x, b.z) +
    v.z * minor(a.x, b.y, a.y, b.x);
  return vec(project(up, forward), project(forward, right), project(right, up));
}

// math::svdInverse (2801 RVA 0xE111F0) computes the Moore-Penrose
// pseudoinverse, dropping singular values below 1e-6f (0xE1280E).
function svdInverse(c0: Vector3, c1: Vector3, c2: Vector3): Basis {
  const cols = [c0, c1, c2];
  // Diagonalize symmetric S = A^T A with cyclic Jacobi sweeps to obtain V.
  const s = [
    [dot(c0, c0), dot(c0, c1), dot(c0, c2)],
    [0, dot(c1, c1), dot(c1, c2)],
    [0, 0, dot(c2, c2)],
  ];
  s[1][0] = s[0][1];
  s[2][0] = s[0][2];
  s[2][1] = s[1][2];
  const v = [vec(1, 0, 0), vec(0, 1, 0), vec(0, 0, 1)];
  const pairs: [number, number][] = [
    [0, 1],
    [0, 2],
    [1, 2],
  ];
  for (let sweep = 0; sweep < 10; sweep++) {
    let changed = false;
    for (const [p, q] of pairs) {
      const spq = s[p][q];
      if (Math.abs(spq) <= 1e-15) continue;
      changed = true;
      const spp = s[p][p],
        sqq = s[q][q];
      const tau = (sqq - spp) / (2 * spq);
      const t =
        tau >= 0
          ? 1 / (tau + Math.hypot(1, tau))
          : -1 / (-tau + Math.hypot(1, tau));
      const c = 1 / Math.hypot(1, t);
      const sn = t * c;
      s[p][p] = spp - t * spq;
      s[q][q] = sqq + t * spq;
      s[p][q] = s[q][p] = 0;
      const r = 3 - p - q;
      const srp = s[r][p],
        srq = s[r][q];
      s[r][p] = s[p][r] = c * srp - sn * srq;
      s[r][q] = s[q][r] = sn * srp + c * srq;
      const vp = v[p],
        vq = v[q];
      v[p] = add(mul(vp, c), mul(vq, -sn));
      v[q] = add(mul(vp, sn), mul(vq, c));
    }
    if (!changed) break;
  }
  // B = A * V has orthogonal columns b_i = sigma_i * u_i, so
  // A^+ = sum_{sigma_i >= 1e-6f} (1 / sigma_i^2) * v_i * b_i^T.
  const minSingular = f32(1e-6);
  const rows = [vec(), vec(), vec()];
  for (let i = 0; i < 3; i++) {
    const vi = v[i];
    const bi = add(
      add(mul(cols[0], vi.x), mul(cols[1], vi.y)),
      mul(cols[2], vi.z),
    );
    const sigmaSq = dot(bi, bi);
    if (Math.sqrt(sigmaSq) < minSingular) continue;
    const inv = 1 / sigmaSq;
    rows[0] = add(rows[0], mul(bi, vi.x * inv));
    rows[1] = add(rows[1], mul(bi, vi.y * inv));
    rows[2] = add(rows[2], mul(bi, vi.z * inv));
  }
  return { right: rows[0], up: rows[1], forward: rows[2] };
}

// ParticleSystemRenderer::Sort (2801 RVA 0xABD820) normalizes the 3x3 basis
// by its RMS column norm before inversion, zeroing only below 1e-30f and
// falling back to math::svdInverse (0xE111F0) when |det| <= 1e-6f.
export function sortInverse(w: Basis, basisScale = 1) {
  const s = f32(basisScale);
  const column = ({ x, y, z }: Vector3) =>
    vec(f32(x * s), f32(y * s), f32(z * s));
  const c0 = column(w.right),
    c1 = column(w.up),
    c2 = column(w.forward);
  const meanSq = (dot(c0, c0) + dot(c1, c1) + dot(c2, c2)) / 3;
  if (f32(meanSq) < f32(1e-30)) return () => vec();
  const norm = 1 / Math.sqrt(meanSq);
  const a0 = mul(c0, norm),
    a1 = mul(c1, norm),
    a2 = mul(c2, norm);
  const r0 = cross(a1, a2),
    r1 = cross(a2, a0),
    r2 = cross(a0, a1);
  const det = dot(r0, a0);
  if (Math.abs(det) > f32(1e-6)) {
    const k = norm / det;
    return (v: Vector3) => vec(dot(r0, v) * k, dot(r1, v) * k, dot(r2, v) * k);
  }
  const rows = svdInverse(a0, a1, a2);
  return (v: Vector3) =>
    vec(
      dot(rows.right, v) * norm,
      dot(rows.up, v) * norm,
      dot(rows.forward, v) * norm,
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

// Each parent reflects the accumulated child rotation before multiplying it.
function rotationSigns(s: Vector3) {
  const sign = (n: number) => (n < 0 || Object.is(n, -0) ? -1 : 1);
  const x = sign(s.x),
    y = sign(s.y),
    z = sign(s.z);
  if (x !== y || y !== z) return vec(y * z, z * x, x * y);
}

// PC 2801 (0x0FD46C–0x0FD4AC) subtracts three products in each SIMD
// lane, then negates XYZ. Rounding only the final quaternion can change
// whether the Local scaling matrix has a zero inverse.
function rotationLane(a: number, b: number, c: number, d: number) {
  const first = f32(f32(a) - f32(b));
  return f32(f32(first - f32(c)) - f32(d));
}

// Both 0x0FD2C0 (Local scaling) and 0x0FD510 walk from the leaf up.
function worldRotation(local: Quaternion, parent?: World) {
  if (!parent) return local;
  const rotation = { ...local };
  while (parent) {
    const { localRotation: p, localRotationSigns: signs } = parent;
    if (signs) {
      rotation.x *= signs.x;
      rotation.y *= signs.y;
      rotation.z *= signs.z;
    }
    const { x, y, z, w } = rotation;
    rotation.x = -rotationLane(p.z * y, p.y * z, p.w * x, p.x * w);
    rotation.y = -rotationLane(p.x * z, p.z * x, p.w * y, p.y * w);
    rotation.z = -rotationLane(p.y * x, p.w * z, p.z * w, p.x * y);
    rotation.w = rotationLane(p.w * w, p.x * x, p.z * z, p.y * y);
    parent = parent.parent;
  }
  return rotation;
}

export function world(local: Pose, parent?: World): World {
  const { x, y, z, w } = local.rotation;
  const localRotation = { x: f32(x), y: f32(y), z: f32(z), w: f32(w) };
  const localBasis = scaledBasis(localRotation, local.scale);
  const right = worldColumn(localBasis.right, parent),
    up = worldColumn(localBasis.up, parent),
    forward = worldColumn(localBasis.forward, parent);
  const length = (v: Vector3) => Math.hypot(v.x, v.y, v.z);
  return {
    localBasis,
    localRotation,
    localRotationSigns: rotationSigns(local.scale),
    parent,
    right,
    up,
    forward,
    position: parent ? point(parent, local.position) : local.position,
    rotation: worldRotation(localRotation, parent),
    scale: vec(length(right), length(up), length(forward)),
  };
}
