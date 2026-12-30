import { bindClip, propertyId, type AnimatedNode } from "./animation";
import { createParticleEmitter, type ParticleFrame } from "./particleEmitter";
import { world, euler, vec, type World } from "./transform";

import type { BattleEffectInput } from "../../types";
import type { EffectPrefab } from "./effectPrefab";

export interface EffectNode extends AnimatedNode {
  world: World;
  visibleAt: number;
  visible: boolean;
  path: string;
  particle?: ParticleFrame;
}

function updateVisibility(
  node: EffectNode,
  parent: EffectNode | undefined,
  delay: number,
  time: number,
) {
  const active = node.active && (parent?.visible ?? true);
  if (delay <= 0) {
    node.visible = active;
    return;
  }
  if (active) {
    // FxDelay.OnEnable (2801 VA 0x1805D9570) schedules Invoke from this
    // frame's clock, even if the parent's callback was overdue (RVA 0x355560).
    if (node.visibleAt === Infinity) node.visibleAt = time + delay;
  } else if (time >= node.visibleAt) {
    // A parent toggle cannot cancel a pending _DelayFunc (0x1805D96B0).
    // If it fires while hidden, the next enable starts a fresh wait.
    node.visibleAt = Infinity;
  }
  node.visible = active && time >= node.visibleAt;
}

// A prefab can be shared. Each playback owns its clock, node poses and particles.
export function createEffectSimulation(
  input: BattleEffectInput,
  asset: Pick<EffectPrefab, "nodes">,
) {
  const placement = world({
    position: vec(input.x, input.y),
    rotation: euler(vec(input.rotationX, input.rotationY, input.rotationZ)),
    scale: vec(1, 1, 1),
  });
  const nodes: EffectNode[] = [];
  const animations: ((time: number) => void)[] = [];
  const emitters: ReturnType<typeof createParticleEmitter>[] = [];
  for (const n of asset.nodes) {
    const parent = nodes[n.parent];
    const node: EffectNode = {
      local: { ...n.local },
      active: n.active,
      properties: new Map(),
      world: parent ? world(n.local, parent.world) : placement,
      visibleAt: Infinity,
      visible: false,
      path: parent ? [parent.path, n.name].filter(Boolean).join("/") : "",
    };
    updateVisibility(node, parent, n.delay, 0);
    nodes.push(node);
  }
  asset.nodes.forEach((n, i) => {
    const node = nodes[i];
    if (n.clip) {
      const targets = new Map<number, EffectNode>([[0, node]]);
      const prefix = node.path ? `${node.path}/` : "";
      for (const child of nodes)
        if (child.path.startsWith(prefix) && child !== node)
          targets.set(propertyId(child.path.slice(prefix.length)), child);
      animations.push(bindClip(n.clip, targets));
    }
    if (n.system) {
      const emitter = createParticleEmitter(node, n.system);
      node.particle = emitter.frame;
      emitters.push(emitter);
    }
  });
  let time = 0;
  return {
    nodes,
    get time() {
      return time;
    },
    advanceTime(seconds: number) {
      time += seconds;
      for (const animate of animations) animate(time);
      for (let i = 0; i < nodes.length; i++) {
        const node = nodes[i],
          n = asset.nodes[i],
          parent = nodes[n.parent];
        updateVisibility(node, parent, n.delay, time);
        node.world = parent ? world(node.local, parent.world) : placement;
      }
      // DelayedCallManager (0x3583D0) runs before BeginUpdateAll (0xAC76F0).
      // Reactivated systems receive the full frame, including startDelay.
      for (const emitter of emitters) emitter.advanceTime(seconds);
    },
  };
}
