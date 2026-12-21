import { ExecutorComponent, type PanelExecutors } from "../ExecutorComponent";
import { battleEffectName, battleEffectUrl, effectImageUrl } from "../asset";
import {
  convertStoryParameter,
  exactArg,
  toBoolean,
  tryConvertToInt32,
  tryConvertToSingle,
} from "../commandParams";

import type { StoryRenderer } from "../types";

/** AVGBattleEffectPanel._ExecuteEffect (PC 2801 @ 0x1842461F0). */
export class BattleEffectPanel extends ExecutorComponent {
  constructor(
    private readonly renderer: StoryRenderer,
    private readonly variables: Readonly<Record<string, unknown>> | undefined,
    private readonly quick: () => boolean,
    private readonly warnUnsupported: (name: string) => void,
  ) {
    super();
  }

  protected getExecutors(): PanelExecutors {
    const run =
      (kind: import("../types").EffectKind): PanelExecutors[string] =>
      ({ args }) => {
        const name = battleEffectName(args, this.variables);
        const param = (key: string) =>
          convertStoryParameter(exactArg(args, key), this.variables, "exact");
        const number = (key: string) => {
          const value = param(key);
          const n = value === undefined ? null : tryConvertToSingle(value);
          return n !== null && Number.isFinite(n) ? n : 0;
        };
        const layer =
          tryConvertToInt32(param("layer")) ??
          (kind === "image" ? 1 : kind === "battle" ? 0 : -1);
        const fadeMs =
          kind === "background" && !this.quick()
            ? Math.max(0, number("fadetime") * 1000)
            : 0;
        if (!name) {
          this.renderer.resetBattleEffects(kind, layer, fadeMs);
          return "continue";
        }
        const url = battleEffectUrl(name, kind);
        if (!url) {
          this.warnUnsupported(name);
          return "continue";
        }
        const flip = tryConvertToInt32(param("flip"));
        const x = tryConvertToSingle(param("xto") ?? -1) ?? -1,
          y = tryConvertToSingle(param("yto") ?? -1) ?? -1;
        this.renderer.showBattleEffect({
          ...(x !== -1 && y !== -1
            ? {
                move: {
                  x,
                  y,
                  delay: Math.max(0, number("movedelay")),
                  duration: this.quick() ? 0 : Math.max(0, number("movetime")),
                },
              }
            : {}),
          url,
          ...(kind === "image"
            ? { imageUrl: effectImageUrl(args, this.variables) ?? undefined }
            : {}),
          x: number("x"),
          y: number("y"),
          rotationX: number("rox") + (flip === 2 ? 180 : 0),
          rotationY: number("roy") + (flip === 1 ? 180 : 0),
          rotationZ: number("roz"),
          layer,
          kind,
          fadeMs: toBoolean(param("fade")) ? fadeMs : 0,
          delayMs: Math.max(0, number("delay") * 1000),
          durationMs: number("duration") * 1000,
        });
        return "continue";
      };
    return {
      imgeffect: run("image"),
      effect: run("battle"),
      bgeffect: run("background"),
    };
  }
}
