import { Assets, Container } from "pixi.js";

import { STORY_HEIGHT, STORY_WIDTH, type BattleEffectInput } from "../../types";
import {
  canvasOrderForLayer,
  sceneCanvasOrder,
  type LayerGraph,
} from "../core/LayerGraph";
import { instantiateEffect } from "../effects/effectInstance";
import { EffectClock } from "../effects/effectTiming";

import type { LoadedEffect } from "../effects/effectAsset";

type EffectInstance = ReturnType<typeof instantiateEffect>;

interface PendingEffect {
  phase: "pending";
  input: BattleEffectInput;
  asset: LoadedEffect;
  elapsedSeconds: number;
}

const f32 = Math.fround;

/** AVGBattleEffectPanel._TryGenEffect (2801 @ 0x1842472D0). */
export class BattleEffectView {
  private lastId = 0;
  // Keep the registration order when a delayed request becomes a live instance.
  // Scheduling all new spawns first would also reorder particle random draws.
  private readonly sequences = new Map<
    number,
    PendingEffect | EffectInstance
  >();
  // DelayedCallManager (0x3583D0) compares absolute double scaled times.
  private readonly clock = new EffectClock();
  private lastImage?: number;
  // Delayed spawns and effects finishing HideEffect do not occupy a layer.
  private readonly backgrounds = new Map<number, number>();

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
    if (input.kind === "image") {
      // _GenImgEffect (0x184246DF0) requires a cached CG before creation.
      if (!input.imageUrl || !Assets.cache.has(input.imageUrl)) {
        this.warn?.(`missing effect image: ${input.imageUrl ?? input.url}`);
        return;
      }
      if ("unsupported" in asset || asset.fadeType === undefined) {
        this.warn?.(`missing AVGEffectItem: ${input.url}`);
        return;
      }
    }
    const request: PendingEffect = {
      phase: "pending",
      input,
      asset,
      elapsedSeconds: 0,
    };
    const id = ++this.lastId;
    this.sequences.set(id, request);
    // ImgEffect instantiates synchronously. A later failed lookup must
    // leave the previous successful image available for an unnamed clear.
    if (input.kind === "image" && this.activate(id, request))
      this.lastImage = id;
  }

  private activate(id: number, { input, asset }: PendingEffect) {
    // _ExcuteBgEffect callback (0x184261C70) removes first, then generates.
    if (input.kind === "background") this.clearLayer(input.layer, 0);
    if ("unsupported" in asset) return;
    if (input.kind === "background") {
      // The fade path only reactivates the instance if GetComponent succeeded.
      if ((input.fade || input.fadeMs > 0) && asset.fadeType === undefined)
        return;
    }
    const root = new Container({ eventMode: "none" });
    root.position.set(STORY_WIDTH / 2, STORY_HEIGHT / 2);
    const playback = instantiateEffect(
      input,
      asset,
      root,
      this.warn,
      this.clock.now,
    );
    // A reset during binding invalidates this request. IDs are never reused.
    if (!this.sequences.has(id)) {
      playback.dispose();
      return;
    }
    this.sequences.set(id, playback);
    if (input.kind === "background") this.backgrounds.set(input.layer, id);
    this.layers.battleEffects.addChild(root);
    if (playback.finished) return;
    // AVGCanvasLayerHolder.ShrinkSortingOrders (2801 @ 0x18422B4E0).
    // Keep transforms and lifetime on the instance, but sort renderers
    // from overlapping instances together on the scene camera.
    const base = canvasOrderForLayer(sceneCanvasOrder.effect, input.layer);
    for (const draw of root.children) {
      draw.zIndex += base;
      this.layers.sceneDraw.attach(draw);
    }
    return playback;
  }

  advanceTime(deltaMs: number): void {
    // TimeManager::Update (0x465860) caps the scaled delta for DOTween
    // and Invoke. BeginUpdate (0xAC752A) selects the clock per system.
    this.clock.advance(deltaMs);
    const { seconds, unscaledSeconds, now } = this.clock;
    // TweenManager.Update (0x18452B750) accumulates float seconds. Entries
    // registered during a callback cannot consume this same tick.
    const last = this.lastId;
    const frame = { unscaledSeconds, deltaMs, scaledTime: now };
    for (const [id, sequence] of this.sequences) {
      if (id > last) break;
      let instance;
      if (sequence.phase === "pending") {
        sequence.elapsedSeconds = f32(sequence.elapsedSeconds + seconds);
        if (sequence.elapsedSeconds < f32(sequence.input.delayMs / 1000))
          continue;
        instance = this.activate(id, sequence);
        if (!instance) {
          this.sequences.delete(id);
          continue;
        }
      } else instance = sequence;
      instance.advanceTime(seconds, frame);
      if (instance.finished) this.remove(id, instance);
    }
    // A later callback can replace an earlier background on this same frame.
    for (const sequence of this.sequences.values())
      if (sequence.phase === "running") sequence.draw();
  }

  private remove(id: number, instance: EffectInstance) {
    this.sequences.delete(id);
    if (id === this.lastImage) this.lastImage = undefined;
    instance.dispose();
  }

  private clearLayer(layer: number, fade: number) {
    const id = this.backgrounds.get(layer);
    if (id === undefined) return;
    // _TryRemoveBgEffectWithLayer (0x1842477B0) detaches even on a timed hide.
    this.backgrounds.delete(layer);
    const instance = this.sequences.get(id);
    if (!instance || instance.phase === "pending") return;
    instance.requestExit(fade);
    if (instance.finished) this.remove(id, instance);
  }

  // PC 2801 _ClearAllBgEffect (0x184244FF0) keeps delayed spawns.
  clear(kind?: BattleEffectInput["kind"], layer = -1, fade = 0) {
    if (kind === "image") {
      const id = this.lastImage;
      if (id !== undefined) {
        const image = this.sequences.get(id);
        if (image?.phase === "running") this.remove(id, image);
      }
      return;
    }
    if (kind === "background") {
      if (layer >= 0) this.clearLayer(layer, fade);
      else for (let i = 0; i < 5; i++) this.clearLayer(i, 0);
      return;
    }
    if (!kind) this.backgrounds.clear();
    for (const [id, sequence] of this.sequences) {
      if (sequence.phase === "pending") {
        if (!kind || sequence.input.kind === kind) this.sequences.delete(id);
      } else if (!kind || sequence.kind === kind) this.remove(id, sequence);
    }
  }
}
