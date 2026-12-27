import {
  Application,
  ColorMatrixFilter,
  Container,
  Graphics,
  Rectangle,
} from "pixi.js";

import { SceneEffectManager } from "@/widgets/StoryPlayer/engine/rendering/SceneEffectManager";
import { tweenGlitch } from "@/widgets/StoryPlayer/engine/rendering/core/GlitchFilter";
import { LayerGraph } from "@/widgets/StoryPlayer/engine/rendering/core/LayerGraph";
import { SceneFocusFilter } from "@/widgets/StoryPlayer/engine/rendering/core/SceneFocusFilter";
import { TweenRunner } from "@/widgets/StoryPlayer/engine/rendering/core/TweenRunner";
import {
  attachBlur,
  backdrop,
} from "@/widgets/StoryPlayer/engine/rendering/effects/backdrop";
import {
  vec,
  world,
} from "@/widgets/StoryPlayer/engine/rendering/effects/transform";

// Run via pnpm dev with ?backend=webgl or ?backend=webgpu.
// The same assertions run in both backends without game assets.
const backend =
  new URLSearchParams(location.search).get("backend") === "webgpu"
    ? "webgpu"
    : "webgl";
const result = document.querySelector("#result")!;
function check(ok: boolean, reason: string) {
  if (!ok) throw Error(reason);
}
async function test() {
  const app = new Application();
  await app.init({
    width: 96,
    height: 48,
    autoStart: false,
    preference: backend,
    useBackBuffer: true,
  });
  check(app.renderer.name === backend, "Backend fallback");
  const ctx = document
    .createElement("canvas")
    .getContext("2d", { willReadFrequently: true })!;
  function draw() {
    app.render();
    ctx.drawImage(app.canvas, 0, 0);
  }
  function read(x: number, y = 24) {
    return Array.from(ctx.getImageData(x, y, 1, 1).data);
  }
  function pixel(x: number, r: number, g: number, b: number) {
    const rgb = read(x);
    check(
      [r, g, b].every((v, i) => Math.abs(rgb[i] - v) < 3),
      `Unexpected ${x} RGB ${rgb} vs ${[r, g, b]}`,
    );
  }
  function tile(x: number, width: number, tint: number) {
    return new Graphics().rect(x, 0, width, 48).fill(tint);
  }
  function grab(x: number, name?: string) {
    const rect = tile(x, 8, 0xffffff);
    const filter = backdrop(
      "finalColor=sampleScene(vTextureCoord);",
      "out=sampleScene(uv);",
      name,
    );
    rect.filters = [filter];
    rect.once("destroyed", () => filter.destroy());
    return rect;
  }
  const stage = app.stage;
  try {
    const bg = tile(0, 96, 0xffffff);
    bg.tint = 0xff0000;
    const name = "_DisturbGrabTexture";
    stage.addChild(
      bg,
      grab(0),
      grab(8, name),
      tile(24, 72, 0x0000ff),
      grab(32),
      grab(48, name),
    );
    draw();
    pixel(36, 0, 0, 255);
    pixel(52, 255, 0, 0);
    bg.tint = 0x00ff00;
    draw();
    pixel(52, 0, 255, 0);
    pixel(36, 0, 0, 255);
    for (const child of stage.removeChildren()) child.destroy();
    const root = new Container();
    root.position.set(48, 24);
    stage.addChild(tile(0, 48, 0xffffff), tile(48, 48, 0), root);
    const local = {
      position: vec(),
      rotation: { ...vec(), w: 1 },
      scale: vec(1, 1, 1),
    };
    const node = {
      local,
      activeSelf: true,
      path: "",
      properties: new Map<number, number[]>(),
      world: world(local),
      activeInHierarchy: true,
    };
    const settings = {
      degree: 1,
      weight: 0,
      quality: 0,
      spread: 1.3,
      resMode: 1,
    };
    const blur = attachBlur(root, node, settings);
    blur();
    draw();
    pixel(47, 255, 255, 255);
    pixel(48, 0, 0, 0);
    settings.weight = 0.2;
    blur();
    draw();
    const soft = read(48)[0];
    check(soft > 0 && soft < 255, "No upsample mix");
    settings.weight = 1;
    blur();
    draw();
    check(read(53)[0] > 0, "Missing intermediate blur passes");
    node.activeInHierarchy = false;
    blur();
    draw();
    pixel(48, 0, 0, 0);
    for (const child of stage.removeChildren())
      child.destroy({ children: true });
    const tweens = new TweenRunner(
      () => true,
      () => () => {},
    );
    const portrait = tile(0, 48, 0xffffff);
    stage.addChild(portrait, tile(48, 48, 0xffffff));
    tweenGlitch(portrait, tweens, "", "bluescreen_middle", 0);
    draw();
    const affected = read(24);
    check(
      affected[0] < affected[2],
      `Missing blue foreground effect ${affected}`,
    );
    pixel(72, 255, 255, 255);
    tweenGlitch(portrait, tweens, "", "glitch_none", 0);
    draw();
    pixel(24, 255, 255, 255);
    for (const child of stage.removeChildren())
      child.destroy({ children: true });

    const layers = new LayerGraph();
    layers.attach(stage);
    layers.sceneCamera.filterArea = new Rectangle(0, 0, 96, 48);
    layers.background.addChild(tile(0, 48, 0xff0000), tile(48, 48, 0x0000ff));
    stage.addChild(tile(80, 16, 0x00ff00));
    const effects = new SceneEffectManager(layers, async (_ms, step, done) => {
      step(1);
      done?.();
    });
    effects.setCameraEffect("Chaos", 2, 0, false, true, 0);
    draw();
    check(read(47)[2] > 0, "Chaos did not affect the red/blue edge");
    effects.setCameraEffect("Grayscale", 1, 0, false, true);
    effects.setFocusOut({
      type: "bg",
      id: "",
      to: 1,
      durationMs: 0,
      block: false,
    });
    draw();
    const filters = layers.sceneCamera.filters;
    check(
      filters?.length === 5 &&
        filters[0] instanceof SceneFocusFilter &&
        filters[4] instanceof ColorMatrixFilter,
      "Wrong scene pass order",
    );
    const gray = read(47);
    check(
      Math.max(...gray.slice(0, 3)) - Math.min(...gray.slice(0, 3)) < 3,
      "Grayscale missing",
    );
    pixel(88, 0, 255, 0);
    effects.reset();
    draw();
    pixel(24, 255, 0, 0);
  } finally {
    app.destroy(true, { children: true });
  }
}
test().then(
  () => {
    result.textContent = `PASS ${backend}`;
  },
  (error) => {
    result.textContent = `FAIL ${backend} ${error}`;
    console.error(error);
  },
);
