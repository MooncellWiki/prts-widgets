import type { MaterialPass } from "./materialPass";

// Keep Unity UVs through interpolation. The PC 2801 Dissolve UVTween
// fragment program (SHDR word 62) wraps before converting Unity V to Pixi V.
// Blend source channels are clamped to UNorm before Pixi premultiplication.
export function materialShader(pass: MaterialPass, ramRed: boolean) {
  const coord = pass.tween ? "fract(uv)" : "uv";
  // A shared surface can keep a stale _Amount or custom cutoff when the
  // selected pass has no dissolve. Disable the entire ramp in that case.
  const displaced = pass.disturb;
  const channels = ramRed ? "rrrr" : "rgba";
  const vertex = `
in vec2 aPosition;
in vec2 aUV;
in vec4 aTint;
in vec4 aMask;
in vec4 aWarp;
in vec4 aControl;
in vec4 aSecondary;
${pass.vertex ? "in vec4 aVertexWarp; uniform sampler2D uVertexNoise; uniform sampler2D uVertexWeight;" : ""}
${pass.weight ? "in vec4 aVertexWarp; out vec2 vWeight;" : ""}
uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;
uniform vec4 uWorldColorAlpha;
uniform vec4 uColor;
out vec2 vUV;
out vec4 vTint;
out vec4 vMask;
out vec4 vWarp;
out vec4 vControl;
out vec4 vSecondary;
void main(){
 vec2 pos=aPosition;
 ${pass.weight ? "vWeight=aVertexWarp.xy;" : ""}
 ${pass.vertex ? "pos+=texture2DLod(uVertexNoise,vec2(aVertexWarp.x,1.-aVertexWarp.y),0.).rg*aVertexWarp.zw*texture2DLod(uVertexWeight,vec2(aUV.x,1.-aUV.y),0.).rg;" : ""}
 gl_Position=vec4((uProjectionMatrix*uWorldTransformMatrix*uTransformMatrix*vec3(pos,1.)).xy,0.,1.);
 vUV=aUV; vMask=aMask; vWarp=aWarp; vControl=aControl; vSecondary=aSecondary;
 vTint=aTint*vec4(1.,1.,1.,uWorldColorAlpha.a*uColor.a);
}`;
  const fragment = `
in vec2 vUV;
in vec4 vTint;
in vec4 vMask;
in vec4 vWarp;
in vec4 vControl;
in vec4 vSecondary;
${pass.weight ? "in vec2 vWeight; uniform sampler2D uWeight;" : ""}
uniform sampler2D uMain;
uniform sampler2D uMask;
uniform sampler2D uNoise;
uniform sampler2D uAux;
vec2 texCoord(vec2 uv){
 vec2 p=${coord};
 return vec2(p.x,1.-p.y);
}
void main(){
 vec4 noiseValue=texture(uNoise,texCoord(vWarp.xy));
 vec4 aux=texture(uAux,texCoord(vWarp.zw));
 vec2 offset=vec2(0.);
 ${
   pass.anchor
     ? "offset=vControl.xy*(vec2(noiseValue.r)-vSecondary.xy)+vSecondary.zw*(vec2(aux.r)-vControl.zw);"
     : displaced
       ? `offset=vControl.xy*noiseValue.r*${pass.ram ? "vec2(1.)" : "aux.xy"};`
       : ""
 }
 ${pass.weight ? "offset*=texture(uWeight,texCoord(vWeight)).r;" : ""}
 vec4 tex=texture(uMain,texCoord(vUV+offset*${pass.anchor ? "1." : "vControl.z"}));
 vec4 mask=texture(uMask,texCoord(vMask.xy+offset*${pass.anchor ? "1." : "vControl.w"}));
 float ramp=${pass.dissolve ? "clamp((mask.r-vMask.z)/max(vMask.w,0.00001),0.,1.)" : "1."};
 ${pass.double ? "ramp*=clamp((aux.r-vSecondary.x)/max(vSecondary.y,0.00001),0.,1.);" : ""}
 vec4 tint=vTint${pass.ram ? `*aux.${channels}` : ""};
 float alpha=clamp(tex.a*tint.a*ramp,0.,1.);
 vec3 rgb=clamp(tex.rgb/max(tex.a,0.00001)*tint.rgb,0.,1.);
 finalColor=${pass.grab ? "noiseValue*mask.r*vTint.a" : "vec4(rgb*alpha,alpha)"};
}`;
  const gpu = `
struct GlobalUniforms {uProjectionMatrix:mat3x3f,uWorldTransformMatrix:mat3x3f,uWorldColorAlpha:vec4f,uResolution:vec2f};
struct LocalUniforms {uTransformMatrix:mat3x3f,uColor:vec4f,uRound:f32};
@group(0) @binding(0) var<uniform> globalUniforms: GlobalUniforms;
@group(1) @binding(0) var<uniform> localUniforms: LocalUniforms;
@group(2) @binding(0) var uMain: texture_2d<f32>;
@group(2) @binding(1) var uMainSampler: sampler;
@group(2) @binding(2) var uMask: texture_2d<f32>;
@group(2) @binding(3) var uMaskSampler: sampler;
@group(2) @binding(4) var uNoise: texture_2d<f32>;
@group(2) @binding(5) var uNoiseSampler: sampler;
@group(2) @binding(6) var uAux: texture_2d<f32>;
@group(2) @binding(7) var uAuxSampler: sampler;
${
  pass.vertex
    ? `@group(2) @binding(8) var uVertexNoise: texture_2d<f32>;
@group(2) @binding(9) var uVertexNoiseSampler: sampler;
@group(2) @binding(10) var uVertexWeight: texture_2d<f32>;
@group(2) @binding(11) var uVertexWeightSampler: sampler;`
    : ""
}
${
  pass.weight
    ? `@group(2) @binding(8) var uWeight: texture_2d<f32>;
@group(2) @binding(9) var uWeightSampler: sampler;`
    : ""
}
struct Out { @builtin(position) position:vec4f, @location(0) uv:vec2f, @location(1) tint:vec4f, @location(2) mask:vec4f, @location(3) warp:vec4f, @location(4) control:vec4f, @location(5) secondary:vec4f${pass.weight ? ", @location(6) weight:vec2f" : ""} };
@vertex fn mainVert(@location(0) aPosition:vec2f,@location(1) aUV:vec2f,@location(2) aTint:vec4f,@location(3) aMask:vec4f,@location(4) aWarp:vec4f,@location(5) aControl:vec4f,@location(6) aSecondary:vec4f${pass.vertex || pass.weight ? ",@location(7) aVertexWarp:vec4f" : ""})->Out{
 var pos=aPosition;
 ${pass.vertex ? "pos+=textureSampleLevel(uVertexNoise,uVertexNoiseSampler,vec2f(aVertexWarp.x,1.-aVertexWarp.y),0.).rg*aVertexWarp.zw*textureSampleLevel(uVertexWeight,uVertexWeightSampler,vec2f(aUV.x,1.-aUV.y),0.).rg;" : ""}
 let p=globalUniforms.uProjectionMatrix*globalUniforms.uWorldTransformMatrix*localUniforms.uTransformMatrix*vec3f(pos,1.);
 return Out(vec4f(p.xy,0.,1.),aUV,aTint*vec4f(1.,1.,1.,globalUniforms.uWorldColorAlpha.a*localUniforms.uColor.a),aMask,aWarp,aControl,aSecondary${pass.weight ? ", aVertexWarp.xy" : ""});
}
fn texCoord(uv:vec2f)->vec2f {
 let p=${coord};
 return vec2f(p.x,1.-p.y);
}
@fragment fn mainFrag(i:Out)->@location(0) vec4f {
 let noiseValue=textureSample(uNoise,uNoiseSampler,texCoord(i.warp.xy));
 let aux=textureSample(uAux,uAuxSampler,texCoord(i.warp.zw));
 var offset=vec2f(0.);
 ${
   pass.anchor
     ? "offset=i.control.xy*(vec2f(noiseValue.r)-i.secondary.xy)+i.secondary.zw*(vec2f(aux.r)-i.control.zw);"
     : displaced
       ? `offset=i.control.xy*noiseValue.r*${pass.ram ? "vec2f(1.)" : "aux.xy"};`
       : ""
 }
 ${pass.weight ? "offset*=textureSample(uWeight,uWeightSampler,texCoord(i.weight)).r;" : ""}
 let tex=textureSample(uMain,uMainSampler,texCoord(i.uv+offset*${pass.anchor ? "1." : "i.control.z"}));
 let m=textureSample(uMask,uMaskSampler,texCoord(i.mask.xy+offset*${pass.anchor ? "1." : "i.control.w"}));
 var ramp=${pass.dissolve ? "clamp((m.r-i.mask.z)/max(i.mask.w,0.00001),0.,1.)" : "1."};
 ${pass.double ? "ramp*=clamp((aux.r-i.secondary.x)/max(i.secondary.y,0.00001),0.,1.);" : ""}
 let tint=i.tint${pass.ram ? `*aux.${channels}` : ""};
 let a=clamp(tex.a*tint.a*ramp,0.,1.);
 let rgb=clamp(tex.rgb/max(tex.a,0.00001)*tint.rgb,vec3f(0.),vec3f(1.));
 return ${pass.grab ? "noiseValue*m.r*i.tint.a" : "vec4f(rgb*a,a)"};
}`;
  return {
    gl: { vertex, fragment },
    gpu: {
      vertex: { source: gpu, entryPoint: "mainVert" },
      fragment: { source: gpu, entryPoint: "mainFrag" },
    },
  };
}
