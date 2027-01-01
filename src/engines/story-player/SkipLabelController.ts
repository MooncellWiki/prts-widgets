import { ExecutorComponent, type PanelExecutors } from "./ExecutorComponent";
import { readStringParam } from "./commandParams";
import { isValidCommand } from "./parser";

import type { ParsedCommandLine, ParsedLine } from "./types";

type SkipMode = "skip" | "nofirstskip";

interface SkipNodeLabel {
  lineIndex: number;
  mode: SkipMode;
}

/**
 * Torappu.AVG.AVGSkipLabel.SkipLabelController.PreprocessCommands
 * (2791 @ 0x1841B5B30) delegates to AVGStoryCache.AddSkipNode
 * (0x1841B6710). The Web controller owns that queue and its current mode.
 */
export class SkipLabelController extends ExecutorComponent {
  private readonly nodes: SkipNodeLabel[] = [];
  private readonly invalidModes = new Map<ParsedCommandLine, string>();
  private nextNodeIndex = 0;
  private currentMode: SkipMode = "skip";

  constructor(
    lines: readonly ParsedLine[],
    private readonly firstRead: boolean,
    private readonly warnInvalidParameter: (
      detail: string,
      line: ParsedCommandLine,
    ) => void,
  ) {
    super();
    for (const [index, line] of lines.entries()) {
      if (!isValidCommand(line, "skipnode")) continue;
      // 2801 AddSkipNode / CalSkipMode (0x18427A220 / 0x18427A4E0)
      // unbox the already substituted string and match it ordinally.
      let mode: string;
      try {
        mode = readStringParam(line, "mode");
      } catch (error) {
        if (!(error instanceof TypeError)) throw error;
        this.invalidModes.set(line, error.message);
        continue;
      }
      this.nodes.push({
        lineIndex: index,
        mode: mode === "nofirstskip" ? "nofirstskip" : "skip",
      });
    }
  }

  protected getExecutors(): PanelExecutors {
    return {
      // AVGSkipLabel._ExecuteSkipNode (2791 @ 0x1841B25E0) takes the next
      // queued node on dispatch. SkipStory uses the same queue.
      skipnode: (line) => {
        // A rejected label must not consume the next valid queue entry.
        const error = this.invalidModes.get(line);
        if (error) {
          this.warnInvalidParameter(error, line);
          return "continue";
        }
        this.consumeNextNode();
        return "continue";
      },
    };
  }

  /** A script with skip nodes still offers a final skip after the queue drains. */
  get hasSkipNodes(): boolean {
    return this.nodes.length > 0;
  }

  /** AVGStoryCache.CheckIfSkippableInCurMode (2791 @ 0x1841B6AA0). */
  get canSkipCurrentSegment(): boolean {
    return this.currentMode !== "nofirstskip" || !this.firstRead;
  }

  /** AVGStoryCache.GetNextSkipNode (2791 @ 0x1841B6C40). */
  consumeNextNode(): number | undefined {
    const node = this.nodes[this.nextNodeIndex];
    if (node) this.nextNodeIndex += 1;
    this.currentMode = node?.mode ?? "skip";
    return node?.lineIndex;
  }

  /** The SkipToThis path of AVGController.SkipStory clears the story cache. */
  reset(): void {
    this.nodes.length = 0;
    this.nextNodeIndex = 0;
    this.currentMode = "skip";
  }
}
