import {
  createParticleSystem,
  prepareParticleCurves,
  type Particle,
} from "./particleSystem";
import {
  add,
  direction,
  hierarchyScale,
  inverseDirection,
  mul,
  rotate,
  scale,
  scaledBasis,
  sortInverse,
  vec,
  type Pose,
  type World,
} from "./transform";

import type { ParticleSystem, Vector3 } from "./particleModules";

// PC 2801 sharedassets1.assets: AVGCamera_Scene #1708 (orthographic
// half-height 3.6 on a 720px canvas) and EffectCanvas #2492.
export const pixelsPerUnit = 100;
export const cameraZ = -10;
export const planeDistance = 100;

interface EmitterNode {
  local: Pose;
  world: World;
  activeInHierarchy: boolean;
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
      ? inverseDirection(node.world, v, 1 / pixelsPerUnit)
      : inverseDirection(scaledBasis(node.world.rotation, node.local.scale), v);
  const toSortInverse = () =>
    hierarchy
      ? sortInverse(node.world, 1 / pixelsPerUnit)
      : sortInverse(scaledBasis(node.world.rotation, node.local.scale));
  let stopped = false;
  const emitter = () => ({
    stopped,
    position: local ? vec() : origin(),
    toLocalVector: local ? toLocalVector : undefined,
    transformVector: (v: Vector3) => (local ? v : toWorldVector(v)),
  });
  // Retain field caches across activations, never on the shared prefab.
  let curves: ReturnType<typeof prepareParticleCurves> | undefined;
  const create = (capacity?: number) => {
    curves ??= prepareParticleCurves(system);
    return createParticleSystem(system, emitter, capacity, curves);
  };
  // _ExcuteBgEffect (0x184261C70) activates the prefab before _ProcessTween
  // lowers the cap. Delayed activations below use the cap at that time.
  let instance =
    node.activeInHierarchy && system.looping && system.prewarm
      ? create()
      : undefined;
  return {
    frame: {
      node,
      system,
      get sizeScale() {
        return hierarchy
          ? mul(hierarchyScale(node.world), 1 / pixelsPerUnit)
          : node.local.scale;
      },
      get totalBorn() {
        return instance?.totalBorn ?? 0;
      },
      get liveCount() {
        return instance?.liveCount ?? 0;
      },
      origin,
      toWorldVector,
      toLocalVector,
      sortInverse: toSortInverse,
      prepareForRender: () => instance?.prepareForRender(),
      // A borrowed view of the current slots, valid until the next update.
      get particles(): readonly Particle[] {
        return instance?.particles ?? [];
      },
    },
    advanceTime(
      seconds: number,
      capacity = system.InitialModule.maxNumParticles,
      stopEmitting = false,
    ) {
      stopped = stopEmitting;
      if (!node.activeInHierarchy) {
        instance = undefined;
        return;
      }
      instance ??= create(capacity);
      instance.advanceTime(seconds, capacity);
    },
  };
}

export type ParticleFrame = ReturnType<typeof createParticleEmitter>["frame"];
