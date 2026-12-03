import { GpuStateSystem, State, type WebGPURenderer } from "pixi.js";
import { expect, it, vi } from "vitest";

import {
  ghostAlphaBlend,
  installSceneAlphaBlends,
} from "@/widgets/StoryPlayer/engine/rendering/core/NativeSceneAlpha";

it("applies the WebGPU scene alpha blend only to blendable attachments", () => {
  const stateSystem = new GpuStateSystem();
  const renderer = {
    state: stateSystem,
    pipeline: { getPipeline: vi.fn() },
  } as unknown as WebGPURenderer;
  installSceneAlphaBlends(renderer);

  const state = State.for2d();
  state.blendMode = ghostAlphaBlend;
  const formats = ["rgba8unorm", "rgba8uint"] as const;
  const [color, integer] = stateSystem.getColorTargets(state, formats);

  expect(color).toMatchObject({
    format: "rgba8unorm",
    blend: { alpha: { operation: "reverse-subtract" } },
  });
  expect(integer?.format).toBe("rgba8uint");
  expect(integer?.blend).toBeUndefined();

  state.blend = false;
  expect(stateSystem.getColorTargets(state, formats)[0]?.blend).toBeUndefined();
});
