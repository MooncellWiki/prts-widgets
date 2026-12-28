import { controller, type Controller } from "./controller";
import { EffectFade } from "./effectTiming";
import { bindParticleLinks, UnsupportedParticleLink } from "./particleLinks";
import {
  readParticleSystem,
  unsupportedSimulation,
  unsupportedVisual,
  type ParticleSystem,
  type Color,
  type Vector3,
} from "./particleModules";
import { supportsParticleStreams } from "./particleStreams";

import type { Clip } from "./animation";
import type { VolumeBlur } from "./backdrop";
import type { TrailRenderer } from "./trails";
import type { Pose } from "./transform";
import type { UVScript } from "./uv";

export { EffectFade } from "./effectTiming";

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
  m_Mesh?: Ref | null;
  m_Mesh1?: Ref | null;
  m_Mesh2?: Ref | null;
  m_Mesh3?: Ref | null;
  m_VertexStreams?: number[];
  m_AllowRoll?: boolean;
  m_RotateWithStretchDirection?: boolean;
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
  m_CustomRenderQueue?: number;
  m_ValidKeywords?: string[];
  m_SavedProperties: {
    m_TexEnvs: [string, TexEnv][];
    m_Colors: [string, Color][];
    m_Floats: [string, number][];
  };
}
export interface Surface {
  shader: string;
  shaderName?: string;
  keywords?: string[];
  scripts?: UVScript[];
  queue?: number;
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
  controller?: ReturnType<typeof controller>;
  clip?: Clip;
  unscaledAnimation?: boolean;
  particle?: ParticleBinding & { id?: number };
  shape?: GeometryData;
  shapeTexture?: Sampler;
  trail?: { renderer: TrailRenderer; surface: Surface };
  particleTrail?: { renderer: Renderer; surface: Surface };
  scripts?: UVScript[];
  blur?: VolumeBlur;
  volumeScript?: number;
  draws: {
    renderer: Renderer;
    surface: Surface;
    mesh?: GeometryData;
    particleMeshes?: GeometryData[];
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
  "Disturb/Disturb(CustomData)",
  "Ram/Disturb(CustomData)",
  "Disturb/Disturb Anchor",
  "Dissolve/Dissolve(CustomData)",
  "Dissolve/Dissolve AB Double",
  "Dissolve/Dissolve Add Double",
  "Dissolve/Dissolve Add UVTween",
  "Disturb/Disturb Origin",
  "Disturb/Disturb GrabPass",
  "Disturb/Disturb GrabPassOnce",
  "Dissolve/Dissolve Add (VertexColor Major)",
  "Dissolve/Dissolve AB (VertexColor Major)",
  "Legacy Shaders/Particles/Alpha Blended Premultiply",
  "Standard",
  "Ram/VertexDisturb(CustomData)",
  "Rim/Rim Texture (Add)",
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
    const {
      m_Shader,
      m_SavedProperties: p,
      m_CustomRenderQueue: queue,
      m_ValidKeywords: keywords,
    } = read<Material>(ref, "Material");
    const shaderName = read<{ m_Name: string }>(m_Shader, "Shader").m_Name;
    const shader = shaderName
      .replace(/^Torappu\/(?:Particles(?:-L2D)?|UI)\//, "")
      .replace("Disturb Anchor (AlphaBlend)", "Disturb Anchor");
    if (!shaders.has(shader)) throw new UnsupportedEffect(shader);
    const maps = Object.fromEntries(p.m_TexEnvs);
    for (const [name, { m_Texture: t }] of Object.entries(maps)) {
      if (!t) continue;
      // A Texture2D can be used for both color and unassociated mask data.
      const samplers = name === "_MainTex" ? textures : masks;
      samplers.set(t.$ref, read<Sampler>(t, "Texture2D"));
    }
    return {
      shader,
      shaderName,
      queue,
      keywords,
      maps,
      colors: Object.fromEntries(p.m_Colors),
      floats: Object.fromEntries(p.m_Floats),
    };
  }
  let durationMs = 0;
  let fadeType: number | undefined;
  const fadeSystems = new Set<ParticleSystem>();
  const imageTargets = new Set<Renderer>();
  let fadeAnimator: Ref | null | undefined;
  const overrides: { y?: number; z?: number } = {};
  const indices = new Map<number, number>();
  const nodes: NodeData[] = [];
  const seen = new Set<number>();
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
    indices.set(ref.$ref, nodes.length);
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
      ) {
        node.shape = read<GeometryData>(shape.m_Mesh, "Mesh");
        if (shape.m_Texture)
          node.shapeTexture = read<Sampler>(shape.m_Texture, "Texture2D");
      }
    }
    const index = nodes.push(node) - 1;
    for (const { type, data } of components) {
      if (type === "MonoBehaviour") {
        const s = data as {
          m_Enabled: number;
          m_Script: Ref;
          _effectDuration?: number;
          _meshRenderers?: (Ref | null)[];
          _effectAnimator?: Ref | null;
          sharedProfile?: Ref;
          weight?: number;
          _rotationY?: Ref;
          _rotationZ?: Ref;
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
        if (
          ["FxUVRotation", "FxUVTweener", "FxUVTweenerAdvance"].includes(name)
        ) {
          (node.scripts ??= []).push(data as UVScript);
          continue;
        }
        if (name === "AVGEffect") continue;
        if (name === "AVGEffectItem") {
          // _TryGenEffect uses the first root component even when there are two.
          if (parent < 0 && fadeType === undefined) {
            for (const r of s._meshRenderers ?? [])
              if (r) imageTargets.add(read<Renderer>(r, "MeshRenderer"));
            fadeAnimator = s._effectAnimator;
            durationMs = (s._effectDuration ?? 0) * 1000;
            fadeType = s._fadeType ?? EffectFade.None;
            for (const ref of s._particleSystemList ?? [])
              if (ref)
                fadeSystems.add(read<ParticleSystem>(ref, "ParticleSystem"));
          }
        } else if (name === "FxDelay") node.delay = s._delayTime ?? 0;
        else if (name === "PostProcessLayer") continue;
        else if (name === "PostProcessVolume" && s.sharedProfile) {
          node.volumeScript = s.m_Script.$ref;
          for (const setting of read<{ settings: Ref[] }>(
            s.sharedProfile,
            "MonoBehaviour",
          ).settings) {
            const v = read<{
              m_Name: string;
              active: number;
              enabled: { value: number };
              blurSpread: { value: number };
              blurDegree: { value: number };
              quality?: { value: number; overrideState: number };
              resMode?: { value: number; overrideState: number };
            }>(setting, "MonoBehaviour");
            if (v.m_Name === "HGMobileBlur" && v.active && v.enabled.value)
              node.blur = {
                weight: s.weight ?? 1,
                resMode: v.resMode?.overrideState ? v.resMode.value : 0,
                quality: v.quality?.overrideState ? v.quality.value : 0,
                spread: v.blurSpread.value,
                degree: v.blurDegree.value,
              };
          }
        } else if (name === "ParticleEffect") {
          if (s._rotationY)
            overrides.y = read<Transform>(
              s._rotationY,
              "Transform",
            ).m_GameObject.$ref;
          if (s._rotationZ)
            overrides.z = read<Transform>(
              s._rotationZ,
              "Transform",
            ).m_GameObject.$ref;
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
          const c = read<Controller>(a.m_Controller, "AnimatorController");
          node.unscaledAnimation = a.m_UpdateMode === 2;
          if (c.m_Controller)
            node.controller = controller(c, (r) =>
              read<Clip>(r, "AnimationClip"),
            );
          else if (c.m_AnimationClips.length > 1)
            throw new UnsupportedEffect("Animator states");
          else if (c.m_AnimationClips[0])
            node.clip = read<Clip>(c.m_AnimationClips[0], "AnimationClip");
        }
      } else if (type === "TrailRenderer") {
        const r = data as TrailRenderer;
        sortingOrders.add(r.m_SortingOrder);
        if (r.m_Enabled && r.m_Materials[0])
          node.trail = { renderer: r, surface: surface(r.m_Materials[0]) };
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
          const [body, tail] = renderer.m_Materials;
          const mat = renderer.m_RenderMode === 5 ? null : body;
          const binding = node.particle;
          const trail = tail && binding?.system.TrailModule;
          if (!mat && !trail) continue;
          if (!binding) throw new UnsupportedEffect("Missing ParticleSystem");
          if (binding.mode === "unsupported")
            throw new UnsupportedEffect(binding.reason);
          // A renderer does not create particles. Keep its sorting rank and
          // fade reference, even if no enabled module can emit into it.
          if (binding.mode === "passive") continue;
          if (binding.visualGap) throw new UnsupportedEffect(binding.visualGap);
          if (tail && trail)
            node.particleTrail = { renderer, surface: surface(tail) };
          if (!mat) continue;
          if (!supportsParticleStreams(renderer))
            throw new UnsupportedEffect("Particle streams");
          if (![0, 1, 2, 3, 4].includes(renderer.m_SortMode))
            throw new UnsupportedEffect("Particle renderer sort mode");
          if (
            ![0, 1, 4].includes(renderer.m_RenderMode) ||
            renderer.m_FreeformStretching ||
            renderer.m_CameraVelocityScale ||
            ![0, 1, 2, 4].includes(renderer.m_RenderAlignment)
          )
            throw new UnsupportedEffect("Particle renderer");
          let particleMeshes: GeometryData[] | undefined;
          if (renderer.m_RenderMode === 4) {
            particleMeshes = [
              renderer.m_Mesh,
              renderer.m_Mesh1,
              renderer.m_Mesh2,
              renderer.m_Mesh3,
            ].flatMap((r) => (r ? [read<GeometryData>(r, "Mesh")] : []));
            if (!particleMeshes.length)
              throw new UnsupportedEffect("Particle mesh");
          }
          node.draws.push({
            renderer,
            surface: surface(mat),
            part: 0,
            particleMeshes,
          });
        }
      } else if (
        ![
          "Transform",
          "RectTransform",
          "MeshFilter",
          "ParticleSystem",
          "MeshCollider",
          "BoxCollider",
          "Camera",
          "FlareLayer",
        ].includes(type)
      )
        throw new UnsupportedEffect(type);
    }
    for (const draw of node.draws) draw.surface.scripts = node.scripts;
    if (node.trail) node.trail.surface.scripts = node.scripts;
    if (node.particleTrail) node.particleTrail.surface.scripts = node.scripts;
    for (const child of t.m_Children)
      visit(read<Transform>(child, "Transform").m_GameObject, index);
  }
  visit({ $ref: root }, -1);
  // ParticleEffect can name a transform visited before the script itself.
  for (const [id, delay] of delays) {
    const index = indices.get(id);
    const node = index === undefined ? undefined : nodes[index];
    if (node && !node.delay) node.delay = delay;
  }
  try {
    bindParticleLinks(nodes);
  } catch (error) {
    if (error instanceof UnsupportedParticleLink)
      throw new UnsupportedEffect(error.message);
    throw error;
  }
  if (
    !nodes.some((n) => n.draws.length || n.trail || n.particleTrail || n.blur)
  )
    throw new UnsupportedEffect("Effect renderer");
  // GameObjectUtil.ShrinkSortingOrders (0x186A79D60) assigns consecutive
  // ranks to distinct sorting orders within each prefab.
  const ranks = new Map(
    [...sortingOrders].sort((a, b) => a - b).map((order, i) => [order, i]),
  );
  const animator =
    fadeAnimator && read<{ m_GameObject: Ref }>(fadeAnimator, "Animator");
  return {
    nodes,
    textures,
    masks,
    ranks,
    durationMs,
    fadeType,
    fadeSystems,
    imageTargets,
    animatorIndex: animator
      ? indices.get(animator.m_GameObject.$ref)
      : undefined,
    rotationY: indices.get(overrides.y ?? -1),
    rotationZ: indices.get(overrides.z ?? -1),
  };
}
type Prefab = ReturnType<typeof readEffectPrefab>;
type OptionalBindings =
  "imageTargets" | "animatorIndex" | "rotationY" | "rotationZ";
export type EffectPrefab = Omit<Prefab, OptionalBindings> &
  Partial<Pick<Prefab, OptionalBindings>>;
