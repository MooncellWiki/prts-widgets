import { Assets, Container } from "pixi.js";

import { STORY_HEIGHT, STORY_WIDTH, type BattleEffectInput } from "../../types";
import {
  canvasOrderForLayer,
  sceneCanvasOrder,
  type LayerGraph,
} from "../core/LayerGraph";
import { MAX_SCALED_FRAME_DELTA_MS } from "../core/TweenRunner";
import { instantiateEffect } from "../effects/effectInstance";
import { MIN_TWEEN_STEP_SECONDS } from "../effects/effectLifetime";

import type { LoadedEffect } from "../effects/effectAsset";

type EffectInstance = ReturnType<typeof instantiateEffect>;

interface PendingEffect {
  phase: "pending";
  input: BattleEffectInput;
  asset: LoadedEffect;
  elapsedSeconds: number;
}

const f32 = Math.fround;
const MIN_FRAME_DELTA_MS = 0.01;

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
  private scaledTime = 0;
  private lastTimeScale = 1;
  // Delayed spawns and effects finishing HideEffect do not occupy a layer.
  // A disabled root occupies its slot without a running sequence.
  private readonly backgrounds = new Map<number, number | Container>();

  constructor(
    private readonly layers: LayerGraph,
    private readonly warn?: (message: string) => void,
    private readonly now?: () => number,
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
    this.sequences.set(++this.lastId, {
      phase: "pending",
      input,
      asset,
      elapsedSeconds: 0,
    });
  }

  private activate(id: number, { input, asset }: PendingEffect) {
    // _ExcuteBgEffect callback (0x184261C70) removes first, then generates.
    if (input.kind === "background") this.clearLayer(input.layer, 0);
    if ("unsupported" in asset) return;
    const root = new Container({ eventMode: "none" });
    root.position.set(STORY_WIDTH / 2, STORY_HEIGHT / 2);
    if (
      input.kind === "background" &&
      (input.fade || input.fadeMs > 0) &&
      asset.fadeType === undefined
    ) {
      // Dictionary.Add (0x184261E07) also runs when GetComponent failed
      // and the fade path left the root inactive. No renderers are needed.
      root.visible = false;
      this.backgrounds.set(input.layer, root);
      this.layers.battleEffects.addChild(root);
      return;
    }
    const playback = instantiateEffect(
      input,
      asset,
      root,
      this.warn,
      this.scaledTime,
      this.now,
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
      // Renderer::SetSortingOrder (UnityPlayer 0x394E10) stores a signed
      // short after rank compression. Slot lookup still uses the Int32 layer.
      draw.zIndex = ((base + draw.zIndex) << 16) >> 16;
      this.layers.sceneDraw.attach(draw);
    }
    return playback;
  }

  advanceTime(deltaMs: number, requestedScale = 1): void {
    if (!Number.isFinite(deltaMs) || deltaMs <= 0) return;
    // TimeManager::SetTimeScale (0x465380) rejects negatives and NaN.
    // Also keep infinities out of both the scaled clock and fade stopwatches.
    if (Number.isFinite(requestedScale) && requestedScale >= 0)
      this.lastTimeScale = requestedScale;
    const timeScale = this.lastTimeScale;
    // TimeManager::Update (0x465860) floors both clocks at 10 µs and
    // caps only the scaled clock before multiplying. BeginUpdate (0xAC7230)
    // selects the clock per system at 0xAC752A. Stopwatches keep raw deltaMs.
    const frameMs = Math.max(deltaMs, MIN_FRAME_DELTA_MS);
    const delta =
      (Math.min(frameMs, MAX_SCALED_FRAME_DELTA_MS) / 1000) * timeScale;
    this.scaledTime += delta;
    const seconds = f32(delta);
    const unscaledSeconds = f32(frameMs / 1000);
    // TweenManager.Update (0x18452B750) accumulates float seconds. Entries
    // registered during a callback cannot consume this same tick.
    const last = this.lastId;
    const frame = {
      unscaledSeconds,
      deltaMs,
      timeScale,
      scaledTime: this.scaledTime,
    };
    for (const [id, sequence] of this.sequences) {
      if (id > last) break;
      let instance;
      if (sequence.phase === "pending") {
        if (seconds < MIN_TWEEN_STEP_SECONDS) continue;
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
    instance.dispose();
  }

  private clearLayer(layer: number, fade: number) {
    const id = this.backgrounds.get(layer);
    if (id === undefined) return;
    // _TryRemoveBgEffectWithLayer (0x1842477B0) detaches even on a timed hide.
    this.backgrounds.delete(layer);
    if (typeof id !== "number") {
      id.destroy();
      return;
    }
    const instance = this.sequences.get(id);
    if (!instance || instance.phase === "pending") return;
    instance.requestExit(fade);
    if (instance.finished) this.remove(id, instance);
  }

  // PC 2801 _ClearAllBgEffect (0x184244FF0) keeps delayed spawns.
  clear(kind?: BattleEffectInput["kind"], layer = -1, fade = 0) {
    if (kind === "background") {
      if (layer >= 0) this.clearLayer(layer, fade);
      else for (let i = 0; i < 5; i++) this.clearLayer(i, 0);
      return;
    }
    if (!kind)
      for (const slot of this.backgrounds.keys()) this.clearLayer(slot, 0);
    for (const [id, sequence] of this.sequences) {
      if (sequence.phase === "pending") {
        if (!kind || sequence.input.kind === kind) this.sequences.delete(id);
      } else if (!kind || sequence.kind === kind) this.remove(id, sequence);
    }
  }
}
