import { bindParticleLinks, UnsupportedParticleLink } from "./particleLinks";
import {
  readParticleSystem,
  unsupportedSimulation,
  unsupportedVisual,
  type ParticleSystem,
  type Color,
  type Vector3,
} from "./particleModules";

import type { Clip } from "./animation";
import type { Pose } from "./transform";

export interface Ref {
  $ref: number;
}
interface GameObject {
  m_IsActive: boolean;
  m_Name: string;
  m_Component: { component: Ref }[];
}
interface Transform {
  m_GameObject: Ref;
  m_AnchoredPosition?: { x: number; y: number };
  m_LocalPosition: Vector3;
  m_LocalRotation: Pose["rotation"];
  m_LocalScale: Vector3;
  m_Children: Ref[];
}
export interface Renderer {
  m_Enabled: boolean;
  m_Materials: (Ref | null)[];
  m_SortingOrder: number;
  m_SortingFudge?: number;
  m_RenderMode: number;
  m_Flip: Vector3;
  m_RenderAlignment: number;
  m_Pivot: Vector3;
  m_MinParticleSize?: number;
  m_MaxParticleSize?: number;
  m_LengthScale: number;
  m_VelocityScale: number;
  m_CameraVelocityScale: number;
  m_FreeformStretching: boolean;
  m_SortMode: number;
  m_UseCustomVertexStreams: boolean;
}
export interface Sampler {
  file: string;
  m_TextureSettings: { m_WrapU: number; m_WrapV: number; m_FilterMode: number };
}
interface TexEnv {
  m_Texture: Ref | null;
  m_Scale: Vector3;
  m_Offset: Vector3;
}
interface Material {
  m_Shader: Ref;
  m_SavedProperties: {
    m_TexEnvs: [string, TexEnv][];
    m_Colors: [string, Color][];
    m_Floats: [string, number][];
  };
}
export interface Surface {
  shader: string;
  maps: Record<string, TexEnv>;
  colors: Record<string, Color>;
  floats: Record<string, number>;
}
export interface GeometryData {
  vertexCount: number;
  attributes: Record<string, { size: number; file: string }>;
  subMeshes: string[];
}
// Components are bound from the GameObject, independently of material slots.
// Torappu omits disabled modules, including EmissionModule on passive parents.
export type ParticleBinding =
  | { mode: "simulate" | "passive"; system: ParticleSystem; visualGap?: string }
  | { mode: "unsupported"; system: ParticleSystem; reason: string };

export function bindParticle(system: ParticleSystem): ParticleBinding {
  if (!system.EmissionModule && system.InitialModule)
    return { mode: "passive", system };
  const reason = unsupportedSimulation(system);
  return reason
    ? { mode: "unsupported", system, reason }
    : { mode: "simulate", system, visualGap: unsupportedVisual(system) };
}

export interface NodeData {
  name: string;
  parent: number;
  active: boolean;
  local: Pose;
  delay: number;
  clip?: Clip;
  unscaledAnimation?: boolean;
  particle?: ParticleBinding & { id?: number };
  shape?: GeometryData;
  draws: {
    renderer: Renderer;
    surface: Surface;
    mesh?: GeometryData;
    part: number;
  }[];
}
interface Manifest {
  schemaVersion: number;
  key: string;
  root: number;
  objects: { type: string; data: unknown }[];
}
export class UnsupportedEffect extends Error {}
const shaders = new Set([
  "Additive",
  "AlphaBlend",
  "Dissolve/Dissolve Add",
  "Dissolve/Dissolve AB",
  "Dissolve/Dissolve AB UVTween",
]);

// Bind GameObject components once. Disabled renderers are common on parents
// of visible children. An animated GameObject may start inactive.
export function readEffectPrefab(manifest: Manifest, url: string) {
  const { root, key } = manifest;
  if (
    manifest.schemaVersion !== 1 ||
    !new URL(url).pathname.endsWith(`/${key}.avgfx.tar`)
  )
    throw new Error(`Unexpected manifest for ${url}`);
  // Normalize each system once so renderer and AVGEffectItem share its identity.
  const objects = manifest.objects.map((entry) =>
    entry.type === "ParticleSystem"
      ? { ...entry, data: readParticleSystem(entry.data as ParticleSystem) }
      : entry,
  );
  function read<T>(ref: Ref, type: string): T {
    const entry = objects[ref.$ref];
    if (
      entry?.type !== type &&
      !(type === "Transform" && entry?.type === "RectTransform")
    )
      throw new Error(`Expected ${type} in ${key}`);
    return entry.data as T;
  }
  const textures = new Map<number, Sampler>();
  const masks = new Map<number, Sampler>();
  const sortingOrders = new Set<number>();
  function surface(ref: Ref): Surface {
    const { m_Shader, m_SavedProperties: p } = read<Material>(ref, "Material");
    const shader = read<{ m_Name: string }>(m_Shader, "Shader").m_Name.replace(
      "Torappu/Particles/",
      "",
    );
    if (!shaders.has(shader)) throw new UnsupportedEffect(shader);
    const maps = Object.fromEntries(p.m_TexEnvs);
    for (const [name, { m_Texture: t }] of Object.entries(maps)) {
      if (!t) continue;
      // A Texture2D can be used for both color and unassociated mask data.
      const samplers = name === "_DissolveTex" ? masks : textures;
      samplers.set(t.$ref, read<Sampler>(t, "Texture2D"));
    }
    return {
      shader,
      maps,
      colors: Object.fromEntries(p.m_Colors),
      floats: Object.fromEntries(p.m_Floats),
    };
  }
  let durationMs = 0;
  let fadeType: number | undefined;
  const fadeSystems = new Set<ParticleSystem>();
  const nodes: NodeData[] = [];
  const seen = new Set<number>();
  const byObject = new Map<number, NodeData>();
  const delays = new Map<number, number>();
  function visit(ref: Ref, parent: number) {
    if (seen.has(ref.$ref)) throw new Error("Cyclic effect hierarchy");
    seen.add(ref.$ref);
    const go = read<GameObject>(ref, "GameObject");
    const components = go.m_Component.map(
      ({ component }) => objects[component.$ref],
    );
    const get = <T>(type: string) =>
      components.find((c) => c.type === type)?.data as T | undefined;
    const t = get<Transform>("Transform") ?? get<Transform>("RectTransform");
    if (!t) throw new UnsupportedEffect("Transform");
    // A RectTransform under a plain Transform has zero parent rect size.
    const anchor = t.m_AnchoredPosition;
    const node: NodeData = {
      name: go.m_Name,
      parent,
      active: go.m_IsActive,
      local: {
        position: anchor
          ? { ...t.m_LocalPosition, x: anchor.x, y: anchor.y }
          : t.m_LocalPosition,
        rotation: t.m_LocalRotation,
        scale: t.m_LocalScale,
      },
      delay: 0,
      draws: [],
    };
    byObject.set(ref.$ref, node);
    const particle = components.findIndex((c) => c.type === "ParticleSystem");
    if (particle >= 0) {
      const id = go.m_Component[particle].component.$ref;
      const system = components[particle].data as ParticleSystem;
      node.particle = { ...bindParticle(system), id };
      const shape = system.ShapeModule;
      if (
        node.particle.mode === "simulate" &&
        shape?.type === 6 &&
        shape.m_Mesh
      )
        node.shape = read<GeometryData>(shape.m_Mesh, "Mesh");
    }
    const index = nodes.push(node) - 1;
    for (const { type, data } of components) {
      if (type === "MonoBehaviour") {
        const s = data as {
          m_Enabled: number;
          m_Script: Ref;
          _effectDuration?: number;
          _fadeType?: number;
          _particleSystemList?: (Ref | null)[];
          _delayTime?: number;
          _subFXDelayConfigs?: { transform: Ref | null; delayTime: number }[];
        };
        if (!s.m_Enabled) continue;
        const name = read<{ m_ClassName: string }>(
          s.m_Script,
          "MonoScript",
        ).m_ClassName;
        if (name === "AVGEffectItem") {
          if (parent < 0) {
            durationMs = (s._effectDuration ?? 0) * 1000;
            fadeType = s._fadeType ?? 0;
            for (const ref of s._particleSystemList ?? [])
              if (ref)
                fadeSystems.add(read<ParticleSystem>(ref, "ParticleSystem"));
          }
        } else if (name === "FxDelay") node.delay = s._delayTime ?? 0;
        else if (name === "ParticleEffect") {
          for (const { transform, delayTime } of s._subFXDelayConfigs ?? []) {
            if (transform)
              delays.set(
                read<Transform>(transform, "Transform").m_GameObject.$ref,
                delayTime,
              );
          }
        } else throw new UnsupportedEffect(name);
      } else if (type === "Animator") {
        const a = data as {
          m_Enabled: boolean;
          m_Controller: Ref | null;
          m_UpdateMode?: number;
        };
        if (a.m_Enabled && a.m_Controller) {
          const clips = read<{ m_AnimationClips: Ref[] }>(
            a.m_Controller,
            "AnimatorController",
          ).m_AnimationClips;
          if (clips.length > 1) throw new UnsupportedEffect("Animator states");
          if (clips.length) {
            node.clip = read<Clip>(clips[0], "AnimationClip");
            node.unscaledAnimation = a.m_UpdateMode === 2;
          }
        }
      } else if (type === "MeshRenderer" || type === "ParticleSystemRenderer") {
        const renderer = data as Renderer;
        // 2801 _GenEffect (0x184246B00) collects all child renderers,
        // including disabled renderers and inactive GameObjects.
        sortingOrders.add(renderer.m_SortingOrder);
        if (!renderer.m_Enabled) continue;
        const mesh =
          type === "MeshRenderer"
            ? get<{ m_Mesh: Ref }>("MeshFilter")?.m_Mesh
            : null;
        if (mesh) {
          const geometry = read<GeometryData>(mesh, "Mesh");
          renderer.m_Materials.forEach((mat, part) => {
            if (mat)
              node.draws.push({
                renderer,
                surface: surface(mat),
                part: Math.min(part, geometry.subMeshes.length - 1),
                mesh: geometry,
              });
          });
        } else {
          const mat = renderer.m_Materials[0];
          if (!mat || renderer.m_RenderMode === 5) continue;
          const binding = node.particle;
          if (!binding) throw new UnsupportedEffect("Missing ParticleSystem");
          if (binding.mode === "unsupported")
            throw new UnsupportedEffect(binding.reason);
          if (binding.visualGap) throw new UnsupportedEffect(binding.visualGap);
          if (binding.mode === "passive")
            throw new UnsupportedEffect("EmissionModule");
          if (![0, 1, 2, 3, 4].includes(renderer.m_SortMode))
            throw new UnsupportedEffect("Particle renderer sort mode");
          const material = surface(mat);
          if (
            ![0, 1].includes(renderer.m_RenderMode) ||
            (renderer.m_RenderMode === 0 &&
              ![0, 2].includes(renderer.m_RenderAlignment)) ||
            (renderer.m_RenderMode === 1 &&
              (renderer.m_FreeformStretching ||
                renderer.m_VelocityScale ||
                renderer.m_CameraVelocityScale)) ||
            renderer.m_UseCustomVertexStreams
          )
            throw new UnsupportedEffect("Particle renderer");
          node.draws.push({ renderer, surface: material, part: 0 });
        }
      } else if (
        ![
          "Transform",
          "RectTransform",
          "MeshFilter",
          "ParticleSystem",
          "MeshCollider",
          "BoxCollider",
        ].includes(type)
      )
        throw new UnsupportedEffect(type);
    }
    for (const child of t.m_Children)
      visit(read<Transform>(child, "Transform").m_GameObject, index);
  }
  visit({ $ref: root }, -1);
  // ParticleEffect can name a transform visited before the script itself.
  for (const [id, delay] of delays) {
    const node = byObject.get(id);
    if (node && !node.delay) node.delay = delay;
  }
  try {
    bindParticleLinks(nodes);
  } catch (error) {
    if (error instanceof UnsupportedParticleLink)
      throw new UnsupportedEffect(error.message);
    throw error;
  }
  if (!nodes.some((n) => n.draws.length))
    throw new UnsupportedEffect("Effect renderer");
  // GameObjectUtil.ShrinkSortingOrders (0x186A79D60) assigns consecutive
  // ranks to distinct sorting orders within each prefab.
  const ranks = new Map(
    [...sortingOrders].sort((a, b) => a - b).map((order, i) => [order, i]),
  );
  return { nodes, textures, masks, ranks, durationMs, fadeType, fadeSystems };
}
export type EffectPrefab = ReturnType<typeof readEffectPrefab>;
