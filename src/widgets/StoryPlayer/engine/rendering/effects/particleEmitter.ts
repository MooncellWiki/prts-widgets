import { createParticleSystem, type Particle } from "./particleSystem";
import {
  add,
  mul,
  rotate,
  scale,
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
  // UpdateLocalToWorldMatrixAndScales (0xAD9400), scalingMode=Local.
  // Apply the emitter's own scale at birth for world shapes and at draw
  // time for local particles. Neither inherits the parent's scale.
  const toWorldVector = (v: Vector3) =>
    rotate(node.world.rotation, scale(v, node.local.scale));
  const emitter = () => ({
    position: local ? vec() : origin(),
    transformVector: (v: Vector3) => (local ? v : toWorldVector(v)),
    rotate: (v: Vector3) => (local ? v : rotate(node.world.rotation, v)),
  });
  let instance: ReturnType<typeof createParticleSystem> | undefined;
  return {
    frame: {
      node,
      system,
      origin,
      toWorldVector,
      // A borrowed view of the current slots, valid until the next update.
      get particles(): readonly Particle[] {
        return instance?.particles ?? [];
      },
    },
    advanceTime(seconds: number) {
      if (!node.visible) {
        instance = undefined;
        return;
      }
      instance ??= createParticleSystem(system, emitter);
      instance.advanceTime(seconds);
    },
  };
}

export type ParticleFrame = ReturnType<typeof createParticleEmitter>["frame"];
