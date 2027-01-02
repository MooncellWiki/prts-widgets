import { setSceneDepth } from "../core/LayerGraph";

import { EffectLifetime } from "./effectLifetime";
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
  warn?: (message: string) => void,
  createdAt = 0,
  now?: () => number,
) {
  const life = new EffectLifetime(input, asset, now);
  const simulation = createEffectSimulation(
    life.canMove ? input : { ...input, move: undefined },
    asset,
    warn,
    createdAt,
  );
  const draws: (() => void)[] = [];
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
            );
          }
          batch.upload();
        });
      } else {
        const emitter = node.particle?.emitter;
        if (!emitter)
          throw new Error(
            `Missing particle simulation for ${input.url} (${n.name})`,
          );
        const particles = createParticleRenderer(emitter, renderer);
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
          if (node.activeInHierarchy)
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
        timeScale,
        scaledTime,
      }: {
        unscaledSeconds?: number;
        deltaMs?: number;
        timeScale?: number;
        scaledTime?: number;
      } = {},
    ) {
      if (life.finished) return;
      life.advanceTime(
        seconds,
        deltaMs,
        timeScale,
        simulation.nodes[0].activeInHierarchy,
      );
      if (life.finished) return;
      // New emitters receive a full frame even when sinceSpawn is zero.
      simulation.advanceTime(seconds, {
        unscaledSeconds,
        scaledTime,
        capacity: life.capacity,
        sinceSpawn: life.sinceSpawn,
      });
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
