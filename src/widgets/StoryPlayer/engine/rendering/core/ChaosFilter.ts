import {
  BlurFilter,
  Filter,
  GlProgram,
  GpuProgram,
  UniformGroup,
  defaultFilterVert,
} from "pixi.js";

// arts/avg_shader_profile.5cac50.ab (2801). Components: weight, blur
// radius, mask center Y (Unity UV), mask radius and smoothness.
const presets = [
  [0, 0, 0.5, 0, 0], // chaos_none
  [1, 1.084, 0.6, 0.017, 0.5], // chaos_normal
  [1, 1.5, 0.6, 0, 0], // chaos_hard
];
const fragment = `
in vec2 vTextureCoord;
uniform sampler2D uTexture;
uniform highp vec4 uInputSize;
uniform highp vec4 uOutputFrame;
uniform vec4 uChaos;
void main(){
 vec2 uv=vTextureCoord;
 vec2 p=uv*uInputSize.xy/uOutputFrame.zw;
 float mask=smoothstep(uChaos.z,uChaos.z+max(0.0001,uChaos.w),distance(p,vec2(0.5,1.0-uChaos.y)));
 vec2 offset=vec2(0.4*mask*uChaos.x*0.025,0.0)*uOutputFrame.zw*uInputSize.zw;
 vec4 c=texture(uTexture,uv);
 vec3 a=texture(uTexture,uv-offset).rgb;
 vec3 b=texture(uTexture,uv+offset).rgb;
 finalColor=vec4(c.rgb+(a-c.rgb)*vec3(0.0,0.54,0.27)+(b-c.rgb)*vec3(0.0,0.158,0.61),c.a);
}`;
const gpu = `
struct Globals{size:vec4f,pixel:vec4f,bounds:vec4f,frame:vec4f,globalFrame:vec4f,outputSize:vec4f}
struct Params{uChaos:vec4f}
@group(0) @binding(0) var<uniform> g:Globals;
@group(0) @binding(1) var uTexture:texture_2d<f32>;
@group(0) @binding(2) var uSampler:sampler;
@group(1) @binding(0) var<uniform> params:Params;
struct Vertex{@builtin(position) position:vec4f,@location(0) uv:vec2f}
@vertex fn vert(@location(0) aPosition:vec2f)->Vertex{
 let xy=(aPosition*g.frame.zw+g.frame.xy)/g.outputSize.xy;
 return Vertex(vec4f(2.*xy.x-1.,(2.*xy.y-1.)*g.outputSize.z,0.,1.),aPosition*g.frame.zw*g.size.zw);
}
@fragment fn frag(@location(0) uv:vec2f)->@location(0) vec4f {
 let v=params.uChaos;
 let p=uv*g.size.xy/g.frame.zw;
 let mask=smoothstep(v.z,v.z+max(0.0001,v.w),distance(p,vec2f(0.5,1.-v.y)));
 let offset=vec2f(0.4*mask*v.x*0.025,0.)*g.frame.zw*g.size.zw;
 let c=textureSample(uTexture,uSampler,uv);
 let a=textureSample(uTexture,uSampler,uv-offset).rgb;
 let b=textureSample(uTexture,uSampler,uv+offset).rgb;
 return vec4f(c.rgb+(a-c.rgb)*vec3f(0.,0.54,0.27)+(b-c.rgb)*vec3f(0.,0.158,0.61),c.a);
}`;

// Approximate the chromatic shift in screen space. Pixi's separable blur
// executes one horizontal and one vertical pass after the color pass.
export function chaosFilter() {
  const v = new Float32Array(4);
  const params = new UniformGroup({ uChaos: { value: v, type: "vec4<f32>" } });
  const color = new Filter({
    glProgram: GlProgram.from({ vertex: defaultFilterVert, fragment }),
    gpuProgram: GpuProgram.from({
      vertex: { source: gpu, entryPoint: "vert" },
      fragment: { source: gpu, entryPoint: "frag" },
    }),
    resources: { params },
  });
  const blur = new BlurFilter({ quality: 1, strength: 0 });
  blur.repeatEdgePixels = true;
  return {
    color,
    blur,
    apply(from: number, to: number, t: number) {
      const value = (i: number) =>
        presets[from][i] + (presets[to][i] - presets[from][i]) * t;
      v.set([value(0), value(2), value(3), value(4)]);
      params.update();
      blur.strength = value(1);
    },
  };
}
