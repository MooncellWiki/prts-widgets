import { Assets, Container } from "pixi.js";

import { STORY_HEIGHT, STORY_WIDTH, type BattleEffectInput } from "../../types";
import { canvasOrderForLayer, sceneCanvasOrder } from "../core/LayerGraph";
import { attachParticleSystem } from "../effects/particleSystemRenderer";

import type { EffectAsset, LoadedEffect } from "../effects/effectAsset";

interface EffectInstance {
  input: BattleEffectInput;
  asset: EffectAsset;
  ageMs: number;
  root?: Container;
  systems?: ((seconds: number) => void)[];
}

/** AVGBattleEffectPanel._TryGenEffect (2801 @ 0x1842472D0). */
export class BattleEffectView {
  private readonly instances = new Set<EffectInstance>();

  constructor(
    private readonly layer: Container,
    private readonly warn?: (message: string) => void,
  ) {}

  show(input: BattleEffectInput): void {
    const asset =
      Assets.cache.has(input.url) && Assets.get<LoadedEffect>(input.url);
    if (!asset) {
      this.warn?.(`missing battle effect: ${input.url}`);
      return;
    }
    if ("unsupported" in asset) {
      this.warn?.(
        `unsupported battle effect: ${input.url} (${asset.unsupported})`,
      );
      return;
    }
    this.instances.add({ input, asset, ageMs: -input.delayMs });
  }

  advanceTime(deltaMs: number): void {
    for (const instance of this.instances) {
      const { input, asset } = instance;
      instance.ageMs += deltaMs;
      if (instance.ageMs < 0) continue;
      if (instance.ageMs >= (input.durationMs || asset.durationMs)) {
        instance.root?.destroy({ children: true });
        this.instances.delete(instance);
        continue;
      }
      if (!instance.systems) {
        const root = new Container({ eventMode: "none" });
        root.position.set(STORY_WIDTH / 2, STORY_HEIGHT / 2);
        root.zIndex = canvasOrderForLayer(sceneCanvasOrder.effect, input.layer);
        this.layer.addChild(root);
        instance.root = root;
        instance.systems = asset.emitters.map((emitter) =>
          attachParticleSystem(input, emitter, root),
        );
      }
      const seconds = Math.min(deltaMs, instance.ageMs) / 1000;
      for (const advance of instance.systems) advance(seconds);
    }
  }

  clear(): void {
    for (const instance of this.instances)
      instance.root?.destroy({ children: true });
    this.instances.clear();
  }
}
