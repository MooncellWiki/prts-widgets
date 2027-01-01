import { ExecutorComponent, type PanelExecutors } from "./ExecutorComponent";
import { boxedParamString, exactArg } from "./commandParams";
import { isValidCommand } from "./parser";

import type { ParsedLine, StoryCommandArgs } from "./types";

function readName(args: StoryCommandArgs): string | undefined {
  const name = exactArg(args, "name");
  return name == null ? undefined : boxedParamString(name);
}

/** PC 2801 PreprocessCommands / RegisterLabel / TryGotoLabel
 * (0x1842788B0 / 0x1842789C0 / 0x184278AA0). Later definitions win.
 * Resolve names after variable substitution and resume just after the label. */
export function buildWarpResolver(lines: readonly ParsedLine[]) {
  const targets = new Map<string, number>();
  for (const [index, line] of lines.entries()) {
    if (!isValidCommand(line, "label")) continue;
    const name = readName(line.args);
    if (name !== undefined) targets.set(name, index + 1);
  }
  return (args: StoryCommandArgs) => {
    const name = readName(args);
    return name === undefined ? undefined : targets.get(name);
  };
}

/**
 * Torappu.AVG.AVGGotoLabel.GetExecutors (2791 @ 0x1841AB350) registers
 * label and warp. The Web instance owns the command group and its flow
 * controller for one story. ShouldResetOnSkip (0x1841AB610) keeps both
 * the label map and the pending jump across segment skips.
 */
export class GotoLabelController extends ExecutorComponent {
  private readonly resolveWarp: ReturnType<typeof buildWarpResolver>;
  private pendingIndex: number | undefined;

  constructor(lines: readonly ParsedLine[]) {
    super();
    this.resolveWarp = buildWarpResolver(lines);
  }

  protected getExecutors(): PanelExecutors {
    return {
      // AVGGotoLabel._ExecuteLabel (2791 @ 0x1841AB790) is a no-op.
      label: () => "continue",
      warp: ({ args }) => {
        // _ExecuteGoto (2791 @ 0x1841AB670) silently ignores missing targets.
        // The coroutine fetches the line after the label.
        const index = this.resolveWarp(args);
        if (index !== undefined) this.pendingIndex = index;
        return "continue";
      },
    };
  }

  /** GotoLabelController.GotoCommandIndex (2791 @ 0x1841B4D90). */
  consumeGotoIndex(): number | undefined {
    const index = this.pendingIndex;
    this.pendingIndex = undefined;
    return index;
  }
}
