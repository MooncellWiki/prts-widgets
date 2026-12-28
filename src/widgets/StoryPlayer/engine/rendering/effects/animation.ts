import { euler, vec, type Pose } from "./transform";

import type { Ref } from "./effectPrefab";
import type { ParticleSystem } from "./particleModules";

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
interface Binding {
  path: number;
  attribute: number;
  typeID: number;
  isPPtrCurve: number;
  script?: Ref | null;
  customType?: number;
}
export interface BindingGap {
  clip: string;
  binding: number;
  path: number;
  reason: "path" | "field" | "material";
}
export interface Clip {
  m_Name: string;
  m_ClipBindingConstant: {
    genericBindings: Binding[];
    pptrCurveMapping?: (Ref | null)[];
  };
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
  properties: Map<number, number[]>;
  activeTime?: number;
  volumeScript?: number;
  meshMaterial?: boolean;
  materialVisible?: boolean;
  materialIndex?: number;
  materialRef?: Ref | null;
  trailTime?: number;
  trailWidth?: number;
  particleFields?: Map<number, ScalarField>;
}
export function property(node: AnimatedNode, name: string) {
  return node.properties.get(propertyId(name) & 0xfffffff);
}
interface ScalarField {
  write: (v: number) => void;
  initial: number;
}
// ParticleSystem bindings use the CRC of a complete scalar field path.
// Only animated systems need this per-instance lookup.
export function particleProperties(system: ParticleSystem) {
  const fields = new Map<number, ScalarField>();
  // Scalar fields live in plain module records. Keep key arrays, mesh
  // distributions and decoded pixels shared with the original template.
  function copy<T extends object>(o: T, prefix: string): T {
    const clone = { ...o };
    for (const [key, v] of Object.entries(o)) {
      const path = prefix + key;
      if (typeof v === "boolean" || typeof v === "number")
        fields.set(propertyId(path), {
          initial: Number(v),
          write: (value) =>
            Reflect.set(
              clone,
              key,
              typeof v === "boolean" ? value > 0.5 : value,
            ),
        });
      else if (
        v &&
        typeof v === "object" &&
        !Array.isArray(v) &&
        key !== "mesh" &&
        key !== "texturePixels" &&
        !key.endsWith("Gradient")
      )
        Reflect.set(clone, key, copy(v, `${path}.`));
    }
    return clone;
  }
  return { system: copy(system, ""), fields };
}
const trailAge = propertyId("m_Time"),
  trailWidth = propertyId("m_Parameters.widthMultiplier");
function bind(node: AnimatedNode, b: Binding, pointers?: (Ref | null)[]) {
  const a = b.attribute;
  if (b.typeID === 4) {
    const initial = { ...node.local };
    return {
      reset: () => {
        if (a === 1) node.local.position = initial.position;
        if (a === 2 || a === 4) node.local.rotation = initial.rotation;
        if (a === 3) node.local.scale = initial.scale;
      },
      write: (x: number, y: number, z: number, w: number) => {
        const p = node.local;
        if (a === 1) p.position = vec(x, y, z);
        if (a === 2) {
          const n = Math.hypot(x, y, z, w) || 1;
          p.rotation = { x: x / n, y: y / n, z: z / n, w: w / n };
        }
        if (a === 3) p.scale = vec(x, y, z);
        if (a === 4) p.rotation = euler(vec(x, y, z));
      },
    };
  }
  if (b.typeID === 1) {
    // Treat a held activation key as a single command. FxDelay.OnEnable
    // can disable the object until its callback or another explicit toggle.
    let previous: boolean | undefined;
    const initial = node.activeSelf;
    return {
      reset: () => {
        previous = undefined;
        node.activeSelf = initial;
      },
      write: (v: number) => {
        const active = v > 0.5;
        if (previous !== active) node.activeSelf = active;
        previous = active;
      },
    };
  }
  if (b.isPPtrCurve && b.typeID === 199) {
    return {
      reset: () => {
        node.materialIndex = undefined;
        node.materialRef = undefined;
        node.materialVisible = undefined;
      },
      write: (v: number) => {
        // Discrete PPtr indices must not pass through curve interpolation.
        node.materialIndex = v;
        node.materialRef = pointers?.[v] ?? null;
        node.materialVisible = !!node.materialRef;
      },
    };
  }
  if (b.typeID === 198) {
    const field = node.particleFields?.get(a);
    if (!field) return;
    return { write: field.write, reset: () => field.write(field.initial) };
  }
  if (b.typeID === 96 && (a === trailAge || a === trailWidth)) {
    const name = a === trailAge ? "trailTime" : "trailWidth";
    return {
      write: (v: number) => {
        node[name] = v;
      },
      reset: () => {
        node[name] = undefined;
      },
    };
  }
  if (b.typeID === 114 && b.script && b.script.$ref !== node.volumeScript)
    return;
  const key = a & 0xfffffff,
    index = b.typeID === 114 ? 0 : (a >>> 28) & 3;
  return {
    reset: () => {
      const values = node.properties.get(key);
      if (!values) return;
      delete values[index];
      if (!values.some((v) => v !== undefined)) node.properties.delete(key);
    },
    write: (v: number) => {
      // A clip which has never played cannot mask a material's initial value.
      const values = node.properties.get(key) ?? [];
      values[index] = v;
      node.properties.set(key, values);
    },
  };
}

// AnimationClipPlayable::ProcessAnimationPass (0x92DE90). Torappu stores
// streamed keys as [index, cubic, quadratic, linear, value] in seconds.
// Constant tracks follow the streamed scalars in binding order.
export function bindClip(
  clip: Clip,
  targets: Map<number, AnimatedNode>,
  unbound?: BindingGap[],
) {
  const m = clip.m_MuscleClip;
  const {
    m_StreamedClip: stream,
    m_ConstantClip: constants,
    m_DenseClip: dense,
  } = m.m_Clip.data;
  if (dense.m_CurveCount) throw new Error("Dense animation curves");
  const tracks = Array.from(
    { length: stream.curveCount },
    () => [] as { time: number; key: number[] }[],
  );
  for (const f of stream.frames)
    if (Number.isFinite(f.time))
      for (const key of f.keys) tracks[key[0]]?.push({ time: f.time, key });
  let index = 0;
  const discrete = new Set<number>();
  const assignments = clip.m_ClipBindingConstant.genericBindings.flatMap(
    (b, binding) => {
      const target = targets.get(b.path);
      const offset = index;
      const width = b.typeID === 4 ? (b.attribute === 2 ? 4 : 3) : 1;
      index += width;
      if (b.isPPtrCurve || b.typeID === 1) discrete.add(offset);
      // A valid MeshRenderer path can still have a null material. A
      // property block would have no receiver in that case.
      if (
        b.typeID === 23 &&
        b.customType === 22 &&
        target?.meshMaterial === false
      ) {
        unbound?.push({
          clip: clip.m_Name,
          binding,
          path: b.path,
          reason: "material",
        });
        return [];
      }
      const field =
        target && bind(target, b, clip.m_ClipBindingConstant.pptrCurveMapping);
      if (!field) {
        unbound?.push({
          clip: clip.m_Name,
          binding,
          path: b.path,
          reason: target ? "field" : "path",
        });
        return [];
      }
      return [
        {
          ...field,
          offset,
          width,
          discrete: !!b.isPPtrCurve || b.typeID === 1,
          key: [b.path, b.typeID, b.script?.$ref ?? -1, b.attribute].join("/"),
        },
      ];
    },
  );
  if (index !== stream.curveCount + constants.data.length)
    throw new Error(`Animation binding width mismatch: ${clip.m_Name}`);
  const values = new Float64Array(stream.curveCount + constants.data.length);
  values.set(constants.data, stream.curveCount);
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
      // PPtr times are serialized as floats. At 1.2 s the float key is
      // just above the JS double, but the two have the same native time.
      const tick = discrete.has(i) ? Math.fround(t) : t;
      let lo = 0,
        hi = keys.length;
      while (lo + 1 < hi) {
        const mid = (lo + hi) >>> 1;
        if (keys[mid].time <= tick) lo = mid;
        else hi = mid;
      }
      const { time, key } = keys[lo];
      const dt = time < -1e10 ? 0 : Math.max(0, t - time);
      values[i] =
        !discrete.has(i) && Number.isFinite(key[3])
          ? ((key[1] * dt + key[2]) * dt + key[3]) * dt + key[4]
          : key[4];
    }
    return values;
  }
  function apply(seconds: number) {
    sample(seconds);
    for (const { offset: i, write } of assignments)
      write(values[i], values[i + 1], values[i + 2], values[i + 3]);
  }
  return Object.assign(apply, { assignments, sample });
}

type BoundClip = ReturnType<typeof bindClip>;

// Build one list per transition, not one map per frame. Discrete targets
// switch at half weight. Numeric tracks interpolate before the typed write.
export function bindTransition(source?: BoundClip, destination?: BoundClip) {
  const from = source?.assignments ?? [];
  const to = new Map(destination?.assignments.map((b) => [b.key, b]));
  const assignments = from.map((a) => {
    const b = to.get(a.key);
    to.delete(a.key);
    return { a, b };
  });
  const output = new Float64Array(4);
  return (sourceTime: number, destTime: number, weight: number) => {
    const left = source?.sample(sourceTime);
    const right = destination?.sample(destTime);
    for (const { a, b } of assignments) {
      if (!left) continue;
      if (!b || !right || (a.discrete && weight < 0.5)) {
        const i = a.offset;
        a.write(left[i], left[i + 1], left[i + 2], left[i + 3]);
      } else if (a.discrete) {
        const i = b.offset;
        b.write(right[i], right[i + 1], right[i + 2], right[i + 3]);
      } else {
        for (let k = 0; k < a.width; k++) {
          const v = left[a.offset + k];
          output[k] = v + (right[b.offset + k] - v) * weight;
        }
        a.write(output[0], output[1], output[2], output[3]);
      }
    }
    if (right)
      for (const { offset: i, write, discrete } of to.values())
        if (!discrete || weight >= 0.5)
          write(right[i], right[i + 1], right[i + 2], right[i + 3]);
  };
}
