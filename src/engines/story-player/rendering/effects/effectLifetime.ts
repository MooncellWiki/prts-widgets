import { isZeroFloat } from "../../commandParams";

import type { BattleEffectInput } from "../../types";
import type { EffectPrefab } from "./effectPrefab";

const f32 = Math.fround;

// TweenManager.Update (0x18452B815) ignores steps strictly below 1 µs.
export const MIN_TWEEN_STEP_SECONDS = f32(1e-6);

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

const tween = 2; // AVGEffectItem.FadeType.TWEEN

// An instance can outlive its slot in AVGBattleEffectPanel. Movement,
// destruction and the fade stopwatch start at the generation callback.
export class EffectLifetime {
  readonly canMove: boolean;
  private readonly lifetimeSeconds?: number;
  private readonly fadeType?: number;
  private readonly itemEnabled: boolean;
  private manualTimeMs = 0;
  private fade?: {
    elapsedMs: number;
    lastTickMs: number;
    durationSeconds: number;
    hiding: boolean;
  };
  private started = false;
  sinceSpawn = 0;
  capacity = 1;
  finished = false;

  constructor(
    input: BattleEffectInput,
    asset: Pick<EffectPrefab, "durationMs" | "fadeType" | "itemEnabled">,
    private readonly now?: () => number,
  ) {
    this.fadeType = asset.fadeType;
    this.itemEnabled = asset.itemEnabled;
    if (input.kind === "battle") {
      // _TryGenEffect registers the root first. Missing AVGEffectItem or
      // zero prefab duration returns null (0x1842475E9). The null check
      // at 0x184261999 prevents DOLocalMove even with an override.
      if (this.fadeType !== undefined)
        this.lifetimeSeconds = battleLifetimeSeconds(
          asset.durationMs,
          input.durationMs,
        );
    } else if (this.fadeType === tween && input.fadeMs > 0) {
      // InitEffectShow calls _ProcessTween even on a disabled item. It
      // writes zero (0x184302F7B) and restores the full cap for zero time.
      this.capacity = 0;
      this.startFade(input.fadeMs, false);
    }
    this.canMove =
      input.kind === "background" || this.lifetimeSeconds !== undefined;
  }

  private startFade(ms: number, hiding: boolean) {
    // ScaledStopwatch.Reset (0x186A89AA0) can run between two frames.
    this.fade = {
      elapsedMs: 0,
      lastTickMs: this.now?.() ?? this.manualTimeMs,
      durationSeconds: f32(ms / 1000),
      hiding,
    };
  }

  requestExit(fadeMs: number) {
    // HideEffect (0x184301610) leaves NONE alone. Only TWEEN drives the cap.
    if (fadeMs <= 0 || this.fadeType === undefined) this.finished = true;
    else if (this.fadeType === tween) this.startFade(fadeMs, true);
  }

  advanceTime(
    seconds: number,
    deltaMs: number,
    timeScale = seconds === 0 ? 0 : 1,
    rootActive = true,
  ) {
    // TweenManager.Update (0x18452B3F0) snapshots its active count before
    // the callback registers DOLocalMove and the destruction sequence.
    if (!this.started) {
      this.started = true;
      return;
    }
    if (seconds >= MIN_TWEEN_STEP_SECONDS) {
      this.sinceSpawn = f32(this.sinceSpawn + seconds);
      if (
        this.lifetimeSeconds !== undefined &&
        this.sinceSpawn >= this.lifetimeSeconds
      ) {
        this.finished = true;
        return;
      }
    }
    // Only an active, enabled MonoBehaviour registers for Update
    // (0x355077, 0x64D087). A timed hide also needs Update to destroy
    // the object (0x184301E4E). Battle sequences above run independently.
    const fade = this.fade;
    if (!fade || !this.itemEnabled) return;
    // Tick (0x186A89AE0) measures realtime since the last sample, including
    // any gap while inactive. Manual stepping supplies the same clock.
    if (!this.now) this.manualTimeMs += deltaMs;
    if (!rootActive) return;
    const tick = this.now?.() ?? this.manualTimeMs;
    fade.elapsedMs += Math.max(0, tick - fade.lastTickMs) * timeScale;
    fade.lastTickMs = tick;
    // ScaledStopwatch.TotalSeconds (0x186A89B70) narrows only when read.
    const elapsed = f32(fade.elapsedMs / 1000);
    // SmoothStep.GetValue (0x186AAEFBA) checks MathUtil.LE(elapsed, 0)
    // before testing completion, even for a very short fade.
    const t = isZeroFloat(elapsed) ? 0 : f32(elapsed / fade.durationSeconds);
    const progress = smoothStep(t);
    this.capacity = fade.hiding ? f32(1 - progress) : progress;
    if (t >= 1) {
      this.fade = undefined;
      if (fade.hiding) this.finished = true;
    }
  }
}
