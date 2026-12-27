import { MAX_SCALED_FRAME_DELTA_MS } from "../core/TweenRunner";

const f32 = Math.fround;

// TimeManager::Update (2801 RVA 0x465860) caps scaled frame time. Invoke
// compares the absolute double time, but DOTween accumulates float seconds.
export class EffectClock {
  now = 0;
  seconds = 0;
  unscaledSeconds = 0;

  advance(deltaMs: number) {
    const scaled = Math.min(deltaMs, MAX_SCALED_FRAME_DELTA_MS) / 1000;
    this.now += scaled;
    this.seconds = f32(scaled);
    this.unscaledSeconds = f32(deltaMs / 1000);
  }
}

// AVGEffectItem.FadeType (PC 2801).
export const EffectFade = {
  None: 0,
  Animation: 1,
  Tween: 2,
  Emission: 3,
  Animator: 4,
} as const;
