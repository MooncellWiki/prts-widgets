import { ExecutorComponent, type PanelExecutors } from "../ExecutorComponent";
import {
  readBooleanParam,
  readStickerAction,
  readStickerTweenParams,
  readTimerClearParams,
  readTimerStickerParams,
  TYPE_WRITER_ORIGIN_DELAY_MS,
} from "../commandParams";
import { AVGEvent, type EventPool } from "../eventPool";

import type { WaitForClick } from "../commandRegistry";
import type { ParsedCommandLine, StoryRenderer, StickerInput } from "../types";

interface StickerPlayback {
  animateRatio: () => number;
  beginTyping: (messageLength: number) => () => void;
  shouldHoldSeekTarget: (lineNumber: number) => boolean;
  /** Reports the line and returns whether its playback is still current. */
  setDisplayedLine: (lineNumber: number) => boolean;
  typeWriterDelayMs: () => number;
  translateText: (text: string) => string;
  warn: (detail: string) => void;
}

interface StickerSlot {
  id: string;
  multiline: boolean;
  rawLength: number;
  layout: Omit<
    StickerInput,
    "append" | "id" | "onTypingComplete" | "resetText" | "text"
  >;
}

type StickerResult = "continue" | WaitForClick;

function afterResult<T>(
  result: T | Promise<T>,
  complete: (result: T) => StickerResult,
): StickerResult | Promise<StickerResult> {
  return result instanceof Promise ? result.then(complete) : complete(result);
}

/**
 * Native provenance: 2791 StickerPanel (GetExecutors 0x1841E1CC0).
 * Owns the five sticker commands, active slots and recycled fade state.
 * Web adaptation: StoryRenderer supplies views; playback owns the shared
 * input/autoplay arbitration. No Pixi dependency is needed to run commands.
 */
export class StickerPanel extends ExecutorComponent {
  /**
   * Native port: `StickerPanel.m_stickerDict` — id → live sticker slot. Beyond
   * membership (show/append/hide routing), each slot carries what the native
   * view keeps on itself: the last show's layout and typewriter speed (the
   * append branch must replay them untouched) and the message length for
   * auto-play (`_OnStickerTypeEnd(msgLength)` bills the raw, marked-up text).
   */
  private readonly stickerSlots = new Map<string, StickerSlot>();
  /** Native m_currentSticker, restricted to views that are still visible. */
  private currentSticker: StickerSlot | null = null;

  /**
   * Native port: `StickerPanel.m_recyclePool`, reduced to the one piece of
   * view state that outlives a hide -- `AVGStickerTextView.m_duration`, which
   * every `HideSticker` overwrites. The pool is a FIFO shared by all ids, so a
   * multiline show that keeps the view's fade inherits it from whichever view
   * was recycled first, not from its own id's history.
   */
  private readonly stickerPoolFadeMs: number[] = [];

  constructor(
    private readonly renderer: StoryRenderer,
    private readonly playback: StickerPlayback,
  ) {
    super();
  }

  protected getExecutors(): PanelExecutors {
    const execute = (line: ParsedCommandLine) => this.executeSticker(line);
    return {
      sticker: execute,
      stickerclear: execute,
      stickertween: execute,
      timerclear: execute,
      timersticker: execute,
    };
  }

  /** Native OnStoryBegin and _SetTypeWriterDelay (2791 @ 0x1841E21F0 / 0x1841E4980). */
  onStoryBegin(eventPool: EventPool<AVGEvent>): void {
    eventPool.on(AVGEvent.SpeedSet, () => {
      const slot = this.currentSticker;
      if (!slot) return;
      // AVGStickerTextView.SetTypeWriterDelay (0x184245F70) replaces the
      // scaled show interval with the global interval, which later appends keep.
      const delayMs = this.playback.typeWriterDelayMs();
      slot.layout.delayMs = delayMs;
      this.renderer.setStickerTypeWriterDelay(slot.id, delayMs);
    });
  }

  /** Native _OnClicked (2791 @ 0x1841E4500) and ForceCommandEnd (0x1841E1C10). */
  private readonly clickWait: WaitForClick = {
    handleClick: (finishCommand) => {
      if (!this.finishCurrentStickerTyping()) finishCommand();
    },
  };

  /** 2791 OnFinish / ForceCommandEnd (@ 0x1841E1F60 / 0x1841E1C10). */
  protected override onFinish(): void {
    this.finishCurrentStickerTyping();
  }

  private finishCurrentStickerTyping(): boolean {
    const slot = this.currentSticker;
    return slot ? this.renderer.finishStickerTyping(slot.id) : false;
  }

  /** Native OnReset -> _RecycleStickers; timer stops before text is recycled. */
  async reset(stickerFadeMs = 150): Promise<void> {
    this.renderer.clearTimerSticker({ durationMs: 0 });
    for (let i = 0; i < this.stickerSlots.size; i += 1)
      this.stickerPoolFadeMs.push(150);
    this.stickerSlots.clear();
    this.currentSticker = null;
    await this.renderer.clearStickers(stickerFadeMs);
  }

  /**
   * `delay` on sticker is a scale factor against the asset's `originDelay`
   * (0.04s), not an absolute per-character time: typeWriterDelay = global *
   * delay / originDelay. `delay=0` therefore means "print the whole line at
   * once", which is what the samples writing delay=0 rely on. An omitted
   * `delay` falls back to `StickerPanel._GenParam`'s 1.0 default — a 25x
   * slower typewriter (reachable in data, e.g. the fresh-id multiline show in
   * activities/act23side_02_end.txt:43; appends never re-read it at all).
   * DialogPanel's multiline applies the same ratio with the current delay
   * as its fallback.
   */
  private stickerTypeDelayMs(value: number): number {
    const originDelaySeconds = TYPE_WRITER_ORIGIN_DELAY_MS / 1000;
    const scale = value / originDelaySeconds;
    // AVGTypeWriterText.Update (2791 @ 0x18424FA30) uses originDelay
    // when the scaled interval is negative.
    return this.playback.typeWriterDelayMs() * scale;
  }

  private setSticker(
    text: string,
    slot: StickerSlot,
    options: Pick<StickerInput, "append" | "resetText">,
  ): Promise<void> | void {
    const { id } = slot;
    this.stickerSlots.set(id, slot);
    this.currentSticker = slot;
    const onTypeEnd = this.playback.beginTyping(slot.rawLength);
    return this.renderer.setSticker({
      ...slot.layout,
      ...options,
      id,
      // 2791 _OnStickerTypeEnd (0x1841E4640) uses the completing view's length.
      onTypingComplete: () => {
        if (this.stickerSlots.get(id) === slot) onTypeEnd();
      },
      text,
    });
  }

  private executeSticker(
    line: ParsedCommandLine,
  ): StickerResult | Promise<StickerResult> {
    switch (line.command) {
      case "sticker": {
        const action = readStickerAction(
          line,
          this.stickerSlots,
          this.playback.translateText,
        );
        if (action.kind === "missingId") {
          this.playback.warn("sticker id is empty");
          return "continue";
        }
        if (action.kind === "ignore") return "continue";
        const { id, block } = action;
        if (action.kind === "hide") {
          const hideFadeMs =
            (action.duration > 0 ? action.duration : 0.15) * 1000;
          // Hide branch: TryFinishType completes in-flight typing instantly
          // (renderer side), HideSticker fades out and writes its fade into
          // the view's m_duration, the view goes back to the recycle pool,
          // the slot leaves the dict, and RaiseAutoClick(0) keeps auto-play
          // moving with the base wait.
          this.stickerSlots.delete(id);
          // Native points m_currentSticker at the view being hidden, so
          // neither the speed event nor clicks act on another live sticker.
          this.currentSticker = null;
          this.stickerPoolFadeMs.push(hideFadeMs);
          const onHidden = this.playback.beginTyping(0);
          return afterResult(this.renderer.clearSticker(id, hideFadeMs), () => {
            onHidden();
            return block ? this.clickWait : "continue";
          });
        }

        // 全文跳到非阻塞贴纸时也要等玩家推进。上报显示行后 runtime
        // 会结束跳转，所以在显示或追加文字前确定本条命令的等待方式。
        const { text } = action;
        const result =
          block || (text && this.playback.shouldHoldSeekTarget(line.lineNumber))
            ? this.clickWait
            : "continue";
        if (action.kind === "append") {
          const existing = this.stickerSlots.get(id)!;
          // Append branch: the executor only calls
          // AVGStickerTextView.AppendText(view, text) — it never reads
          // the new layout or delay, so the view keeps the
          // layout and typewriter speed of its last show. Replaying the
          // stored layout (instead of re-defaulting to x=0/y=0) keeps the
          // letter appends in main 13-05, which omit x/y, in place.
          if (text && !this.playback.setDisplayedLine(line.lineNumber))
            return "continue";
          // AVGTypeWriterText.AppendText (2791 @ 0x18424F1C0) clears a
          // single-line message before starting the multiline run.
          const rawLength =
            (existing.multiline ? existing.rawLength : 0) + text.length;
          const render = this.setSticker(
            text,
            { ...existing, multiline: true, rawLength },
            { append: true, resetText: !existing.multiline },
          );
          return afterResult(render, () => result);
        }

        const { delay, duration, multi } = action;
        if (!this.playback.setDisplayedLine(line.lineNumber)) return "continue";

        // _GenSticker (2.7.71 VA 0x183f3be10) takes the head of the shared
        // recycle pool (SafeGet(0) + RemoveAt(0)) whatever id it last served;
        // only an empty pool instantiates a new view, whose constructor sets
        // m_duration = 0.15. It refuses that instantiation once pool + dict
        // >= 20 and drops the show; production data never goes past single
        // digits, so warn without dropping.
        const pooledFadeMs = this.stickerPoolFadeMs.shift();
        if (pooledFadeMs === undefined && this.stickerSlots.size >= 20)
          this.playback.warn("avg sticker meets the max num (20)");

        // RenderSticker writes m_duration only when `!isMultiline ||
        // duration >= 0`: a multiline show (multi=true on a fresh id) with no
        // duration keeps the view's previous fade — 0.15 on a new view, or
        // whatever the last HideSticker wrote on a pooled one (e.g. main
        // 15-12_end:77, where st2 reuses st1's view hidden with duration=0.5).
        const showFadeMs =
          multi && duration < 0
            ? (pooledFadeMs ?? 150)
            : (duration >= 0 ? duration : 0.15) * 1000;

        const layout = {
          ...action.layout,
          delayMs: this.stickerTypeDelayMs(delay),
          fadeMs: showFadeMs,
        };
        const render = this.setSticker(
          text,
          { id, layout, multiline: multi, rawLength: text.length },
          { append: false },
        );
        return afterResult(render, () => result);
      }

      case "stickertween": {
        const params = readStickerTweenParams(line, this.stickerSlots);
        if (!params) return "continue";
        const { block, tween } = params;
        const hasGroup =
          tween.position || tween.rotation || tween.alpha || tween.scale;
        tween.timeScale = this.playback.animateRatio();
        // Native registers the Event.Click advance only when both flags hold.
        const result = block && tween.isend ? this.clickWait : "continue";
        return hasGroup
          ? afterResult(this.renderer.stickerTween(tween), () => result)
          : result;
      }

      case "timersticker":
        this.renderer.setTimerSticker(readTimerStickerParams(line));
        return "continue";

      case "timerclear":
        this.renderer.clearTimerSticker(readTimerClearParams(line));
        return "continue";

      case "stickerclear": {
        // Native port: Torappu.AVG.StickerPanel._ExcuteClear / _RecycleStickers.
        // It clears all sticker slots and also stops the timer-sticker path.
        const block = readBooleanParam(line, "block") ?? false;
        // Every view enters the recycle pool with m_duration 0.15.
        for (let i = 0; i < this.stickerSlots.size; i += 1)
          this.stickerPoolFadeMs.push(150);
        this.stickerSlots.clear();
        this.currentSticker = null;
        void this.renderer.clearStickers(150);
        this.renderer.clearTimerSticker({ durationMs: 0 });
        return block ? this.clickWait : "continue";
      }

      default:
        return "continue";
    }
  }
}
