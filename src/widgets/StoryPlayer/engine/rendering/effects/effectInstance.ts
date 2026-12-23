import { setSceneDepth } from "../core/LayerGraph";

import { bindClip, propertyId, type AnimatedNode } from "./animation";
import { geometryBatch, paint, white } from "./material";
import { createParticleRenderer } from "./particleSystemRenderer";
import { world, point, euler, vec, type World } from "./transform";

import type { BattleEffectInput } from "../../types";
import type { EffectAsset } from "./effectAsset";
import type { Container } from "pixi.js";

export interface EffectNode extends AnimatedNode {
  world: World;
  activeSince: number | undefined;
  visibleAt: number;
  visible: boolean;
  path: string;
}

function updateVisibility(
  node: EffectNode,
  parent: EffectNode | undefined,
  delay: number,
  time: number,
) {
  if (delay > 0) {
    // FxDelay.OnEnable (2801 VA 0x1805D9570) schedules Invoke from this
    // frame's clock, even if the parent's callback was overdue (RVA 0x355560).
    if (node.active && (parent?.visible ?? true)) {
      if (node.visibleAt === Infinity) node.visibleAt = time + delay;
    } else if (time >= node.visibleAt) {
      // A parent toggle cannot cancel a pending _DelayFunc (0x1805D96B0).
      // If it fires while hidden, the next enable starts a fresh wait.
      node.visibleAt = Infinity;
    }
  } else {
    node.activeSince = node.active ? (node.activeSince ?? time) : undefined;
    node.visibleAt = Math.max(
      node.activeSince ?? Infinity,
      parent?.visibleAt ?? 0,
    );
  }
  node.visible = time >= node.visibleAt;
}

export function instantiateEffect(
  input: BattleEffectInput,
  asset: EffectAsset,
  instanceRoot: Container,
) {
  const placement = world({
    position: vec(input.x, input.y),
    rotation: euler(vec(input.rotationX, input.rotationY, input.rotationZ)),
    scale: vec(1, 1, 1),
  });
  const nodes: EffectNode[] = [];
  const animations: ((time: number) => void)[] = [];
  const draws: ((time: number, dt: number) => void)[] = [];
  for (const n of asset.nodes) {
    const parent = nodes[n.parent];
    const node: EffectNode = {
      local: { ...n.local },
      active: n.active,
      properties: new Map(),
      world: placement,
      activeSince: undefined,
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
    for (const { mesh, part, system, surface, renderer } of n.draws) {
      const rank = asset.ranks.get(renderer.m_SortingOrder)!;
      if (mesh) {
        const data = asset.meshes.get(mesh)!;
        const batch = geometryBatch(
          instanceRoot,
          asset,
          surface,
          rank,
          data.count,
          data.indices[part],
        );
        const { positions: p, uv, colors: c } = data;
        draws.push((time) => {
          batch.mesh.visible = node.visible;
          if (!node.visible) return;
          setSceneDepth(batch.mesh, point(node.world, data.boundsCenter).z);
          const style = paint(node, surface, time);
          for (let j = 0; j < data.count; j++) {
            const v = point(
              node.world,
              vec(p[j * 3], p[j * 3 + 1], p[j * 3 + 2]),
            );
            batch.vertex(
              j,
              v,
              uv[2 * j],
              uv[2 * j + 1],
              c
                ? {
                    r: c[4 * j],
                    g: c[4 * j + 1],
                    b: c[4 * j + 2],
                    a: c[4 * j + 3],
                  }
                : white,
              style,
            );
          }
          batch.upload();
        });
      } else if (system) {
        const particles = createParticleRenderer(node, system, renderer);
        const batch = geometryBatch(
          instanceRoot,
          asset,
          surface,
          rank,
          particles.vertexCount,
          particles.indices,
        );
        draws.push((time, dt) => {
          particles.advanceTime(
            node.visible ? Math.min(dt, time - node.visibleAt) : 0,
          );
          if (node.visible) particles.draw(batch, paint(node, surface, time));
          else batch.mesh.visible = false;
        });
      }
    }
  });
  let time = 0;
  return (seconds: number) => {
    time += seconds;
    for (const animate of animations) animate(time);
    for (let i = 0; i < nodes.length; i++) {
      const node = nodes[i],
        n = asset.nodes[i],
        parent = nodes[n.parent];
      updateVisibility(node, parent, n.delay, time);
      node.world = parent ? world(node.local, parent.world) : placement;
    }
    for (const draw of draws) draw(time, seconds);
  };
}
