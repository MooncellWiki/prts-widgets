import { ExecutorComponent, type PanelExecutors } from "../ExecutorComponent";
import { battleEffectName, battleEffectUrl, effectImageUrl } from "../asset";
import {
  convertStoryParameter,
  exactArg,
  hasTweenDuration,
  tryConvertToBoolean,
  tryConvertToInt32,
  tryConvertToSingle,
} from "../commandParams";

import type { EffectKind, StoryRenderer } from "../types";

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
      (kind: EffectKind): PanelExecutors[string] =>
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
        const background = kind === "background";
        const fadeTime = background ? number("fadetime") : 0;
        const fadeMs = hasTweenDuration(fadeTime) ? fadeTime * 1000 : 0;
        // Only a parameterless Effect clears the battle sequences. The other
        // executors check the resolved name. Quick play skips a targeted exit,
        // not the background entry or DOLocalMove (2801 @ 0x184245440).
        if (!name && (kind !== "battle" || Object.keys(args).length === 0)) {
          this.renderer.resetBattleEffects(
            kind,
            layer,
            background && layer >= 0 && !this.quick() ? fadeMs : 0,
          );
          return "continue";
        }
        const url = battleEffectUrl(name, kind);
        if (!url) {
          this.warnUnsupported(name || "missing name");
          return "continue";
        }
        const image = kind === "image";
        const flip = image ? 0 : tryConvertToInt32(param("flip"));
        // Native reads Int32 targets before checking either -1 sentinel.
        const x = tryConvertToInt32(param("xto")) ?? -1,
          y = tryConvertToInt32(param("yto")) ?? -1;
        const fade = background && !!tryConvertToBoolean(param("fade"));
        this.renderer.showBattleEffect({
          ...(!image && x !== -1 && y !== -1
            ? {
                move: {
                  x,
                  y,
                  delay: Math.max(0, number("movedelay")),
                  duration: Math.max(0, number("movetime")),
                },
              }
            : {}),
          url,
          ...(image
            ? { imageUrl: effectImageUrl(args, this.variables) ?? undefined }
            : {}),
          x: number("x"),
          y: number("y"),
          rotationX:
            (kind === "battle" ? number("rox") : 0) + (flip === 2 ? 180 : 0),
          rotationY:
            (kind === "battle" ? number("roy") : 0) + (flip === 1 ? 180 : 0),
          rotationZ: kind === "battle" ? number("roz") : 0,
          layer,
          kind,
          fade,
          fadeMs: fade ? fadeMs : 0,
          delayMs: image ? 0 : Math.max(0, number("delay") * 1000),
          durationMs: kind === "battle" ? number("duration") * 1000 : 0,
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
