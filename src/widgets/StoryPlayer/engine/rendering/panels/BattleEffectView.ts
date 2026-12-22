import { Assets, Container } from "pixi.js";

import { STORY_HEIGHT, STORY_WIDTH, type BattleEffectInput } from "../../types";
import {
  canvasOrderForLayer,
  sceneCanvasOrder,
  type LayerGraph,
} from "../core/LayerGraph";
import { instantiateEffect } from "../effects/effectInstance";

import type { EffectAsset, LoadedEffect } from "../effects/effectAsset";

interface EffectInstance {
  input: BattleEffectInput;
  asset: EffectAsset;
  ageMs: number;
  root?: Container;
  advance?: (seconds: number) => void;
}

/** AVGBattleEffectPanel._TryGenEffect (2801 @ 0x1842472D0). */
export class BattleEffectView {
  private readonly instances = new Set<EffectInstance>();

  constructor(
    private readonly layers: LayerGraph,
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
      if (!instance.advance) {
        const root = new Container({ eventMode: "none" });
        root.position.set(STORY_WIDTH / 2, STORY_HEIGHT / 2);
        instance.advance = instantiateEffect(input, asset, root);
        instance.root = root;
        this.layers.battleEffects.addChild(root);
        // AVGCanvasLayerHolder.ShrinkSortingOrders (2801 @ 0x18422B4E0).
        // Keep transforms and lifetime on the instance, but sort renderers
        // from overlapping instances together on the scene camera.
        const base = canvasOrderForLayer(sceneCanvasOrder.effect, input.layer);
        for (const draw of root.children) {
          draw.zIndex += base;
          this.layers.sceneDraw.attach(draw);
        }
      }
      const seconds = Math.min(deltaMs, instance.ageMs) / 1000;
      instance.advance(seconds);
    }
  }

  clear(): void {
    for (const instance of this.instances)
      instance.root?.destroy({ children: true });
    this.instances.clear();
  }
}
