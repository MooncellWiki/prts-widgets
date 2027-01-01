import { ExecutorComponent, type PanelExecutors } from "../ExecutorComponent";
import {
  isOverlayVisible,
  readStringParam,
  readOverlayLayout,
} from "../commandParams";
import { AVGEvent, type EventPool } from "../eventPool";

import { AVGTypeWriterText } from "./AVGTypeWriterText";

import type { WaitForClick } from "../commandRegistry";
import type { ParsedCommandLine, StoryRenderer } from "../types";

interface SubtitlePlayback {
  beginTyping: (messageLength: number) => () => void;
  /** False if notifying the Web UI invalidated this line (skip or destroy). */
  setDisplayedLine: (lineNumber: number) => boolean;
  translateText: (text: string) => string;
  typeWriterDelayMs: () => number;
}

/**
 * Native port: Torappu.AVG.SubtitlePanel (2791 GetExecutors @ 0x1841E4C10).
 * The panel owns command parsing, the typewriter and input. SubtitleView
 * adapts the visual responsibilities to Pixi through StoryRenderer.
 */
export class SubtitlePanel extends ExecutorComponent {
  private readonly typeWriter: AVGTypeWriterText;

  constructor(
    private readonly renderer: Pick<
      StoryRenderer,
      "clearSubtitle" | "onFrameUpdate" | "setSubtitle"
    >,
    private readonly playback: SubtitlePlayback,
  ) {
    super();
    this.typeWriter = new AVGTypeWriterText((update) =>
      renderer.onFrameUpdate(update),
    );
  }

  protected getExecutors(): PanelExecutors {
    return { subtitle: (line) => this.executeSubtitle(line) };
  }

  /** Native OnStoryBegin / _SetTypeWriterDelay (2791 @ 0x1841E5010 / 0x1841E5D10). */
  onStoryBegin(eventPool: EventPool<AVGEvent>): void {
    eventPool.on(AVGEvent.SpeedSet, () =>
      this.typeWriter.setDelay(this.playback.typeWriterDelayMs()),
    );
  }

  /** Native OnReset (2791 @ 0x1841E4E50) immediately hides the panel. */
  reset(): Promise<void> | void {
    this.stopTypingSilently();
    return this.renderer.clearSubtitle(0);
  }

  stopTypingSilently(): void {
    this.typeWriter.stopTypingSilently();
  }

  /** Native _OnClicked: one click finishes typing, the next finishes the command. */
  private readonly clickWait: WaitForClick = {
    handleClick: (finishCommand) => {
      if (!this.typeWriter.tryFinish()) finishCommand();
    },
  };

  /** 2791 OnFinish / ForceCommandEnd (@ 0x1841E4D30 / 0x1841E4BA0). */
  protected override onFinish(): void {
    this.typeWriter.tryFinish();
  }

  private executeSubtitle(line: ParsedCommandLine): "continue" | WaitForClick {
    // _ExecuteSubtitle (2791 @ 0x1841E5320) ignores the script's delay.
    const text = this.playback.translateText(readStringParam(line, "text"));
    if (!text) {
      this.stopTypingSilently();
      void this.renderer.clearSubtitle(150);
      return "continue";
    }

    const layout = readOverlayLayout(line);
    if (!isOverlayVisible(layout)) return "continue";
    if (!this.playback.setDisplayedLine(line.lineNumber)) return "continue";

    this.typeWriter.beginText(text, {
      delayMs: this.playback.typeWriterDelayMs(),
      // _OnTypeWriterEnd (2791 @ 0x1841E5A20) bills the raw length.
      onTypeEnd: this.playback.beginTyping(text.length),
      render: (message, initial) =>
        this.renderer.setSubtitle(message, initial ? layout : undefined),
      startIndex: 0,
    });
    return this.clickWait;
  }
}
