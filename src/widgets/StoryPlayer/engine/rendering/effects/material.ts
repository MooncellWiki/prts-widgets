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
import { backdrop } from "./backdrop";
import { uvMatrix } from "./uv";

import type { EffectAsset } from "./effectAsset";
import type { Surface } from "./effectPrefab";
import type { Color, Vector3 } from "./particleModules";

// Torappu/Particles (2801 GLES). Vertex colors carry straight tint and
// opacity. Pixi samples premultiplied textures. Dissolve uses the red
// channel of the secondary UV and a narrow ramp around _Amount.
const vertex = `
in vec2 aPosition;
in vec2 aUV;
in vec4 aTint;
in vec4 aMask;in vec4 aWarp;in vec4 aControl;
uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;
uniform vec4 uWorldColorAlpha;
uniform vec4 uColor;
out vec2 vUV;
out vec4 vTint;
out vec4 vMask;out vec4 vWarp;out vec4 vControl;
void main(){
 gl_Position=vec4((uProjectionMatrix*uWorldTransformMatrix*uTransformMatrix*vec3(aPosition,1.)).xy,0.,1.);
 vWarp=aWarp; vControl=aControl; vUV=aUV; vMask=aMask;
 vTint=aTint*vec4(1.,1.,1.,uWorldColorAlpha.a*uColor.a);
}`;
const fragment = `
in vec2 vUV;
in vec4 vTint;
in vec4 vMask;in vec4 vWarp;in vec4 vControl;uniform sampler2D uNoise; uniform sampler2D uAux;
uniform sampler2D uMain;
uniform sampler2D uMask;
void main(){
 vec4 aux=texture(uAux,vWarp.zw);
 vec4 noiseSample=texture(uNoise,vWarp.xy);
 vec2 offset=vControl.xy*noiseSample.NOISE_CHANNEL*WEIGHT;
 vec4 tex=texture(uMain,vUV+offset*vControl.z).MAIN_CHANNEL*MULTIPLIER;
 vec4 mask=texture(uMask,vMask.xy+offset*vControl.w);
 float ramp=clamp((mask.r/max(mask.a,0.00001)-vMask.z)/max(vMask.w,0.00001),0.,1.);
 float alpha=clamp(tex.a*vTint.a*ramp,0.,1.);
 finalColor=vec4(tex.rgb/max(tex.a,0.00001)*vTint.rgb*alpha,alpha);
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
@group(2) @binding(5) var uNoiseSampler:sampler;
@group(2) @binding(6) var uAux: texture_2d<f32>;
@group(2) @binding(7) var uAuxSampler:sampler;
struct Out { @builtin(position) position:vec4f, @location(0) uv:vec2f, @location(1) tint:vec4f, @location(2) mask:vec4f,@location(3) warp:vec4f,@location(4) control:vec4f };
@vertex fn mainVert(@location(0) aPosition:vec2f,@location(1) aUV:vec2f,@location(2) aTint:vec4f,@location(3) aMask:vec4f,@location(4) aWarp:vec4f,@location(5) aControl:vec4f)->Out{
 let p=globalUniforms.uProjectionMatrix*globalUniforms.uWorldTransformMatrix*localUniforms.uTransformMatrix*vec3f(aPosition,1.);
 return Out(vec4f(p.xy,0.,1.),aUV,aTint*vec4f(1.,1.,1.,globalUniforms.uWorldColorAlpha.a*localUniforms.uColor.a),aMask,aWarp,aControl);
}
@fragment fn mainFrag(i:Out)->@location(0) vec4f {
 let aux=textureSample(uAux,uAuxSampler,i.warp.zw);
 let noiseSample=textureSample(uNoise,uNoiseSampler,i.warp.xy);
 let offset=i.control.xy*noiseSample.NOISE_CHANNEL*WEIGHT;
 let tex=textureSample(uMain,uMainSampler,i.uv+offset*i.control.z).MAIN_CHANNEL*MULTIPLIER;
 let m=textureSample(uMask,uMaskSampler,i.mask.xy+offset*i.control.w);
 let ramp=clamp((m.r/max(m.a,0.00001)-i.mask.z)/max(i.mask.w,0.00001),0.,1.);
 let a=clamp(tex.a*i.tint.a*ramp,0.,1.);
 return vec4f(tex.rgb/max(tex.a,0.00001)*i.tint.rgb*a,a);
}`;

export const white = { r: 1, g: 1, b: 1, a: 1 };
function rgba(c: Color) {
  return [c.r, c.g, c.b, c.a];
}
export function paint(node: AnimatedNode, s: Surface, time: number) {
  function vector(key: string, defaults: number[]) {
    const v = property(node, key);
    return v ? defaults.map((d, i) => v[i] ?? d) : defaults;
  }
  const tintKey = s.colors._MainColor
    ? "_MainColor"
    : s.colors._TintColor
      ? "_TintColor"
      : "_Color";
  const tint = vector(tintKey, rgba(s.colors[tintKey] ?? white));
  const anchor = !!s.maps._DisturTex;
  const flow =
    anchor || s.shader.includes("UVTween")
      ? (property(node, "_UVTween") ??
        rgba(s.colors._UVTween ?? { r: 0, g: 0, b: 0, a: 0 }))
      : undefined;
  function uv(name: string, index: number) {
    const m = s.maps[name];
    const st = vector(`${name}_ST`, [
      m?.m_Scale.x ?? 1,
      m?.m_Scale.y ?? 1,
      m?.m_Offset.x ?? 0,
      m?.m_Offset.y ?? 0,
    ]);
    const map = name.slice(0, -3);
    return uvMatrix(
      node,
      s.scripts,
      name,
      time,
      st[0],
      st[1],
      st[2] + time * (flow?.[index] ?? s.floats[`${map}USpeed`] ?? 0),
      st[3] + time * (flow?.[index + 1] ?? s.floats[`${map}VSpeed`] ?? 0),
    );
  }
  const double = !!s.maps._DissolveTex_02;
  const key = double ? "_Amount_01" : "_Amount";
  const amount = property(node, key)?.[0] ?? s.floats[key] ?? 0;
  const width =
    (double ? s.floats._BorderWidth_01 : s.floats._BorderWidth) ?? 0.01;
  return {
    tint,
    vertexUV: uv("_VertexDisturbTex", 8),
    vertexIntensity:
      property(node, "_VertexDisturbIntensity") ??
      rgba(s.colors._VertexDisturbIntensity ?? { r: 0, g: 0, b: 0, a: 0 }),
    intensity: property(node, "_Intensity")?.[0] ?? s.floats._Intensity ?? 0,
    noise: anchor ? uv("_DisturTex", 0) : uv("_DisturbTex", 4),
    second: property(node, "_Amount_02")?.[0] ?? s.floats._Amount_02 ?? 0,
    aux: double
      ? uv("_DissolveTex_02", 6)
      : anchor
        ? uv("_DisturTex_02", 2)
        : uv(s.maps._RamTex ? "_RamTex" : "_WeightTex", 6),
    intensityU: property(node, "_IntensityU")?.[0] ?? s.floats._IntensityU ?? 0,
    intensityV: property(node, "_IntensityV")?.[0] ?? s.floats._IntensityV ?? 0,
    opacity: property(node, "_Opacity")?.[0] ?? s.floats._Opacity ?? 1,
    main: uv("_MainTex", anchor ? 4 : 0),
    mask: uv(double ? "_DissolveTex_01" : "_DissolveTex", anchor ? 4 : 2),
    threshold:
      (anchor && !s.floats._ToggleUseDissolve) || amount <= 0 ? -width : amount,
    width,
  };
}

// One indexed draw per renderer/material. Each instance owns its mutable
// buffers and uniforms. Shared textures and shader programs outlive it.
export function geometryBatch(
  parent: Container,
  asset: EffectAsset,
  s: Surface,
  order: number,
  count: number,
  indices: Uint32Array,
  override?: Texture,
) {
  const texture = (name: string) =>
    asset.textures.get(s.maps[name]?.m_Texture?.$ref ?? -1) ?? Texture.WHITE;
  const grab = s.shader.includes("GrabPass");
  const major = s.shader.includes("VertexColor Major");
  const legacy = s.shader.startsWith("Legacy") || s.shader === "Standard";
  const vertexMap = s.maps._VertexDisturbTex?.m_Texture
    ? vertexPixels(texture("_VertexDisturbTex"))
    : null;
  const main = override ?? texture("_MainTex"),
    mask = grab
      ? texture("_MaskTex")
      : texture(s.maps._DissolveTex_01 ? "_DissolveTex_01" : "_DissolveTex"),
    noise = texture(s.maps._DisturTex ? "_DisturTex" : "_DisturbTex"),
    aux = texture(
      s.maps._DissolveTex_02
        ? "_DissolveTex_02"
        : s.maps._DisturTex
          ? "_DisturTex_02"
          : s.maps._RamTex
            ? "_RamTex"
            : "_WeightTex",
    );
  // Stream layout in 2801: UV, Custom1.xyzw, Custom2.xy(zw).
  // Ram multiplies the output. Weight modulates displacement instead.
  const channel = (n: number) =>
    ["rgba", "rrrr", "gggg", "bbbb", "aaaa"][n] ?? "rgba";
  function variant(source: string) {
    const f = s.floats;
    if (grab) {
      const start = source.indexOf(
        source === gpu ? " let offset=" : " vec2 offset=",
      );
      const stop = source.lastIndexOf("}");
      // Encode the displacement in premultiplied RG for a layer-local backdrop pass.
      return (
        source.slice(0, start) +
        (source === gpu
          ? "let weight=textureSample(uMask,uMaskSampler,i.mask.xy).r*i.tint.a;return noiseSample*weight;"
          : "float weight=texture(uMask,vMask.xy).r*vTint.a;finalColor=noiseSample*weight;") +
        source.slice(stop)
      );
    }
    if (s.maps._DissolveTex_02) {
      const control = source === gpu ? "i.control" : "vControl";
      source = source.replace(
        "*ramp,",
        `*ramp*clamp((aux.r-${control}.x)/${control}.y,0.,1.),`,
      );
    }
    if (s.maps._DisturTex) {
      // Anchor offsets are applied before multiplying by intensity.
      const v = source === gpu ? "vec2f" : "vec2";
      const pair = (x: number, y: number) =>
        `${v}(${(x ?? 0).toFixed(6)},${(y ?? 0).toFixed(6)})`;
      const second = f._ToggleUseDisturb2
        ? `+(${v}(aux.r)-${pair(f._AnchorU_02, f._AnchorV_02)})*${pair(f._IntensityU_02, -(f._IntensityV_02 ?? 0))}`
        : "";
      source = source.replace(
        "noiseSample.NOISE_CHANNEL*WEIGHT",
        `(${v}(noiseSample.r)-${pair(f._AnchorU, f._AnchorV)})${second}`,
      );
    }

    return source
      .replace("NOISE_CHANNEL", "rgba"[s.floats._DisturbTexChannel] ?? "r")
      .replace("MAIN_CHANNEL", channel(s.floats._MainTexChannel))
      .replace(
        "MULTIPLIER",
        s.maps._RamTex ? `aux.${channel(s.floats._RamTexChannel)}` : "1.0",
      )
      .replace("WEIGHT", s.maps._WeightTex ? "aux.xy" : "1.0");
  }
  const program = variant(gpu);
  const shader = Shader.from({
    gl: { vertex, fragment: variant(fragment) },
    gpu: {
      vertex: { source: program, entryPoint: "mainVert" },
      fragment: { source: program, entryPoint: "mainFrag" },
    },
    resources: {
      uAux: aux.source,
      uAuxSampler: aux.source.style,
      uNoise: noise.source,
      uNoiseSampler: noise.source.style,
      uMain: main.source,
      uMainSampler: main.source.style,
      uMask: mask.source,
      uMaskSampler: mask.source.style,
    },
  });
  const positions = new Float32Array(count * 2),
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
  const colors = attribute("aTint"),
    masks = attribute("aMask"),
    warps = attribute("aWarp"),
    controls = attribute("aControl");
  const mesh = new Mesh({ geometry, shader, eventMode: "none" });
  mesh.zIndex = order;
  mesh.blendMode = s.shader.includes("Add") ? "add" : "normal";
  const filter = grab
    ? backdrop(
        "finalColor=sampleScene(vTextureCoord+front.rg*vec2(1.0,-1.0)*uBlend*uInputSize.zw*vec2(1280.0,720.0));",
        "out=sampleScene(uv+front.rg*vec2f(1.0,-1.0)*blendUniforms.uBlend*gfu.uInputSize.zw*vec2f(1280.0,720.0));",
      )
    : undefined;
  if (filter) {
    filter.padding = 64;
    mesh.filters = [filter];
  }
  parent.addChild(mesh);
  mesh.once("destroyed", () => {
    filter?.destroy();
    geometry.destroy(true);
    shader.destroy(false);
  });
  return {
    mesh,
    vertex(
      i: number,
      p: Vector3,
      u: number,
      v: number,
      c: Color,
      style: ReturnType<typeof paint>,
      custom?: number[],
      normalZ?: number,
    ) {
      const j = i * 2,
        k = i * 4,
        { main, mask, tint } = style;
      positions[j] = p.x;
      positions[j + 1] = -p.y;
      if (vertexMap) {
        const { sx, sy, x, y } = style.vertexUV;
        const a = (u * sx + x) % 1,
          b = (1 - v * sy - y) % 1;
        const index =
          (Math.floor((a < 0 ? a + 1 : a) * vertexMap.width) +
            Math.floor((b < 0 ? b + 1 : b) * vertexMap.height) *
              vertexMap.width) *
          4;
        positions[j] +=
          (vertexMap.data[index] / 255) * style.vertexIntensity[0] * 100;
        positions[j + 1] -=
          (vertexMap.data[index + 1] / 255) * style.vertexIntensity[1] * 100;
      }
      uvs[j] = u * main.sx + v * main.xy + main.x;
      uvs[j + 1] = 1 - v * main.sy - u * main.yx - main.y;
      masks[k] = u * mask.sx + v * mask.xy + mask.x;
      masks[k + 1] = 1 - v * mask.sy - u * mask.yx - mask.y;
      if (custom) {
        uvs[j] += custom[0];
        uvs[j + 1] -= custom[1];
        masks[k] += custom[2];
        masks[k + 1] -= custom[3];
      }
      warps[k] = u * style.noise.sx + v * style.noise.xy + style.noise.x;
      warps[k + 1] =
        1 - v * style.noise.sy - u * style.noise.yx - style.noise.y;
      warps[k + 2] = u * style.aux.sx + v * style.aux.xy + style.aux.x;
      warps[k + 3] = 1 - v * style.aux.sy - u * style.aux.yx - style.aux.y;
      controls[k] = style.intensityU + (custom?.[5] ?? 0);
      controls[k + 1] = -style.intensityV - (custom?.[5] ?? 0);
      controls[k + 2] = s.floats._DisturbInfluenceMainUV ?? 1;
      controls[k + 3] = s.floats._DisturbInfluenceDissolveUV ?? 0;
      if (s.maps._DissolveTex_02) {
        controls[k + 1] = Math.max(0.00001, s.floats._BorderWidth_02 ?? 0.01);
        controls[k] = style.second <= 0 ? -controls[k + 1] : style.second;
        controls[k + 2] = controls[k + 3] = 0;
      }
      masks[k + 2] = style.threshold + (custom?.[4] ?? 0);
      masks[k + 3] = style.width;
      const power = s.floats._RimPower;
      const rim =
        power !== undefined && normalZ !== undefined
          ? Math.max(0, 1 - Math.abs(normalZ)) ** power
          : 1;
      const brightness = (legacy ? 1 : 2) * rim;
      colors[k] = brightness * c.r * tint[0];
      colors[k + 1] = brightness * c.g * tint[1];
      colors[k + 2] = brightness * c.b * tint[2];
      colors[k + 3] = (legacy ? 1 : 2) * c.a * tint[3] * style.opacity;
      if (major) {
        masks[k + 2] = 1 - c.a - c.a * style.width;
        colors[k + 3] = tint[3];
      }
      if (filter) {
        filter.resources.blendUniforms.uniforms.uBlend = style.intensity;
        colors[k + 3] = s.shader.endsWith("Once") ? c.r : c.a;
        masks[k] = u;
        masks[k + 1] = 1 - v;
      }
    },
    upload() {
      for (const name of [
        "aPosition",
        "aUV",
        "aMask",
        "aTint",
        "aWarp",
        "aControl",
      ])
        geometry.getBuffer(name).update();
    },
  };
}

// Only the vertex-disturb variant needs CPU texels for the projected grid.
const vertexMaps = new WeakMap<Texture, ImageData>();
function vertexPixels(texture: Texture) {
  const pixels = vertexMaps.get(texture);
  if (pixels) return pixels;
  const { width, height } = texture;
  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.drawImage(texture.source.resource as ImageBitmap, 0, 0);
  const data = ctx.getImageData(0, 0, width, height);
  vertexMaps.set(texture, data);
  return data;
}
