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
    height: 4,
    background: 0x202020,
    autoStart: false,
    preference: backend,
  });
  if (app.renderer.name !== backend)
    throw new Error(`Requested ${backend}, got ${app.renderer.name}`);

  // The top row is black. The bottom row has one bright red texel
  // (with a dim green channel) and one blue texel.
  const texture = Texture.from({
    width: 2,
    height: 2,
    format: "rgba8unorm",
    resource: new Uint8Array([
      0, 0, 0, 255, 0, 0, 0, 255, 255, 64, 0, 255, 0, 0, 255, 255,
    ]),
  });
  texture.source.style.scaleMode = "nearest";
  const textures = new Map([[0, texture]]);
  const map = { m_Texture: { $ref: 0 }, m_Scale: vec(1, 1), m_Offset: vec() };
  const uv = { sx: 1, sy: 1, x: 0, y: 0 };
  function row(y: number, shader: string, v: number, masked = false) {
    const maps: Surface["maps"] = { _MainTex: map };
    if (masked) maps._DissolveTex = map;
    const batch = geometryBatch(
      app.stage,
      { textures, masks: textures },
      { shader, maps, colors: {}, floats: {} },
      y,
      4,
      new Uint32Array([0, 1, 2, 0, 2, 3]),
    );
    // Interpolated U at pixel centers is -0.25, 0.25, 0.75, 1.25.
    const style = {
      main: uv,
      mask: { ...uv, x: 0.5 },
      tint: [1, 1, 1, 0.125],
      threshold: 0.5,
      width: 0.25,
    };
    batch.vertex(0, vec(0, -y), -0.5, v, white, style);
    batch.vertex(1, vec(4, -y), 1.5, v, white, style);
    batch.vertex(2, vec(4, -y - 1), 1.5, v, white, style);
    batch.vertex(3, vec(0, -y - 1), -0.5, v, white, style);
    batch.upload();
  }
  row(0, "Dissolve/Dissolve AB", 0.25);
  row(1, "Additive", 0.25);
  row(2, "Dissolve/Dissolve AB UVTween", 1);
  row(3, "Dissolve/Dissolve AB UVTween", 1, true);
  app.render();
  const ctx = document.createElement("canvas").getContext("2d")!;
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
  // UVTween wraps both coordinates after interpolation, before flipping V.
  pixel(0, 2, 24, 24, 88);
  pixel(3, 2, 88, 56, 24);
  pixel(2, 3, 24, 24, 88);
  pixel(3, 3, 32, 32, 32);
  app.destroy(true, { children: true });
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
