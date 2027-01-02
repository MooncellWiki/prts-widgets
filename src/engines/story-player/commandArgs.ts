import {
  boxedParamString,
  DOUBLE_EXPONENT_THRESHOLD,
  fitsInt64,
  isCommandScalar,
  isValuesWrapper,
} from "./commandParams";

import type { StoryCommandArgs, StoryCommandValue } from "./types";

// AVGParser._ParseCommand (PC 2801 @ 0x184292DB9–0x184292DF6) runs this
// before Json.NET sees quotes or comments. Only a double quote not directly
// preceded by a backslash toggles the state, even inside a single-quoted string.
function replaceEqualSigns(raw: string): string {
  if (!raw.includes("=")) return raw;
  let inDoubleQuotes = false;
  return raw.replace(/["=]/g, (char, index: number) => {
    if (char === '"' && raw[index - 1] !== "\\")
      inDoubleQuotes = !inDoubleQuotes;
    return char === "=" && !inDoubleQuotes ? ":" : char;
  });
}

const escapes: Readonly<Record<string, string>> = {
  '"': '"',
  "'": "'",
  "/": "/",
  "\\": "\\",
  b: "\b",
  f: "\f",
  n: "\n",
  r: "\r",
  t: "\t",
};

// At 16 digits even an exactly representable integer can differ from a
// boxed Double.ToString("G15"). Keep Int64 decimal at the typed read.
function parseInt64(token: string): number | bigint | undefined {
  // Hex and leading-zero integers use signed Int64 conversion.
  if (/^0(?:x[\da-f]+|[0-7]+)$/i.test(token)) {
    const literal = /^0x/i.test(token) ? token : `0o${token.slice(1)}`;
    const number = Number(literal);
    if (number < DOUBLE_EXPONENT_THRESHOLD) return number;
    if (number > 2 ** 64 || typeof BigInt === "undefined") return undefined;
    const exact = BigInt(literal);
    if (exact !== BigInt.asUintN(64, exact)) return undefined;
    const signed = BigInt.asIntN(64, exact);
    return Math.abs(Number(signed)) < DOUBLE_EXPONENT_THRESHOLD
      ? Number(signed)
      : signed;
  }
  if (!/^-?\d+$/.test(token) || /^0\d/.test(token) || !fitsInt64(token))
    return undefined;
  const number = Number(token);
  if (Math.abs(number) < DOUBLE_EXPONENT_THRESHOLD) return number;
  return typeof BigInt === "undefined" ? undefined : BigInt(token);
}

// JsonTextReader.ParseValue / ParseNumber (2801 @ 0x1862B5670 / 0x1862B3600).
// Undefined is boxed as null. JS undefined signals an invalid token here.
function parseLiteral(token: string): StoryCommandValue | undefined {
  if (token === "true") return true;
  if (token === "false") return false;
  if (token === "null" || token === "undefined") return null;
  if (token === "NaN" || token === "Infinity" || token === "-Infinity")
    return Number(token);
  if (/^0x/i.test(token) || !/[.eE]/.test(token)) return parseInt64(token);
  if (/^0\d/.test(token)) return undefined;
  if (!/^-?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(token))
    return undefined;

  // NumberBufferToDouble (0x18621BED0) rejects infinite results. Explicit
  // Infinity and NaN tokens were handled separately above.
  const number = Number(token);
  return Number.isFinite(number) ? number : undefined;
}

const whitespace = /[\p{White_Space}\0]/u;
const identifierChar = /[\p{L}\p{Nd}_$]/u;
const literalEnd = /[\p{White_Space}\0,/\]}]/u;
const metadataKeys = new Set(["$id", "$type", "$ref", "$values"]);
const MAX_DEPTH = 64;

/**
 * AVGParser deserializes the whole body as Dictionary<string, object>.
 * Consume each value before looking for the next property. Only the outer
 * object writes to the command's argument dictionary.
 */
class ArgumentReader {
  private index = 0;

  private rootId?: string;

  constructor(private readonly text: string) {}

  // In avg/metadata.json each top-level table is itself a dictionary.
  // Its direct values have the same Object contract as command arguments.
  readTables(): Record<string, StoryCommandArgs> | undefined {
    const tables: Record<string, StoryCommandArgs> = Object.create(null);
    const result = this.readEntries(undefined, 0, undefined, tables);
    return result === true ? tables : undefined;
  }

  read(): StoryCommandArgs | null | undefined {
    const args: StoryCommandArgs = {};
    const result = this.readEntries(undefined, 0, args);
    if (result === null || result === undefined) return result;
    return args;
  }

  private skipWhitespace(): void {
    while (
      this.index < this.text.length &&
      whitespace.test(this.text[this.index])
    )
      this.index++;
  }

  // Report comments because a Comment token ends ReadMetadataProperties.
  private skipTrivia(): boolean {
    this.skipWhitespace();
    const start = this.index;
    while (this.text.startsWith("/*", this.index)) {
      const end = this.text.indexOf("*/", this.index + 2);
      if (end === -1) break; // Leave the unexpected slash for the caller.
      this.index = end + 2;
      this.skipWhitespace();
    }
    return this.index !== start;
  }

  // JsonTextReader.ReadStringIntoBuffer (0x1862B8D90) rejects unknown
  // escapes and replaces isolated UTF-16 surrogates with U+FFFD.
  private readString(): string | undefined {
    const quote = this.text[this.index++];
    let value = "";
    while (this.index < this.text.length) {
      const char = this.text[this.index++];
      if (char === quote) return value.replace(/\p{Cs}/gu, "\uFFFD");
      if (char !== "\\") {
        value += char;
        continue;
      }
      const escape = this.text[this.index++];
      if (escape === "u") {
        const hex = this.text.slice(this.index, this.index + 4);
        if (!/^[\da-f]{4}$/i.test(hex)) return undefined;
        value += String.fromCharCode(Number.parseInt(hex, 16));
        this.index += 4;
      } else {
        if (!Object.hasOwn(escapes, escape)) return undefined;
        value += escapes[escape];
      }
    }
    return undefined;
  }

  // ParseProperty / ValidIdentifierChar (0x1862B4AF0 / 0x1862BAA70).
  private readKey(): string | undefined {
    const first = this.text[this.index];
    if (first === '"' || first === "'") return this.readString();
    const start = this.index;
    while (
      this.index < this.text.length &&
      identifierChar.test(this.text[this.index])
    )
      this.index++;
    return this.index === start
      ? undefined
      : this.text.slice(start, this.index);
  }

  private readValue(depth: number): StoryCommandValue | undefined {
    const start = this.index;
    const first = this.text[start];
    if (first === '"' || first === "'") return this.readString();
    if (first === ",") return null;
    if (first === "{" || first === "[") {
      if (depth >= MAX_DEPTH) return undefined;
      this.index++;
      return this.readEntries(first === "{" ? "}" : "]", depth + 1);
    }
    while (
      this.index < this.text.length &&
      !literalEnd.test(this.text[this.index])
    )
      this.index++;
    return parseLiteral(this.text.slice(start, this.index));
  }

  // ReadMetadataProperties (0x1862F56A0) consumes the closing token after
  // resolving a string $ref or unwrapping $values. No extra property may follow.
  private finishWrapper(
    end: string | undefined,
    value: StoryCommandValue,
  ): StoryCommandValue | undefined {
    this.skipWhitespace();
    if (this.text[this.index] === ",") {
      this.index++;
      this.skipWhitespace();
    }
    if (this.text[this.index] !== end) return undefined;
    if (end !== undefined) this.index++;
    return value;
  }

  // undefined signals a parse error. null is a successful null reference.
  // The implicit root populates args and returns true for a dictionary.
  private readEntries(
    end: "}" | "]" | undefined,
    depth: number,
    args?: StoryCommandArgs,
    tables?: Record<string, StoryCommandArgs>,
  ): StoryCommandValue | undefined {
    const opening = this.index - 1;
    const object = end !== "]";
    // Metadata is only interpreted on the root and its direct object values.
    let metadata = object && depth <= 1;
    if (this.skipTrivia()) metadata = false;
    while (this.text[this.index] !== end) {
      let key: string | undefined;
      if (object) {
        key = this.readKey();
        if (key === undefined) return undefined;
        this.skipWhitespace();
        if (this.text[this.index++] !== ":") return undefined;
        metadata = metadata && metadataKeys.has(key);
        if (metadata) this.skipWhitespace();
        else this.skipTrivia();
      }
      const start = this.index;
      let value: StoryCommandValue | undefined;
      if (tables && key !== undefined && this.text[this.index] === "{") {
        this.index++;
        const table: StoryCommandArgs = {};
        this.rootId = undefined;
        value = this.readEntries("}", 0, table);
        if (value === true) tables[key] = table;
      } else {
        value = this.readValue(depth);
      }
      if (value === undefined) return undefined;
      if (metadata) {
        if (key === "$ref") {
          if (
            typeof value === "string" &&
            (this.text[start] === '"' || this.text[start] === "'")
          ) {
            // PopulateDictionary (0x1862F20F0) registers only the current
            // root before reading values. Avoid a cyclic JS object graph.
            const reference =
              depth === 1 && value === this.rootId
                ? "System.Collections.Generic.Dictionary`2[System.String,System.Object]"
                : null;
            return this.finishWrapper(end, reference);
          }
          if (!this.text.startsWith("null", start)) return undefined;
        } else if (key === "$values") {
          // An explicit null is a null reference. An empty slot or undefined
          // fails typed conversion. Wrapped strings are never variables.
          if (args || !isCommandScalar(value)) return undefined;
          if (value === null && this.text.startsWith("null", start))
            return this.finishWrapper(end, null);
          return this.finishWrapper(end, { $values: value });
        } else {
          if ("[{".includes(this.text[start])) return undefined;
          if (key === "$type" && value === null) return undefined;
          if (args && key === "$id")
            this.rootId = value === null ? undefined : boxedParamString(value);
        }
      } else if (args && key !== undefined) {
        Object.defineProperty(args, key, {
          configurable: true,
          enumerable: true,
          value,
          writable: true,
        });
      }

      if (this.skipTrivia()) metadata = false;
      if (this.text[this.index] === end) break;
      if (this.text[this.index++] !== ",") return undefined;
      if (this.skipTrivia()) metadata = false;
    }
    if (end === undefined) return true;
    this.index++;
    if (args) return true;
    // Validate nested values, but keep the container as a single opaque
    // argument. No nested property can overwrite a command parameter.
    return this.text.slice(opening, this.index);
  }
}

export function parseCommandArgs(
  raw: string,
): StoryCommandArgs | null | undefined {
  if (!raw) return {};
  return new ArgumentReader(replaceEqualSigns(raw)).read();
}

// AVGVariableConfig.TryLoadConfig (0x18425CE90) reads Dictionary<string,
// object>. Reading source text preserves the distinction between Int64 and Double.
export function parseVariableConfig(
  raw: string,
  combined: boolean,
): Record<string, unknown> | null {
  const text = raw.trim();
  if (!text.startsWith("{") || !text.endsWith("}")) return null;
  const reader = new ArgumentReader(text.slice(1, -1));
  return (combined ? reader.readTables() : reader.read()) ?? null;
}

/** AVGVariableConfig.Convert (0x18425CCF0) inspects the original CLR type. */
export function convertStoryParameter(
  value: StoryCommandValue | undefined,
  variables?: Readonly<Record<string, unknown>>,
  keyMatch: "exact" | "folded" = "exact",
): StoryCommandValue | undefined {
  if (typeof value !== "string" || !value.startsWith("$") || !variables)
    return value;
  const name = value.slice(1);
  const key = keyMatch === "exact" ? name : name.toLowerCase();
  if (!Object.hasOwn(variables, key)) return value;
  const replacement = variables[key];
  if (isCommandScalar(replacement) || isValuesWrapper(replacement))
    return replacement;
  // Embedders can supply an unparsed JSON dictionary via Context.
  return typeof replacement === "object" ? JSON.stringify(replacement) : value;
}
