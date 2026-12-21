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
  exit?: { elapsed: number; duration: number };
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
      if (
        input.kind === "battle" &&
        asset.durationMs > 0 &&
        instance.ageMs >= (input.durationMs || asset.durationMs)
      ) {
        this.remove(instance);
        continue;
      }
      if (!instance.advance) {
        // _ExcuteBgEffect: replacement happens when the delay expires.
        if (input.kind === "background") this.clearLayer(input.layer, 0);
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
      if (instance.root) {
        const exit = instance.exit;
        if (exit) {
          exit.elapsed += deltaMs;
          if (exit.elapsed >= exit.duration) {
            this.remove(instance);
            continue;
          }
          instance.root.alpha = 1 - exit.elapsed / exit.duration;
        } else if (input.fadeMs)
          instance.root.alpha = Math.min(1, instance.ageMs / input.fadeMs);
      }
      instance.advance(seconds);
    }
  }

  private remove(instance: EffectInstance) {
    instance.root?.destroy({ children: true });
    this.instances.delete(instance);
  }
  private clearLayer(layer: number | undefined, fade: number) {
    for (const instance of this.instances)
      if (
        instance.root &&
        instance.input.kind === "background" &&
        (layer === undefined || instance.input.layer === layer)
      ) {
        if (fade > 0) instance.exit = { elapsed: 0, duration: fade };
        else this.remove(instance);
      }
  }
  // PC 2801 _ClearAllBgEffect (0x184244FF0) keeps delayed spawns.
  clear(kind?: BattleEffectInput["kind"], layer = -1, fade = 0) {
    if (kind === "background") {
      this.clearLayer(layer >= 0 ? layer : undefined, fade);
    } else
      for (const instance of this.instances)
        if (!kind || instance.input.kind === kind) this.remove(instance);
  }
}
