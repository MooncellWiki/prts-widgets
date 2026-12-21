import { unpackTar } from "modern-tar";
import { extensions, ExtensionType, Texture } from "pixi.js";

// Torappu AVG archive v1. Only the modules used by the four 2801 sparks.
interface Ref {
  $ref: number;
}
export interface Vector3 {
  x: number;
  y: number;
  z: number;
}
export interface Color {
  r: number;
  g: number;
  b: number;
  a: number;
}

interface Keyframe {
  time: number;
  value: number;
  inSlope: number;
  outSlope: number;
}

export interface Curve {
  minMaxState: 0 | 1 | 3;
  scalar: number;
  minScalar: number;
  maxCurve: { m_Curve: Keyframe[] };
}

export interface Gradient {
  m_NumColorKeys: number;
  m_NumAlphaKeys: number;
  [key: `key${number}`]: Color;
  [key: `${"c" | "a"}time${number}`]: number;
}

interface ParticleSystem {
  InitialModule: {
    maxNumParticles: number;
    startLifetime: Curve;
    startSize: Curve;
    startSpeed: Curve;
    startColor: { minMaxState: 0 | 2; minColor: Color; maxColor: Color };
  };
  EmissionModule: { m_Bursts: { countCurve: Curve }[] };
  ShapeModule: { angle: number; radius: { value: number } };
  SizeModule: { curve: Curve; y: Curve };
  ColorModule: { gradient: { maxGradient: Gradient } };
  ClampVelocityModule: { magnitude: Curve; dampen: number };
  ForceModule?: { z: Curve };
  NoiseModule: {
    quality: number;
    octaves: number;
    separateAxes: boolean;
    remapEnabled: boolean;
    strength: Curve;
    frequency: number;
    damping: boolean;
    scrollSpeed: Curve;
  };
}

interface Renderer {
  m_Enabled: boolean;
  m_GameObject: Ref;
  m_Materials: Ref[];
  m_RenderMode: number;
  m_FreeformStretching: boolean;
  m_CameraVelocityScale: number;
  m_VelocityScale: number;
  m_LengthScale: number;
  m_Pivot: Vector3;
  m_SortingOrder: number;
}

interface Transform {
  m_LocalRotation: Vector3 & { w: number };
  m_LocalScale: Vector3;
}

interface Material {
  m_Shader: Ref;
  m_SavedProperties: {
    m_TexEnvs: [string, { m_Texture: Ref }][];
    m_Colors: [string, Color][];
  };
}

export interface SparkEmitter {
  system: ParticleSystem;
  renderer: Renderer;
  transform: Transform;
  tint: Color;
  texture: Texture;
}

export interface SparkAsset {
  durationMs: number;
  emitters: SparkEmitter[];
  destroy: () => void;
}

interface Manifest {
  schemaVersion: number;
  key: string;
  root: number;
  objects: { type: string; data: unknown }[];
}

async function load(url: string): Promise<SparkAsset> {
  const response = await fetch(url);
  if (!response.ok || !response.body)
    throw new Error(`HTTP ${response.status}: ${url}`);
  const entries = await unpackTar(response.body);
  function file(name: string) {
    const bytes = entries.find((entry) => entry.header.name === name)?.data;
    if (!bytes) throw new Error(`Missing ${name} in ${url}`);
    return bytes;
  }
  const manifest: Manifest = JSON.parse(
    new TextDecoder().decode(file("manifest.json")),
  );
  const { objects, root, key } = manifest;
  if (
    manifest.schemaVersion !== 1 ||
    !new URL(url).pathname.endsWith(`/${key}.avgfx.tar`)
  )
    throw new Error(`Unexpected effect manifest for ${url}`);

  function read<T>(ref: Ref, type: string): T {
    const object = objects[ref.$ref];
    if (object?.type !== type)
      throw new Error(`Expected ${type} at ${ref.$ref} in ${key}`);
    return object.data as T;
  }
  function component<T>(go: Ref, type: string): T {
    const { m_Component } = read<{ m_Component: { component: Ref }[] }>(
      go,
      "GameObject",
    );
    const entry = m_Component.find(
      ({ component }) => objects[component.$ref]?.type === type,
    );
    if (!entry) throw new Error(`Missing ${type} in ${key}`);
    return read<T>(entry.component, type);
  }

  const textures = new Map<string, Texture>();
  const destroy = () => {
    for (const texture of textures.values()) texture.destroy(true);
    textures.clear();
  };
  try {
    const emitters: SparkEmitter[] = [];
    let durationMs = 0;
    for (const { type, data } of objects) {
      if (type === "MonoBehaviour") {
        const script = data as { m_GameObject: Ref; _effectDuration?: number };
        if (script.m_GameObject?.$ref === root && script._effectDuration)
          durationMs = script._effectDuration * 1000;
      }
      if (type !== "ParticleSystemRenderer") continue;
      const renderer = data as Renderer;
      if (!renderer.m_Enabled) continue;
      const go = renderer.m_GameObject;
      const system = component<ParticleSystem>(go, "ParticleSystem");
      const count = system.EmissionModule.m_Bursts[0]?.countCurve;
      if (
        count?.minMaxState !== 0 ||
        !Number.isInteger(count.scalar) ||
        count.scalar < 1 ||
        count.scalar > system.InitialModule.maxNumParticles ||
        !system.SizeModule?.curve ||
        !system.ColorModule?.gradient.maxGradient ||
        renderer.m_RenderMode !== 1 ||
        renderer.m_FreeformStretching ||
        renderer.m_VelocityScale !== 0 ||
        renderer.m_CameraVelocityScale !== 0 ||
        renderer.m_Pivot.x !== 0 ||
        renderer.m_Pivot.z !== 0 ||
        !system.NoiseModule?.strength ||
        system.NoiseModule.quality !== 2 ||
        system.NoiseModule.octaves !== 1 ||
        system.NoiseModule.separateAxes ||
        system.NoiseModule.remapEnabled ||
        !system.ClampVelocityModule?.magnitude
      )
        throw new Error(`Unsupported spark emitter in ${key}`);
      const transform = component<Transform>(go, "Transform");
      const material = read<Material>(renderer.m_Materials[0], "Material");
      const shader = read<{ m_Name: string }>(material.m_Shader, "Shader");
      const props = material.m_SavedProperties;
      const main = props.m_TexEnvs.find(([name]) => name === "_MainTex")?.[1];
      const tint = props.m_Colors.find(([name]) => name === "_TintColor")?.[1];
      if (shader.m_Name !== "Torappu/Particles/Additive" || !main || !tint)
        throw new Error(`Unsupported spark material in ${key}`);
      const path = read<{ file: string }>(main.m_Texture, "Texture2D").file;
      let texture = textures.get(path);
      if (!texture) {
        const bitmap = await createImageBitmap(
          new Blob([file(path)], { type: "image/png" }),
        );
        texture = Texture.from(bitmap, true);
        texture.source.once("destroy", () => bitmap.close());
        textures.set(path, texture);
      }
      emitters.push({ renderer, system, tint, texture, transform });
    }
    if (!durationMs || !emitters.length)
      throw new Error(`Incomplete spark ${key}`);
    emitters.sort(
      (a, b) => a.renderer.m_SortingOrder - b.renderer.m_SortingOrder,
    );
    return { durationMs, emitters, destroy };
  } catch (error) {
    destroy();
    throw error;
  }
}

// Lazy registration before the first preload. Pixi owns the shared texture
// lifetime, including simultaneous effects and replays using the same URL.
extensions.add({
  extension: ExtensionType.LoadParser,
  id: "avg-spark",
  test: (url: string) => url.endsWith(".avgfx.tar"),
  load,
  unload: (asset: SparkAsset) => asset.destroy(),
});
