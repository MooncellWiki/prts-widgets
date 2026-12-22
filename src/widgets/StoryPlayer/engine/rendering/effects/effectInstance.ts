import { Container } from "pixi.js";

import { bindClip, propertyId, type AnimatedNode } from "./animation";
import { geometryBatch, paint, white } from "./material";
import { attachParticleSystem } from "./particleSystemRenderer";
import { world, point, euler, vec, type World } from "./transform";

import type { BattleEffectInput } from "../../types";
import type { EffectAsset } from "./effectAsset";

export interface EffectNode extends AnimatedNode {
  world: World;
  visible: boolean;
  path: string;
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
    nodes.push({
      local: { ...n.local },
      active: n.active,
      properties: new Map(),
      world: placement,
      visible: false,
      path: parent ? [parent.path, n.name].filter(Boolean).join("/") : "",
    });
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
      // Give a particle renderer one sorting slot for all its sprites.
      // A mesh already has a single drawable at the instance root.
      const root = system
        ? instanceRoot.addChild(
            new Container({ eventMode: "none", zIndex: rank }),
          )
        : instanceRoot;
      if (mesh) {
        const data = asset.meshes.get(mesh)!;
        const batch = geometryBatch(
          root,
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
        const texture = asset.textures.get(
          surface.maps._MainTex.m_Texture!.$ref,
        )!;
        const advance = attachParticleSystem(
          input,
          {
            system,
            renderer,
            texture,
            tint: surface.colors._TintColor,
            transform: {
              m_LocalScale: n.local.scale,
              m_LocalRotation: n.local.rotation,
            },
          },
          root,
        );
        draws.push((_, dt) => advance(dt));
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
      node.visible =
        node.active && (parent?.visible ?? true) && time >= n.delay;
      node.world = parent ? world(node.local, parent.world) : placement;
    }
    for (const draw of draws) draw(time, seconds);
  };
}
