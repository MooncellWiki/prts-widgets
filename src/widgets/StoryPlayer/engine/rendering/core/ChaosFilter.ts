import { Filter, UniformGroup } from "pixi.js";

import { programs } from "./ScreenFilter";

// AVG shader profiles 2801, chaos_none / chaos_normal / chaos_hard.
// All three use the same colour pair and horizontal chaosRange (0.4).
// Values below are weight, blurRange, maskCenter.y, maskRadius and softness.
const profiles = [
  [0, 0, 0.5, 0, 0],
  [1, 1.084, 0.6, 0.017, 0.5],
  [1, 1.5, 0.6, 0, 0],
];

function pass(axis: "color" | "x" | "y", params: UniformGroup) {
  const direction = axis === "y" ? "0.0,1.0" : "1.0,0.0";
  const color = axis === "color";
  // Screen-space approximation of AVGSceneChaos. Apply the profile's
  // mask at every pass so the clear centre stays sharp. Preserve alpha.
  const sample = color
    ? "c.rgb+(a-c.rgb)*V(0.,0.54,0.27)+(b-c.rgb)*V(0.,0.158,0.61)"
    : "0.5*c.rgb+0.25*(a+b)";
  return new Filter({
    ...programs(
      `story-chaos-${axis}`,
      /* glsl */ `
uniform vec4 uInputSize;
uniform vec4 uOutputFrame;
uniform vec4 uMask;
uniform vec2 uOffsets;
void main(){
 vec2 uv=vTextureCoord;
 vec2 p=uv*uInputSize.xy/uOutputFrame.zw;
 float m=smoothstep(uMask.z,uMask.z+max(0.0001,uMask.w),distance(p,uMask.xy));
 vec2 d=m*${color ? "vec2(uOffsets.x,0.0)*uOutputFrame.zw*uInputSize.zw" : `vec2(${direction})*uOffsets.y*uInputPixel.zw`};
 vec4 c=sampleInput(uv);
 vec3 a=sampleInput(uv-d).rgb;
 vec3 b=sampleInput(uv+d).rgb;
 finalColor=vec4(${sample.replaceAll("V(", "vec3(")},c.a);
}`,
      /* wgsl */ `
struct Chaos { uMask:vec4f,uOffsets:vec2f }
@group(1) @binding(0) var<uniform> params:Chaos;
@fragment
fn mainFragment(@location(0) uv:vec2f)->@location(0) vec4f {
 let p=uv*gfu.uInputSize.xy/gfu.uOutputFrame.zw;
 let v=params.uMask;
 let m=smoothstep(v.z,v.z+max(0.0001,v.w),distance(p,v.xy));
 let d=m*${color ? "vec2f(params.uOffsets.x,0.0)*gfu.uOutputFrame.zw*gfu.uInputSize.zw" : `vec2f(${direction})*params.uOffsets.y*gfu.uInputPixel.zw`};
 let c=sampleInput(uv);
 let a=sampleInput(uv-d).rgb;
 let b=sampleInput(uv+d).rgb;
 return vec4f(${sample.replaceAll("V(", "vec3f(")},c.a);
}`,
    ),
    resolution: "inherit",
    resources: { params },
  });
}

// AVGSceneChaos.Render (0x184293960) performs colour separation followed
// by two masked blur passes. Pixi owns and recycles the intermediate targets.
export function chaosFilter() {
  const mask = new Float32Array(4);
  const offsets = new Float32Array(2);
  const params = new UniformGroup({
    uMask: { type: "vec4<f32>", value: mask },
    uOffsets: { type: "vec2<f32>", value: offsets },
  });
  const filters = [pass("color", params), pass("x", params), pass("y", params)];
  let current = profiles[0];
  let amount = 0;
  return {
    filters,
    transition(from: number | undefined, to: number, keep: boolean) {
      const previous = amount;
      const start = from === undefined ? current : (profiles[from] ?? current);
      const end = profiles[to] ?? profiles[0];
      return (t: number) => {
        amount = previous + (Number(keep) - previous) * t;
        current = start.map((v, i) => v + (end[i] - v) * t);
        const [weight, range, y, radius, softness] = current;
        mask.set([0.5, 1 - y, radius, softness]);
        offsets.set([0.4 * weight * 0.025, range]);
        params.update();
        return amount > 1e-5 && weight > 0;
      };
    },
    reset() {
      current = profiles[0];
      amount = 0;
    },
    destroy() {
      for (const filter of filters) filter.destroy();
    },
  };
}
