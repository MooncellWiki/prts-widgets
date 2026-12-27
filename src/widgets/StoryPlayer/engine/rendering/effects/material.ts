import {
  Buffer,
  BufferUsage,
  Mesh,
  MeshGeometry,
  Shader,
  Texture,
  type Container,
} from "pixi.js";

import { setSceneQueue } from "../core/LayerGraph";

import { property, type AnimatedNode } from "./animation";
import { backdrop } from "./backdrop";
import { materialPass } from "./materialPass";
import { materialShader } from "./materialShader";
import { uvMatrix } from "./uv";

import type { EffectAsset } from "./effectAsset";
import type { Surface } from "./effectPrefab";
import type { Color, Vector3 } from "./particleModules";

export const white = { r: 1, g: 1, b: 1, a: 1 };
const zero = { r: 0, g: 0, b: 0, a: 0 };
const identityUV = { sx: 1, sy: 1, x: 0, y: 0 };
type UV = typeof identityUV & { xy?: number; yx?: number };
export interface Style {
  tint: number[];
  main: UV;
  mask: UV;
  threshold: number;
  width: number;
  noise?: UV;
  aux?: UV;
  vertexUV?: UV;
  opacity?: number;
  second?: number;
  intensity?: number;
  intensityU?: number;
  intensityV?: number;
  secondU?: number;
  secondV?: number;
  vertexIntensity?: number[];
}

// Sample overrides on the current instance, never the asset's shared maps.
export function paint(node: AnimatedNode, s: Surface, time: number): Style {
  const pass = materialPass(s);
  const { colors, floats } = s;
  const vector = (key: string, values: number[]) => {
    const animated = property(node, key);
    return animated ? values.map((v, i) => animated[i] ?? v) : values;
  };
  const color = (key: string, fallback: Color) => {
    const { r, g, b, a } = colors[key] ?? fallback;
    return vector(key, [r, g, b, a]);
  };
  const scalar = (key: string, fallback = 0) =>
    property(node, key)?.[0] ?? floats[key] ?? fallback;
  const tintKey =
    (pass.custom || pass.anchor || pass.rim) && colors._MainColor
      ? "_MainColor"
      : pass.legacy && !colors._TintColor
        ? "_Color"
        : "_TintColor";
  const flow = pass.anchor || pass.tween ? color("_UVTween", zero) : undefined;
  function uv(name: string, index: number) {
    const m = s.maps[name];
    const st = vector(`${name}_ST`, [
      m?.m_Scale.x ?? 1,
      m?.m_Scale.y ?? 1,
      m?.m_Offset.x ?? 0,
      m?.m_Offset.y ?? 0,
    ]);
    const prefix = name === "_DisturTex" ? "_Disturb" : name.slice(0, -3);
    const scroll =
      pass.grab && name === "_MaskTex"
        ? color("_MaskSpeed", zero)
        : pass.grab && name === "_DisturTex" && colors._NoiseSpeed
          ? color("_NoiseSpeed", zero)
          : undefined;
    const speed = (axis: 0 | 1) =>
      scroll?.[axis] ??
      flow?.[index + axis] ??
      (pass.custom || pass.grab
        ? scalar(prefix + (axis === 0 ? "USpeed" : "VSpeed"))
        : 0);
    return uvMatrix(
      node,
      s.scripts ?? [],
      name,
      time,
      st[0],
      st[1],
      st[2] + time * speed(0),
      st[3] + time * speed(1),
    );
  }
  const amount = scalar(pass.double ? "_Amount_01" : "_Amount");
  const width = scalar(pass.double ? "_BorderWidth_01" : "_BorderWidth", 0.01);
  return {
    tint: color(tintKey, white),
    main: uv("_MainTex", pass.anchor ? 4 : 0),
    mask: uv(pass.mask, pass.anchor ? 4 : 2),
    threshold: amount <= 0 ? -width : amount,
    width,
    opacity: pass.custom ? scalar("_Opacity", 1) : 1,
    noise: uv(pass.noise, 0),
    aux: uv(pass.aux, 2),
    second: scalar("_Amount_02"),
    intensity: scalar("_Intensity"),
    intensityU: scalar("_IntensityU"),
    intensityV: scalar("_IntensityV"),
    secondU: scalar("_IntensityU_02"),
    secondV: scalar("_IntensityV_02"),
    vertexUV: pass.vertex
      ? uv("_VertexDisturbTex", 0)
      : pass.weight
        ? uv("_WeightTex", 4)
        : undefined,
    vertexIntensity: pass.vertex
      ? color("_VertexDisturbIntensity", zero)
      : undefined,
  };
}

function mapUV(out: Float32Array, i: number, uv: UV, u: number, v: number) {
  out[i] = u * uv.sx + v * (uv.xy ?? 0) + uv.x;
  out[i + 1] = v * uv.sy + u * (uv.yx ?? 0) + uv.y;
}

// One indexed draw per renderer/material. Each instance owns its mutable
// buffers. Shared textures and shader programs outlive it.
export function geometryBatch(
  parent: Container,
  asset: Pick<EffectAsset, "textures" | "masks">,
  s: Surface,
  order: number,
  count: number,
  indices: Uint32Array,
  override?: Texture,
) {
  const pass = materialPass(s),
    f = s.floats;
  function sampler(name: string) {
    const id = s.maps[name]?.m_Texture?.$ref;
    if (id === undefined) return Texture.WHITE;
    return (
      (name === "_MainTex" ? asset.textures : asset.masks).get(id) ??
      Texture.WHITE
    );
  }
  const main = override ?? sampler("_MainTex"),
    mask = sampler(pass.mask),
    noise = sampler(pass.noise),
    aux = sampler(pass.aux);
  const shader = Shader.from({
    ...materialShader(pass, f._RamTexChannel === 1),
    resources: {
      uMain: main.source,
      uMainSampler: main.source.style,
      uMask: mask.source,
      uMaskSampler: mask.source.style,
      uNoise: noise.source,
      uNoiseSampler: noise.source.style,
      uAux: aux.source,
      uAuxSampler: aux.source.style,
      ...(pass.weight
        ? {
            uWeight: sampler("_WeightTex").source,
            uWeightSampler: sampler("_WeightTex").source.style,
          }
        : {}),
      ...(pass.vertex
        ? {
            uVertexNoise: sampler("_VertexDisturbTex").source,
            uVertexNoiseSampler: sampler("_VertexDisturbTex").source.style,
            uVertexWeight: sampler("_VertexDisturbWeightTex").source,
            uVertexWeightSampler: sampler("_VertexDisturbWeightTex").source
              .style,
          }
        : {}),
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
    masks = attribute("aMask"),
    warps = attribute("aWarp"),
    controls = attribute("aControl"),
    secondary = attribute("aSecondary");
  let vertices =
    pass.vertex || pass.weight ? attribute("aVertexWarp") : undefined;
  const mesh = new Mesh({ geometry, shader, eventMode: "none" });
  // Unity front faces wind clockwise on screen. Pixi considers CCW
  // to be front; it handles the extra Y flip of offscreen targets itself.
  mesh.state.cullMode =
    pass.cull === 2 ? "front" : pass.cull === 1 ? "back" : "none";
  mesh.state.depthMask = pass.zWrite;
  mesh.zIndex = order;
  setSceneQueue(mesh, pass.queue);
  // The Pixi scene clears to opaque black. Match source RGB contributions
  // on this PMA target. A separate Unity destination-alpha plane isn't
  // available through the stock Pixi normal/add blend states.
  mesh.blendMode = pass.dst === 1 ? "add" : "normal";
  const filter = pass.grab
    ? backdrop(
        "finalColor=sampleScene(vTextureCoord+front.rg*vec2(1.0,-1.0)*uBlend*uInputSize.zw*vec2(1280.0,720.0));",
        "out=sampleScene(uv+front.rg*vec2f(1.0,-1.0)*blendUniforms.uBlend*gfu.uInputSize.zw*vec2f(1280.0,720.0));",
        pass.grabName,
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
    // Mesh emitters can have thousands of slots and hundreds of vertices
    // per slot. Grow the buffers only for live particles, retaining the
    // original mesh so the RenderLayer never loses its attachment.
    reserve(vertexCount: number, indexCount: number) {
      if (positions.length < vertexCount * 2) {
        const size = 2 ** Math.ceil(Math.log2(vertexCount));
        geometry.positions = positions = new Float32Array(size * 2);
        geometry.uvs = uvs = new Float32Array(size * 2);
        const grow = (name: string) =>
          (geometry.getBuffer(name).data = new Float32Array(size * 4));
        colors = grow("aTint");
        masks = grow("aMask");
        warps = grow("aWarp");
        controls = grow("aControl");
        secondary = grow("aSecondary");
        if (vertices) vertices = grow("aVertexWarp");
      }
      if (indices.length < indexCount) {
        indices = new Uint32Array(2 ** Math.ceil(Math.log2(indexCount)));
      }
      geometry.indices = indices.subarray(0, indexCount);
      return indices;
    },
    vertex(
      i: number,
      p: Vector3,
      u: number,
      v: number,
      c: Color,
      style: Style,
      custom?: readonly number[],
      normalZ?: number,
    ) {
      const j = i * 2,
        k = i * 4,
        { main, mask, tint } = style;
      positions[j] = p.x;
      positions[j + 1] = -p.y;
      mapUV(uvs, j, main, u, v);
      mapUV(masks, k, mask, u, v);
      mapUV(warps, k, style.noise ?? identityUV, u, v);
      mapUV(warps, k + 2, style.aux ?? identityUV, u, v);
      const extra = pass.customStream ? custom : undefined;
      if (extra) {
        uvs[j] += extra[0] ?? 0;
        uvs[j + 1] += extra[1] ?? 0;
        masks[k] += extra[2] ?? 0;
        masks[k + 1] += extra[3] ?? 0;
        if (pass.ram) {
          warps[k + 2] += extra[6] ?? 0;
          warps[k + 3] += extra[7] ?? 0;
        }
      }
      masks[k + 2] = style.threshold + (extra?.[4] ?? 0);
      masks[k + 3] = style.width;
      controls[k] = (style.intensityU ?? 0) + (extra?.[5] ?? 0);
      controls[k + 1] = (style.intensityV ?? 0) + (extra?.[5] ?? 0);
      controls[k + 2] = f._DisturbInfluenceMainUV ?? 1;
      controls[k + 3] = f._DisturbInfluenceDissolveUV ?? 0;
      if (pass.double) {
        const width = f._BorderWidth_02 ?? 0.01;
        secondary[k] = (style.second ?? 0) > 0 ? style.second! : -width;
        secondary[k + 1] = width;
      } else if (pass.anchor) {
        secondary[k] = f._AnchorU ?? 0;
        secondary[k + 1] = f._AnchorV ?? 0;
        secondary[k + 2] = f._ToggleUseDisturb2 ? (style.secondU ?? 0) : 0;
        secondary[k + 3] = f._ToggleUseDisturb2 ? (style.secondV ?? 0) : 0;
        controls[k + 2] = f._AnchorU_02 ?? 0;
        controls[k + 3] = f._AnchorV_02 ?? 0;
      }
      if (vertices) {
        mapUV(vertices, k, style.vertexUV ?? identityUV, u, v);
        vertices[k + 2] = (style.vertexIntensity?.[0] ?? 0) * 100;
        vertices[k + 3] = -(style.vertexIntensity?.[1] ?? 0) * 100;
      }
      const rim =
        pass.rim && normalZ !== undefined
          ? Math.max(0, 1 - Math.abs(normalZ)) ** (f._RimPower ?? 1)
          : 1;
      const brightness = (pass.legacy ? 1 : 2) * rim;
      colors[k] = brightness * c.r * tint[0];
      colors[k + 1] = brightness * c.g * tint[1];
      colors[k + 2] = brightness * c.b * tint[2];
      colors[k + 3] =
        (pass.legacy ? 1 : 2) * c.a * tint[3] * (style.opacity ?? 1);
      if (pass.major) {
        masks[k + 2] = 1 - c.a - c.a * style.width;
        colors[k + 3] = tint[3];
      }
      if (filter)
        colors[k + 3] = (pass.grabName ? c.r : c.a) * (f._MaskIntensity ?? 1);
    },
    upload(style?: Style) {
      if (filter)
        filter.resources.blendUniforms.uniforms.uBlend =
          style?.intensity ?? f._Intensity ?? 0;
      for (const name of Object.keys(geometry.attributes))
        geometry.getBuffer(name).update();
    },
  };
}
