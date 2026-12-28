import { Assets, type Texture, type Container } from "pixi.js";

import { setSceneDepth } from "../core/LayerGraph";

import { attachBlur } from "./backdrop";
import { EffectLifetime } from "./effectLifetime";
import { createEffectSimulation } from "./effectSimulation";
import { geometryBatch, paint, white } from "./material";
import { createParticleRenderer } from "./particleSystemRenderer";
import { attachTrails } from "./trails";
import { point, vec } from "./transform";

import type { BattleEffectInput } from "../../types";
import type { EffectAsset } from "./effectAsset";

export function instantiateEffect(
  input: BattleEffectInput,
  asset: EffectAsset,
  instanceRoot: Container,
  warn?: (message: string) => void,
  createdAt = 0,
) {
  const life = new EffectLifetime(input, asset);
  const simulation = createEffectSimulation(input, asset, warn, createdAt);
  const draws: (() => void)[] = [];
  const prepare: (() => void)[] = [];
  asset.nodes.forEach((n, i) => {
    const node = simulation.nodes[i];
    if (n.blur) draws.push(attachBlur(instanceRoot, node, n.blur));
    for (const item of [n.trail, n.particleTrail]) {
      if (!item) continue;
      const trail = attachTrails(
        instanceRoot,
        asset,
        node,
        item.surface,
        item.renderer,
        asset.ranks.get(item.renderer.m_SortingOrder)!,
        item === n.particleTrail ? node.particle?.emitter : undefined,
      );
      prepare.push(() => trail.prepare(simulation.time));
      draws.push(trail.draw);
    }
    for (const { mesh, particleMeshes, part, surface, renderer } of n.draws) {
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
          input.imageUrl &&
            asset.imageTargets?.has(renderer) &&
            Assets.cache.has(input.imageUrl)
            ? Assets.get<Texture>(input.imageUrl)
            : undefined,
        );
        const { positions: p, uv, colors: c } = data;
        draws.push(() => {
          batch.mesh.visible = node.activeInHierarchy;
          if (!node.activeInHierarchy) return;
          setSceneDepth(batch.mesh, point(node.world, data.boundsCenter).z);
          const style = paint(node, surface, simulation.time);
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
          batch.upload(style);
        });
      } else {
        const emitter = node.particle?.emitter;
        if (!emitter)
          throw new Error(
            `Missing particle simulation for ${input.url} (${n.name})`,
          );
        const particles = createParticleRenderer(
          emitter,
          renderer,
          particleMeshes?.map((m) => asset.meshes.get(m)!),
          part,
        );
        const batch = geometryBatch(
          instanceRoot,
          asset,
          surface,
          rank,
          particles.vertexCount,
          particles.indices,
        );
        if (particles.prepare) prepare.push(particles.prepare);
        draws.push(() => {
          if (node.activeInHierarchy && node.materialVisible !== false)
            particles.draw(batch, paint(node, surface, simulation.time));
          else batch.mesh.visible = false;
        });
      }
    }
  });
  return {
    kind: input.kind,
    phase: "running" as const,
    get finished() {
      return life.finished;
    },
    requestExit(fadeMs: number) {
      if (!life.finished) life.requestExit(fadeMs);
    },
    advanceTime(
      seconds: number,
      {
        unscaledSeconds = seconds,
        deltaMs = unscaledSeconds * 1000,
        scaledTime,
      }: {
        unscaledSeconds?: number;
        deltaMs?: number;
        scaledTime?: number;
      } = {},
    ) {
      if (life.finished) return;
      life.advanceTime(seconds, deltaMs);
      if (life.finished) return;
      // New emitters receive a full frame even when sinceSpawn is zero.
      const ended = simulation.advanceTime(seconds, {
        exitSeconds: life.exitSeconds,
        unscaledSeconds,
        scaledTime,
        capacity: life.capacity,
        sinceSpawn: life.sinceSpawn,
      });
      if (ended) life.animationEnded();
      for (const update of prepare) update();
    },
    draw() {
      if (life.finished) return;
      for (const draw of draws) draw();
    },
    dispose() {
      life.finished = true;
      if (!instanceRoot.destroyed) instanceRoot.destroy({ children: true });
    },
  };
}
