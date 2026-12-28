import { Filter, UniformGroup, type Container } from "pixi.js";

import { dotweenDefaultEase } from "./DotweenEase";
import { programs } from "./ScreenFilter";

import type { TweenRunner } from "./TweenRunner";

// Android 2801 arts/avg_shader_profile. Each row is glichSpeed,
// glichThreshold, glichIntensity, glichLineNum, mask, filter and line RGB.
const off = [0, 0, 0, 0, 1, 1, 1, 0, 0, 0, 1];
const weak = [0.1, 0.272, 0.1, 0];
const middle = [0.1, 0.299, 0.234, 73.3];
const strong = [0.123, 0.268, 0.569, 100];
const blue = [0, 136, 176, 0, 38, 72];
const green = [0, 143, 84, 0, 24, 9];
const red = [188, 81, 68, 37, 1, 0];
const profiles = new Map<string, number[]>([["glitch_none", off]]);
for (const [name, colors] of [
  ["blue", blue],
  ["green", green],
  ["red", red],
] as const) {
  const rgb = colors.map((c) => c / 255);
  profiles.set(`${name}screen_weak`, [...weak, ...rgb, 192 / 255]);
  // The red profile intentionally swaps the middle and strong parameters.
  profiles.set(`${name}screen_middle`, [
    ...(name === "red" ? strong : middle),
    ...rgb,
    229 / 255,
  ]);
  profiles.set(`${name}screen_strong`, [
    ...(name === "red" ? middle : strong),
    ...rgb,
    226 / 255,
  ]);
}

function createGlitch(visual: Container, tweens: TweenRunner) {
  // Reconstruct the foreground treatment in premultiplied texture space.
  // Retain the silhouette alpha across the sampling displacement.
  const motion = new Float32Array(4),
    mask = new Float32Array(4),
    color = new Float32Array(4);
  const params = new UniformGroup({
    uMotion: { type: "vec4<f32>", value: motion },
    uMask: { type: "vec4<f32>", value: mask },
    uColor: { type: "vec4<f32>", value: color },
  });
  const filter = new Filter({
    ...programs(
      "story-character-glitch",
      /* glsl */ `
uniform vec4 uMotion;
uniform vec4 uMask;
uniform vec4 uColor;
uniform vec4 uInputSize;
uniform vec4 uOutputFrame;
void main() {
 vec2 uv=vTextureCoord;
 float y=uv.y*uInputSize.y/uOutputFrame.w;
 float line=floor(y*max(1.,uMotion.w));
 float phase=floor(uMask.w*uMotion.x*120.);
 float signal=fract(sin(line*12.9898+phase*78.233)*43758.5453);
 float shift=step(1.-uMotion.y,signal)*uMotion.z;
 vec4 c=sampleInput(uv);
 vec3 moved=sampleInput(uv+vec2(shift*0.08,0.)).rgb;
 vec3 shaded=min(vec3(c.a),moved*uMask.rgb+uColor.rgb*c.a);
 vec3 rgb=mix(shaded,vec3(c.a*uColor.w),shift);
 finalColor=vec4(mix(c.rgb,rgb,uMotion.z),c.a);
}`,
      /* wgsl */ `
struct Glitch{uMotion:vec4f,uMask:vec4f,uColor:vec4f}
@group(1) @binding(0) var<uniform> p:Glitch;
@fragment
fn mainFragment(@location(0) uv:vec2f)->@location(0) vec4f{
 let y=uv.y*gfu.uInputSize.y/gfu.uOutputFrame.w;
 let line=floor(y*max(1.,p.uMotion.w));
 let phase=floor(p.uMask.w*p.uMotion.x*120.);
 let signal=fract(sin(line*12.9898+phase*78.233)*43758.5453);
 let shift=step(1.-p.uMotion.y,signal)*p.uMotion.z;
 let c=sampleInput(uv);
 let moved=sampleInput(uv+vec2f(shift*0.08,0.)).rgb;
 let shaded=min(vec3f(c.a),moved*p.uMask.rgb+p.uColor.rgb*c.a);
 let rgb=mix(shaded,vec3f(c.a*p.uColor.w),shift);
 return vec4f(mix(c.rgb,rgb,p.uMotion.z),c.a);
}`,
    ),
    resources: { p: params },
    resolution: "inherit",
  });
  visual.filters = [...(visual.filters ?? []), filter];
  const release = tweens.subscribeUpdate((ms) => {
    mask[3] += ms / 1000;
    params.update();
  });
  function dispose() {
    release();
    tweens.killTarget(filter);
    states.delete(visual);
    visual.off("destroyed", dispose);
    if (!visual.destroyed)
      visual.filters = visual.filters?.filter((f) => f !== filter) ?? [];
    filter.destroy();
  }
  visual.once("destroyed", dispose);
  let values = off;
  return (start: number[] | undefined, end: number[], durationMs: number) => {
    tweens.killTarget(filter);
    const initial = start ?? values;
    const apply = (t: number) => {
      values = initial.map((v, i) => v + (end[i] - v) * t);
      motion.set(values.slice(0, 4));
      mask.set(values.slice(4, 7));
      color.set(values.slice(7));
      params.update();
    };
    if (durationMs > 0) apply(0);
    tweens.start(durationMs, apply, {
      target: filter,
      ease: dotweenDefaultEase,
      onComplete: () => {
        if (end === off) dispose();
      },
    });
  };
}

const states = new WeakMap<Container, ReturnType<typeof createGlitch>>();
export function tweenGlitch(
  visual: Container,
  tweens: TweenRunner,
  from: string,
  to: string,
  durationMs: number,
) {
  const start = profiles.get(from),
    end = profiles.get(to);
  if (!end) return;
  let transition = states.get(visual);
  if (!transition) {
    if (end === off && !start) return;
    transition = createGlitch(visual, tweens);
    states.set(visual, transition);
  }
  transition(start, end, durationMs);
}
