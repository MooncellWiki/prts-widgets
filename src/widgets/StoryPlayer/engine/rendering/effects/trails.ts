import { geometryBatch, paint, white } from "./material";
import {
  sample,
  sampleColor,
  evaluate,
  channel,
  type Gradient,
  type Curve,
  type Vector3,
  type Color,
  type ParticleSystem,
} from "./particleModules";
import { vec, mul, add } from "./transform";

import type { EffectAsset } from "./effectAsset";
import type { EffectNode } from "./effectInstance";
import type { Surface, Renderer } from "./effectPrefab";
import type { Particle } from "./particleSystem";
import type { Container } from "pixi.js";

export interface TrailRenderer extends Renderer {
  m_Time: number;
  m_MinVertexDistance: number;
  m_Emitting: boolean;
  m_Parameters: {
    widthMultiplier: number;
    widthCurve: Curve["maxCurve"];
    colorGradient: Gradient;
    textureMode: number;
  };
}
interface Point {
  pos: Vector3;
  time: number;
  width: number;
  color: Color;
}
function distance(a: Vector3, b: Vector3) {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}
function tint(a: Color, b: Color) {
  return { r: a.r * b.r, g: a.g * b.g, b: a.b * b.b, a: a.a * b.a };
}

// TrailModule::Update (0xB144B0) samples distance, not elapsed frames.
// Ribbon mode connects live particles, ordinary trails retain old points.
export function trails(
  root: Container,
  asset: EffectAsset,
  node: EffectNode,
  surface: Surface,
  renderer: Renderer,
  settings?: ParticleSystem["TrailModule"],
) {
  const standalone = renderer as TrailRenderer;
  const history = new Map<Particle | EffectNode, Point[]>();
  let batch: ReturnType<typeof geometryBatch> | undefined;
  let capacity = 0;
  const spacing =
    (settings?.minVertexDistance ?? standalone.m_MinVertexDistance) * 100;
  function record(key: Particle | EffectNode, point: Point) {
    const list = history.get(key) ?? [];
    if (
      !list.length ||
      distance(list[list.length - 1].pos, point.pos) >= Math.max(spacing, 0.001)
    )
      list.push(point);
    history.set(key, list);
  }
  return (
    time: number,
    live: Particle[] = [],
    project?: (p: Particle) => Vector3,
  ) => {
    const strips: Point[][] = [];
    if (!node.visible) {
      history.clear();
      if (batch) batch.mesh.visible = false;
      return;
    }
    if (!settings) {
      if (standalone.m_Emitting)
        record(node, {
          pos: node.world.position,
          time,
          color: white,
          width: 100 * standalone.m_Parameters.widthMultiplier,
        });
    } else if (project) {
      const ribbons = Array.from(
        { length: Math.max(1, settings.ribbonCount) },
        () => [] as Point[],
      );
      live.forEach((p, i) => {
        if (p.meshRandom > settings.ratio) return;
        const point = {
          time,
          pos: project(p),
          width: 100 * (settings.sizeAffectsWidth ? p.sizeX : 1),
          color: tint(
            settings.inheritParticleColor ? p.color : white,
            sampleColor(
              settings.colorOverLifetime,
              p.normalizedAge,
              p.meshRandom,
            ),
          ),
        };
        if (settings.mode === 1) ribbons[i % ribbons.length].push(point);
        else record(p, point);
      });
      if (settings.mode === 1) strips.push(...ribbons);
    }
    for (const [key, points] of history) {
      if (settings && "lifetime" in key) {
        if (settings.dieWithParticles && !live.includes(key)) {
          history.delete(key);
          continue;
        }
        const duration =
          sample(settings.lifetime, key.normalizedAge, key.meshRandom) *
          key.lifetime *
          (settings.sizeAffectsLifetime ? key.sizeX : 1);
        while (points.length && points[0].time < time - duration)
          points.shift();
      } else
        while (points.length && points[0].time < time - standalone.m_Time)
          points.shift();
      if (points.length) strips.push(points);
      else history.delete(key);
    }
    const segments = strips.reduce((n, p) => n + Math.max(0, p.length - 1), 0);
    if (!segments) {
      if (batch) batch.mesh.visible = false;
      return;
    }
    if (segments > capacity || !batch) {
      batch?.mesh.destroy();
      capacity = 2 ** Math.ceil(Math.log2(segments));
      const indices = new Uint32Array(capacity * 6);
      for (let j = 0; j < capacity; j++) {
        const i = j * 4;
        indices.set([i, i + 1, i + 2, i + 2, i + 1, i + 3], j * 6);
      }
      batch = geometryBatch(
        root,
        asset,
        surface,
        renderer.m_SortingOrder,
        capacity * 4,
        indices,
      );
    }
    batch.mesh.visible = true;
    const style = paint(node, surface, time);
    let index = 0;
    for (const strip of strips) {
      let length = 0;
      for (let j = 1; j < strip.length; j++) {
        const a = strip[j - 1],
          b = strip[j],
          d = distance(a.pos, b.pos) || 1;
        const normal = vec((b.pos.y - a.pos.y) / d, (a.pos.x - b.pos.x) / d);
        for (const point of [a, b]) {
          const t = 1 - (point === a ? j - 1 : j) / (strip.length - 1);
          const u =
            (settings?.textureMode ?? standalone.m_Parameters.textureMode) === 1
              ? length / 100
              : t;
          const width =
            point.width *
            (settings
              ? sample(settings.widthOverTrail, t, 0.5)
              : evaluate(standalone.m_Parameters.widthCurve.m_Curve, t));
          const gradient = (k: keyof Color) =>
            channel(standalone.m_Parameters.colorGradient, k, t);
          const c = settings
            ? tint(point.color, sampleColor(settings.colorOverTrail, t, 0.5))
            : {
                r: gradient("r"),
                g: gradient("g"),
                b: gradient("b"),
                a: gradient("a"),
              };
          for (const v of [0, 1])
            batch.vertex(
              index++,
              add(point.pos, mul(normal, width * (v - 0.5))),
              u,
              v,
              c,
              style,
            );
          if (point === a) length += d;
        }
      }
    }
    batch.mesh.geometry.positions.fill(0, index * 2);
    batch.upload();
  };
}
