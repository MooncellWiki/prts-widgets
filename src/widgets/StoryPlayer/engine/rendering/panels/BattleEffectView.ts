import { Assets, Container } from "pixi.js";

import { isZeroFloat } from "../../commandParams";
import { STORY_HEIGHT, STORY_WIDTH, type BattleEffectInput } from "../../types";
import {
  canvasOrderForLayer,
  sceneCanvasOrder,
  type LayerGraph,
} from "../core/LayerGraph";
import { MAX_SCALED_FRAME_DELTA_MS } from "../core/TweenRunner";
import { instantiateEffect } from "../effects/effectInstance";

import type { LoadedEffect } from "../effects/effectAsset";

interface EffectInstance {
  input: BattleEffectInput;
  asset: LoadedEffect;
  elapsedSeconds: number;
  lifetimeSeconds?: number;
  fade?: { elapsedMs: number; durationSeconds: number; hiding: boolean };
  root?: Container;
  advance?: ReturnType<typeof instantiateEffect>;
}

const f32 = Math.fround;

// SmoothStep.GetValue (0x186AAEEE0) rounds each multiplication to float.
function smoothStep(t: number) {
  if (t >= 1) return 1;
  const cubic = f32(f32(-2 * t * t) * t);
  const quadratic = f32(f32(3 * t) * t);
  return f32(cubic + quadratic);
}

// _TryGenEffect (0x1842472D0) uses MathUtil.Equals (0x186A42730) in
// seconds. A zero prefab duration suppresses the destruction sequence.
function battleLifetimeSeconds(prefabMs: number, overrideMs: number) {
  const prefab = f32(prefabMs / 1000);
  if (isZeroFloat(prefab)) return;
  const override = f32(overrideMs / 1000);
  return isZeroFloat(override) || isZeroFloat(prefab - override)
    ? prefab
    : override;
}

/** AVGBattleEffectPanel._TryGenEffect (2801 @ 0x1842472D0). */
export class BattleEffectView {
  private readonly instances = new Set<EffectInstance>();
  // DelayedCallManager (0x3583D0) compares absolute double scaled times.
  private scaledTime = 0;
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
    this.instances.add({ input, asset, elapsedSeconds: 0 });
  }

  private activate(instance: EffectInstance) {
    const { input, asset } = instance;
    // _ExcuteBgEffect callback (0x184261C70) removes first, then generates.
    if (input.kind === "background") this.clearLayer(input.layer, 0);
    if ("unsupported" in asset) return;
    if (input.kind === "background") {
      // The fade path only reactivates the instance if GetComponent succeeded.
      if ((input.fade || input.fadeMs > 0) && asset.fadeType === undefined)
        return;
      this.backgrounds.set(input.layer, instance);
      // _ProcessTween (0x184302DB0) resets its ScaledStopwatch here.
      if (asset.fadeType === 2 && input.fadeMs > 0)
        instance.fade = {
          elapsedMs: 0,
          durationSeconds: f32(input.fadeMs / 1000),
          hiding: false,
        };
    } else {
      instance.lifetimeSeconds = battleLifetimeSeconds(
        asset.durationMs,
        input.durationMs,
      );
    }

    const root = new Container({ eventMode: "none" });
    root.position.set(STORY_WIDTH / 2, STORY_HEIGHT / 2);
    const advance = instantiateEffect(
      input,
      asset,
      root,
      this.warn,
      this.scaledTime,
    );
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
    return advance;
  }

  advanceTime(deltaMs: number): void {
    // TimeManager::Update (0x465860) caps the scaled delta for DOTween
    // and Invoke. BeginUpdate (0xAC752A) selects the clock per system.
    const delta = Math.min(deltaMs, MAX_SCALED_FRAME_DELTA_MS) / 1000;
    this.scaledTime += delta;
    const seconds = f32(delta);
    const unscaledSeconds = f32(deltaMs / 1000);
    for (const instance of this.instances) {
      // TweenManager.Update (0x18452B750) adds float seconds before comparing
      // to the interval. Counting down in ms can cross a frame early or late.
      instance.elapsedSeconds = f32(instance.elapsedSeconds + seconds);
      if (!instance.advance) {
        if (instance.elapsedSeconds < f32(instance.input.delayMs / 1000))
          continue;
        const advance = this.activate(instance);
        if (!advance) {
          this.remove(instance);
          continue;
        }
        // OnComplete (0x1842618D0 / 0x184261C70) registers DOLocalMove and
        // _TryGenEffect's destruction sequence after TweenManager.Update
        // (0x18452B3F0) captured this frame's active count. Both start at zero.
        instance.advance = advance;
        instance.elapsedSeconds = 0;
      } else {
        if (
          instance.lifetimeSeconds !== undefined &&
          instance.elapsedSeconds >= instance.lifetimeSeconds
        ) {
          this.remove(instance);
          continue;
        }
        if (instance.fade) instance.fade.elapsedMs += deltaMs;
      }

      const fade = instance.fade;
      let capacity = 1;
      if (fade) {
        // ScaledStopwatch.TotalSeconds (0x186A89B70) narrows only when read.
        const t = f32(f32(fade.elapsedMs / 1000) / fade.durationSeconds);
        if (fade.hiding && t >= 1) {
          this.remove(instance);
          continue;
        }
        const progress = smoothStep(t);
        capacity = fade.hiding ? f32(1 - progress) : progress;
      }
      // Script Update precedes ParticleSystem::BeginUpdateAll (0xAC76F0).
      // An emitter that just joined the manager receives the entire frame.
      instance.advance(seconds, {
        unscaledSeconds,
        capacity,
        sinceSpawn: instance.elapsedSeconds,
        scaledTime: this.scaledTime,
      });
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
      instance.fade = {
        elapsedMs: 0,
        durationSeconds: f32(fade / 1000),
        hiding: true,
      };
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
