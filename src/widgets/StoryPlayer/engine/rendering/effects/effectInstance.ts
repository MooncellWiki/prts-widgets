import { dotweenDefaultEase } from "../core/DotweenEase";
import { setSceneDepth } from "../core/LayerGraph";

import { bindClip, propertyId, type AnimatedNode } from "./animation";
import { geometryBatch, paint, white } from "./material";
import { linearVelocity } from "./particleModules";
import { createParticleRenderer } from "./particleSystemRenderer";
import { world, point, euler, vec, type World } from "./transform";

import type { BattleEffectInput } from "../../types";
import type { EffectAsset } from "./effectAsset";
import type { Container } from "pixi.js";

export interface EffectNode extends AnimatedNode {
  world: World;
  visibleAt: number;
  visible: boolean;
  path: string;
}

interface EffectFrame {
  unscaledSeconds?: number;
  capacity?: number;
  sinceSpawn?: number;
  scaledTime?: number;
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
    if (node.visibleAt === Infinity) node.visibleAt = time + Math.fround(delay);
  } else if (time >= node.visibleAt) {
    // A parent toggle cannot cancel a pending _DelayFunc (0x1805D96B0).
    // If it fires while hidden, the next enable starts a fresh wait.
    node.visibleAt = Infinity;
  }
  node.visible = active && time >= node.visibleAt;
}

export function instantiateEffect(
  input: BattleEffectInput,
  asset: EffectAsset,
  instanceRoot: Container,
  warn?: (message: string) => void,
  createdAt = 0,
) {
  const placement = world({
    position: vec(input.x, input.y),
    rotation: euler(vec(input.rotationX, input.rotationY, input.rotationZ)),
    scale: vec(1, 1, 1),
  });
  const nodes: EffectNode[] = [];
  let time = 0;
  let unscaledTime = 0;
  const animations: (() => void)[] = [];
  const draws: ((dt: number, unscaledDt: number, capacity: number) => void)[] =
    [];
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
    updateVisibility(node, parent, n.delay, createdAt);
    nodes.push(node);
  }
  asset.nodes.forEach((n, i) => {
    const node = nodes[i];
    // _GenEffect -> AVGDisplayableUtil._ProcessTimescale (2801 VA
    // 0x184252EC0) visits active descendants once, before the first update.
    // A child disabled by FxDelay keeps its authored clock on activation.
    const activeAtSpawn = node.visible;
    if (n.clip) {
      const targets = new Map<number, EffectNode>([[0, node]]);
      const prefix = node.path ? `${node.path}/` : "";
      for (const child of nodes)
        if (child.path.startsWith(prefix) && child !== node)
          targets.set(propertyId(child.path.slice(prefix.length)), child);
      const animate = bindClip(n.clip, targets);
      const unscaled = activeAtSpawn || n.unscaledAnimation;
      animations.push(() => animate(unscaled ? unscaledTime : time));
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
        draws.push(() => {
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
        if (system.VelocityModule && !linearVelocity(system))
          warn?.(
            `Particle Velocity curves must all be in the same mode (${input.url}, ${n.name})`,
          );
        const particles = createParticleRenderer(node, system, renderer);
        const batch = geometryBatch(
          instanceRoot,
          asset,
          surface,
          rank,
          particles.vertexCount,
          particles.indices,
        );
        const tween = asset.fadeSystems.has(system);
        const unscaled = activeAtSpawn || system.useUnscaledTime;
        draws.push((dt, unscaledDt, capacity) => {
          // DelayedCallManager (0x3583D0) runs before BeginUpdateAll (0xAC76F0).
          // Reactivated systems receive the full frame, including startDelay.
          // AVGEffectItem._UpdateParticleCount (0x1843030E0) truncates the
          // scaled limit of each listed system. Prefabs are shared across instances.
          particles.advanceTime(
            unscaled ? unscaledDt : dt,
            tween
              ? Math.trunc(
                  Math.fround(system.InitialModule.maxNumParticles * capacity),
                )
              : undefined,
          );
          if (node.visible) particles.draw(batch, paint(node, surface, time));
          else batch.mesh.visible = false;
        });
      }
    }
  });
  return (
    seconds: number,
    {
      unscaledSeconds = seconds,
      capacity = 1,
      sinceSpawn,
      scaledTime,
    }: EffectFrame = {},
  ) => {
    time += seconds;
    unscaledTime += unscaledSeconds;
    // Material time stays scaled. DOLocalMove uses DOTween's float
    // elapsed time. Invoke uses the scaled frame clock.
    const elapsed = sinceSpawn ?? time;
    const now = scaledTime ?? createdAt + elapsed;
    // Both commands use DOLocalMove with the default DOTween ease. Move
    // the emitter itself so that world-space particles keep their positions.
    const move = input.move;
    // DoUpdateDelay (0x1848AD120) waits for positive time past the delay,
    // even for an instantaneous move.
    if (move && elapsed > move.delay) {
      const t =
        move.duration > 0
          ? Math.min(1, (elapsed - move.delay) / move.duration)
          : 1;
      const progress = dotweenDefaultEase(t);
      placement.position.x = input.x + (move.x - input.x) * progress;
      placement.position.y = input.y + (move.y - input.y) * progress;
    }
    for (const animate of animations) animate();
    for (let i = 0; i < nodes.length; i++) {
      const node = nodes[i],
        n = asset.nodes[i],
        parent = nodes[n.parent];
      updateVisibility(node, parent, n.delay, now);
      node.world = parent ? world(node.local, parent.world) : placement;
    }
    for (const draw of draws) draw(seconds, unscaledSeconds, capacity);
  };
}
