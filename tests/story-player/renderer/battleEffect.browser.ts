import { Application, Texture } from "pixi.js";

import type { Surface } from "@/widgets/StoryPlayer/engine/rendering/effects/effectPrefab";
import {
  geometryBatch,
  white,
} from "@/widgets/StoryPlayer/engine/rendering/effects/material";
import { vec } from "@/widgets/StoryPlayer/engine/rendering/effects/transform";

// Open via pnpm dev with ?backend=webgl or ?backend=webgpu.
const params = new URLSearchParams(location.search);
const backend = params.get("backend") === "webgpu" ? "webgpu" : "webgl";
const result = document.querySelector<HTMLPreElement>("#result")!;

async function testMaterial() {
  const app = new Application();
  await app.init({
    width: 4,
    height: 14,
    background: 0x202020,
    autoStart: false,
    useBackBuffer: true,
    preference: backend,
  });
  if (app.renderer.name !== backend)
    throw new Error(`Requested ${backend}, got ${app.renderer.name}`);

  // The top left texel is half-transparent white. The bottom row has a red texel
  // (with a dim green channel) and one blue texel.
  const texture = Texture.from({
    width: 2,
    height: 2,
    format: "rgba8unorm",
    resource: new Uint8Array([
      128, 128, 128, 128, 0, 0, 0, 255, 255, 64, 0, 255, 0, 0, 255, 255,
    ]),
  });
  texture.source.style.scaleMode = "nearest";
  const right = Texture.from({
    width: 1,
    height: 1,
    format: "rgba8unorm",
    resource: new Uint8Array([255, 0, 0, 255]),
  });
  const textures = new Map([
    [0, texture],
    [1, right],
  ]);
  const map = { m_Texture: { $ref: 0 }, m_Scale: vec(1, 1), m_Offset: vec() };
  const uv = { sx: 1, sy: 1, x: 0, y: 0 };
  function row(
    y: number,
    shader: string,
    v: number,
    masked = false,
    alpha = 0.125,
    cull = 0,
    weighted = false,
  ) {
    const maps: Surface["maps"] = { _MainTex: map };
    if (masked) maps._DissolveTex = map;
    if (weighted) maps._WeightTex = map;
    if (shader.endsWith(" Double")) maps._DissolveTex_02 = map;
    if (shader.startsWith("Ram/")) maps._RamTex = map;
    if (shader.startsWith("Disturb/"))
      maps._DisturTex = { ...map, m_Texture: { $ref: 1 } };
    const batch = geometryBatch(
      app.stage,
      { textures, masks: textures },
      {
        shader,
        maps,
        colors: {},
        floats: { _CullMode: cull },
        keywords: weighted ? ["_WEIGHT_ON"] : [],
      },
      y,
      4,
      new Uint32Array([0, 1, 2, 0, 2, 3]),
    );
    // Interpolated U at pixel centers is -0.25, 0.25, 0.75, 1.25.
    const style = {
      main: uv,
      mask: { ...uv, x: 0.5 },
      tint: [1, 1, 1, alpha],
      threshold: 0.5,
      width: 0.25,
      second: 0.5,
      intensityU: 0.5,
      vertexUV: { ...uv, x: 0.5 },
      intensity: 1 / 1280,
    };
    batch.vertex(0, vec(0, -y), -0.5, v, white, style);
    batch.vertex(1, vec(4, -y), 1.5, v, white, style);
    batch.vertex(2, vec(4, -y - 1), 1.5, v, white, style);
    batch.vertex(3, vec(0, -y - 1), -0.5, v, white, style);
    batch.upload(style);
  }
  row(0, "Dissolve/Dissolve AB", 0.25);
  // A leftover dissolve map and nonzero cutoff cannot clip Additive.
  row(1, "Additive", 0.25, true);
  row(2, "Dissolve/Dissolve AB UVTween", 1);
  row(3, "Dissolve/Dissolve AB UVTween", 1, true);
  row(4, "Additive", 0.75, false, 0.75);
  row(5, "Dissolve/Dissolve Add Double", 0.25);
  row(6, "Ram/VertexDisturb(CustomData)", 0.25);
  row(7, "Disturb/Disturb Anchor", 0.25);
  row(8, "Disturb/Disturb(CustomData)", 0.25);
  row(9, "AlphaBlend", 0.25);
  row(10, "AlphaBlend", 0.25);
  row(9, "Disturb/Disturb GrabPass", 0.25);
  row(10, "Disturb/Disturb GrabPassOnce", 0.25);
  row(11, "Disturb/Disturb(CustomData)", 0.25, false, 0.125, 1);
  row(12, "Disturb/Disturb(CustomData)", 0.25, false, 0.125, 2);
  row(13, "Disturb/Disturb Anchor", 0.25, false, 0.125, 0, true);
  app.render();
  const ctx = document
    .createElement("canvas")
    .getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(app.canvas, 0, 0);
  const failures: string[] = [];
  function pixel(x: number, y: number, ...rgb: number[]) {
    const actual = ctx.getImageData(x, y, 1, 1).data;
    if (rgb.some((value, i) => Math.abs(actual[i] - value) > 1))
      failures.push(`(${x},${y}) expected ${rgb}, got ${actual}`);
  }
  // Clamp 2 * texture RGB before applying 1/4 opacity. Green stays below 1.
  pixel(0, 0, 88, 56, 24);
  pixel(3, 0, 24, 24, 88);
  pixel(0, 1, 96, 64, 32);
  pixel(1, 1, 96, 64, 32);
  // UVTween wraps both coordinates after interpolation, before flipping V.
  pixel(0, 2, 24, 24, 88);
  pixel(3, 2, 88, 56, 24);
  pixel(2, 3, 24, 24, 88);
  pixel(3, 3, 32, 32, 32);
  // Particle opacity may exceed 1 before sampling: 32 + 128 * 1.5.
  pixel(0, 4, 224, 224, 224);
  // Double dissolve rejects the blue texel using the second red channel.
  pixel(0, 5, 96, 64, 32);
  pixel(3, 5, 32, 32, 32);
  // RAM multiplies the tint and the noise shifts main UV by half a tile.
  pixel(1, 6, 24, 24, 24);
  pixel(1, 7, 24, 24, 88);
  pixel(1, 8, 24, 24, 88);
  // Both Grab variants displace the previously rendered pixels one to the right.
  pixel(0, 9, 88, 56, 24);
  pixel(1, 9, 24, 24, 88);
  pixel(1, 10, 24, 24, 88);
  pixel(1, 11, 32, 32, 32);
  pixel(1, 12, 24, 24, 88);
  // The second weight texel is blue. Its red channel suppresses displacement.
  pixel(1, 13, 88, 56, 24);
  app.destroy(true, { children: true });
  right.destroy(true);
  texture.destroy(true);
  if (failures.length) throw new Error(failures.join("\n"));
}

void testMaterial().then(
  () => {
    result.textContent = `PASS ${backend}`;
  },
  (error: unknown) => {
    result.textContent = `FAIL ${String(error)}`;
    console.error(error);
  },
);
