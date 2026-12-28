import type { Renderer } from "./effectPrefab";

type Streams = Partial<
  Pick<Renderer, "m_VertexStreams" | "m_UseCustomVertexStreams">
>;
const layouts = new Set([
  "0 1 3 4",
  "0 1 3 4 34 38",
  "0 1 3 4 34 36",
  "0 1 3 4 38 34",
  "0 1 3 4 34 36 5",
]);

export function supportsParticleStreams(renderer: Streams) {
  return (
    !renderer.m_UseCustomVertexStreams ||
    layouts.has(renderer.m_VertexStreams?.join(" ") ?? "")
  );
}

// 2801 ABE450. Standard Position / Normal / Color / UV precede the
// optional attributes. The shader consumes components in stream order,
// so the two Custom groups cannot be addressed by hard-coded offsets.
export function packParticleStreams(
  renderer: Streams,
  custom?: readonly number[],
  uv2?: Float32Array,
  vertex = 0,
) {
  const streams = renderer.m_VertexStreams;
  if (!renderer.m_UseCustomVertexStreams || !streams || streams.length <= 4)
    return;
  if (custom && streams[4] === 34 && streams[5] === 38) return custom;
  const packed: number[] = [];
  for (let i = 4; i < streams.length; i++) {
    const id = streams[i];
    if (id === 5) {
      packed.push(uv2?.[vertex * 2] ?? 0, uv2?.[vertex * 2 + 1] ?? 0);
    } else {
      const first = id === 34 ? 0 : 4;
      for (let j = 0; j < (id === 36 ? 2 : 4); j++)
        packed.push(custom?.[first + j] ?? 0);
    }
  }
  return packed;
}
