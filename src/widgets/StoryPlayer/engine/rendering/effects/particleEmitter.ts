import { observeChildren, type ParticleLinks } from "./particleLinks";
import {
  emitsOverTime,
  type ParticleSystem,
  type Vector3,
} from "./particleModules";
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
  activeInHierarchy: boolean;
}

// One lifetime per active interval, independent of how many passes draw it.
export function createParticleEmitter(
  node: EmitterNode,
  system: ParticleSystem,
  { incoming, targets }: ParticleLinks = {},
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
  // scaling uses the dimensionless scale of the emitter alone. Convert at
  // this boundary so gravity, children, size and trail widths agree.
  const hierarchy = system.scalingMode === 0;
  const toWorldVector = (v: Vector3) =>
    hierarchy
      ? mul(direction(node.world, v), 1 / pixelsPerUnit)
      : rotate(node.world.rotation, scale(v, node.local.scale));
  const toLocalVector = (v: Vector3) =>
    hierarchy
      ? inverseDirection(node.world, mul(v, pixelsPerUnit))
      : toLocal(v, node.world.rotation, node.local.scale);
  let stopped = false;
  const emitter = () => ({
    stopped,
    worldPosition: origin(),
    worldToLocal: local ? toLocalVector : undefined,
    position: local ? vec() : origin(),
    // InitialModule::GetGravity (0xB0FF00) supplies a world-space vector.
    gravity: local ? toLocalVector(vec(0, -9.81)) : undefined,
    transformVector: (v: Vector3) => (local ? v : toWorldVector(v)),
    rotate: (v: Vector3) => (local ? v : rotate(node.world.rotation, v)),
  });
  const project = (p: Vector3) =>
    local ? add(origin(), toWorldVector(p)) : { ...p };
  const observer =
    targets &&
    observeChildren(targets, system.simulationSpeed, project, (v) =>
      local ? toWorldVector(v) : { ...v },
    );
  const linked = !!incoming;
  const create = (capacity?: number) =>
    createParticleSystem(system, emitter, capacity, {
      linked,
      observer,
      project,
    });
  // _ExcuteBgEffect (0x184261C70) activates the prefab before _ProcessTween
  // lowers the cap. Delayed activations below use the cap at that time.
  let instance =
    !linked &&
    node.activeInHierarchy &&
    ((system.looping && system.prewarm) ||
      emitsOverTime(system.EmissionModule.rateOverDistance))
      ? create()
      : undefined;
  return {
    frame: {
      node,
      system,
      linked,
      get sizeScale() {
        return hierarchy
          ? mul(hierarchyScale(node.world), 1 / pixelsPerUnit)
          : node.local.scale;
      },
      get trails() {
        return instance?.trails ?? [];
      },
      get totalBorn() {
        return instance?.totalBorn ?? 0;
      },
      get liveCount() {
        return instance?.liveCount ?? 0;
      },
      get pendingRequests() {
        return incoming?.length ?? 0;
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
      stopEmitting = false,
    ) {
      stopped = stopEmitting;
      if (!node.activeInHierarchy) {
        instance = undefined;
        if (incoming) incoming.length = 0;
        return;
      }
      if (!incoming) {
        instance ??= create(capacity);
        instance.advanceTime(seconds, capacity);
        return;
      }
      if (stopped) incoming.length = 0;
      // Linked systems never start an independent burst. All source particles
      // share the target's clock, slot budget and live range. Advance this
      // range once per distinct substep, then append that substep's births.
      if (!instance && !incoming.length) return;
      instance ??= create(capacity);
      let remaining = seconds;
      const base = emitter();
      for (const request of incoming) {
        const { batch } = request;
        const tail = batch.prewarm
          ? seconds + Math.max(0, request.remaining - batch.pending)
          : request.remaining;
        if (remaining > tail) instance.advanceTime(remaining - tail, capacity);
        remaining = tail;
        // RecordEmit (0xAB7EA0) translates points but only rotates/scales
        // vectors. Invert the destination's current basis for local simulation.
        const position = local
          ? toLocalVector(add(request.position, mul(base.worldPosition, -1)))
          : request.position;
        const velocity = local
          ? toLocalVector(request.velocity)
          : request.velocity;
        instance.emitFromParent(
          request,
          { ...base, position, velocity },
          capacity,
        );
      }
      incoming.length = 0;
      if (remaining > 0) instance.advanceTime(remaining, capacity);
      instance.updateAppearance();
    },
  };
}

export type ParticleFrame = ReturnType<typeof createParticleEmitter>["frame"];
