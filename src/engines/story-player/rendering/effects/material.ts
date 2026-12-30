import {
  Buffer,
  BufferUsage,
  Mesh,
  MeshGeometry,
  Shader,
  Texture,
  type Container,
} from "pixi.js";

import { property, type AnimatedNode } from "./animation";

import type { EffectAsset } from "./effectAsset";
import type { Surface } from "./effectPrefab";
import type { Color, Vector3 } from "./particleModules";

// Torappu/Particles (2801). Only the main texture is premultiplied.
// Dissolve AB reads the red channel independently of the mask's alpha.
const vertex = `
in vec2 aPosition;
in vec2 aUV;
in vec4 aTint;
in vec4 aMask;
uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;
uniform vec4 uWorldColorAlpha;
uniform vec4 uColor;
out vec2 vUV;
out vec4 vTint;
out vec4 vMask;
void main(){
 gl_Position=vec4((uProjectionMatrix*uWorldTransformMatrix*uTransformMatrix*vec3(aPosition,1.)).xy,0.,1.);
 vUV=aUV; vMask=aMask;
 vTint=aTint*vec4(1.,1.,1.,uWorldColorAlpha.a*uColor.a);
}`;

// PC 2801 Dissolve AB UVTween applies frc to both interpolated UVs
// (pixel program SHDR word 62). Flip Unity's V only after wrapping.
// GfxDeviceD3D11Base::CreateBlendState (0x762010) uses SrcAlpha for RGB.
// Reproduce UNorm source clamping before premultiplying for Pixi.
function programs(uvTween: boolean) {
  const coord = uvTween ? "fract(uv)" : "uv";
  const fragment = `
in vec2 vUV;
in vec4 vTint;
in vec4 vMask;
uniform sampler2D uMain;
uniform sampler2D uMask;
vec2 texCoord(vec2 uv){
 vec2 p=${coord};
 return vec2(p.x,1.-p.y);
}
void main(){
 vec4 tex=texture(uMain,texCoord(vUV));
 vec4 mask=texture(uMask,texCoord(vMask.xy));
 float ramp=clamp((mask.r-vMask.z)/max(vMask.w,0.00001),0.,1.);
 float alpha=clamp(tex.a*vTint.a*ramp,0.,1.);
 vec3 rgb=clamp(tex.rgb/max(tex.a,0.00001)*vTint.rgb,0.,1.);
 finalColor=vec4(rgb*alpha,alpha);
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
struct Out { @builtin(position) position:vec4f, @location(0) uv:vec2f, @location(1) tint:vec4f, @location(2) mask:vec4f };
@vertex fn mainVert(@location(0) aPosition:vec2f,@location(1) aUV:vec2f,@location(2) aTint:vec4f,@location(3) aMask:vec4f)->Out{
 let p=globalUniforms.uProjectionMatrix*globalUniforms.uWorldTransformMatrix*localUniforms.uTransformMatrix*vec3f(aPosition,1.);
 return Out(vec4f(p.xy,0.,1.),aUV,aTint*vec4f(1.,1.,1.,globalUniforms.uWorldColorAlpha.a*localUniforms.uColor.a),aMask);
}
fn texCoord(uv:vec2f)->vec2f {
 let p=${coord};
 return vec2f(p.x,1.-p.y);
}
@fragment fn mainFrag(i:Out)->@location(0) vec4f {
 let tex=textureSample(uMain,uMainSampler,texCoord(i.uv));
 let m=textureSample(uMask,uMaskSampler,texCoord(i.mask.xy));
 let ramp=clamp((m.r-i.mask.z)/max(i.mask.w,0.00001),0.,1.);
 let a=clamp(tex.a*i.tint.a*ramp,0.,1.);
 let rgb=clamp(tex.rgb/max(tex.a,0.00001)*i.tint.rgb,vec3f(0.),vec3f(1.));
 return vec4f(rgb*a,a);
}`;
  return {
    gl: { vertex, fragment },
    gpu: {
      vertex: { source: gpu, entryPoint: "mainVert" },
      fragment: { source: gpu, entryPoint: "mainFrag" },
    },
  };
}

const standardPrograms = programs(false);
const uvTweenPrograms = programs(true);
const uvTweenShader = "Dissolve/Dissolve AB UVTween";

export const white = { r: 1, g: 1, b: 1, a: 1 };
function rgba(c: Color) {
  return [c.r, c.g, c.b, c.a];
}
export function paint(node: AnimatedNode, s: Surface, time: number) {
  const tint =
    property(node, "_TintColor") ?? rgba(s.colors._TintColor ?? white);
  const flow =
    s.shader === uvTweenShader
      ? (property(node, "_UVTween") ??
        rgba(s.colors._UVTween ?? { r: 0, g: 0, b: 0, a: 0 }))
      : undefined;
  function uv(name: string, index: number) {
    const m = s.maps[name];
    const st = property(node, `${name}_ST`) ?? [
      m?.m_Scale.x ?? 1,
      m?.m_Scale.y ?? 1,
      m?.m_Offset.x ?? 0,
      m?.m_Offset.y ?? 0,
    ];
    return {
      sx: st[0],
      sy: st[1],
      x: st[2] + time * (flow?.[index] ?? 0),
      y: st[3] + time * (flow?.[index + 1] ?? 0),
    };
  }
  const amount = property(node, "_Amount")?.[0] ?? s.floats._Amount ?? 0;
  const width = s.floats._BorderWidth ?? 0.01;
  return {
    tint,
    main: uv("_MainTex", 0),
    mask: uv("_DissolveTex", 2),
    threshold: amount <= 0 ? -width : amount,
    width,
  };
}

// One indexed draw per renderer/material. Each instance owns its mutable
// buffers and uniforms. Shared textures and shader programs outlive it.
export function geometryBatch(
  parent: Container,
  asset: Pick<EffectAsset, "textures" | "masks">,
  s: Surface,
  order: number,
  count: number,
  indices: Uint32Array,
) {
  const main =
    asset.textures.get(s.maps._MainTex?.m_Texture?.$ref ?? -1) ?? Texture.WHITE;
  const mask =
    asset.masks.get(s.maps._DissolveTex?.m_Texture?.$ref ?? -1) ??
    Texture.WHITE;
  const shader = Shader.from({
    ...(s.shader === uvTweenShader ? uvTweenPrograms : standardPrograms),
    resources: {
      uMain: main.source,
      uMainSampler: main.source.style,
      uMask: mask.source,
      uMaskSampler: mask.source.style,
    },
  });
  let positions = new Float32Array(count * 2),
    uvs = new Float32Array(count * 2);
  const geometry = new MeshGeometry({ positions, uvs, indices });
  function attribute(name: string) {
    const data = new Float32Array(count * 4);
    geometry.addAttribute(name, {
      buffer: new Buffer({
        data,
        usage: BufferUsage.VERTEX | BufferUsage.COPY_DST,
      }),
      format: "float32x4",
      stride: 16,
      offset: 0,
    });
    return data;
  }
  let colors = attribute("aTint"),
    masks = attribute("aMask");
  const mesh = new Mesh({ geometry, shader, eventMode: "none" });
  mesh.zIndex = order;
  mesh.blendMode = s.shader.includes("Add") ? "add" : "normal";
  parent.addChild(mesh);
  mesh.once("destroyed", () => {
    geometry.destroy(true);
    shader.destroy(false);
  });
  return {
    mesh,
    // The next draw rewrites every active vertex. Keep the attached mesh,
    // geometry and Pixi buffers when a larger batch needs new backing arrays.
    resize(vertices: number, indices: Uint32Array) {
      positions = new Float32Array(vertices * 2);
      uvs = new Float32Array(vertices * 2);
      colors = new Float32Array(vertices * 4);
      masks = new Float32Array(vertices * 4);
      geometry.uvs = uvs;
      geometry.positions = positions;
      geometry.getBuffer("aTint").data = colors;
      geometry.getBuffer("aMask").data = masks;
      geometry.indices = indices;
    },
    vertex(
      i: number,
      p: Vector3,
      u: number,
      v: number,
      c: Color,
      style: ReturnType<typeof paint>,
    ) {
      const j = i * 2,
        k = i * 4,
        { main, mask, tint } = style;
      positions[j] = p.x;
      positions[j + 1] = -p.y;
      uvs[j] = u * main.sx + main.x;
      uvs[j + 1] = v * main.sy + main.y;
      masks[k] = u * mask.sx + mask.x;
      masks[k + 1] = v * mask.sy + mask.y;
      masks[k + 2] = style.threshold;
      masks[k + 3] = style.width;
      colors[k] = 2 * c.r * tint[0];
      colors[k + 1] = 2 * c.g * tint[1];
      colors[k + 2] = 2 * c.b * tint[2];
      colors[k + 3] = 2 * c.a * tint[3];
    },
    upload() {
      for (const name of ["aPosition", "aUV", "aMask", "aTint"])
        geometry.getBuffer(name).update();
    },
  };
}
