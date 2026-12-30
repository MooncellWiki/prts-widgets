import { ExecutorComponent, type PanelExecutors } from "../ExecutorComponent";
import { battleEffectTarget, battleEffectUrl } from "../asset";
import {
  convertStoryParameter,
  exactArg,
  hasTweenDuration,
  tryConvertToBoolean,
  tryConvertToInt32,
  tryConvertToSingle,
} from "../commandParams";

import type { EffectKind, ParsedCommandLine, StoryRenderer } from "../types";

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
    const run =
      (kind: EffectKind): PanelExecutors[string] =>
      (line) => {
        const { args } = line;
        const target = battleEffectTarget(args, this.variables);
        if ("invalid" in target) {
          // Effect already reports missing, empty and null battle names as
          // unsupported visuals. Only a parameterless Effect clears them.
          this.warn(
            kind === "battle" && target.invalid === "name"
              ? "unsupported_visual"
              : "invalid_parameter",
            `${line.command}: invalid ${target.invalid}`,
            line,
          );
          return "continue";
        }
        const { name } = target;
        const param = (key: string) =>
          convertStoryParameter(exactArg(args, key), this.variables, "exact");
        const number = (key: string, fallback = 0) => {
          const value = param(key);
          const n = value === undefined ? null : tryConvertToSingle(value);
          return n !== null && Number.isFinite(n) ? n : fallback;
        };
        const layer = target.layer ?? (kind === "battle" ? 0 : -1);
        const background = kind === "background";
        const fadeTime = background ? number("fadetime") : 0;
        const fadeMs = hasTweenDuration(fadeTime) ? fadeTime * 1000 : 0;
        if (!name && (background || Object.keys(args).length === 0)) {
          // _ExcuteBgEffect (0x184245440) checks NeedSkipEffectFade only on exit.
          this.renderer.resetBattleEffects(
            kind,
            layer,
            background && layer >= 0 && !this.quick() ? fadeMs : 0,
          );
          return "continue";
        }
        const url = battleEffectUrl(name, kind);
        if (!url) {
          this.warn(
            "unsupported_visual",
            `${line.command}: ${name || "missing name"}`,
            line,
          );
          return "continue";
        }
        const flip = tryConvertToInt32(param("flip"));
        // Both commands read Int32 targets (0x18425EA40) before
        // _EffectMove (0x184245370) checks the two -1 sentinels.
        const xto = tryConvertToInt32(param("xto")) ?? -1,
          yto = tryConvertToInt32(param("yto")) ?? -1;
        const move =
          xto !== -1 && yto !== -1
            ? {
                x: xto,
                y: yto,
                delay: Math.max(0, number("movedelay")),
                duration: Math.max(0, number("movetime")),
              }
            : undefined;
        const fade = background && !!tryConvertToBoolean(param("fade"));
        this.renderer.showBattleEffect({
          move,
          url,
          x: number("x"),
          y: number("y"),
          rotationX: (background ? 0 : number("rox")) + (flip === 2 ? 180 : 0),
          rotationY: (background ? 0 : number("roy")) + (flip === 1 ? 180 : 0),
          rotationZ: background ? 0 : number("roz"),
          layer,
          kind,
          fade,
          fadeMs: fade ? fadeMs : 0,
          delayMs: Math.max(0, number("delay") * 1000),
          durationMs: number("duration") * 1000,
        });
        return "continue";
      };
    return { effect: run("battle"), bgeffect: run("background") };
  }
}
