import { hasTweenDuration, isZeroFloat } from "../../commandParams";

import { EffectFade } from "./effectTiming";

import type { BattleEffectInput } from "../../types";
import type { EffectPrefab } from "./effectPrefab";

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

// An instance can outlive its slot in AVGBattleEffectPanel. Movement,
// destruction and the fade stopwatch start at the generation callback.
export class EffectLifetime {
  private readonly lifetimeSeconds?: number;
  private readonly fadeType?: number;
  private fade?: {
    elapsedMs: number;
    durationSeconds: number;
    hiding: boolean;
  };
  private started = false;
  private destroyNextUpdate = false;
  exitSeconds?: number;
  sinceSpawn = 0;
  capacity = 1;
  finished = false;

  constructor(
    input: BattleEffectInput,
    asset: Pick<EffectPrefab, "durationMs" | "fadeType">,
  ) {
    this.fadeType = asset.fadeType;
    if (input.kind === "battle") {
      this.lifetimeSeconds = battleLifetimeSeconds(
        asset.durationMs,
        input.durationMs,
      );
    } else if (
      input.kind === "background" &&
      this.fadeType === EffectFade.Tween &&
      hasTweenDuration(input.fadeMs / 1000)
    ) {
      this.startFade(input.fadeMs, false);
    }
  }

  private startFade(ms: number, hiding: boolean) {
    // _ProcessTween (0x184302DB0) resets the ScaledStopwatch.
    this.fade = { elapsedMs: 0, durationSeconds: f32(ms / 1000), hiding };
  }

  requestExit(fadeMs: number) {
    // HideEffect (0x184301610) leaves NONE alone. Only TWEEN drives the cap.
    const seconds = f32(fadeMs / 1000);
    if (!hasTweenDuration(seconds) || this.fadeType === undefined)
      this.finished = true;
    else if (this.fadeType === EffectFade.Tween) this.startFade(fadeMs, true);
    else if (
      this.fadeType === EffectFade.Animator ||
      this.fadeType === EffectFade.Emission
    ) {
      this.exitSeconds = seconds;
      // _ProcessEmission (0x184302940) disables spawning and starts a
      // delayed callback. Existing particles keep their original capacity.
      if (this.fadeType === EffectFade.Emission) this.startFade(fadeMs, true);
    }
  }

  // The animator coroutine waits for destroy. AVGEffectItem.Update
  // (0x184301C60) consumes its completion on the following frame.
  animationEnded() {
    if (this.exitSeconds !== undefined) this.destroyNextUpdate = true;
  }

  advanceTime(seconds: number, deltaMs: number) {
    // TweenManager.Update (0x18452B3F0) snapshots its active count before
    // the callback registers DOLocalMove and the destruction sequence.
    if (this.destroyNextUpdate) {
      this.finished = true;
      return;
    }
    if (this.started) {
      this.sinceSpawn = f32(this.sinceSpawn + seconds);
      if (
        this.lifetimeSeconds !== undefined &&
        this.sinceSpawn >= this.lifetimeSeconds
      ) {
        this.finished = true;
        return;
      }
      if (this.fade) this.fade.elapsedMs += deltaMs;
    }
    this.started = true;
    const fade = this.fade;
    if (!fade) return;
    // ScaledStopwatch.TotalSeconds (0x186A89B70) narrows only when read.
    const t = f32(f32(fade.elapsedMs / 1000) / fade.durationSeconds);
    if (fade.hiding && t >= 1) {
      this.finished = true;
      return;
    }
    if (this.fadeType === EffectFade.Emission) return;
    const progress = smoothStep(t);
    this.capacity = fade.hiding ? f32(1 - progress) : progress;
    if (t >= 1) this.fade = undefined;
  }
}
