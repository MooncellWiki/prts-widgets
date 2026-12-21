import { controller, type Controller } from "./controller";
import {
  unsupportedModule,
  type ParticleSystem,
  type Color,
  type Vector3,
} from "./particleModules";

import type { Clip } from "./animation";
import type { VolumeBlur } from "./backdrop";
import type { TrailRenderer } from "./trails";
import type { Pose } from "./transform";
import type { UVScript } from "./uv";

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
  m_Materials: (Ref | null)[];
  m_SortingOrder: number;
  m_RenderMode: number;
  m_Flip: Vector3;
  m_RenderAlignment: number;
  m_Pivot: Vector3;
  m_LengthScale: number;
  m_VelocityScale: number;
  m_CameraVelocityScale: number;
  m_FreeformStretching: boolean;
  m_SortMode: number;
  m_UseCustomVertexStreams: boolean;
  m_VertexStreams: number[];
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
  scripts: UVScript[];
  maps: Record<string, TexEnv>;
  colors: Record<string, Color>;
  floats: Record<string, number>;
}
export interface GeometryData {
  vertexCount: number;
  attributes: Record<string, { size: number; file: string }>;
  subMeshes: string[];
}
export interface NodeData {
  name: string;
  parent: number;
  active: boolean;
  local: Pose;
  delay: number;
  systemId?: number;
  shape?: GeometryData;
  trail?: { renderer: TrailRenderer; surface: Surface };

  scripts: UVScript[];
  controller?: ReturnType<typeof controller>;
  blur?: VolumeBlur;
  draws: {
    renderer: Renderer;
    surface: Surface;
    mesh?: GeometryData;
    variants?: GeometryData[];
    part: number;
    system?: ParticleSystem;
    trailSurface?: Surface;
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
  const { root, key, objects } = manifest;
  if (
    manifest.schemaVersion !== 1 ||
    !new URL(url).pathname.endsWith(`/${key}.avgfx.tar`)
  )
    throw new Error(`Unexpected manifest for ${url}`);
  function read<T>(ref: Ref, type: string): T {
    const entry = objects[ref.$ref];
    if (entry?.type !== type) throw new Error(`Expected ${type} in ${key}`);
    return entry.data as T;
  }
  const imageTargets = new Set<Renderer>();
  const transform = (r: Ref) =>
    read<Transform>(
      r,
      objects[r.$ref]?.type === "RectTransform" ? "RectTransform" : "Transform",
    );
  const textures = new Map<number, Sampler>();
  function surface(ref: Ref): Surface {
    const { m_Shader, m_SavedProperties: p } = read<Material>(ref, "Material");
    // L2D and UI reuse the particle family with a different namespace.
    const shader = read<{ m_Name: string }>(m_Shader, "Shader")
      .m_Name.replace(/^Torappu\/(?:Particles(?:-L2D)?|UI)\//, "")
      .replace("Disturb Anchor (AlphaBlend)", "Disturb Anchor");
    if (!shaders.has(shader)) throw new UnsupportedEffect(shader);
    const maps = Object.fromEntries(p.m_TexEnvs);
    for (const { m_Texture: t } of Object.values(maps))
      if (t) textures.set(t.$ref, read<Sampler>(t, "Texture2D"));
    return {
      shader,
      scripts: [],
      maps,
      colors: Object.fromEntries(p.m_Colors),
      floats: Object.fromEntries(p.m_Floats),
    };
  }
  let durationMs = 0,
    fadeType = 0;
  const nodes: NodeData[] = [];
  // ParticleEffect optionally routes an axis to a nested Transform.
  const overrides: { y?: number; z?: number } = {};
  const indices = new Map<number, number>();
  const delays = new Map<number, number>();
  const seen = new Set<number>();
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
    const node: NodeData = {
      name: go.m_Name,
      parent,
      active: go.m_IsActive,
      local: {
        position: t.m_LocalPosition,
        rotation: t.m_LocalRotation,
        scale: t.m_LocalScale,
      },
      delay: delays.get(ref.$ref) ?? 0,
      systemId: go.m_Component.find(
        ({ component }) => objects[component.$ref].type === "ParticleSystem",
      )?.component.$ref,
      scripts: [],
      draws: [],
    };
    const index = nodes.push(node) - 1;
    indices.set(ref.$ref, index);
    for (const { type, data } of components) {
      if (type === "MonoBehaviour") {
        const s = data as {
          m_Enabled: number;
          m_Script: Ref;
          _effectDuration?: number;
          _meshRenderers?: (Ref | null)[];
          _fadeType?: number;
          sharedProfile?: Ref;
          weight?: number;
          _delayTime?: number;
          _rotationY?: Ref;
          _rotationZ?: Ref;
          _subFXDelayConfigs?: { transform: Ref; delayTime: number }[];
        };
        if (!s.m_Enabled) continue;
        const name = read<{ m_ClassName: string }>(
          s.m_Script,
          "MonoScript",
        ).m_ClassName;
        if (
          ["FxUVRotation", "FxUVTweener", "FxUVTweenerAdvance"].includes(name)
        )
          node.scripts.push(data as UVScript);
        else if (name === "AVGEffect") continue;
        else if (name === "AVGEffectItem") {
          for (const r of s._meshRenderers ?? [])
            if (r) imageTargets.add(read<Renderer>(r, "MeshRenderer"));

          if (parent < 0) {
            durationMs = (s._effectDuration ?? 0) * 1000;
            fadeType = s._fadeType ?? 0;
          }
        } else if (name === "FxDelay") node.delay = s._delayTime ?? 0;
        else if (name === "PostProcessLayer") continue;
        else if (name === "PostProcessVolume" && s.sharedProfile) {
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
            }>(setting, "MonoBehaviour");
            if (v.m_Name === "HGMobileBlur" && v.active && v.enabled.value)
              node.blur = {
                weight: s.weight ?? 1,
                spread: v.blurSpread.value,
                degree: v.blurDegree.value,
              };
          }
        } else if (name === "ParticleEffect") {
          if (s._rotationY)
            overrides.y = transform(s._rotationY).m_GameObject.$ref;
          if (s._rotationZ)
            overrides.z = transform(s._rotationZ).m_GameObject.$ref;
          for (const d of s._subFXDelayConfigs ?? [])
            delays.set(transform(d.transform).m_GameObject.$ref, d.delayTime);
        } else throw new UnsupportedEffect(name);
      } else if (type === "Animator") {
        const a = data as { m_Enabled: boolean; m_Controller: Ref | null };
        if (a.m_Enabled && a.m_Controller) {
          node.controller = controller(
            read<Controller>(a.m_Controller, "AnimatorController"),
            (r) => read<Clip>(r, "AnimationClip"),
          );
        }
      } else if (type === "TrailRenderer") {
        const r = data as TrailRenderer;
        if (r.m_Enabled && r.m_Materials[0])
          node.trail = { renderer: r, surface: surface(r.m_Materials[0]) };
      } else if (type === "MeshRenderer" || type === "ParticleSystemRenderer") {
        const renderer = data as Renderer;
        const ps = get<ParticleSystem>("ParticleSystem");
        if (!renderer.m_Enabled && !ps?.SubModule && !ps?.TrailModule) continue;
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
          const mat =
            renderer.m_RenderMode === 5
              ? renderer.m_Materials[1]
              : (renderer.m_Materials[0] ?? renderer.m_Materials[1]);
          if (
            (!mat || renderer.m_RenderMode === 5) &&
            !ps?.SubModule &&
            !ps?.TrailModule
          )
            continue;
          const system = get<ParticleSystem>("ParticleSystem");
          if (!system) throw new UnsupportedEffect("Missing ParticleSystem");
          const missing = unsupportedModule(system);
          if (missing) throw new UnsupportedEffect(missing);
          const binding: Surface = mat
            ? surface(mat)
            : {
                shader: "AlphaBlend",
                scripts: [],
                floats: {},
                maps: {},
                colors: {},
              };
          if (system.ShapeModule?.type === 6 && system.ShapeModule.m_Mesh)
            node.shape = read<GeometryData>(system.ShapeModule.m_Mesh, "Mesh");
          if (
            ![0, 1, 4, 5].includes(renderer.m_RenderMode) ||
            renderer.m_FreeformStretching
          )
            throw new UnsupportedEffect("Particle renderer");
          const mesh =
            renderer.m_RenderMode === 4 && renderer.m_Mesh
              ? read<GeometryData>(renderer.m_Mesh, "Mesh")
              : undefined;
          node.draws.push({
            renderer,
            surface: binding,
            trailSurface:
              system.TrailModule && renderer.m_Materials[1]
                ? surface(renderer.m_Materials[1])
                : undefined,
            variants: mesh
              ? [renderer.m_Mesh1, renderer.m_Mesh2, renderer.m_Mesh3].flatMap(
                  (r) => (r ? [read<GeometryData>(r, "Mesh")] : []),
                )
              : [],
            system,
            mesh,
            part: 0,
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
    for (const child of t.m_Children)
      visit(transform(child).m_GameObject, index);
  }
  visit({ $ref: root }, -1);
  if (!nodes.some((n) => n.draws.length || n.blur || n.trail))
    throw new UnsupportedEffect("Effect lifetime or renderer");
  return {
    nodes,
    textures,
    durationMs,
    fadeType,
    imageTargets,
    rotationY: indices.get(overrides.y ?? -1),
    rotationZ: indices.get(overrides.z ?? -1),
  };
}
export type EffectPrefab = ReturnType<typeof readEffectPrefab>;
