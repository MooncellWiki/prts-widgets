import {
  uniform,
  unsupportedModule,
  type ParticleSystem,
  type Vector3,
  type Color,
} from "./particleModules";

interface Ref {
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
  m_LocalRotation: Vector3 & { w: number };
  m_LocalScale: Vector3;
  m_Children: Ref[];
}

interface Script {
  m_Enabled: boolean;
  m_Script: Ref;
  _effectDuration?: number;
  _delayToPlay?: number;
  _subFXDelayConfigs?: unknown[];
}
interface Renderer {
  m_Enabled: boolean;
  m_Materials: (Ref | null)[];
  m_RenderMode: number;
  m_Flip: Vector3;
  m_SortMode: number;
  m_RenderAlignment: number;
  m_UseCustomVertexStreams: boolean;
  m_FreeformStretching: boolean;
  m_CameraVelocityScale: number;
  m_VelocityScale: number;
  m_LengthScale: number;
  m_Pivot: Vector3;
  m_SortingOrder: number;
}
interface Material {
  m_Shader: Ref;
  m_SavedProperties: {
    m_TexEnvs: [string, { m_Texture: Ref }][];
    m_Colors: [string, Color][];
  };
}
interface Manifest {
  schemaVersion: number;
  key: string;
  root: number;
  objects: { type: string; data: unknown }[];
}

export interface ParticleEmitter {
  transform: Transform;
  system: ParticleSystem;
  renderer: Renderer;
  tint: Color;
  texturePath: string;
}
export interface EffectPrefab {
  durationMs: number;
  emitters: ParticleEmitter[];
}

export class UnsupportedEffect extends Error {}

/** Resolve the active GameObject hierarchy, not every object in the archive.
 * Reject unsupported visuals as a unit before creating any Pixi resources. */
export function readEffectPrefab(
  manifest: Manifest,
  url: string,
): EffectPrefab {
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

  function bindRenderer(renderer: Renderer) {
    // ParticleSystemRenderMode.Stretch, non-freeform path of RenderJobCommon.
    if (
      renderer.m_RenderMode !== 1 ||
      renderer.m_FreeformStretching ||
      renderer.m_VelocityScale !== 0 ||
      renderer.m_CameraVelocityScale !== 0 ||
      renderer.m_Pivot.x !== 0 ||
      renderer.m_Pivot.z !== 0 ||
      renderer.m_SortMode !== 0 ||
      renderer.m_RenderAlignment !== 0 ||
      renderer.m_UseCustomVertexStreams ||
      !uniform(renderer.m_Flip, 0)
    )
      throw new UnsupportedEffect(
        `ParticleSystemRenderer (mode ${renderer.m_RenderMode})`,
      );
    const ref = renderer.m_Materials[0];
    if (!ref) throw new UnsupportedEffect("Missing particle material");
    const material = read<Material>(ref, "Material");
    const shader = read<{ m_Name: string }>(material.m_Shader, "Shader");
    const props = material.m_SavedProperties;
    const main = props.m_TexEnvs.find(([name]) => name === "_MainTex")?.[1];
    const tint = props.m_Colors.find(([name]) => name === "_TintColor")?.[1];
    if (
      shader.m_Name !== "Torappu/Particles/Additive" ||
      !main?.m_Texture ||
      !tint
    )
      throw new UnsupportedEffect(`Material (${shader.m_Name})`);
    const texturePath = read<{ file: string }>(
      main.m_Texture,
      "Texture2D",
    ).file;
    return { renderer, texturePath, tint };
  }

  const emitters: ParticleEmitter[] = [];
  let durationMs = 0;
  const visited = new Set<number>();
  function visit(ref: Ref) {
    if (visited.has(ref.$ref))
      throw new Error(`Invalid Transform tree in ${key}`);
    visited.add(ref.$ref);
    const go = read<GameObject>(ref, "GameObject");
    if (!go.m_IsActive) return;
    let transform: Transform | undefined;
    let system: ParticleSystem | undefined;
    let renderer: Renderer | undefined;
    for (const { component } of go.m_Component) {
      const { type, data } = objects[component.$ref];
      if (type === "Transform") transform = data as Transform;
      else if (type === "ParticleSystem") system = data as ParticleSystem;
      else if (type === "ParticleSystemRenderer") renderer = data as Renderer;
      else if (type === "MonoBehaviour") {
        const script = data as Script;
        if (!script.m_Enabled) continue;
        const { m_ClassName } = read<{ m_ClassName: string }>(
          script.m_Script,
          "MonoScript",
        );
        if (m_ClassName === "AVGEffectItem" && ref.$ref === root)
          durationMs = (script._effectDuration ?? 0) * 1000;
        else if (
          m_ClassName !== "ParticleEffect" ||
          script._delayToPlay ||
          script._subFXDelayConfigs?.length
        )
          throw new UnsupportedEffect(m_ClassName);
      } else if ((data as { m_Enabled?: boolean }).m_Enabled !== false)
        throw new UnsupportedEffect(type);
    }
    if (!transform) throw new Error(`Missing Transform on ${go.m_Name}`);
    const {
      m_LocalPosition: p,
      m_LocalScale: scale,
      m_LocalRotation: q,
      m_Children,
    } = transform;
    // Only the leaf emitter has a rotation and positive, uniform local scale.
    if (!uniform(p, 0))
      throw new UnsupportedEffect(`Transform.localPosition (${go.m_Name})`);
    if (
      scale.x <= 0 ||
      !uniform(scale, scale.x) ||
      (m_Children.length && scale.x !== 1)
    )
      throw new UnsupportedEffect(`Transform.localScale (${go.m_Name})`);
    if (m_Children.length && !uniform(q, 0))
      throw new UnsupportedEffect(
        `Parent Transform.localRotation (${go.m_Name})`,
      );
    if (renderer?.m_Enabled && renderer.m_RenderMode !== 5) {
      if (!system) throw new Error(`Missing ParticleSystem on ${go.m_Name}`);
      const binding = bindRenderer(renderer);
      const missing = unsupportedModule(system);
      if (missing) throw new UnsupportedEffect(`${missing} (${go.m_Name})`);
      emitters.push({ transform, system, ...binding });
    }
    // A disabled renderer does not disable its child GameObjects.
    for (const child of m_Children)
      visit(read<Transform>(child, "Transform").m_GameObject);
  }
  visit({ $ref: root });
  if (!emitters.length)
    throw new UnsupportedEffect("No visible particle system");
  if (!(durationMs > 0))
    throw new UnsupportedEffect("Missing AVGEffectItem duration");
  emitters.sort(
    (a, b) => a.renderer.m_SortingOrder - b.renderer.m_SortingOrder,
  );
  return { durationMs, emitters };
}
