import { Container } from "pixi.js";
import { describe, expect, it, vi } from "vitest";

import { SceneEffectManager } from "@/widgets/StoryPlayer/engine/rendering/SceneEffectManager";
import { LayerGraph } from "@/widgets/StoryPlayer/engine/rendering/core/LayerGraph";
import { blurPlan } from "@/widgets/StoryPlayer/engine/rendering/effects/backdrop";
import { StoryRuntime } from "@/widgets/StoryPlayer/engine/runtime";

import { createRenderer } from "../helpers/rendererFixtures";
import {
  createContext,
  FakeAudio,
  FakeRenderer,
} from "../helpers/runtimeFakes";

describe("AVGCameraEffect", () => {
  // act49side_10_beg L541 and act52side_05_beg L331. A blocking Focusout
  // immediately after Chaos detects a late FinishCommand on their shared panel.
  it.each([300, 0])(
    "runs a %i ms Chaos fade alongside the following blocking Focusout",
    async (fadeMs) => {
      const context = createContext([
        `[cameraeffect(effect=Chaos,fadetime=${fadeMs / 1000},amount=0,block=true)]`,
        "[focusout(type=bg,duration=0.6,from=0,to=1,block=true)]",
        '[name="A"]after',
      ]);
      const renderer = createRenderer(context);
      renderer.frames.manual = true;
      renderer.app = {};
      renderer.dialogFrameTextureFailed = true;
      const camera = vi.spyOn(renderer, "setCameraEffect");
      const focus = vi.spyOn(renderer, "setFocusOut");
      const runtime = new StoryRuntime(context, renderer, new FakeAudio());
      const started = runtime.start();
      try {
        expect(focus).toHaveBeenCalledExactlyOnceWith(
          expect.objectContaining({ block: true, durationMs: 600 }),
          expect.any(Function),
        );
        const chaos = camera.mock.results[0].value;
        expect(chaos.blocking).toBe(false);
        expect(chaos.endReason).toBeUndefined();

        renderer.frames.step(150);
        expect(chaos.endReason).toBe(fadeMs ? undefined : "complete");
        renderer.frames.step(150);
        expect(chaos.endReason).toBe("complete");
        expect(runtime.getDisplayedLineIndex()).toBeNull();

        renderer.frames.step(300);
        expect(runtime.getDisplayedLineIndex()).toBe(3);
      } finally {
        runtime.destroy();
        renderer.app = null;
        renderer.destroy();
        await started;
      }
    },
  );

  it("ignores interrupted Chaos updates and clears pending passes on reset", () => {
    const layers = new LayerGraph();
    const animations: Array<{ step: (t: number) => void; end?: () => void }> =
      [];
    const effects = new SceneEffectManager(layers, async (_ms, step, end) => {
      animations.push({ step, end });
    });
    const first = effects.setCameraEffect("Chaos", 1, 3000, false, true, 0);
    animations[0].step(0.5);
    expect(layers.sceneCamera.filters).toHaveLength(3);
    const next = effects.setCameraEffect("Chaos", 0, 300, false, false);
    expect(first?.endReason).toBe("force_end");
    animations[0].end?.();
    expect(next?.endReason).toBeUndefined();
    effects.reset();
    expect(next?.endReason).toBe("reset");
    animations[0].step(1);
    animations[1].step(0.5);
    expect(layers.sceneCamera.filters ?? []).toHaveLength(0);
    layers.sceneCamera.destroy({ children: true });
  });

  it("runs both act52side_05_beg foreground transitions without waiting", async () => {
    const context = createContext([
      "[glitchtween(slot=m,glitchto=bluescreen_middle,duration=0.5)]",
      "[glitchtween(slot=m,glitchto=glitch_none,duration=2)]",
      '[name="A"]after',
    ]);
    const setCharacterGlitch = vi.fn();
    const renderer = Object.assign(new FakeRenderer(), { setCharacterGlitch });
    const runtime = new StoryRuntime(context, renderer, new FakeAudio());
    const started = runtime.start();
    try {
      expect(setCharacterGlitch.mock.calls).toEqual([
        ["m", "", "bluescreen_middle", 500],
        ["m", "", "glitch_none", 2000],
      ]);
      expect(runtime.getDisplayedLineIndex()).toBe(3);
    } finally {
      runtime.destroy();
      await started;
    }
  });

  it("changes only the requested slot and removes its foreground filter", () => {
    const renderer = createRenderer();
    const slots = renderer.characterView.characterSlots;
    const middle = new Container();
    const left = new Container();
    slots.set("m", { visual: middle });
    slots.set("l", { visual: left });
    try {
      renderer.setCharacterGlitch("m", "", "bluescreen_middle", 500);
      expect(middle.filters).toHaveLength(1);
      expect(left.filters ?? []).toHaveLength(0);
      renderer.setCharacterGlitch("m", "", "glitch_none", 0);
      expect(middle.filters ?? []).toHaveLength(0);
      expect(left.filters ?? []).toHaveLength(0);
    } finally {
      slots.clear();
      middle.destroy();
      left.destroy();
      renderer.destroy();
    }
  });

  it("uses the weighted profile degree when selecting HGMobileBlur passes", () => {
    const volume = {
      degree: 0.5,
      weight: 0.4,
      spread: 1.3,
      quality: 0,
      resMode: 1,
    };
    expect(blurPlan(volume, 0.2)).toMatchObject({ mix: 0.5, passes: 0 });
    expect(blurPlan(volume)).toMatchObject({
      mix: 1,
      passes: 0,
      downsample: 2,
    });
    expect(blurPlan(volume, 0.4001)).toMatchObject({ mix: 1, passes: 4 });
    expect(blurPlan({ ...volume, resMode: 0, quality: 1 }, 1)).toMatchObject({
      passes: 1,
      downsample: 4,
    });
  });
});
