import { parseCommandArgs, convertStoryParameter } from "./commandArgs";
import {
  boxedParamString,
  exactArg,
  readBooleanParam,
  readStringParam,
  tryParseEnum,
} from "./commandParams";

import type {
  ParsedCommandLine,
  ParsedLine,
  StoryCommandArgs,
  StoryMetadata,
} from "./types";

/**
 * Native provenance: `Torappu.AVG.AVGParser.cctor` and
 * `Torappu.AVG.AVGParser._ParseCommand`.
 *
 * Ports the command-tag shape and lower-cased command names. Parameter keys
 * deliberately retain source case, matching the native parameter dictionary.
 *
 */
// RegexOptions.ECMAScript (0x184293390) limits \s on the shell only.
const commandRegex =
  /^\[[\t-\r ]*(?:([^\n]*?)\(([^\n]*)\)|(?:([.|\w]*)|([^\n]*)))[\t-\r ]*\][\t-\r ]*([^\n]*)/;
// Param keys are case-sensitive in the native dictionary, so `[Name="X"]` is a
// dialog line whose `name` lookup misses -- it renders without a speaker rather
// than treating X as one.
const dialogueInnerRegex = /^name\s*=\s*"(?:\\[^\n]|[^"\\])*"$/;

/** Preprocessing must ignore rejected commands while preserving line indices. */
export function isValidCommand<Name extends string>(
  line: ParsedLine | undefined,
  command: Name,
): line is ParsedCommandLine & { command: Name; argsInvalid?: never } {
  return (
    line?.kind === "command" && !line.argsInvalid && line.command === command
  );
}

export function parseLine(raw: string, lineNumber = 1): ParsedLine {
  const match = raw.match(commandRegex);
  if (match) {
    const parenthesizedName = match[1];
    const parenthesizedArgs = match[2];
    const bareName = match[3];
    const bareFallback = match[4];
    const content = match[5] ?? "";
    const args = parseCommandArgs(parenthesizedArgs ?? bareFallback ?? "");

    if (
      bareFallback &&
      args &&
      Object.hasOwn(args, "name") &&
      dialogueInnerRegex.test(bareFallback.trim())
    ) {
      return {
        kind: "dialogue",
        lineNumber,
        raw,
        speaker: boxedParamString(exactArg(args, "name")),
        text: content,
      };
    }

    // _ParseCommand (PC 2801 @ 0x1842928C0) lowercases the capture as is,
    // including spaces before "(". Unnamed tags such as [imagegroup=...]
    // use the "dialog" executor.
    const command = (bareName || parenthesizedName || "dialog").toLowerCase();
    return {
      args: args ?? {},
      ...(args === undefined ? { argsInvalid: true as const } : {}),
      ...(args === null ? { argsNull: true as const } : {}),
      command,
      content,
      kind: "command",
      lineNumber,
      paramPresent: parenthesizedArgs !== undefined || Boolean(bareFallback),
      raw,
      trailingText: content,
    };
  }

  return {
    kind: "narration",
    lineNumber,
    raw,
    text: raw,
  };
}

interface LogicalLine {
  lineNumber: number;
  raw: string;
}

/**
 * Native provenance: `Torappu.AVG.AVGParser._ReadNextBlock` and
 * `Torappu.AVG.AVGParser.TryParse(string, List<Command>)`.
 *
 * Ports backslash continuation, comment/blank-line filtering, and physical
 * first-line numbering. The web parser intentionally keeps its own lightweight
 * argument parser rather than embedding Json.NET's complete error surface.
 *
 */
function logicalLines(source: string | readonly string[]): LogicalLine[] {
  const physicalLines =
    typeof source === "string"
      ? source.replace(/\r\n?/g, "\n").split("\n")
      : [...source];
  const output: LogicalLine[] = [];

  for (let index = 0; index < physicalLines.length; index += 1) {
    const lineNumber = index + 1;
    let raw = physicalLines[index] ?? "";
    while (raw.endsWith("\\") && index + 1 < physicalLines.length) {
      raw = raw.slice(0, -1) + (physicalLines[index + 1] ?? "");
      index += 1;
    }
    if (!raw || /^\s+$/.test(raw) || /^\s*\/\//.test(raw)) continue;
    output.push({ lineNumber, raw });
  }
  return output;
}

type StoryVariables = Readonly<Record<string, unknown>>;

// Only clip names get the wiki's case-insensitive alias fallback. Channel,
// volume, and other arguments use the native dictionary exactly once.
function isAudioResource(command: string, key: string): boolean {
  return (
    (key === "key" &&
      (command === "playsound" ||
        command === "stopsound" ||
        command === "playmusic")) ||
    (key === "intro" && command === "playmusic")
  );
}

/** AVGParser._ParseCommand / AVGVariableConfig.Convert (2801 @ 0x18425CCF0).
 * Substitute only top-level strings. Logs may receive either raw lines or an
 * already resolved script, so never reinterpret the result as another key.
 */
export function resolveStoryLine(
  line: ParsedLine,
  variables?: StoryVariables,
  audioAliases?: StoryVariables,
): ParsedLine {
  if (!variables || line.kind === "narration" || line.variablesResolved)
    return line;
  if (line.kind === "dialogue") {
    if (!line.speaker.startsWith("$")) return line;
    const speaker = convertStoryParameter(line.speaker, variables, "exact");
    // Preserve the present null for the typed getter in DialogPanel.
    if (speaker === null)
      return {
        args: { name: null },
        command: "dialog",
        content: line.text,
        kind: "command",
        lineNumber: line.lineNumber,
        paramPresent: true,
        raw: line.raw,
        trailingText: line.text,
        variablesResolved: true,
      };
    return {
      ...line,
      variablesResolved: true,
      speaker: boxedParamString(speaker),
    };
  }
  let args: StoryCommandArgs | undefined;
  for (const [key, value] of Object.entries(line.args)) {
    if (typeof value !== "string" || !value.startsWith("$")) continue;
    args ??= { ...line.args };
    const alias =
      isAudioResource(line.command, key) &&
      !Object.hasOwn(variables, value.slice(1));
    args[key] =
      (alias
        ? convertStoryParameter(value, audioAliases, "folded")
        : convertStoryParameter(value, variables)) ?? null;
  }
  return args ? { ...line, args, variablesResolved: true } : line;
}

export function parseScript(
  source: string | readonly string[],
  variables?: StoryVariables,
  audioAliases?: StoryVariables,
): ParsedLine[] {
  const sourceLines = logicalLines(source);
  const lines = sourceLines.map((line) =>
    resolveStoryLine(
      parseLine(line.raw, line.lineNumber),
      variables,
      audioAliases,
    ),
  );
  const last = lines.at(-1);
  // AVGParser._AppendEndTip (PC 2801 @ 0x184292730) exempts both terminal
  // commands. Empty scripts still receive the blocking endtip.
  if (!isValidCommand(last, "endtip") && !isValidCommand(last, "gotopage")) {
    const lineNumber = sourceLines.at(-1)?.lineNumber ?? 1;
    // AVGUtils.GenerateEndtipCommand (0x18425A390) leaves content null and
    // lineNumber at 0. Web diagnostics use the last source line.
    lines.push({
      args: { block: true },
      command: "endtip",
      content: "",
      kind: "command",
      lineNumber,
      paramPresent: true,
      raw: "[endtip(block=true)]",
      trailingText: "",
    });
  }
  return lines;
}

// Native provenance: `Torappu.AVG.AVGController.FitMode` and
// `Torappu.UI.CharacterSortType` member values. HEADER parses both fields
// through `DotNetExtensionMethods.GetEnum<T>` ->
// `Enum.Parse(typeof(T), s, ignoreCase: true)`, which resolves purely numeric
// literals by enum *value*: `fit_mode=1` is BLACK_MASK and `char_sort_type = 5`
// is BY_GAIN_TIME_DOWN. The bare-number form really occurs in guide stories
// (e.g. obt/guide/l0-6/0_upgrade_skill.txt:1).
enum FitMode {
  DEFAULT = 0,
  BLACK_MASK = 1,
}

enum CharacterSortType {
  BY_LEVEL_UP = 0,
  BY_LEVEL_DOWN = 1,
  BY_RARITY_UP = 2,
  BY_RARITY_DOWN = 3,
  BY_GAIN_TIME_UP = 4,
  BY_GAIN_TIME_DOWN = 5,
  BY_NAME_UP = 6,
  BY_NAME_DOWN = 7,
  BY_COST_UP = 8,
  BY_COST_DOWN = 9,
  BY_HP_UP = 10,
  BY_HP_DOWN = 11,
  BY_ATK_UP = 12,
  BY_ATK_DOWN = 13,
  BY_DEF_UP = 14,
  BY_DEF_DOWN = 15,
  BY_RES_UP = 16,
  BY_RES_DOWN = 17,
  BY_FAVOR_UP = 18,
  BY_FAVOR_DOWN = 19,
  BY_RESPAWN_UP = 20,
  BY_RESPAWN_DOWN = 21,
  BY_BLOCKNUM_UP = 22,
  BY_BLOCKNUM_DOWN = 23,
  BY_ATKSPEED_UP = 24,
  BY_ATKSPEED_DOWN = 25,
  BY_HANDBOOKSTAGE_UP = 26,
  BY_HANDBOOKSTAGE_DOWN = 27,
}

export function parseStory(
  source: string | readonly string[],
  variables?: StoryVariables,
  audioAliases?: StoryVariables,
): {
  lines: ParsedLine[];
  metadata: StoryMetadata;
} {
  const lines = parseScript(source, variables, audioAliases);
  const first = lines[0];
  const header = isValidCommand(first, "header") ? first : undefined;
  try {
    return { lines, metadata: readMetadata(header) };
  } catch (error) {
    if (!header || !(error instanceof TypeError)) throw error;
    lines[0] = { ...header, argsInvalid: true, argsError: error.message };
    return { lines, metadata: readMetadata() };
  }
}

function readMetadata(header?: ParsedCommandLine): StoryMetadata {
  const args = header?.args ?? {};
  const flag = (key: string) =>
    header ? readBooleanParam(header, key) : undefined;
  // AVGParser.TryParse (2801 @ 0x184291B00) reads the story key and flags
  // in this order. The first failed conversion invalidates the whole header.
  const id = header ? readStringParam(header, "key") : "";
  const isTutorial = flag("is_tutorial") ?? false;
  const isSkippable = flag("is_skippable") ?? !isTutorial;
  const isVideoOnly = flag("is_video_only") ?? false;
  const isAutoable = flag("is_autoable") ?? (!isTutorial && !isVideoOnly);
  const denyAutoSwitchScene = flag("deny_auto_switch_scene") ?? false;
  const dontClearGameObjectPoolOnStart =
    flag("dont_clear_gameobjectpool_onstart") ?? false;
  // Native provenance: `GetEnum<FitMode>(header.param, "fit_mode", DEFAULT,
  // ignoreCase: true)` and `GetEnum<CharacterSortType>(header.param,
  // "char_sort_type", BY_GAIN_TIME_DOWN, true)` in `AVGParser.TryParse(String,
  // StoryParam, Story&)` -- numeric literals resolve by enum value and
  // unparseable values fall back to the default.
  const fitMode = tryParseEnum(
    boxedParamString(exactArg(args, "fit_mode")),
    FitMode,
    true,
  );
  const sortType = tryParseEnum(
    boxedParamString(exactArg(args, "char_sort_type")),
    CharacterSortType,
    true,
  );
  return {
    args,
    // The metadata view exposes a name, so unnamed sort ordinals use its default.
    characterSortType:
      CharacterSortType[sortType ?? CharacterSortType.BY_GAIN_TIME_DOWN] ??
      "BY_GAIN_TIME_DOWN",
    denyAutoSwitchScene,
    dontClearGameObjectPoolOnStart,
    fitMode: fitMode === FitMode.BLACK_MASK ? "BLACK_MASK" : "DEFAULT",
    id,
    isAutoable,
    isSkippable,
    isTutorial,
    isVideoOnly,
    title: header?.content ?? "",
  };
}
