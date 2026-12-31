import { parseCommandArgs } from "./commandArgs";
import { boxedParamString, exactArg, tryParseEnum } from "./commandParams";

import type {
  ParsedCommandLine,
  ParsedLine,
  StoryCommandArgs,
  StoryCommandValue,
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
const commandRegex = /^\[\s*(?:(.*?)\((.*)\)|(?:([.|\w]*)|(.*)))\s*\]\s*(.*)/;
// Param keys are case-sensitive in the native dictionary, so `[Name="X"]` is a
// dialog line whose `name` lookup misses -- it renders without a speaker rather
// than treating X as one.
const dialogueInnerRegex = /^name\s*=\s*"(?:\\.|[^"\\])*"$/;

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
      typeof args?.name === "string" &&
      dialogueInnerRegex.test(bareFallback.trim())
    ) {
      return {
        kind: "dialogue",
        lineNumber,
        raw,
        speaker: args.name,
        text: content,
      };
    }

    // When neither the parenthesized nor the bare name group matches, _ParseCommand
    // falls back to the sentinel "dialog" -- the same key DialogPanel registers
    // _ExecuteDialog under. `[imagegroup=...]` and friends are dialog commands
    // carrying params, not unregistered commands.
    const command = (bareName || parenthesizedName || "dialog")
      .trim()
      .toLowerCase();
    if (command) {
      return {
        args: args ?? {},
        ...(args === null ? { argsInvalid: true as const } : {}),
        command,
        content,
        kind: "command",
        lineNumber,
        paramPresent: parenthesizedArgs !== undefined || Boolean(bareFallback),
        raw,
        trailingText: content,
      };
    }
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

export function parseScript(source: string | readonly string[]): ParsedLine[] {
  const sourceLines = logicalLines(source);
  const lines = sourceLines.map((line) => parseLine(line.raw, line.lineNumber));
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

function metadataValue(
  args: StoryCommandArgs,
  key: string,
): StoryCommandValue | undefined {
  return exactArg(args, key);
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

export function parseStory(source: string | readonly string[]): {
  lines: ParsedLine[];
  metadata: StoryMetadata;
} {
  const lines = parseScript(source);
  const first = lines[0];
  const header = isValidCommand(first, "header") ? first : undefined;
  // Native provenance: `GetEnum<FitMode>(header.param, "fit_mode", DEFAULT,
  // ignoreCase: true)` and `GetEnum<CharacterSortType>(header.param,
  // "char_sort_type", BY_GAIN_TIME_DOWN, true)` in `AVGParser.TryParse(String,
  // StoryParam, Story&)` -- numeric literals resolve by enum value and
  // unparseable values fall back to the default.
  const fitMode = tryParseEnum(
    boxedParamString(header ? exactArg(header.args, "fit_mode") : undefined),
    FitMode,
    true,
  );
  const sortType = tryParseEnum(
    boxedParamString(
      header ? exactArg(header.args, "char_sort_type") : undefined,
    ),
    CharacterSortType,
    true,
  );
  const isTutorial = metadataValue(header?.args ?? {}, "is_tutorial") === true;
  const isVideoOnly =
    metadataValue(header?.args ?? {}, "is_video_only") === true;
  const autoable = metadataValue(header?.args ?? {}, "is_autoable");
  const skippable = metadataValue(header?.args ?? {}, "is_skippable");
  return {
    lines,
    metadata: {
      args: header?.args ?? {},
      // The metadata view exposes a name, so unnamed sort ordinals use its default.
      characterSortType:
        CharacterSortType[sortType ?? CharacterSortType.BY_GAIN_TIME_DOWN] ??
        "BY_GAIN_TIME_DOWN",
      denyAutoSwitchScene:
        metadataValue(header?.args ?? {}, "deny_auto_switch_scene") === true,
      dontClearGameObjectPoolOnStart:
        metadataValue(
          header?.args ?? {},
          "dont_clear_gameobjectpool_onstart",
        ) === true,
      fitMode: fitMode === FitMode.BLACK_MASK ? "BLACK_MASK" : "DEFAULT",
      // Native provenance: `Torappu.AVG.AVGParser.TryParse(string, StoryParam,
      // out Story)`. Ports the HEADER-to-Story metadata mapping: the story id
      // comes from `key`, rather than the unrelated `id` parameter name.
      id: String(metadataValue(header?.args ?? {}, "key") ?? ""),
      isAutoable:
        typeof autoable === "boolean" ? autoable : !isTutorial && !isVideoOnly,
      isSkippable: typeof skippable === "boolean" ? skippable : !isTutorial,
      isTutorial,
      isVideoOnly,
      title: header?.content ?? "",
    },
  };
}
