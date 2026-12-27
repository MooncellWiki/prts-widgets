import { euler, vec, type Pose } from "./transform";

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
  properties: Map<number, number[]>;
}
export function property(node: AnimatedNode, name: string) {
  return node.properties.get(propertyId(name) & 0xfffffff);
}
function bind(node: AnimatedNode, b: Binding) {
  const a = b.attribute;
  if (b.typeID === 4) {
    return {
      size: a === 2 ? 4 : 3,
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
    return {
      size: 1,
      write: (v: number) => {
        const active = v > 0.5;
        if (previous !== active) node.activeSelf = active;
        previous = active;
      },
    };
  }
  const key = a & 0xfffffff,
    index = (a >>> 28) & 3;
  const values = node.properties.get(key) ?? [];
  node.properties.set(key, values);
  return {
    size: 1,
    write: (v: number) => {
      values[index] = v;
    },
  };
}

// AnimationClipPlayable::ProcessAnimationPass (0x92DE90). Torappu stores
// streamed keys as [index, cubic, quadratic, linear, value] in seconds.
// Constant tracks follow the streamed scalars in binding order.
export function bindClip(clip: Clip, targets: Map<number, AnimatedNode>) {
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
  const assignments = clip.m_ClipBindingConstant.genericBindings.map((b) => {
    const target = targets.get(b.path);
    const offset = index;
    index += b.typeID === 4 ? (b.attribute === 2 ? 4 : 3) : 1;
    return target ? { ...bind(target, b), offset } : null;
  });
  const values = new Float64Array(stream.curveCount + constants.data.length);
  values.set(constants.data, stream.curveCount);
  const length = m.m_StopTime - m.m_StartTime;
  return (seconds: number) => {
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
    for (const assignment of assignments)
      if (assignment) {
        const { offset: i, write } = assignment;
        write(values[i], values[i + 1], values[i + 2], values[i + 3]);
      }
  };
}
