import { ExecutorComponent, type PanelExecutors } from "../ExecutorComponent";
import { battleEffectName, battleEffectUrl } from "../asset";
import {
  convertStoryParameter,
  exactArg,
  tryConvertToInt32,
  tryConvertToSingle,
} from "../commandParams";

import type { StoryRenderer } from "../types";

/** AVGBattleEffectPanel._ExecuteEffect (PC 2801 @ 0x1842461F0). */
export class BattleEffectPanel extends ExecutorComponent {
  constructor(
    private readonly renderer: StoryRenderer,
    private readonly variables: Readonly<Record<string, unknown>> | undefined,
    private readonly warnUnsupported: (name: string) => void,
  ) {
    super();
  }

  protected getExecutors(): PanelExecutors {
    return {
      effect: ({ args }) => {
        if (Object.keys(args).length === 0) {
          this.renderer.resetBattleEffects();
          return "continue";
        }
        const name = battleEffectName(args, this.variables);
        const url = battleEffectUrl(name);
        if (!url) {
          this.warnUnsupported(name || "missing name");
          return "continue";
        }
        const param = (key: string) =>
          convertStoryParameter(exactArg(args, key), this.variables, "exact");
        const number = (key: string) => {
          const value = param(key);
          const n = value === undefined ? null : tryConvertToSingle(value);
          return n !== null && Number.isFinite(n) ? n : 0;
        };
        const flip = tryConvertToInt32(param("flip"));
        this.renderer.showBattleEffect({
          url,
          x: number("x"),
          y: number("y"),
          rotationX: number("rox") + (flip === 2 ? 180 : 0),
          rotationY: number("roy") + (flip === 1 ? 180 : 0),
          rotationZ: number("roz"),
          layer: tryConvertToInt32(param("layer")) ?? 0,
          delayMs: Math.max(0, number("delay") * 1000),
          durationMs: number("duration") * 1000,
        });
        return "continue";
      },
    };
  }
}
