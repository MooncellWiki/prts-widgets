import {
  hasEmissionRate,
  type ParticleSystem,
  type Vector3,
} from "./particleModules";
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
  const distance = hasEmissionRate(system.EmissionModule.rateOverDistance);
  const needsWorldOnActivate = distance || (system.looping && system.prewarm);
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
    worldPosition: local && distance ? origin() : undefined,
    toLocalVector: local ? toLocalVector : undefined,
    transformVector: (v: Vector3) => (local ? v : toWorldVector(v)),
  });
  // Retain field caches across activations, never on the shared prefab.
  let curves: ReturnType<typeof prepareParticleCurves> | undefined;
  const create = (capacity: number) => {
    curves ??= prepareParticleCurves(system);
    return createParticleSystem(system, emitter, capacity, curves);
  };
  let instance: ReturnType<typeof create> | undefined;
  function activate(capacity: number) {
    // Play (0xACF1F0) clears the previous lifetime's stop flag.
    stopped = false;
    // Track motion from activation, including movement before the first tick.
    if (needsWorldOnActivate) instance = create(capacity);
  }
  // _ExcuteBgEffect (0x184261C70) activates the prefab before _ProcessTween
  // lowers the cap. The initial world transform is already available.
  if (node.activeInHierarchy) activate(system.InitialModule.maxNumParticles);
  // ParticleSystem::Deactivate (0xAC9FC0) clears the current lifetime
  // even when the same object will be reactivated before BeginUpdateAll.
  function deactivate() {
    instance = undefined;
  }
  return {
    needsWorldOnActivate,
    activate,
    deactivate,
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
      if (!node.activeInHierarchy) return deactivate();
      instance ??= create(capacity);
      instance.advanceTime(seconds, capacity);
    },
  };
}

export type ParticleFrame = ReturnType<typeof createParticleEmitter>["frame"];
