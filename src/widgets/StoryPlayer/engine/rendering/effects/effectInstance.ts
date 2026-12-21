import { Assets, type Texture, type Container } from "pixi.js";

import { particleProperties, propertyId, type AnimatedNode } from "./animation";
import { attachBlur } from "./backdrop";
import { bindController } from "./controller";
import { geometryBatch, paint, white } from "./material";
import { attachParticleSystem } from "./particleSystemRenderer";
import { trails } from "./trails";
import { world, point, euler, vec, compose, type World } from "./transform";

import type { BattleEffectInput } from "../../types";
import type { EffectAsset } from "./effectAsset";

export interface EffectNode extends AnimatedNode {
  world: World;
  visible: boolean;
  stopEmitting?: boolean;
  path: string;
}
export function instantiateEffect(
  input: BattleEffectInput,
  asset: EffectAsset,
  root: Container,
) {
  root.sortableChildren = true;
  const placement = world({
    position: vec(input.x, input.y),
    rotation: euler(
      vec(
        input.rotationX,
        asset.rotationY ? 0 : input.rotationY,
        asset.rotationZ ? 0 : input.rotationZ,
      ),
    ),
    scale: vec(1, 1, 1),
  });
  const nodes: EffectNode[] = [];
  const births = new Map<number, ReturnType<typeof vec>[]>();
  for (const n of asset.nodes)
    for (const d of n.draws)
      for (const sub of d.system?.SubModule?.subEmitters ?? [])
        if (sub.emitter) births.set(sub.emitter.$ref, []);
  const animations: ((time: number, exiting: boolean) => void)[] = [];
  const draws: ((time: number, dt: number) => void)[] = [];
  for (const n of asset.nodes) {
    const parent = nodes[n.parent];
    const local = { ...n.local };
    const y = nodes.length === asset.rotationY ? input.rotationY : 0,
      z = nodes.length === asset.rotationZ ? input.rotationZ : 0;
    if (parent && (y || z))
      local.rotation = compose(euler(vec(0, y, z)), local.rotation);

    nodes.push({
      local,
      active: n.parent < 0 || n.active,
      properties: new Map(),
      world: placement,
      visible: false,
      path: parent ? [parent.path, n.name].filter(Boolean).join("/") : "",
    });
  }
  asset.nodes.forEach((n, i) => {
    const node = nodes[i];
    if (n.trail) {
      const draw = trails(root, asset, node, n.trail.surface, n.trail.renderer);
      draws.push((time) => draw(time));
    }
    if (n.blur) draws.push(attachBlur(root, node, n.blur));
    if (n.controller) {
      const targets = new Map<number, EffectNode>([[0, node]]);
      const prefix = node.path ? `${node.path}/` : "";
      for (const child of nodes)
        if (child.path.startsWith(prefix) && child !== node)
          targets.set(propertyId(child.path.slice(prefix.length)), child);
      animations.push(bindController(n.controller, targets));
    }
    for (const {
      mesh,
      variants,
      part,
      system,
      surface,
      renderer,
      trailSurface,
    } of n.draws) {
      if (mesh && !system) {
        const data = asset.meshes.get(mesh)!;
        const batch = geometryBatch(
          root,
          asset,
          surface,
          renderer.m_SortingOrder,
          data.count,
          data.indices[part],
          input.imageUrl &&
            asset.imageTargets.has(renderer) &&
            Assets.cache.has(input.imageUrl)
            ? Assets.get<Texture>(input.imageUrl)
            : undefined,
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
              undefined,
              data.normals?.[j * 3 + 2],
            );
          }
          batch.upload();
        });
      } else if (system) {
        const instance = node.particles ? structuredClone(system) : system;
        if (node.particles) node.particles = particleProperties(instance);
        draws.push(
          attachParticleSystem(
            node,
            asset,
            root,
            instance,
            renderer,
            surface,
            mesh
              ? [mesh, ...(variants ?? [])].map((m) => asset.meshes.get(m)!)
              : [],
            births,
            n.systemId,
            n.shape ? asset.meshes.get(n.shape) : undefined,
            trailSurface,
          ),
        );
      }
    }
  });
  let time = 0;
  return (seconds: number, exiting = false) => {
    time += seconds;
    const motion = input.move;
    if (motion && time >= motion.delay) {
      const t = motion.duration
        ? Math.min(1, (time - motion.delay) / motion.duration)
        : 1;
      placement.position.x = input.x + (motion.x - input.x) * t;
      placement.position.y = input.y + (motion.y - input.y) * t;
    }
    for (const animate of animations) animate(time, exiting);
    for (let i = 0; i < nodes.length; i++) {
      const node = nodes[i],
        n = asset.nodes[i],
        parent = nodes[n.parent];
      node.stopEmitting = exiting && asset.fadeType === 3;
      node.visible =
        node.active && (parent?.visible ?? true) && time >= n.delay;
      node.world = parent ? world(node.local, parent.world) : placement;
    }
    for (const draw of draws) draw(time, seconds);
  };
}
