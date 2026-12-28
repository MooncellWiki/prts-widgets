import type { Surface } from "./effectPrefab";

// PC 2801, first non-Grab pass. A serialized material can retain properties
// of a previous shader. Only read the blend controls used by this pass.
const additive = new Set([
  "Additive",
  "Dissolve/Dissolve Add",
  "Dissolve/Dissolve Add Double",
  "Dissolve/Dissolve Add UVTween",
  "Dissolve/Dissolve Add (VertexColor Major)",
  "Rim/Rim Texture (Add)",
]);
export function materialPass(s: Surface) {
  const { shader, floats } = s;
  const fullName = s.shaderName ?? shader;
  const l2d = fullName.startsWith("Torappu/Particles-L2D/");
  const ui = fullName.startsWith("Torappu/UI/");
  const grab =
    shader === "Disturb/Disturb GrabPass" ||
    shader === "Disturb/Disturb GrabPassOnce";
  const namedGrab = shader === "Disturb/Disturb GrabPassOnce";
  const anchor =
    shader === "Disturb/Disturb Anchor" || shader === "Disturb/Disturb Origin";
  const custom = shader.endsWith("(CustomData)");
  const ram = shader.startsWith("Ram/");
  const vertex = shader === "Ram/VertexDisturb(CustomData)";
  const double = shader.endsWith(" Double");
  const major = shader.endsWith("(VertexColor Major)");
  const legacy = shader.startsWith("Legacy") || shader === "Standard";
  const rim = shader === "Rim/Rim Texture (Add)";
  const queue =
    s.queue !== undefined && s.queue >= 0 ? s.queue : grab ? 3100 : 3000;
  // Unity BlendMode: Zero 0, One 1, SrcAlpha 5, OneMinusSrcAlpha 10.
  let src = 5,
    dst = 10;
  if (grab) {
    src = 1;
    dst = 0;
  } else if (additive.has(shader)) dst = 1;
  else if (custom || (anchor && !l2d)) {
    src = ui
      ? 5
      : ((anchor ? floats._SrcBlend : floats._PremultiplyAlpha) ?? 5);
    dst = floats._DstBlend ?? 10;
  } else if (shader === "AlphaBlend") src = floats._PremultiplyAlpha ?? 5;
  const srcA = grab ? 1 : ui ? 5 : 0;
  const dstA = grab ? 0 : ui || l2d ? dst : 10;
  return {
    // Legacy Premultiply and Standard have no PC declarations in the
    // archive. Keep their fallback distinct from observed pass state.
    declared: !legacy,
    op: legacy ? undefined : 0,
    opA: legacy ? undefined : 0,
    colorMask: legacy ? undefined : 15,
    grab,
    grabName: namedGrab ? "_DisturbGrabTexture" : undefined,
    queue,
    custom,
    disturb: ram || shader === "Disturb/Disturb(CustomData)",
    customStream:
      custom &&
      (s.keywords?.includes("_HGCUSTOMVERTEXSTREAM_ON") ??
        floats._HGCustomVertexStream === 1),
    weight:
      anchor && (s.keywords?.includes("_WEIGHT_ON") ?? floats._Weight === 1),
    dissolve:
      shader.startsWith("Dissolve/") ||
      (custom && floats._UseDissolveTex !== 0) ||
      (shader === "Disturb/Disturb Anchor" && !!floats._ToggleUseDissolve),
    ram,
    vertex,
    double,
    major,
    legacy,
    rim,
    anchor,
    tween: shader.endsWith(" UVTween"),
    src,
    dst,
    srcA,
    dstA,
    cull:
      grab || rim ? 2 : !ui && (custom || anchor) ? (floats._CullMode ?? 0) : 0,
    zTest: ui || legacy ? undefined : grab ? 4 : (floats._ZTest ?? 4),
    zWrite: false,
    mask: grab ? "_MaskTex" : double ? "_DissolveTex_01" : "_DissolveTex",
    noise: anchor || grab ? "_DisturTex" : "_DisturbTex",
    aux: double
      ? "_DissolveTex_02"
      : anchor
        ? "_DisturTex_02"
        : ram
          ? "_RamTex"
          : "_WeightTex",
  };
}

export type MaterialPass = ReturnType<typeof materialPass>;
