import {
  ExecutorComponent,
  type ExecutorResult,
  type PanelExecutors,
} from "../ExecutorComponent";
import { joinAnimText } from "../animText";
import { resolveAvgDisplaySlot, resolveAvgDisplayStyle } from "../avgDisplay";
import {
  exactArg,
  toBoolean,
  toNumber,
  toOptionalNumber,
  toString,
} from "../commandParams";

import type { AnimationPreparation, ExecutionHandle } from "../execution";
import type { ParsedCommandLine, StoryRenderer } from "../types";

interface DisplayablePlayback {
  calculateFadeMs: (seconds: unknown, fallback: number) => number;
  scheduleAutoClick: () => void;
  setDisplayedLine: (lineNumber: number) => boolean;
  shouldHoldSeekTarget: (lineNumber: number) => boolean;
  translateText: (text: string) => string;
  warnInvalidParameter: (detail: string) => void;
}

/**
 * Torappu.AVG.AVGDisplayableExecutor (2791 GetExecutors @ 0x184175CA0).
 * ForceCommandEnd (0x184175C40) leaves the stamp and holder animations running.
 */
export class DisplayableExecutor extends ExecutorComponent {
  constructor(
    private readonly renderer: Pick<
      StoryRenderer,
      "clearAnimTexts" | "clearAvgDisplays" | "setAnimText" | "setAvgDisplay"
    >,
    private readonly playback: DisplayablePlayback,
  ) {
    super();
  }

  protected getExecutors(): PanelExecutors {
    return {
      animtext: (line, isCurrent) => this.executeAnimText(line, isCurrent),
      avgdisplay: (line) => this.executeAvgDisplay(line),
    };
  }

  /**
   * OnReset (2791 @ 0x184175E30) clears the stamps before the manager.
   * ShouldResetOnSkip (0x184175EB0) keeps both alive across segment jumps.
   */
  reset(): void {
    void this.renderer.clearAnimTexts();
    void this.renderer.clearAvgDisplays();
  }

  private executeAnimText(
    line: ParsedCommandLine,
    isCurrent?: () => boolean,
  ): ExecutorResult | Promise<ExecutorResult> {
    // _ExecuteAnimatedText (2791 @ 0x184176860).
    const { args, trailingText } = line;
    const rawPosition = toString(exactArg(args, "pos"));
    // _GenParamWithCmd (2791 @ 0x184176B30) uses Command.TryGetParam<float[]>
    // (0x18419B020), which skips empty fields and checks the whole list.
    const coordinates = rawPosition
      .split(",")
      .map((part) => part.trim())
      .filter(Boolean)
      .map(toOptionalNumber);
    const [x, y] = coordinates;
    let position = { x: 0, y: 0 };
    if (
      x !== undefined &&
      y !== undefined &&
      coordinates.every(Number.isFinite)
    ) {
      position = { x, y };
    } else if (coordinates.length > 0) {
      this.playback.warnInvalidParameter(
        `animtext pos parse failed: ${rawPosition}`,
      );
    }

    // 全文跳转到邮戳时由点击推进，避免阻塞动画稍后结束下一条命令。
    const hold = this.playback.shouldHoldSeekTarget(line.lineNumber);
    const block = !hold && toBoolean(exactArg(args, "block"));
    const input = {
      content: this.playback.translateText(trailingText),
      id: toString(exactArg(args, "id")),
      name: toString(exactArg(args, "name")),
      position,
      style: toString(exactArg(args, "style")),
    };
    const animation = this.renderer.setAnimText(
      input,
      block ? this.finishCommand : undefined,
    );
    // 2801 PlaybackPanel._ExecuteAnimText (0x1842A1CE0) 记录邮戳的有效分段。
    // Web 贴图可能异步加载。跳段后不能再用上一段的行号覆盖当前高亮。
    const onReady = (ready: ExecutionHandle | void): ExecutorResult => {
      if (isCurrent?.() === false) return "continue";
      if (joinAnimText(input.content)) {
        // 加载期间可能取消跳转，上报行号前再确认一次。
        const waitForClick =
          hold && this.playback.shouldHoldSeekTarget(line.lineNumber);
        if (!this.playback.setDisplayedLine(line.lineNumber)) return "continue";
        if (waitForClick) {
          // 邮戳没有打字机回调，切回自动播放时也要能继续。
          this.playback.scheduleAutoClick();
          return { handleClick: (finish) => finish() };
        }
      }
      return { animation: ready, block };
    };
    return animation instanceof Promise
      ? animation.then(onReady)
      : onReady(animation);
  }

  private executeAvgDisplay(
    line: ParsedCommandLine,
  ): ExecutorResult | Promise<ExecutorResult> {
    // _ExecuteAVGDisplayable (2791 @ 0x184176290).
    const { args } = line;
    const optional = (key: string) => toOptionalNumber(exactArg(args, key));
    const style = resolveAvgDisplayStyle(toString(exactArg(args, "style")));
    const slot = resolveAvgDisplaySlot(toString(exactArg(args, "slot")));
    // The Web view uses one scaled duration with the default for its style.
    const durationMs = this.playback.calculateFadeMs(
      exactArg(args, "duration"),
      style === "bg" ? 0.1 : 0,
    );

    // Native only waits when the holder returned a tween and block was set.
    const block = durationMs > 0 && toBoolean(exactArg(args, "block"));
    const input = {
      alphaFrom: optional("afrom"),
      alphaTo: optional("ato"),
      durationMs,
      entryFrom: optional("entryfrom"),
      entryIndex: Math.trunc(toNumber(exactArg(args, "entryindex"), 0)),
      entryTo: optional("entryto"),
      id: toString(exactArg(args, "id")),
      layer: Math.trunc(toNumber(exactArg(args, "layer"), 1)),
      name: toString(exactArg(args, "name")),
      rotationX: toNumber(exactArg(args, "rox"), 0),
      rotationY: toNumber(exactArg(args, "roy"), 0),
      rotationZ: toNumber(exactArg(args, "roz"), 0),
      scaleX: optional("scalex"),
      scaleXFrom: optional("scalexfrom"),
      scaleXTo: optional("scalexto"),
      scaleY: optional("scaley"),
      scaleYFrom: optional("scaleyfrom"),
      scaleYTo: optional("scaleyto"),
      slot,
      style,
      x: optional("x"),
      xFrom: optional("xfrom"),
      xTo: optional("xto"),
      y: optional("y"),
      yFrom: optional("yfrom"),
      yTo: optional("yto"),
    };
    const animation = this.renderer.setAvgDisplay(
      input,
      block ? this.finishCommand : undefined,
    );
    return this.withAnimation(animation, block);
  }

  private withAnimation(
    animation: AnimationPreparation,
    block: boolean,
  ): ExecutorResult | Promise<ExecutorResult> {
    return animation instanceof Promise
      ? animation.then((ready) => ({ animation: ready, block }))
      : { animation, block };
  }
}
