import {
  normalizedAge,
  sample,
  sampleColor,
  type ParticleSystem,
  type Vector3,
  type Color,
} from "./particleModules";

import type { Particle } from "./particleSystem";

type Settings = NonNullable<ParticleSystem["TrailModule"]>;
export interface TrailPoint {
  position: Vector3;
  time: number;
  color: Color;
  width: number;
  random: number;
}
export type TrailStrip = readonly TrailPoint[];
export function tintTrail(a: Color, b: Color) {
  return { r: a.r * b.r, g: a.g * b.g, b: a.b * b.b, a: a.a * b.a };
}
export function trailDistance(a: Vector3, b: Vector3) {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

// TrailModule::Update (0xB144B0). Keep the head moving continuously,
// fixing a new point only once it has travelled the minimum distance.
export function appendPoint(
  points: TrailPoint[],
  point: TrailPoint,
  spacing: number,
) {
  if (!points.length) {
    points.push(point);
    return;
  }
  const previous = points[points.length - 1];
  if (
    points.length > 1 &&
    trailDistance(points[points.length - 2].position, previous.position) <
      Math.max(1e-6, spacing)
  ) {
    points[points.length - 1] = point;
  } else if (trailDistance(previous.position, point.position) > 1e-7)
    points.push(point);
}

export function createParticleTrails(
  settings: Settings,
  project: (p: Vector3) => Vector3,
) {
  const history = new Map<
    Particle,
    { points: TrailPoint[]; duration: number }
  >();
  let time = 0;
  const ribbons: TrailPoint[][] = Array.from(
    { length: Math.max(1, settings.ribbonCount) },
    () => [],
  );
  function build(p: Particle, random: number): TrailPoint {
    const age = normalizedAge(p.agePercent);
    const color = sampleColor(settings.colorOverLifetime, age, random);
    return {
      position: settings.worldSpace ? project(p.position) : { ...p.position },
      color: settings.inheritParticleColor ? tintTrail(color, p.color) : color,
      time,
      width: settings.sizeAffectsWidth ? p.sizeX : 1,
      random,
    };
  }
  return {
    step(dt: number) {
      time += dt;
    },
    record(p: Particle, random: number) {
      if (random > settings.ratio || settings.ratio <= 0) return;
      if (!history.has(p)) history.set(p, { points: [], duration: 0 });
      if (settings.mode === 1) return;
      const point = build(p, random);
      const track = history.get(p)!;
      track.duration =
        (sample(settings.lifetime, normalizedAge(p.agePercent), random) /
          p.inverseLifetime) *
        (settings.sizeAffectsLifetime ? p.sizeX : 1);
      appendPoint(track.points, point, settings.minVertexDistance);
    },
    // Particle identity survives slot compaction. Ribbons follow birth
    // order; a recycled simulation slot must never revive an expired tail.
    finish(randomOf: (p: Particle) => number): TrailStrip[] {
      const strips: TrailStrip[] = [];
      for (const ribbon of ribbons) ribbon.length = 0;
      let ordinal = 0;
      for (const [p, track] of history) {
        if (!p.alive && (settings.mode === 1 || settings.dieWithParticles)) {
          history.delete(p);
          continue;
        }
        if (settings.mode === 1) {
          ribbons[ordinal++ % ribbons.length].push(build(p, randomOf(p)));
          continue;
        }
        const points = track.points;
        if (
          p.alive &&
          points.length &&
          points[points.length - 1].time === time
        ) {
          points[points.length - 1] = build(p, randomOf(p));
        }
        while (points.length && points[0].time < time - track.duration)
          points.shift();
        if (!points.length) history.delete(p);
        if (points.length > 1) strips.push(points);
      }
      for (const ribbon of ribbons) if (ribbon.length > 1) strips.push(ribbon);
      return strips;
    },
  };
}
