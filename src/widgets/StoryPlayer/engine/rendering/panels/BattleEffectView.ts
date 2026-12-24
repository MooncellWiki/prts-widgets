import { Assets, Container } from "pixi.js";

import { STORY_HEIGHT, STORY_WIDTH, type BattleEffectInput } from "../../types";
import {
  canvasOrderForLayer,
  sceneCanvasOrder,
  type LayerGraph,
} from "../core/LayerGraph";
import { instantiateEffect } from "../effects/effectInstance";

import type { LoadedEffect } from "../effects/effectAsset";

interface EffectInstance {
  input: BattleEffectInput;
  asset: LoadedEffect;
  ageMs: number;
  exit?: { elapsed: number; duration: number };
  root?: Container;
  advance?: ReturnType<typeof instantiateEffect>;
}

// AVGEffectItem.Update (2801 VA 0x184301C60) uses TweenUtils.SmoothStep.
function smoothStep(t: number) {
  return t >= 1 ? 1 : t * t * (3 - 2 * t);
}

/** AVGBattleEffectPanel._TryGenEffect (2801 @ 0x1842472D0). */
export class BattleEffectView {
  private readonly instances = new Set<EffectInstance>();
  // Delayed spawns and effects finishing HideEffect do not occupy a layer.
  private readonly backgrounds = new Map<number, EffectInstance>();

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
      // A valid prefab still replaces its layer even if Web cannot draw it.
      if (input.kind !== "background") return;
    }
    this.instances.add({ input, asset, ageMs: -input.delayMs });
  }

  advanceTime(deltaMs: number): void {
    for (const instance of this.instances) {
      const { input, asset } = instance;
      instance.ageMs += deltaMs;
      if (instance.ageMs < 0) continue;
      if (!instance.advance && input.kind === "background") {
        // _ExcuteBgEffect callback (0x184261C70) removes first, then generates.
        this.clearLayer(input.layer, 0);
      }
      if (
        "unsupported" in asset ||
        (input.kind === "background" &&
          (input.fade || input.fadeMs > 0) &&
          asset.fadeType === undefined)
      ) {
        // The fade path only reactivates the instance if GetComponent succeeded.
        this.remove(instance);
        continue;
      }
      if (
        input.kind === "battle" &&
        asset.durationMs > 0 &&
        instance.ageMs >= (input.durationMs || asset.durationMs)
      ) {
        this.remove(instance);
        continue;
      }
      const seconds = Math.min(deltaMs, instance.ageMs) / 1000;
      // Effect and BgEffect register DOLocalMove in OnComplete (2801 VA
      // 0x1842618D0 / 0x184261C70). TweenManager.Update (0x18452B3F0)
      // captured its active count before either callback ran.
      const moveDelta = instance.advance ? seconds : 0;
      if (!instance.advance) {
        if (input.kind === "background")
          this.backgrounds.set(input.layer, instance);
        const root = new Container({ eventMode: "none" });
        root.position.set(STORY_WIDTH / 2, STORY_HEIGHT / 2);
        instance.advance = instantiateEffect(input, asset, root, this.warn);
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
      const exit = instance.exit;
      let capacity = 1;
      if (exit) {
        exit.elapsed += deltaMs;
        if (exit.elapsed >= exit.duration) {
          this.remove(instance);
          continue;
        }
        capacity = 1 - smoothStep(exit.elapsed / exit.duration);
      } else if (asset.fadeType === 2 && input.fadeMs > 0) {
        capacity = smoothStep(instance.ageMs / input.fadeMs);
      }
      instance.advance(seconds, capacity, moveDelta);
    }
  }

  private remove(instance: EffectInstance) {
    instance.root?.destroy({ children: true });
    this.instances.delete(instance);
  }
  private clearLayer(layer: number, fade: number) {
    const instance = this.backgrounds.get(layer);
    if (!instance) return;
    this.backgrounds.delete(layer);
    // _TryRemoveBgEffectWithLayer (0x1842477B0) detaches even on a timed hide.
    // HideEffect (0x184301610) leaves NONE alone. Only TWEEN drives the cap.
    const { asset } = instance;
    if (fade <= 0 || "unsupported" in asset || asset.fadeType === undefined)
      this.remove(instance);
    else if (asset.fadeType === 2)
      instance.exit = { elapsed: 0, duration: fade };
  }
  // PC 2801 _ClearAllBgEffect (0x184244FF0) keeps delayed spawns.
  clear(kind?: BattleEffectInput["kind"], layer = -1, fade = 0) {
    if (kind === "background") {
      if (layer >= 0) this.clearLayer(layer, fade);
      else for (let i = 0; i < 5; i++) this.clearLayer(i, 0);
      return;
    }
    if (!kind) this.backgrounds.clear();
    for (const instance of this.instances)
      if (!kind || instance.input.kind === kind) this.remove(instance);
  }
}
