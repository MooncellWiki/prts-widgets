import { setSceneDepth } from "../core/LayerGraph";

import { createEffectSimulation } from "./effectSimulation";
import { geometryBatch, paint, white } from "./material";
import { createParticleRenderer } from "./particleSystemRenderer";
import { point, vec } from "./transform";

import type { BattleEffectInput } from "../../types";
import type { EffectAsset } from "./effectAsset";
import type { Container } from "pixi.js";

export function instantiateEffect(
  input: BattleEffectInput,
  asset: EffectAsset,
  instanceRoot: Container,
) {
  const simulation = createEffectSimulation(input, asset);
  const draws: ((time: number) => void)[] = [];
  const prepare: (() => void)[] = [];
  asset.nodes.forEach((n, i) => {
    const node = simulation.nodes[i];
    for (const { mesh, part, surface, renderer } of n.draws) {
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
      } else {
        if (!node.particle)
          throw new Error(
            `Missing particle simulation for ${input.url} (${n.name})`,
          );
        const particles = createParticleRenderer(node.particle, renderer);
        const batch = geometryBatch(
          instanceRoot,
          asset,
          surface,
          rank,
          particles.vertexCount,
          particles.indices,
        );
        if (particles.prepare) prepare.push(particles.prepare);
        draws.push((time) => {
          if (node.visible) particles.draw(batch, paint(node, surface, time));
          else batch.mesh.visible = false;
        });
      }
    }
  });
  return {
    advanceTime(seconds: number) {
      if (instanceRoot.destroyed) return;
      simulation.advanceTime(seconds);
      for (const update of prepare) update();
    },
    draw() {
      if (instanceRoot.destroyed) return;
      for (const draw of draws) draw(simulation.time);
    },
    dispose() {
      if (!instanceRoot.destroyed) instanceRoot.destroy({ children: true });
    },
  };
}
