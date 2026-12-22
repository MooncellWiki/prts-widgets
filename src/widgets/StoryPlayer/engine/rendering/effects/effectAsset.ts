import { unpackTar } from "modern-tar";
import { extensions, ExtensionType, Texture } from "pixi.js";

import {
  readEffectPrefab,
  UnsupportedEffect,
  type EffectPrefab,
  type ParticleEmitter,
} from "./effectPrefab";

export type LoadedEmitter = ParticleEmitter & { texture: Texture };

export interface EffectAsset {
  durationMs: number;
  emitters: LoadedEmitter[];
  destroy: () => void;
}
export type LoadedEffect = EffectAsset | { unsupported: string };

async function load(url: string): Promise<LoadedEffect> {
  const response = await fetch(url);
  if (!response.ok || !response.body)
    throw new Error(`HTTP ${response.status}: ${url}`);
  const entries = await unpackTar(response.body);
  function file(name: string) {
    const bytes = entries.find((entry) => entry.header.name === name)?.data;
    if (!bytes) throw new Error(`Missing ${name} in ${url}`);
    return bytes;
  }
  const manifest = JSON.parse(new TextDecoder().decode(file("manifest.json")));
  let prefab: EffectPrefab;
  try {
    prefab = readEffectPrefab(manifest, url);
  } catch (error) {
    if (error instanceof UnsupportedEffect)
      return { unsupported: error.message };
    throw error;
  }

  const textures = new Map<string, Texture>();
  const destroy = () => {
    for (const texture of textures.values()) texture.destroy(true);
    textures.clear();
  };
  try {
    const emitters: LoadedEmitter[] = [];
    for (const emitter of prefab.emitters) {
      const { texturePath } = emitter;
      let texture = textures.get(texturePath);
      if (!texture) {
        const bitmap = await createImageBitmap(
          new Blob([file(texturePath)], { type: "image/png" }),
        );
        texture = Texture.from(bitmap, true);
        texture.source.once("destroy", () => bitmap.close());
        textures.set(texturePath, texture);
      }
      emitters.push({ ...emitter, texture });
    }
    return { durationMs: prefab.durationMs, emitters, destroy };
  } catch (error) {
    destroy();
    throw error;
  }
}

// Pixi owns the shared textures across simultaneous instances and replays.
extensions.add({
  extension: ExtensionType.LoadParser,
  id: "avg-effect",
  test: (url: string) => url.endsWith(".avgfx.tar"),
  load,
  unload: (asset: LoadedEffect) => {
    if ("destroy" in asset) asset.destroy();
  },
});
