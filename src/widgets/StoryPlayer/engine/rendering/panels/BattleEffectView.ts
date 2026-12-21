import { Assets, Container } from "pixi.js";

import { STORY_HEIGHT, STORY_WIDTH, type BattleEffectInput } from "../../types";
import { canvasOrderForLayer, sceneCanvasOrder } from "../core/LayerGraph";
import { emitSparks } from "../effects/spark";

import type { SparkAsset } from "../effects/sparkAsset";

interface Burst {
  input: BattleEffectInput;
  asset: SparkAsset;
  ageMs: number;
  root?: Container;
  particles?: ((seconds: number) => void)[];
}

/** AVGBattleEffectPanel._TryGenEffect (2801 @ 0x1842472D0). */
export class BattleEffectView {
  private readonly bursts = new Set<Burst>();

  constructor(
    private readonly layer: Container,
    private readonly warn?: (message: string) => void,
  ) {}

  show(input: BattleEffectInput): void {
    const asset =
      Assets.cache.has(input.url) && Assets.get<SparkAsset>(input.url);
    if (!asset) {
      this.warn?.(`missing battle effect: ${input.url}`);
      return;
    }
    this.bursts.add({ input, asset, ageMs: -input.delayMs });
  }

  advanceTime(deltaMs: number): void {
    for (const burst of this.bursts) {
      const { input, asset } = burst;
      burst.ageMs += deltaMs;
      if (burst.ageMs < 0) continue;
      if (burst.ageMs >= (input.durationMs || asset.durationMs)) {
        burst.root?.destroy({ children: true });
        this.bursts.delete(burst);
        continue;
      }
      if (!burst.particles) {
        const root = new Container({ eventMode: "none" });
        root.position.set(STORY_WIDTH / 2, STORY_HEIGHT / 2);
        root.zIndex = canvasOrderForLayer(sceneCanvasOrder.effect, input.layer);
        this.layer.addChild(root);
        burst.root = root;
        burst.particles = asset.emitters.flatMap((emitter) =>
          emitSparks(input, emitter, root),
        );
      }
      const seconds = Math.min(deltaMs, burst.ageMs) / 1000;
      for (const advance of burst.particles) advance(seconds);
    }
  }

  clear(): void {
    for (const burst of this.bursts) burst.root?.destroy({ children: true });
    this.bursts.clear();
  }
}
