import { createParticleSystem, type Particle } from "./particleSystem";
import {
  add,
  direction,
  hierarchyScale,
  inverseDirection,
  mul,
  rotate,
  scale,
  vec,
  type Pose,
  type Quaternion,
  type World,
} from "./transform";

import type { ParticleSystem, Vector3 } from "./particleModules";

// PC 2801 sharedassets1.assets: AVGCamera_Scene #1708 (orthographic
// half-height 3.6 on a 720px canvas) and EffectCanvas #2492.
export const pixelsPerUnit = 100;
export const cameraZ = -10;
export const planeDistance = 100;

function toLocal(v: Vector3, rotation: Quaternion, scale: Vector3) {
  const { x, y, z, w } = rotation;
  const r = rotate({ x: -x, y: -y, z: -z, w }, v);
  return vec(
    scale.x ? r.x / scale.x : 0,
    scale.y ? r.y / scale.y : 0,
    scale.z ? r.z / scale.z : 0,
  );
}

interface EmitterNode {
  local: Pose;
  world: World;
  visible: boolean;
}

// One lifetime per active interval, independent of how many passes draw it.
export function createParticleEmitter(
  node: EmitterNode,
  system: ParticleSystem,
) {
  const local = system.moveWithTransform === 0;
  const origin = () =>
    add(
      mul(node.world.position, 1 / pixelsPerUnit),
      vec(0, 0, cameraZ + planeDistance),
    );
  // UpdateLocalToWorldMatrixAndScales (0xAD9400). Only Hierarchy inherits
  // parent scale. Local simulation defers the transform until draw time.
  // The prefab world basis, like its origin, is in canvas pixels. Local
  // scaling uses the dimensionless scale of the emitter alone.
  const hierarchy = system.scalingMode === 0;
  const toWorldVector = (v: Vector3) =>
    hierarchy
      ? mul(direction(node.world, v), 1 / pixelsPerUnit)
      : rotate(node.world.rotation, scale(v, node.local.scale));
  const toLocalVector = (v: Vector3) =>
    hierarchy
      ? inverseDirection(node.world, mul(v, pixelsPerUnit))
      : toLocal(v, node.world.rotation, node.local.scale);
  const emitter = () => ({
    position: local ? vec() : origin(),
    // InitialModule::GetGravity (0xB0FF00) supplies a world-space vector.
    gravity: local ? toLocalVector(vec(0, -9.81)) : undefined,
    transformVector: (v: Vector3) => (local ? v : toWorldVector(v)),
    rotate: (v: Vector3) => (local ? v : rotate(node.world.rotation, v)),
  });
  let instance: ReturnType<typeof createParticleSystem> | undefined;
  return {
    frame: {
      node,
      system,
      get sizeScale() {
        return hierarchy
          ? mul(hierarchyScale(node.world), 1 / pixelsPerUnit)
          : node.local.scale;
      },
      origin,
      toWorldVector,
      toLocalVector,
      // A borrowed view of the current slots, valid until the next update.
      get particles(): readonly Particle[] {
        return instance?.particles ?? [];
      },
    },
    advanceTime(
      seconds: number,
      capacity = system.InitialModule.maxNumParticles,
    ) {
      if (!node.visible) {
        instance = undefined;
        return;
      }
      instance ??= createParticleSystem(system, emitter);
      instance.advanceTime(seconds, capacity);
    },
  };
}

export type ParticleFrame = ReturnType<typeof createParticleEmitter>["frame"];
