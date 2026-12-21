import { unpackTar } from "modern-tar";
import { extensions, ExtensionType, Texture } from "pixi.js";

import {
  readEffectPrefab,
  UnsupportedEffect,
  type EffectPrefab,
  type GeometryData,
} from "./effectPrefab";

export interface MeshData {
  count: number;
  positions: Float32Array;
  uv: Float32Array;
  colors?: Float32Array;
  normals?: Float32Array;
  indices: Uint32Array[];
}
export interface EffectAsset extends Omit<EffectPrefab, "textures"> {
  textures: Map<number, Texture>;
  meshes: Map<GeometryData, MeshData>;
  destroy: () => void;
}
export type LoadedEffect = EffectAsset | { unsupported: string };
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
  const meshes = new Map<GeometryData, MeshData>();
  const destroy = () => {
    for (const texture of textures.values()) texture.destroy(true);
    textures.clear();
    meshes.clear();
  };
  try {
    const prefab = readEffectPrefab(
      JSON.parse(new TextDecoder().decode(file("manifest.json"))),
      url,
    );
    for (const node of prefab.nodes)
      for (const draw of node.draws)
        for (const mesh of [node.shape, draw.mesh, ...(draw.variants ?? [])]) {
          if (!mesh || meshes.has(mesh)) continue;
          const attr = (name: string, width: number) => {
            const a = mesh.attributes[name];
            if (!a) return undefined;
            const raw = new Float32Array(file(a.file).slice().buffer);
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
            positions,
            uv: attr("UV0", 2) ?? new Float32Array(mesh.vertexCount * 2),
            colors,
            normals: attr("Normals", 3),
            indices: mesh.subMeshes.map(
              (path) => new Uint32Array(file(path).slice().buffer),
            ),
          });
        }
    for (const [id, sampler] of prefab.textures) {
      const bitmap = await createImageBitmap(
        new Blob([file(sampler.file)], { type: "image/png" }),
      );
      const texture = Texture.from(bitmap, true);
      const settings = sampler.m_TextureSettings;
      const wrap = (n: number) =>
        n === 0 ? "repeat" : n === 1 ? "clamp-to-edge" : "mirror-repeat";
      texture.source.style.addressModeU = wrap(settings.m_WrapU);
      texture.source.style.addressModeV = wrap(settings.m_WrapV);
      texture.source.style.scaleMode = settings.m_FilterMode
        ? "linear"
        : "nearest";
      texture.source.once("destroy", () => bitmap.close());
      textures.set(id, texture);
    }
    return { ...prefab, textures, meshes, destroy };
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
