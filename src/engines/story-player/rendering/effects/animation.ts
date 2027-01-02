import { euler, vec, type Pose } from "./transform";

import type { RendererBinding } from "./effectPrefab";

// PC 2801 Animator::SetupBindingsDataSet (0x908660). Paths in the object
// tree are relative to the Animator. Property IDs reserve the top nibble
// for component / value type, e.g. RGBA in bits 28..29 for a color.
export function propertyId(name: string) {
  let value = -1;
  for (const byte of new TextEncoder().encode(name)) {
    value ^= byte;
    for (let i = 0; i < 8; i++)
      value = (value >>> 1) ^ (value & 1 ? 0xedb88320 : 0);
  }
  return ~value >>> 0;
}
const isActiveId = propertyId("m_IsActive");

interface Binding {
  path: number;
  attribute: number;
  typeID: number;
  customType?: number;
  isPPtrCurve: number;
}
export interface Clip {
  m_Name: string;
  m_ClipBindingConstant: { genericBindings: Binding[] };
  m_MuscleClip: {
    m_StartTime: number;
    m_StopTime: number;
    m_LoopTime: boolean;
    m_Clip: {
      data: {
        m_StreamedClip: {
          curveCount: number;
          frames: { time: number; keys: number[][] }[];
        };
        m_ConstantClip: { data: number[] };
        m_DenseClip: { m_CurveCount: number };
      };
    };
  };
}
export interface AnimatedNode {
  local: Pose;
  activeSelf: boolean;
  readonly renderer?: RendererBinding;
  properties: Map<number, number[]>;
}
function materialId(name: string) {
  return propertyId(name) & 0xfffffff;
}
export function property(node: AnimatedNode, name: string) {
  return node.properties.get(materialId(name));
}

interface MaterialChannel {
  node: AnimatedNode;
  key: number;
  valueType: number;
  component: number;
  offset: number;
}

// GetFloatValue (0x396617–0x396810) reads without creating an override.
function readMaterialChannel({
  node,
  key,
  valueType,
  component,
}: MaterialChannel) {
  const current = node.properties.get(key);
  if (current) return current[component] ?? 0;
  const s = node.renderer?.material;
  if (!s) return 0;
  if (valueType === 2) {
    for (const [name, value] of Object.entries(s.floats))
      if (materialId(name) === key) return value;
    return 0;
  }
  for (const [name, color] of Object.entries(s.colors))
    if (materialId(name) === key)
      return [color.r, color.g, color.b, color.a][component];
  for (const [name, { m_Scale, m_Offset }] of Object.entries(s.maps))
    if (materialId(`${name}_ST`) === key)
      return [m_Scale.x, m_Scale.y, m_Offset.x, m_Offset.y][component];
  if (key === materialId("_TintColor")) return 1;
  if (
    key === materialId("_MainTex_ST") ||
    key === materialId("_DissolveTex_ST")
  )
    return component < 2 ? 1 : 0;
  return 0;
}

function writeMaterial(
  { node, key, valueType, component }: MaterialChannel,
  value: number,
) {
  // Obtain the current sheet on each write (0x396EE5). An Animator can
  // clear it even when another clip still has a binding to this renderer.
  const current = node.properties.get(key);
  if (current) {
    current[component] = value;
    return;
  }
  if (valueType === 2) {
    node.properties.set(key, [value]);
    return;
  }
  // SetVectorIndexed (0x4EBAA0) receives Vector4f::zero at 0x396F2F.
  const vector = [0, 0, 0, 0];
  vector[component] = value;
  node.properties.set(key, vector);
}

function writeTransform(p: Pose, a: number, samples: Float64Array, i: number) {
  const x = samples[i],
    y = samples[i + 1],
    z = samples[i + 2];
  if (a === 1) p.position = vec(x, y, z);
  if (a === 2) {
    const w = samples[i + 3];
    const n = Math.hypot(x, y, z, w) || 1;
    p.rotation = { x: x / n, y: y / n, z: z / n, w: w / n };
  }
  if (a === 3) p.scale = vec(x, y, z);
  if (a === 4) p.rotation = euler(vec(x, y, z));
}

// AnimationClipPlayable::ProcessAnimationPass (0x92DE90). Torappu stores
// streamed keys as [index, cubic, quadratic, linear, value] in seconds.
// Constant tracks follow streamed and dense scalars in binding order.
export function bindClip(
  clip: Clip,
  targets: Map<number, AnimatedNode>,
  enabled = true,
) {
  const m = clip.m_MuscleClip;
  const {
    m_StreamedClip: stream,
    m_ConstantClip: constants,
    m_DenseClip: dense,
  } = m.m_Clip.data;
  // Disabled Animators bind properties without constructing a sampler.
  if (enabled && dense.m_CurveCount) throw new Error("Dense animation curves");
  const tracks = Array.from(
    { length: enabled ? stream.curveCount : 0 },
    () => [] as { time: number; key: number[] }[],
  );
  if (enabled) {
    for (const f of stream.frames) {
      if (!Number.isFinite(f.time)) continue;
      for (const key of f.keys) tracks[key[0]]?.push({ time: f.time, key });
    }
  }
  const constantOffset = stream.curveCount + dense.m_CurveCount;
  const values = new Float64Array(constantOffset + constants.data.length);
  values.set(constants.data, constantOffset);
  const transforms: (() => void)[] = [];
  const activeByPath = new Map<
    number,
    { node: AnimatedNode; offset: number }
  >();
  const materials: MaterialChannel[] = [];
  const renderers = new Set<AnimatedNode>();
  let index = 0;
  for (const b of clip.m_ClipBindingConstant.genericBindings) {
    const path = b.path >>> 0;
    const target = targets.get(path);
    const offset = index;
    // GetCurveCountForBindingType (0x8F1EA0). Even skipped bindings occupy
    // their original channels, regardless of the eventual write order.
    if (b.typeID === 4) {
      if (![1, 2, 3, 4].includes(b.attribute)) {
        index++;
        continue;
      }
      index += b.attribute === 2 ? 4 : 3;
      if (target)
        transforms.push(() =>
          writeTransform(target.local, b.attribute, values, offset),
        );
      continue;
    }
    index++;
    if (!target) continue;
    // BindGeneric (0x8DD460) routes custom types to BindCustom. Only an
    // ordinary float can write m_IsActive below the Animator.
    if (b.typeID === 1) {
      if (
        path &&
        b.attribute === isActiveId &&
        (b.customType ?? 0) === 0 &&
        !b.isPPtrCurve
      ) {
        // Unity collects one slot per key (0x8F1C12). For malformed clips
        // with conflicting duplicates, use the last serialized channel.
        activeByPath.set(path, { node: target, offset });
      }
      continue;
    }
    // BindCustom (0x8DD3E9) queries the component by its persistent type.
    // Only a successful match can add a renderer to the clear list.
    if (
      b.customType === 22 &&
      !b.isPPtrCurve &&
      target.renderer &&
      target.renderer.typeID === b.typeID
    ) {
      // CreateObject (0x8FFD9B) retains even a type-3 binding for
      // deactivation, though 0x3960D0 provides no value writer for it.
      renderers.add(target);
      const valueType = b.attribute >>> 30;
      if (valueType === 3) continue;
      materials.push({
        node: target,
        key: b.attribute & 0xfffffff,
        valueType,
        component: valueType === 2 ? 0 : (b.attribute >>> 28) & 3,
        offset,
      });
    }
  }
  // BindingSort (0x8EF4B2–0x8EF4ED) compares unsigned paths for ordinary
  // GameObject bindings. Keep the original scalar offsets for sampling.
  const activations = [...activeByPath]
    .sort(([a], [b]) => a - b)
    .map(([, binding]) => binding);
  // SetupBindingsDataSet (0x9086EE–0x90876F) initializes the new output
  // from current properties or the first binding's retained defaults.
  let defaults: Float64Array | undefined;
  let output: Float64Array | undefined;
  function activate(keep = false) {
    if (!defaults || !keep) {
      defaults ??= new Float64Array(values.length);
      for (const { node, offset } of activations)
        defaults[offset] = Number(node.activeSelf);
      for (const channel of materials)
        defaults[channel.offset] = readMaterialChannel(channel);
    }
    output = defaults;
  }
  const length = m.m_StopTime - m.m_StartTime;
  function sample(seconds: number) {
    const t =
      m.m_StartTime +
      (m.m_LoopTime && length > 0
        ? seconds % length
        : Math.min(length, seconds));
    for (let i = 0; i < tracks.length; i++) {
      const keys = tracks[i];
      if (!keys.length) continue;
      let lo = 0,
        hi = keys.length;
      while (lo + 1 < hi) {
        const mid = (lo + hi) >>> 1;
        if (keys[mid].time <= t) lo = mid;
        else hi = mid;
      }
      const { time, key } = keys[lo];
      const dt = time < -1e10 ? 0 : Math.max(0, t - time);
      values[i] = Number.isFinite(key[3])
        ? ((key[1] * dt + key[2]) * dt + key[3]) * dt + key[4]
        : key[4];
    }
    output = values;
  }
  return {
    enabled,
    activate,
    sample,
    deactivate() {
      output = undefined;
      // Animator::Deactivate (0x9000A7) clears each bound renderer's whole
      // custom property sheet (0x3932F6), independently of controller keep.
      for (const renderer of renderers) renderer.properties.clear();
    },
    writeTransforms() {
      for (const write of transforms) write();
    },
    writeProperties() {
      if (!output) return;
      // SetBoundCurveFloatValue (0x8E4810) writes even a held key. A
      // script or an Invoke may have changed the object since the last one.
      for (const { node, offset } of activations)
        node.activeSelf =
          Math.abs(Math.fround(output[offset])) > Math.fround(0.001);
      for (const channel of materials)
        writeMaterial(channel, output[channel.offset]);
    },
  };
}
