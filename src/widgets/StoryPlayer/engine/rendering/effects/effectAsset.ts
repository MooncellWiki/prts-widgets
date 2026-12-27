import { unpackTar } from "modern-tar";
import { extensions, ExtensionType, Texture } from "pixi.js";

import {
  readEffectPrefab,
  UnsupportedEffect,
  type EffectPrefab,
  type GeometryData,
  type Sampler,
} from "./effectPrefab";
import { prepareMeshShape, type MeshShape } from "./meshShape";
import { vec } from "./transform";

import type { Vector3 } from "./particleModules";

export interface MeshData {
  count: number;
  boundsCenter: Vector3;
  positions: Float32Array;
  uv: Float32Array;
  uv2?: Float32Array;
  normals?: Float32Array;
  colors?: Float32Array;
  indices: Uint32Array[];
}
export interface EffectAsset extends Omit<EffectPrefab, "textures" | "masks"> {
  textures: Map<number, Texture>;
  masks: Map<number, Texture>;
  meshes: Map<GeometryData, MeshData>;
  destroy: () => void;
}
export type LoadedEffect = EffectAsset | { unsupported: string };

// Torappu v1 omits Mesh.m_LocalAABB. Reconstruct its center once per mesh,
// before any instance transform or orthographic projection.
function boundsCenter(positions: Float32Array) {
  function middle(axis: number) {
    let min = Infinity;
    let max = -Infinity;
    for (let i = axis; i < positions.length; i += 3) {
      min = Math.min(min, positions[i]);
      max = Math.max(max, positions[i]);
    }
    return min <= max ? (min + max) / 2 : 0;
  }
  return vec(middle(0), middle(1), middle(2));
}

async function load(url: string): Promise<LoadedEffect> {
  const response = await fetch(url);
  if (!response.ok || !response.body)
    throw new Error(`HTTP ${response.status}: ${url}`);
  const entries = await unpackTar(response.body);
  function file(name: string) {
    const data = entries.find((e) => e.header.name === name)?.data;
    if (!data) throw new Error(`Missing ${name}`);
    return data;
  }
  const textures = new Map<number, Texture>();
  const masks = new Map<number, Texture>();
  const meshes = new Map<GeometryData, MeshData>();
  const destroy = () => {
    for (const group of [textures, masks]) {
      for (const texture of group.values()) texture.destroy(true);
      group.clear();
    }
    meshes.clear();
  };
  function bitmapFor(sampler: Sampler, mask: boolean) {
    // AVG_daoguang_02 stores dissolve values even in fully transparent
    // pixels. Keep those channels intact through both decode and GPU upload.
    return createImageBitmap(
      new Blob([file(sampler.file)], { type: "image/png" }),
      mask ? { premultiplyAlpha: "none", colorSpaceConversion: "none" } : {},
    );
  }
  async function shapePixels(sampler: Sampler) {
    const bitmap = await bitmapFor(sampler, true);
    try {
      const { width, height } = bitmap;
      if (typeof OffscreenCanvas === "undefined")
        throw new UnsupportedEffect("Shape texture pixels");
      const ctx = new OffscreenCanvas(width, height).getContext("2d");
      if (!ctx) throw new UnsupportedEffect("Shape texture pixels");
      ctx.drawImage(bitmap, 0, 0);
      return {
        width,
        height,
        data: ctx.getImageData(0, 0, width, height).data,
      };
    } finally {
      bitmap.close();
    }
  }
  async function loadTexture(sampler: Sampler, mask: boolean) {
    const bitmap = await bitmapFor(sampler, mask);
    const texture = Texture.from(bitmap, true);
    if (mask) texture.source.alphaMode = "no-premultiply-alpha";
    const settings = sampler.m_TextureSettings;
    const wrap = (n: number) =>
      n === 0 ? "repeat" : n === 1 ? "clamp-to-edge" : "mirror-repeat";
    texture.source.style.addressModeU = wrap(settings.m_WrapU);
    texture.source.style.addressModeV = wrap(settings.m_WrapV);
    texture.source.style.scaleMode = settings.m_FilterMode
      ? "linear"
      : "nearest";
    texture.source.once("destroy", () => bitmap.close());
    return texture;
  }
  try {
    const prefab = readEffectPrefab(
      JSON.parse(new TextDecoder().decode(file("manifest.json"))),
      url,
    );
    const shapes = new Map<GeometryData, Map<number, MeshShape>>();
    for (const node of prefab.nodes) {
      // ShapeModule has its own mesh reference, even without a draw.
      for (const mesh of [
        node.shape,
        ...node.draws.flatMap((draw) => [
          draw.mesh,
          ...(draw.particleMeshes ?? []),
        ]),
      ]) {
        if (!mesh || meshes.has(mesh)) continue;
        const attr = (name: string, width: number) => {
          const a = mesh.attributes[name];
          if (!a) return undefined;
          const raw = new Float32Array(file(a.file).slice().buffer);
          if (!(a.size > 0) || raw.length !== mesh.vertexCount * a.size)
            throw new Error(`Invalid mesh attribute ${name}`);
          if (a.size === width) return raw;
          const packed = new Float32Array(mesh.vertexCount * width);
          for (let i = 0; i < mesh.vertexCount; i++)
            packed.set(
              raw.subarray(i * a.size, i * a.size + Math.min(a.size, width)),
              i * width,
            );
          return packed;
        };
        const positions = attr("Vertices", 3);
        if (!positions) throw new Error("Missing mesh positions");
        // Color32 is exported in float buffers with its byte range intact.
        const colors = attr("Colors", 4);
        if (colors?.some((v) => v > 1))
          for (let i = 0; i < colors.length; i++) colors[i] /= 255;
        meshes.set(mesh, {
          count: mesh.vertexCount,
          boundsCenter: boundsCenter(positions),
          positions,
          uv: attr("UV0", 2) ?? new Float32Array(mesh.vertexCount * 2),
          uv2: attr("UV1", 2),
          normals: attr("Normals", 3),
          colors,
          indices: mesh.subMeshes.map(
            (path) => new Uint32Array(file(path).slice().buffer),
          ),
        });
      }
      const system = node.particle?.system;
      const shape = system?.ShapeModule;
      if (!node.shape || !system || !shape) continue;
      const modes = shapes.get(node.shape) ?? new Map<number, MeshShape>();
      const mode = shape.placementMode!;
      let mesh = modes.get(mode);
      if (!mesh) {
        const data = meshes.get(node.shape)!;
        if (!data.normals || node.shape.attributes.Normals?.size !== 3)
          throw new UnsupportedEffect("Shape mesh normals");
        mesh = prepareMeshShape(data, data.normals, mode);
        modes.set(mode, mesh);
        shapes.set(node.shape, modes);
      }
      // readParticleSystem normalized each system into an asset-owned object.
      // Keep it identical to the AVGEffectItem reference without changing the manifest.
      system.ShapeModule = {
        ...shape,
        mesh,
        texturePixels: node.shapeTexture
          ? await shapePixels(node.shapeTexture)
          : undefined,
      };
    }
    for (const [id, sampler] of prefab.textures)
      textures.set(id, await loadTexture(sampler, false));
    for (const [id, sampler] of prefab.masks)
      masks.set(id, await loadTexture(sampler, true));
    return { ...prefab, textures, masks, meshes, destroy };
  } catch (error) {
    destroy();
    if (error instanceof UnsupportedEffect)
      return { unsupported: error.message };
    throw error;
  }
}
extensions.add({
  extension: ExtensionType.LoadParser,
  id: "avg-effect",
  test: (url: string) => url.endsWith(".avgfx.tar"),
  load,
  unload: (asset: LoadedEffect) => {
    if ("destroy" in asset) asset.destroy();
  },
});
