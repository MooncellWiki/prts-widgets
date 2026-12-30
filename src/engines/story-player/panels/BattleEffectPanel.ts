import { ExecutorComponent, type PanelExecutors } from "../ExecutorComponent";
import { parseBattleEffect } from "../battleEffectCommand";

import type { ParsedCommandLine, StoryRenderer } from "../types";

/** AVGBattleEffectPanel._ExecuteEffect (PC 2801 @ 0x1842461F0). */
export class BattleEffectPanel extends ExecutorComponent {
  constructor(
    private readonly renderer: StoryRenderer,
    private readonly variables: Readonly<Record<string, unknown>> | undefined,
    private readonly quick: () => boolean,
    private readonly warn: (
      type: "invalid_parameter" | "unsupported_visual",
      detail: string,
      line: ParsedCommandLine,
    ) => void,
  ) {
    super();
  }

  protected getExecutors(): PanelExecutors {
    const run: PanelExecutors[string] = (line) => {
      const result = parseBattleEffect(line, this.variables);
      if (result.type === "show") {
        this.renderer.showBattleEffect(result.input);
      } else if (result.type === "clear") {
        // _ExcuteBgEffect (0x184245440) checks NeedSkipEffectFade only on exit.
        this.renderer.resetBattleEffects(
          result.kind,
          result.layer,
          result.fadeMs > 0 && this.quick() ? 0 : result.fadeMs,
        );
      } else {
        this.warn(result.type, `${line.command}: ${result.detail}`, line);
      }
      return "continue";
    };
    return { effect: run, bgeffect: run };
  }
}
