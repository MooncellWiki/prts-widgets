import {
  STORY_HEIGHT,
  STORY_WIDTH,
  type InterludeElementType,
  type OverlayTextLayout,
  type ParsedCommandLine,
  type StickerTweenInput,
  type StoryCommandArgs,
  type StoryCommandScalar,
  type StoryCommandValue,
  type TimerClearInput,
  type TimerStickerInput,
} from "./types";

/**
 * `AVGTypeWriterText.originDelay` of the dialogue / sticker typewriter assets
 * (0.04s). Commands that take a `delay` ratio scale the global
 * typeWriterDelay by `delay / originDelay`.
 */
export const TYPE_WRITER_ORIGIN_DELAY_MS = 40;

// PC 2801 DotNetExtensionMethods.GetString/GetBool/GetFloat/GetInt require
// a dictionary. Command.TryGetParam and Effect's clear branch accept null.
export function skipNullArgs(
  line: ParsedCommandLine,
  warn: (detail: string, line: ParsedCommandLine) => void,
): boolean {
  if (!line.argsNull) return false;
  warn(`Invalid ${line.command} arguments: null dictionary.`, line);
  return true;
}

const INT32_MIN = -2_147_483_648;
const INT32_MAX = 2_147_483_647;
const FLOAT_ZERO_TOLERANCE = Math.fround(1e-5);

// ConvertUtils.Int64TryParse (0x1862C07B0) checks the original decimal
// digits. Adjacent integers can have the same Number representation.
export function fitsInt64(token: string): boolean {
  const negative = token.startsWith("-");
  const digits = negative ? token.slice(1) : token;
  const limit = negative ? "9223372036854775808" : "9223372036854775807";
  return (
    digits.length < limit.length ||
    (digits.length === limit.length && digits <= limit)
  );
}

export function isCommandScalar(value: unknown): value is StoryCommandScalar {
  return (
    value === null ||
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "bigint" ||
    typeof value === "boolean"
  );
}

export function isValuesWrapper(
  value: unknown,
): value is { readonly $values: StoryCommandScalar } {
  return (
    value !== null &&
    typeof value === "object" &&
    "$values" in value &&
    Object.hasOwn(value, "$values") &&
    isCommandScalar(value.$values)
  );
}

/** Exact-key parameter lookup (no case folding), as `Command.TryGetParam`. */
export function exactArg(
  args: StoryCommandArgs,
  key: string,
): StoryCommandValue | undefined {
  return Object.prototype.hasOwnProperty.call(args, key)
    ? args[key]
    : undefined;
}

/** `System.Number.IsWhite` accepts space and the ASCII characters 0x09–0x0D. */
function isDotNetWhite(text: string, at: number): boolean {
  const code = text.codePointAt(at) ?? -1;
  return code === 0x20 || (code >= 0x09 && code <= 0x0d);
}

/** Number.TryParseInt32IntegerStyle (2791 @ 0x186126910), before the range check. */
function parseInteger(text: string): number | null {
  let i = 0;
  while (i < text.length && isDotNetWhite(text, i)) i++;

  let negative = false;
  if (text[i] === "+" || text[i] === "-") {
    negative = text[i] === "-";
    i++;
  }

  const digitsStart = i;
  while (i < text.length && text[i]! >= "0" && text[i]! <= "9") i++;
  if (i === digitsStart) return null;

  const magnitude = Number(text.slice(digitsStart, i));

  while (i < text.length && isDotNetWhite(text, i)) i++;
  // Number.TrailingZeros accepts a suffix consisting entirely of NULs.
  while (text[i] === "\0") i++;
  if (i !== text.length) return null;

  return negative && magnitude !== 0 ? -magnitude : magnitude;
}

function inInt32Range(value: number): boolean {
  return value >= INT32_MIN && value <= INT32_MAX;
}

/** System.Int32.TryParse with NumberStyles.Integer. */
export function tryParseInt32(text: string): number | null {
  const value = parseInteger(text);
  return value !== null && inInt32Range(value) ? value : null;
}

const dotNetWhitespace = /\p{White_Space}/u;

export function trimDotNetWhitespace(text: string): string {
  let start = 0;
  let end = text.length;
  while (start < end && dotNetWhitespace.test(text[start]!)) start++;
  while (end > start && dotNetWhitespace.test(text[end - 1]!)) end--;
  return text.slice(start, end);
}

type EnumMembers = Readonly<Record<string, number | string>>;

// The AVG enum identifiers are ASCII. 2791 OrdinalIgnoreCase uppercases
// individual UTF-16 chars and its invariant table maps only a-z into A-Z.
function foldEnumName(name: string): string {
  return name.replace(/[a-z]/g, (letter) => letter.toUpperCase());
}

function enumMemberValue(
  members: EnumMembers,
  name: string,
  ignoreCase: boolean,
): number | null {
  if (ignoreCase) {
    const folded = foldEnumName(name);
    let first: number | null = null;
    for (const [key, value] of Object.entries(members)) {
      if (typeof value !== "number" || foldEnumName(key) !== folded) continue;
      // GetCachedValuesAndNames orders names by unsigned enum value.
      if (first === null || value >>> 0 < first >>> 0) first = value;
    }
    return first;
  }
  const value = Object.hasOwn(members, name) ? members[name] : undefined;
  return typeof value === "number" ? value : null;
}

/**
 * System.Enum.TryParseEnum (2791 @ 0x18615E0A0) for the Int32-backed AVG enums.
 * GetEnum<T> (@ 0x1846BAC50) supplies the caller's default on failure.
 */
export function tryParseEnum(
  raw: string | null | undefined,
  members: EnumMembers,
  ignoreCase = false,
): number | null {
  if (raw == null) return null;
  const text = trimDotNetWhitespace(raw);
  if (!text) return null;
  // Convert.ChangeType falls through to names on FormatException only.
  // An unnamed integer succeeds, and OverflowException ends the parse.
  if (/^[-+\p{Decimal_Number}]/u.test(text[0]!)) {
    const ordinal = parseInteger(text);
    if (ordinal !== null) return inInt32Range(ordinal) ? ordinal : null;
  }

  let result = 0;
  for (const member of text.split(",")) {
    const value = enumMemberValue(
      members,
      trimDotNetWhitespace(member),
      ignoreCase,
    );
    if (value === null) return null;
    result |= value;
  }
  return result;
}

/**
 * Native port: `Command.GetOrDefault<float>` (2.7.71 `Command.TryGetParam`
 * VA 0x183EF3950) and `DotNetExtensionMethods.GetFloat` (VA 0x1862F7660)
 * both run the JSON-boxed parameter value through `System.Convert.ToSingle`
 * — `true`/`false` convert to 1/0 and exponent-notation strings ("1e2")
 * parse like any JSON number. A trailing decimal point is a number too:
 * `AVGParser._ParseCommand` deserializes the parameters with Newtonsoft,
 * whose `JsonTextReader.ParseNumber` hands an unquoted `afrom = 0.` to
 * `Double.TryParse(NumberStyles.Float)`, so corpus lines such as
 * level_main_15-01_end.txt:742 read 0, not the fallback. Values double.Parse
 * rejects (e.g. "abc") throw FormatException in native; `undefined` (the
 * caller's fallback) is kept here instead of breaking playback.
 */
export function toOptionalNumber(value: unknown): number | undefined {
  if (isValuesWrapper(value)) value = value.$values;
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "bigint") return Number(value);
  if (typeof value === "boolean") return value ? 1 : 0;
  if (
    typeof value === "string" &&
    /^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/.test(value.trim())
  )
    return Number(value);
  return undefined;
}

/** A literal duration above the 2791 MathUtil.LE(seconds, 0) tolerance (@ 0x186945C90). */
export function hasTweenDuration(seconds: number): boolean {
  return Math.fround(seconds) > FLOAT_ZERO_TOLERANCE;
}

/** 2791 MathUtil.IsZero(float) @ 0x186945A80. */
export function isZeroFloat(value: number): boolean {
  return Math.abs(Math.fround(value)) <= FLOAT_ZERO_TOLERANCE;
}

/** 2791 MathUtil.GE(float, 0) @ 0x186945130. */
export function isNonNegativeFloat(value: number): boolean {
  return Math.fround(value) >= -FLOAT_ZERO_TOLERANCE;
}

export function toNumber(value: unknown, fallback = 0): number {
  return toOptionalNumber(value) ?? fallback;
}

/** Numeric conversion used by `System.Convert.ToInt32(double)`. */
export function roundHalfToEven(value: number): number {
  const floor = Math.floor(value);
  const fraction = value - floor;
  if (fraction < 0.5) return floor;
  if (fraction > 0.5) return floor + 1;
  return floor % 2 === 0 ? floor : floor + 1;
}

/**
 * Convert.ToInt32 for boxed command values. Returns null on conversion failure.
 */
export function tryConvertToInt32(
  value: StoryCommandValue | undefined,
): number | null {
  if (isValuesWrapper(value)) value = value.$values ?? undefined;
  if (typeof value === "string") return tryParseInt32(value);
  const integer =
    typeof value === "number" ? roundHalfToEven(value) : Number(value);
  return inInt32Range(integer) ? integer : null;
}

// The client sets InvariantCulture in _InitAPPDefaultCulture (2791).
// Convert.ToSingle uses Single.Parse with group separators for strings.
function parseSingleInput(value: StoryCommandValue): number | null {
  if (isValuesWrapper(value)) {
    if (value.$values == null) return null;
    value = value.$values;
  }
  if (typeof value !== "string") return Number(value);

  // Number.ParseSingle (0x18621F410) trims ASCII space and permits
  // trailing NULs only after the numeric input, including wrapped strings.
  let start = 0;
  let end = value.length;
  while (start < end && isDotNetWhite(value, start)) start++;
  while (end > start && value[end - 1] === "\0") end--;
  while (end > start && isDotNetWhite(value, end - 1)) end--;
  const text = value.slice(start, end);
  if (!/^[+-]?(?:\d[\d,]*(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(text)) {
    // ParseSingle uses a separate trimmed span for non-numeric symbols.
    const symbol = trimDotNetWhitespace(value);
    if (symbol === "NaN" || symbol === "Infinity" || symbol === "-Infinity")
      return Number(symbol);
    return null;
  }

  const parsed = Number(text.replaceAll(",", ""));
  return Number.isFinite(Math.fround(parsed)) ? parsed : null;
}

/** Convert.ToSingle for boxed command values. */
export function tryConvertToSingle(value: StoryCommandValue): number | null {
  const parsed = parseSingleInput(value);
  return parsed === null ? null : Math.fround(parsed);
}

/**
 * Uses Convert.ToSingle input syntax while keeping Web frame timing at
 * JavaScript precision. Missing and invalid values use the caller's default.
 */
export function getFiniteFloat(
  args: StoryCommandArgs,
  key: string,
): number | undefined {
  const value = exactArg(args, key);
  if (value === undefined) return undefined;
  const parsed = parseSingleInput(value);
  return parsed !== null && Number.isFinite(Math.fround(parsed))
    ? parsed
    : undefined;
}

/** Strict Single input with unrounded seconds for Web timers. */
export function readTimingParam(
  line: ParsedCommandLine,
  key: string,
): number | undefined {
  const value = exactArg(line.args, key);
  if (value === undefined) return undefined;
  const seconds = getFiniteFloat(line.args, key);
  if (seconds === undefined)
    throw new RangeError(
      `Invalid ${line.command} ${key}=${describeParam(value)}. Expected Single.`,
    );
  return seconds;
}

export function toBoolean(value: unknown, fallback = false): boolean {
  if (isValuesWrapper(value)) value = value.$values;
  if (typeof value === "boolean") return value;
  if (typeof value === "string") {
    if (value === "true") return true;
    if (value === "false") return false;
  }
  return fallback;
}

/** GetBool / Command.TryGetParam<bool> (2791) use Convert.ToBoolean. */
export function getBool(args: StoryCommandArgs, key: string): boolean {
  return tryConvertToBoolean(exactArg(args, key)) ?? false;
}

export function tryConvertToBoolean(
  value: StoryCommandValue | undefined,
): boolean | undefined {
  // An explicit null converts to false. An empty $values slot fails conversion.
  if (isValuesWrapper(value)) value = value.$values ?? undefined;
  if (typeof value === "number") return value !== 0;
  if (typeof value === "bigint") return Boolean(value);
  if (typeof value === "string") {
    const match =
      /^[\p{White_Space}\0]*(true|false)[\p{White_Space}\0]*$/u.exec(
        value.toLowerCase(),
      );
    return match ? match[1] === "true" : undefined;
  }
  return value === undefined ? undefined : value === true;
}

export function toString(value: unknown, fallback = ""): string {
  if (isValuesWrapper(value)) return boxedParamString(value.$values);
  if (typeof value === "string") return value;
  if (
    typeof value === "number" ||
    typeof value === "bigint" ||
    typeof value === "boolean"
  )
    return String(value);
  return fallback;
}

/** Quote strings in conversion errors. JSON.stringify cannot encode bigint. */
export function describeParam(value: StoryCommandValue): string {
  if (isValuesWrapper(value))
    return value.$values === null
      ? "{$values:undefined}"
      : describeParam(value.$values);
  return typeof value === "bigint" ||
    (typeof value === "number" && !Number.isFinite(value))
    ? String(value)
    : JSON.stringify(value);
}

/** Missing is distinct from a failed Command.TryGetParam<Boolean> (0x18425E8D0). */
export function readBooleanParam(
  line: ParsedCommandLine,
  key: string,
): boolean | undefined {
  const value = exactArg(line.args, key);
  if (value === undefined) return undefined;
  const result = tryConvertToBoolean(value);
  if (result === undefined)
    throw new TypeError(
      `Invalid ${line.command} ${key}=${describeParam(value)}. Expected Boolean.`,
    );
  return result;
}

// AVGTheaterLabel._ExecuteTheaterNode (2801 @ 0x18427D1D0).
// GetOrDefault<bool> defaults only when the key is missing.
export function readTheaterMode(line: ParsedCommandLine): boolean {
  const mode = exactArg(line.args, "mode");
  if (mode === undefined) return true;
  const active = tryConvertToBoolean(mode);
  if (active === undefined) throw new TypeError("theater: invalid mode");
  return active;
}

/** 2791 Command.TryGetParam (0x18419AF30 / 0x18419B2B0) propagates conversion errors. */
export function readNumericParam(
  line: ParsedCommandLine,
  key: string,
  type: "Int32" | "Single" = "Single",
): number | undefined {
  const value = exactArg(line.args, key);
  if (value === undefined) return undefined;
  const number =
    type === "Int32" ? tryConvertToInt32(value) : tryConvertToSingle(value);
  if (number === null)
    throw new RangeError(
      `Invalid ${line.command} ${key}=${describeParam(value)}. Expected ${type}.`,
    );
  return number;
}

// Double.ToString on PC 2801 uses 15 significant digits (0x186218E40)
// and switches to signed exponents outside [-4, 14] (0x1862197B0).
// The parser keeps Int64 values of this magnitude as bigint.
const DOUBLE_PRECISION = 15;
export const DOUBLE_EXPONENT_THRESHOLD = 10 ** DOUBLE_PRECISION;

/** GetString / Command.TryGetParam<string> (2801 @ 0x18425E7E0). */
export function boxedParamString(value: unknown): string {
  if (typeof value === "boolean") return value ? "True" : "False";
  if (
    typeof value !== "number" ||
    !Number.isFinite(value) ||
    (Number.isInteger(value) && Math.abs(value) < DOUBLE_EXPONENT_THRESHOLD)
  )
    return toString(value);
  const rounded = value.toExponential(DOUBLE_PRECISION - 1);
  const [mantissa, power] = rounded.split("e");
  const exponent = Number(power);
  if (exponent >= -4 && exponent < DOUBLE_PRECISION)
    return String(Number(rounded));
  const sign = exponent < 0 ? "-" : "+";
  return `${Number(mantissa)}E${sign}${String(Math.abs(exponent)).padStart(2, "0")}`;
}

/** _GenCutinType (2801 @ 0x184263CB0) also recognizes three string aliases. */
export function parseInterludeType(value: unknown): InterludeElementType {
  const raw = boxedParamString(value);
  if (raw === "uichar") return 1;
  if (raw === "bg") return 2;
  if (raw === "char") return 3;
  return tryParseInt32(raw) ?? 0;
}

/** AVGBlockerPanel._ExecuteBlocker (2801 @ 0x1842483A0). */
export function blockerStyle(args: StoryCommandArgs) {
  const style = boxedParamString(exactArg(args, "style"));
  return style === "slider" || style === "verticalslider" ? style : "default";
}

// Command.TryGetParam<string> (2801 @ 0x18425E7E0) calls ToString on a
// present box. Only missing keys (including a null root) take the default.
export function readStringParam(line: ParsedCommandLine, key: string): string {
  const value = exactArg(line.args, key);
  if (value === null)
    throw new TypeError(
      `Invalid ${line.command} ${key}=null. Expected String.`,
    );
  return boxedParamString(value);
}

/** DialogPanel._ExecuteMultiline (2801 @ 0x18428E100), before AppendText. */
export function readMultilineParams(line: ParsedCommandLine) {
  const speaker = readStringParam(line, "name");
  const delay = readTimingParam(line, "delay");
  const end = readBooleanParam(line, "end") ?? false;
  return { speaker, delay, end };
}

// AVGUtils.GenVec (0x18425A170) requires exactly two Single values.
export function parseVector2(value: string): { x: number; y: number } {
  const parts = value.split(",");
  if (parts.length === 2) {
    const x = tryConvertToSingle(parts[0]!);
    const y = tryConvertToSingle(parts[1]!);
    if (x !== null && y !== null) return { x, y };
  }
  return { x: 0, y: 0 };
}

// StickerPanel._GenParam and SubtitlePanel._ExecuteSubtitle both read
// the entire layout before testing coordinates or touching the view.
export function readOverlayLayout(line: ParsedCommandLine) {
  const x = readNumericParam(line, "x") ?? 0;
  const y = readNumericParam(line, "y") ?? 0;
  const width = readNumericParam(line, "width") ?? STORY_WIDTH;
  const sizePx = readNumericParam(line, "size", "Int32") ?? 24;
  // AVGStickerTextView.RenderSticker and SubtitlePanel._ExecuteSubtitle
  // (2801 @ 0x184309710 / 0x1842A8E80) use ordinal equality.
  const raw = readStringParam(line, "alignment");
  const alignment: OverlayTextLayout["alignment"] =
    raw === "center" || raw === "right" ? raw : "left";
  return { x, y, widthPx: Math.min(width, STORY_WIDTH - x), sizePx, alignment };
}

export function isOverlayVisible({ x, y }: OverlayTextLayout): boolean {
  return x >= 0 && x <= STORY_WIDTH && y >= 0 && y <= STORY_HEIGHT;
}

// StickerPanel._ExecuteSticker / _GenParam (2801 @ 0x1842A6E10 / 0x1842A7620).
// Existing slots append or hide without reading a new layout.
export function readStickerAction(
  line: ParsedCommandLine,
  slots: Pick<ReadonlySet<string>, "has">,
  translate: (raw: string) => string,
) {
  const raw = readStringParam(line, "text");
  const id = readStringParam(line, "id");
  const multi = readBooleanParam(line, "multi") ?? false;
  const duration = readTimingParam(line, "duration") ?? -1;
  if (!id) return { kind: "missingId" } as const;
  const existing = slots.has(id);
  const block = readBooleanParam(line, "block") ?? !existing;
  if (existing && !multi) return { kind: "hide", id, duration, block } as const;
  const text = translate(raw);
  if (existing) return { kind: "append", id, text, block } as const;
  const layout = readOverlayLayout(line);
  const delay = readTimingParam(line, "delay") ?? 1;
  if (!text || !isOverlayVisible(layout)) return { kind: "ignore" } as const;
  return {
    kind: "show",
    id,
    text,
    multi,
    duration,
    block,
    layout,
    delay,
  } as const;
}

// StickerPanel._ExecuteStickerTween (2801 @ 0x1842A69A0) only reads flags
// and tween groups after finding the target in the active slot dictionary.
export function readStickerTweenParams(
  line: ParsedCommandLine,
  slots: Pick<ReadonlySet<string>, "has">,
) {
  const id = readStringParam(line, "id");
  if (!id || !slots.has(id)) return;
  const isend = readBooleanParam(line, "isend") ?? false;
  const join = readBooleanParam(line, "join") ?? false;
  const block = readBooleanParam(line, "block") ?? false;

  // CommandParser reads *from and *duration only for groups with *to.
  const durationMs = (key: string) =>
    Math.max(0, (readTimingParam(line, key) ?? 0) * 1000);
  const scalarGroup = (prefix: "a" | "r" | "s") => {
    const to = readNumericParam(line, `${prefix}to`);
    if (to === undefined) return undefined;
    const from = readNumericParam(line, `${prefix}from`) ?? 0;
    return { from, to, durationMs: durationMs(`${prefix}duration`) };
  };
  const tween: StickerTweenInput = { id, isend, join };
  // ParseAnchorPosParam (0x1842C2720) uses strings. GenVec defaults
  // invalid pairs to zero after the string reads succeed.
  if (exactArg(line.args, "pto") !== undefined) {
    const to = readStringParam(line, "pto");
    const from = readStringParam(line, "pfrom");
    tween.position = {
      durationMs: durationMs("pduration"),
      from: parseVector2(from),
      to: parseVector2(to),
    };
  }
  // ParseRotateParam / ParseAlphaParam / ParseScaleParam
  // (0x1842C2AD0 / 0x1842C2600 / 0x1842C2C60) use Single.
  const rotation = scalarGroup("r");
  const alpha = scalarGroup("a");
  const scale = scalarGroup("s");
  if (rotation) tween.rotation = rotation;
  if (alpha) tween.alpha = alpha;
  if (scale) tween.scale = scale;
  return { block, tween };
}

// StickerPanel._ExcuteTimerSticker (2801 @ 0x1842A6470) ignores id/text/block.
export function readTimerStickerParams(
  line: ParsedCommandLine,
): TimerStickerInput {
  return {
    limitSeconds: readNumericParam(line, "time", "Int32"),
    x: readNumericParam(line, "x") ?? 0,
    y: readNumericParam(line, "y") ?? 0,
    widthPx: readNumericParam(line, "width") ?? 1280,
    sizePx: readNumericParam(line, "size", "Int32") ?? 24,
    durationMs: (readNumericParam(line, "duration") ?? 1) * 1000,
    fromAlpha: readNumericParam(line, "afrom") ?? 0,
    toAlpha: readNumericParam(line, "ato") ?? 1,
  };
}

// StickerPanel._ExcuteTimerClier (2801 @ 0x1842A6310) reads duration
// even when the single reusable timer slot has not been created yet.
export function readTimerClearParams(line: ParsedCommandLine): TimerClearInput {
  return {
    durationMs: Math.max(
      0,
      (readNumericParam(line, "duration") ?? 0.13) * 1000,
    ),
  };
}
