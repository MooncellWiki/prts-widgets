import { battleEffectUrl } from "./asset";
import {
  boxedParamString,
  convertStoryParameter,
  exactArg,
  hasTweenDuration,
  tryConvertToBoolean,
  tryConvertToInt32,
  tryConvertToSingle,
} from "./commandParams";

import type {
  BattleEffectInput,
  EffectKind,
  ParsedCommandLine,
  StoryCommandValue,
} from "./types";

type BattleEffectCommand =
  | { type: "show"; input: BattleEffectInput }
  | { type: "clear"; kind: EffectKind; layer: number; fadeMs: number }
  | { type: "invalid_parameter" | "unsupported_visual"; detail: string };

function invalid(key: string): BattleEffectCommand {
  return { type: "invalid_parameter", detail: `invalid ${key}` };
}

// TryGetParam<string> calls ToString before the resource path drops an
// extension. A boxed Double uses 15 significant digits (0x186218EC7) and
// switches to exponent notation outside [-4, 14] (0x186219813).
function effectName(value: StoryCommandValue | undefined): string {
  // The Web parser has a single numeric type. Preserve integral bundle keys.
  if (typeof value !== "number" || Number.isInteger(value))
    return boxedParamString(value);
  const [mantissa, power] = value.toExponential(14).split("e");
  const exponent = Number(power);
  if (exponent >= -4 && exponent < 15)
    return String(Number(value.toPrecision(15)));
  const sign = exponent < 0 ? "-" : "+";
  return `${Number(mantissa)}E${sign}${String(Math.abs(exponent)).padStart(2, "0")}`;
}

/** PC 2801 AVGBattleEffectPanel._ExecuteEffect / _ExcuteBgEffect.
 * Preload and execution must agree on whether a command can enqueue a show.
 */
export function parseBattleEffect(
  { args, argsInvalid, command }: ParsedCommandLine,
  variables?: Readonly<Record<string, unknown>>,
): BattleEffectCommand {
  const background = command === "bgeffect";
  const kind = background ? "background" : "battle";
  if (argsInvalid) return invalid("arguments");
  // _ExecuteEffect (0x184246ACA) clears only an empty dictionary.
  if (!background && Object.keys(args).length === 0)
    return { type: "clear", kind, layer: 0, fadeMs: 0 };

  const param = (key: string) =>
    convertStoryParameter(exactArg(args, key), variables, "exact");
  const int = (key: string, fallback = 0) => {
    const value = param(key);
    return value === undefined ? fallback : tryConvertToInt32(value);
  };
  const single = (key: string) => {
    const value = param(key);
    if (value === undefined) return 0;
    // Number.ParseSingle (0x18621F410) allows ASCII whitespace and a
    // trailing NUL suffix. The shared converter uses a broader JS trim.
    if (typeof value === "string" && /\P{ASCII}/u.test(value)) return null;
    const n = tryConvertToSingle(
      typeof value === "string" ? value.replace(/\0+$/, "") : value,
    );
    return Number.isFinite(n) ? n : null;
  };

  // TryGetParam<string> (0x18425E7E0) dereferences a present null.
  // Keep the existing unsupported-visual warning for a null battle name.
  const rawName = param("name");
  if (rawName === null)
    return background
      ? invalid("name")
      : { type: "unsupported_visual", detail: "invalid name" };
  if (typeof rawName === "number" && !Number.isFinite(rawName))
    return invalid("name");
  const name = effectName(rawName);
  const layer = int("layer", background ? -1 : 0);
  if (layer === null) return invalid("layer");

  // GetBool / GetFloat (0x18424574A / 0x184245766) precede IsNullOrEmpty.
  const rawFade = background ? param("fade") : undefined;
  if (typeof rawFade === "number" && !Number.isFinite(rawFade))
    return invalid("fade");
  const fade = rawFade === undefined ? false : tryConvertToBoolean(rawFade);
  if (fade === undefined) return invalid("fade");
  const fadeTime = background ? single("fadetime") : 0;
  if (fadeTime === null) return invalid("fadetime");
  const fadeMs = hasTweenDuration(fadeTime) ? fadeTime * 1000 : 0;
  if (background && !name)
    return { type: "clear", kind, layer, fadeMs: layer < 0 ? 0 : fadeMs };

  // Read in native order, before looking up the prefab (0x184245B66,
  // 0x1842468EC). Empty battle names still go through these conversions.
  const delay = single("delay");
  if (delay === null) return invalid("delay");
  const x = single("x");
  if (x === null) return invalid("x");
  const y = single("y");
  if (y === null) return invalid("y");
  const rox = background ? 0 : single("rox");
  if (rox === null) return invalid("rox");
  const roy = background ? 0 : single("roy");
  if (roy === null) return invalid("roy");
  const roz = background ? 0 : single("roz");
  if (roz === null) return invalid("roz");
  const duration = background ? 0 : single("duration");
  if (duration === null) return invalid("duration");
  const flip = int("flip");
  if (flip === null) return invalid("flip");
  const xto = int("xto", -1);
  if (xto === null) return invalid("xto");
  const yto = int("yto", -1);
  if (yto === null) return invalid("yto");
  // Both timings are read even if _EffectMove (0x184245370) will be false.
  const moveDelay = single("movedelay");
  if (moveDelay === null) return invalid("movedelay");
  const moveTime = single("movetime");
  if (moveTime === null) return invalid("movetime");

  const url = battleEffectUrl(name, kind);
  if (!url)
    return { type: "unsupported_visual", detail: name || "missing name" };
  const move =
    xto !== -1 && yto !== -1
      ? {
          x: xto,
          y: yto,
          delay: Math.max(0, moveDelay),
          duration: Math.max(0, moveTime),
        }
      : undefined;
  return {
    type: "show",
    input: {
      kind,
      layer,
      url,
      move,
      x,
      y,
      rotationX: rox + (flip === 2 ? 180 : 0),
      rotationY: roy + (flip === 1 ? 180 : 0),
      rotationZ: roz,
      fade,
      fadeMs: fade ? fadeMs : 0,
      delayMs: Math.max(0, delay * 1000),
      durationMs: duration * 1000,
    },
  };
}
