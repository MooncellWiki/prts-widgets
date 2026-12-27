import { sampleMesh } from "./meshShape";
import { add, normalize, mul, vec } from "./transform";

import type { Color, ParticleSystem, Vector3 } from "./particleModules";

type Shape = NonNullable<ParticleSystem["ShapeModule"]>;

export function supportsShape(shape: Shape) {
  if (
    (shape.m_Texture &&
      !(
        shape.type === 6 &&
        shape.m_TextureUVChannel === 0 &&
        shape.m_TextureClipChannel === 0 &&
        !shape.m_TextureBilinearFiltering &&
        !shape.m_TextureColorAffectsParticles &&
        Number.isFinite(shape.m_TextureClipThreshold)
      )) ||
    shape.sphericalDirectionAmount ||
    (shape.type !== 4 &&
      (shape.randomDirectionAmount || shape.randomPositionAmount))
  )
    return false;

  switch (shape.type) {
    case 5: // Box
    case 12: // Single-sided edge
      return true;
    case 0: // Sphere
    case 2: // Hemisphere
    case 4: // Cone
    case 8: // ConeVolume
    case 10: {
      // Circle
      const { mode, spread, speed, value } = shape.arc;
      if (mode === 0)
        return (
          spread === 0 ||
          ((shape.type === 4 || shape.type === 10) && spread > 0 && spread <= 1)
        );
      if (spread !== 0) return false;
      if (mode === 3) return true;
      return (
        ((mode === 1 && (shape.type === 8 || shape.type === 10)) ||
          (mode === 2 && shape.type === 10)) &&
        value > 0 &&
        speed?.minMaxState === 0 &&
        Number.isFinite(speed.scalar)
      );
    }
    case 15: // BoxShell
      return true;
    case 16: // BoxEdge
      return (
        !shape.boxThickness || !Object.values(shape.boxThickness).some(Boolean)
      );
    case 6:
      return (
        !!shape.m_Mesh &&
        (shape.placementMode === 0 ||
          shape.placementMode === 1 ||
          shape.placementMode === 2) &&
        !shape.m_MeshNormalOffset &&
        !shape.m_UseMeshMaterialIndex &&
        // 2801 0xEF2F30 / 0xEF42B0 sample faces independently of the
        // vertex/edge traversal order, even when MeshSpawn says Loop.
        (shape.placementMode === 2 ||
          (!shape.m_MeshSpawn?.mode && !shape.m_MeshSpawn?.spread))
      );
    default:
      return false;
  }
}

function azimuth({ arc }: Shape, index: number, count: number, turns: number) {
  if (arc.mode === 2) {
    const period = arc.value * 2;
    const t = (((turns * 360) % period) + period) % period;
    return ((arc.value - Math.abs(arc.value - t)) * Math.PI) / 180;
  }
  if (arc.mode === 1) {
    // Loop (2801 0xEFCAE0, 0xEF9200 → 0xF0B9F0) wraps complete turns
    // into the configured arc, including negative constant speeds.
    const degrees = (turns * 360) % arc.value;
    return ((degrees < 0 ? degrees + arc.value : degrees) * Math.PI) / 180;
  }
  // BurstSpread (0xEFB800) includes both endpoints of a partial arc.
  // A full revolution omits the last point to avoid duplicating 0°.
  if (arc.mode === 3) {
    const segments = Math.max(1, arc.value === 360 ? count : count - 1);
    return ((index / segments) * arc.value * Math.PI) / 180;
  }
  // StartCone and StartCircle first draw a sector, then snap to its start.
  const random = Math.random();
  const fraction =
    arc.spread > 0
      ? Math.floor(random * Math.ceil(1 / arc.spread)) * arc.spread
      : random;
  return (fraction * arc.value * Math.PI) / 180;
}

// ShapeModule::Start -> StartCone (0xEFC190) -> EmitterStoreData (0xF0D6B0).
// The radial sample interpolates squared radii, with a 0.01 floor even at
// full thickness. Normalize the direction AFTER scaling its XY components.
function startCone(shape: Shape, azimuth: number) {
  const r = Math.sqrt(
    1 + (Math.max(0.01, 1 - shape.radiusThickness) - 1) * Math.random(),
  );
  const x = r * Math.cos(azimuth);
  const y = r * Math.sin(azimuth);
  const angle = (shape.angle * Math.PI) / 180;
  const sin = Math.sin(angle),
    cos = Math.cos(angle);
  const norm = Math.hypot(r * sin, cos);
  return {
    position: { x: shape.radius.value * x, y: shape.radius.value * y, z: 0 },
    direction: { x: (x * sin) / norm, y: (y * sin) / norm, z: cos / norm },
  };
}

// ShapeModule::Start (2801 RVA 0xF0F95B). Sample volume between the
// inner and outer radii, restricting the hemisphere to the local +Z side.
function sphere(shape: Shape, angle: number) {
  const z = shape.type === 2 ? Math.random() : 2 * Math.random() - 1;
  const r = Math.sqrt(1 - z * z);
  const direction = vec(Math.cos(angle) * r, Math.sin(angle) * r, z);
  const inner = (1 - shape.radiusThickness) ** 3;
  const radius =
    shape.radius.value * Math.cbrt(1 + (inner - 1) * Math.random());
  return { direction, position: mul(direction, radius) };
}

function sphereOffset() {
  const z = Math.random() * 2 - 1,
    angle = Math.random() * 2 * Math.PI;
  const r = Math.sqrt(Math.max(0, 1 - z * z));
  return vec(r * Math.cos(angle), r * Math.sin(angle), z);
}

const axes = ["x", "y", "z"] as const;

function box(type: number, thickness?: Vector3) {
  const position = vec(
    Math.random() - 0.5,
    Math.random() - 0.5,
    Math.random() - 0.5,
  );
  if (type !== 5) {
    // Constrain one axis to select a face, or two axes to select an edge.
    const axis = axes[Math.floor(Math.random() * 3)];
    for (const key of axes)
      if ((key === axis) === (type === 15)) {
        const depth = thickness?.[key] ?? 0;
        const half = depth
          ? 0.5 * (1 - Math.random() * Math.min(1, depth))
          : 0.5;
        position[key] = Math.random() < 0.5 ? -half : half;
      }
  }
  return { position, direction: vec(0, 0, 1) };
}

// Return local coordinates. ParticleSystem applies the shape and emitter
// transforms once, including alignment and the depth draw for ConeVolume.
export function sampleShape(
  shape: Shape,
  birthIndex = 0,
  birthCount = 1,
  arcTurns = 0,
): {
  position: Vector3;
  direction: Vector3;
  color?: Color;
  clipped?: boolean;
} {
  switch (shape.type) {
    case 0:
    case 2:
      return sphere(shape, azimuth(shape, birthIndex, birthCount, arcTurns));
    case 4:
    case 8: {
      const point = startCone(
        shape,
        azimuth(shape, birthIndex, birthCount, arcTurns),
      );
      if (shape.randomPositionAmount)
        point.position = add(
          point.position,
          mul(
            sphereOffset(),
            shape.randomPositionAmount * Math.cbrt(Math.random()),
          ),
        );
      if (shape.randomDirectionAmount) {
        const t = shape.randomDirectionAmount;
        point.direction = normalize(
          add(mul(point.direction, 1 - t), mul(sphereOffset(), t)),
        );
      }
      return point;
    }
    case 5:
    case 15:
    case 16:
      return box(shape.type, shape.boxThickness);
    case 6:
      if (!shape.mesh) throw new Error("Missing shape mesh");
      return sampleMesh(shape.mesh, shape.m_UseMeshColors === true, shape);
    case 10: {
      const angle = azimuth(shape, birthIndex, birthCount, arcTurns);
      const direction = vec(Math.cos(angle), Math.sin(angle));
      // StartCircle (2801 0xEFA180) interpolates the radius linearly.
      const outer = shape.radius.value;
      const inner = Math.max(0.01, outer * (1 - shape.radiusThickness));
      const radius = outer + (inner - outer) * Math.random();
      return { direction, position: mul(direction, radius) };
    }
    case 12:
      return {
        position: vec((Math.random() * 2 - 1) * shape.radius.value),
        direction: vec(0, 1),
      };
    default:
      throw new Error(`Unsupported particle shape ${shape.type}`);
  }
}
