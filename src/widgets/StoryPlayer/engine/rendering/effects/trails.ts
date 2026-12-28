import { setSceneDepth } from "../core/LayerGraph";

import { geometryBatch, paint, white } from "./material";
import {
  pixelsPerUnit,
  planeDistance,
  cameraZ,
  type ParticleFrame,
} from "./particleEmitter";
import {
  channel,
  sample,
  sampleColor,
  type Curve,
  type Gradient,
} from "./particleModules";
import {
  appendPoint,
  tintTrail,
  trailDistance,
  type TrailPoint,
  type TrailStrip,
} from "./particleTrails";
import { vec, add, mul } from "./transform";

import type { EffectAsset } from "./effectAsset";
import type { Renderer, Surface } from "./effectPrefab";
import type { EffectNode } from "./effectSimulation";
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

// A trail is a separate scene leaf, including when no particle body is
// drawn. Only prepare updates history. Repeated draws reuse this frame.
export function attachTrails(
  root: Container,
  asset: EffectAsset,
  node: EffectNode,
  surface: Surface,
  renderer: Renderer,
  rank: number,
  frame?: ParticleFrame,
) {
  const batch = geometryBatch(
    root,
    asset,
    surface,
    rank,
    4,
    new Uint32Array(6),
  );
  batch.mesh.visible = false;
  const standalone = renderer as TrailRenderer;
  const settings = frame?.system.TrailModule;
  let nodeTime = 0;
  const points: TrailPoint[] = [];
  let strips: readonly TrailStrip[] = [];
  const coordinate = (point: TrailPoint) => {
    if (!frame) return point.position;
    const pos =
      !settings?.worldSpace && frame.system.moveWithTransform === 0
        ? add(frame.origin(), frame.toWorldVector(point.position))
        : point.position;
    return mul(add(pos, vec(0, 0, -planeDistance - cameraZ)), pixelsPerUnit);
  };
  const params = standalone.m_Parameters;
  const width: Curve | undefined = params && {
    minMaxState: 1,
    scalar: 1,
    minScalar: 1,
    maxCurve: params.widthCurve,
  };
  return {
    prepare(time: number) {
      nodeTime = time;
      if (!node.activeInHierarchy) {
        points.length = 0;
        strips = [];
        return;
      }
      if (frame) {
        strips = frame.trails;
        return;
      }
      if (standalone.m_Emitting)
        appendPoint(
          points,
          {
            position: { ...node.world.position },
            time,
            width: pixelsPerUnit,
            color: white,
            random: 0.5,
          },
          standalone.m_MinVertexDistance * pixelsPerUnit,
        );
      const cutoff = time - (node.trailTime ?? standalone.m_Time);
      while (points.length && points[0].time < cutoff) points.shift();
      strips = points.length > 1 ? [points] : [];
    },
    draw() {
      const segments = strips.reduce((n, s) => n + s.length - 1, 0);
      batch.mesh.visible = segments > 0;
      if (!segments) return;
      const style = paint(node, surface, nodeTime);
      const indices = batch.reserve(segments * 4, segments * 6);
      const scale = frame ? pixelsPerUnit * Math.abs(frame.sizeScale.x) : 1;
      let index = 0,
        vertex = 0,
        min = Infinity,
        max = -Infinity;
      for (const strip of strips) {
        const positions = strip.map(coordinate);
        const distances = [0];
        for (let i = 1; i < positions.length; i++)
          distances.push(
            distances[i - 1] + trailDistance(positions[i - 1], positions[i]),
          );
        const total = distances[distances.length - 1] || 1;
        for (let j = 1; j < strip.length; j++) {
          const a = positions[j - 1],
            b = positions[j];
          const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
          const normal = vec((b.y - a.y) / length, (a.x - b.x) / length);
          indices.set(
            [
              vertex,
              vertex + 1,
              vertex + 2,
              vertex + 2,
              vertex + 1,
              vertex + 3,
            ],
            index,
          );
          index += 6;
          for (const k of [j - 1, j]) {
            const point = strip[k],
              pos = positions[k];
            min = Math.min(min, pos.z);
            max = Math.max(max, pos.z);
            const t = 1 - distances[k] / total;
            const mode = settings?.textureMode ?? params.textureMode;
            const u =
              mode === 1
                ? distances[k] / pixelsPerUnit
                : mode === 2
                  ? 1 - k / (strip.length - 1)
                  : t;
            const size = settings
              ? sample(settings.widthOverTrail, t, point.random)
              : (node.trailWidth ?? params.widthMultiplier) * sample(width!, t);
            const ramp = (name: keyof typeof white) =>
              channel(params.colorGradient, name, t * 65535);
            const color = settings
              ? tintTrail(
                  point.color,
                  sampleColor(settings.colorOverTrail, t, point.random),
                )
              : { r: ramp("r"), g: ramp("g"), b: ramp("b"), a: ramp("a") };
            for (const v of [0, 1])
              batch.vertex(
                vertex++,
                add(pos, mul(normal, scale * point.width * size * (v - 0.5))),
                u,
                v,
                color,
                style,
              );
          }
        }
      }
      setSceneDepth(
        batch.mesh,
        (min + max) / 2 + (renderer.m_SortingFudge ?? 0) * pixelsPerUnit,
      );
      batch.upload(style);
    },
  };
}
