import { dateFromMilliseconds, readDateString } from "./commandDates";
import {
  boxedParamString,
  DOUBLE_EXPONENT_THRESHOLD,
  fitsInt64,
} from "./commandParams";
import {
  CommandToken,
  type StoryCommandArgs,
  type StoryCommandValue,
} from "./types";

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
const constructorNameChar = /[\p{L}\p{Nd}]/u;
const literalEnd = /[\p{White_Space}\0,/)\]}]/u;
const metadataKeys = new Set(["$id", "$type", "$ref", "$values"]);
const MAX_DEPTH = 64;

// JToken.ToString (2801 @ 0x18630AC00) uses Formatting.Indented on Windows.
// Keep insertion order even for numeric property names and quote strings
// inside a container, unlike a scalar JValue.ToString().
function quoted(value: string): string {
  return JSON.stringify(value).replace(
    /[\u0085\u2028\u2029]/g,
    (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, "0")}`,
  );
}

function tokenJson(value: StoryCommandValue, source: string): string {
  if (value instanceof CommandToken) return value.json;
  if (typeof value === "string") return quoted(value);
  // JTokenWriter.AddValue creates JValue(Null) for undefined and array holes.
  if (typeof value !== "number") return String(value);
  if (!Number.isFinite(value)) return quoted(String(value));
  if (/^0x/i.test(source) || !/[.eE]/.test(source)) return String(value);
  // JsonConvert.ToString(Double) preserves a decimal place and round-trips
  // using 17 significant digits only when the 15-digit output loses data.
  let text = boxedParamString(value);
  if (Number(text) !== value) {
    const [mantissa, power] = value.toExponential(16).split("e");
    const exponent = Number(power);
    const digits = mantissa.replace(/\.?0+$/, "");
    text =
      exponent >= -4 && exponent < 17
        ? value.toPrecision(17).replace(/(\.\d*?[1-9])0+$|\.0+$/, "$1")
        : `${digits}E${
            exponent < 0 ? "-" : "+"
          }${String(Math.abs(exponent)).padStart(2, "0")}`;
  }
  return /[.E]/.test(text) ? text : `${text}.0`;
}

function container(
  open: string,
  entries: string[],
  close: string,
): CommandToken {
  // JsonWriter.AutoCompleteClose (2801 @ 0x1862CAB8A) skips indentation
  // for ObjectStart and ArrayStart only. ConstructorStart still gets a line.
  if (!entries.length)
    return new CommandToken(open + (close === ")" ? "\r\n" : "") + close);
  // JsonWriter.AutoComplete (0x1862CAD20) indents comments
  // without advancing array state. Only a subsequent value adds a comma.
  let hasValue = false;
  let content = "";
  for (const entry of entries) {
    const comment = entry.startsWith("/*");
    if (hasValue && !comment) content += ",";
    if (content) content += "\r\n  ";
    content += entry.replaceAll("\r\n", "\r\n  ");
    if (!comment) hasValue = true;
  }
  // An array of comments alone is still in JsonWriter's ArrayStart state.
  const indentClose = open === "[" && !hasValue ? "" : "\r\n";
  return new CommandToken(`${open}\r\n  ${content}${indentClose}${close}`);
}

/**
 * AVGParser deserializes the whole body as Dictionary<string, object>.
 * Consume each value before looking for the next property. Only the outer
 * object writes to the command's argument dictionary.
 */
class ArgumentReader {
  private index = 0;

  private rootId?: string;

  // Model JsonTextReader's Char[] in UTF-16 code units. The implicit opening
  // brace occupies offset zero and the last cell is a NUL sentinel.
  private bufferBase = -1;
  private capacity = 1024;

  // ReadData(false) can discard consumed data between tokens. Inside a
  // token ReadData(true) grows the array and preserves the token's offset.
  private refillBetweenTokens(): void {
    const available = this.capacity - 1;
    if (this.index - this.bufferBase >= available)
      this.bufferBase +=
        Math.floor((this.index - this.bufferBase) / available) * available;
  }

  private appendThrough(last: number): void {
    while (last - this.bufferBase >= this.capacity - 1) this.capacity *= 2;
  }

  // ShiftBufferIfNeeded (0x1862BA990), called at the start of numbers
  // and unquoted names, or immediately after consuming an opening quote.
  private shiftBufferIfNeeded(): void {
    if (this.capacity - (this.index - this.bufferBase) <= this.capacity * 0.1)
      this.bufferBase = this.index;
  }

  constructor(private readonly text: string) {}

  // In avg/metadata.json each top-level table is itself a dictionary.
  // Its direct values have the same Object contract as command arguments.
  readTables(): Record<string, StoryCommandArgs> | undefined {
    const tables: Record<string, StoryCommandArgs> = Object.create(null);
    const result = this.readEntries(undefined, 0, { tables });
    return result === true ? tables : undefined;
  }

  read(): StoryCommandArgs | null | undefined {
    const args: StoryCommandArgs = {};
    const result = this.readEntries(undefined, 0, { args });
    if (result === null || result === undefined) return result;
    return args;
  }

  private skipWhitespace(): void {
    while (
      this.index < this.text.length &&
      whitespace.test(this.text[this.index])
    )
      this.index++;
    this.refillBetweenTokens();
  }

  // Report comments because a Comment token ends ReadMetadataProperties.
  private skipTrivia(comments?: string[]): boolean {
    this.skipWhitespace();
    const start = this.index;
    while (this.text.startsWith("/*", this.index)) {
      const end = this.text.indexOf("*/", this.index + 2);
      if (end === -1) break; // Leave the unexpected slash for the caller.
      this.appendThrough(end + 1);
      comments?.push(this.text.slice(this.index, end + 2));
      this.index = end + 2;
      this.skipWhitespace();
    }
    return this.index !== start;
  }

  // JsonTextReader.ReadStringIntoBuffer (0x1862B8D90) rejects unknown
  // escapes and replaces isolated UTF-16 surrogates with U+FFFD.
  private readString(): string | undefined {
    const quote = this.text[this.index++];
    this.shiftBufferIfNeeded();
    let value = "";
    while (this.index < this.text.length) {
      const char = this.text[this.index++];
      if (char === quote) {
        this.appendThrough(this.index - 1);
        return value.replace(/\p{Cs}/gu, "\uFFFD");
      }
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

  private readIdentifier(allowed: RegExp): string | undefined {
    const start = this.index;
    while (this.index < this.text.length && allowed.test(this.text[this.index]))
      this.index++;
    this.appendThrough(this.index);
    return this.index === start
      ? undefined
      : this.text.slice(start, this.index);
  }

  // ParseProperty / ValidIdentifierChar (0x1862B4AF0 / 0x1862BAA70).
  private readKey(): string | undefined {
    const first = this.text[this.index];
    if (first === '"' || first === "'") return this.readString();
    this.shiftBufferIfNeeded();
    return this.readIdentifier(identifierChar);
  }

  private readLiteral(): string {
    const start = this.index;
    if (
      /[\d.-]/.test(this.text[start]) &&
      !this.text.startsWith("-Infinity", start)
    )
      this.shiftBufferIfNeeded();
    while (
      this.index < this.text.length &&
      !literalEnd.test(this.text[this.index])
    )
      this.index++;
    this.appendThrough(this.index);
    return this.text.slice(start, this.index);
  }

  // ParseConstructor (0x1862B2B20) and JTokenWriter.WriteStartConstructor
  // (0x186306BF0) copy nested constructors as data. No name is evaluated.
  private readConstructor(
    depth: number,
    writeComments: boolean,
  ): StoryCommandValue | undefined {
    this.index += 3;
    if (!whitespace.test(this.text[this.index])) return undefined;
    this.skipWhitespace();
    const name = this.readIdentifier(constructorNameChar);
    if (!name) return undefined;
    this.skipWhitespace();
    if (this.text[this.index++] !== "(") return undefined;
    if (name !== "Date")
      return this.readEntries(")", depth, {
        writeComments,
        open: `new ${name}(`,
      });

    // WriteConstructorDate (0x1862CBE60) requires Integer, EndConstructor.
    this.skipWhitespace();
    const ms = parseInt64(this.readLiteral());
    if (ms === undefined) return undefined;
    this.skipWhitespace();
    if (this.text[this.index] === ",") {
      this.index++;
      this.skipWhitespace();
    }
    if (this.text[this.index++] !== ")") return undefined;
    return dateFromMilliseconds(ms);
  }

  private readValue(
    depth: number,
    writeComments: boolean,
  ): StoryCommandValue | undefined {
    const start = this.index;
    const first = this.text[start];
    if (first === '"' || first === "'") {
      const value = this.readString();
      if (value === undefined) return undefined;
      // ReadStringIntoBuffer (0x1862B8D90) points into the original input
      // (including the implicit '{') or a fresh buffer after unescaping.
      const escaped = this.index - start !== value.length + 2;
      return readDateString(value, escaped ? 0 : start + 1 - this.bufferBase);
    }
    if (first === ",") return null;
    if (first === "{" || first === "[") {
      if (depth >= MAX_DEPTH) return undefined;
      this.index++;
      return this.readEntries(first === "{" ? "}" : "]", depth + 1, {
        writeComments: writeComments || (depth === 0 && first === "["),
      });
    }
    if (this.text.startsWith("new", start)) {
      if (depth === 0 || depth >= MAX_DEPTH) return undefined;
      return this.readConstructor(depth + 1, writeComments);
    }
    return parseLiteral(this.readLiteral());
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
    end: "}" | "]" | ")" | undefined,
    depth: number,
    {
      writeComments = false,
      args,
      open = "[",
      tables,
    }: {
      writeComments?: boolean;
      args?: StoryCommandArgs;
      open?: string;
      tables?: Record<string, StoryCommandArgs>;
    },
  ): StoryCommandValue | undefined {
    const object = end === undefined || end === "}";
    const properties =
      end === "}" && !args ? new Map<string, string>() : undefined;
    const items: string[] = [];
    // CreateJToken copies array comments, CreateJObject copies property
    // values with writeComments=false (0x1862CC891 / 0x1862ECD7C).
    const comments = writeComments && !object ? items : undefined;
    // CreateObject examines metadata only for the dictionary and its direct
    // object values. Deeper descendants are copied as JTokens.
    let metadata = object && depth <= 1;
    if (this.skipTrivia(comments)) metadata = false;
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
        value = this.readEntries("}", 0, { args: table });
        if (value === true) tables[key] = table;
      } else {
        value = this.readValue(
          depth,
          writeComments || (metadata && key === "$values"),
        );
      }
      if (value === undefined) return undefined;
      if (metadata) {
        if (key === "$ref") {
          if (typeof value === "string") {
            // PopulateDictionary (0x1862F20F0) registers only the current
            // root before reading values. Avoid a cyclic JS object graph.
            const reference =
              depth === 1 && value === this.rootId
                ? new CommandToken(
                    "System.Collections.Generic.Dictionary`2[System.String,System.Object]",
                  )
                : null;
            return this.finishWrapper(end, reference);
          }
          if (!this.text.startsWith("null", start)) return undefined;
        } else if (key === "$values") {
          // CreateList -> CreateJToken (0x1862ED0F0 / 0x1862ECE80) accepts
          // scalar tokens for System.Object, never for the root dictionary.
          if (args) return undefined;
          // CreateJToken returns null for JsonToken.Null under the Object contract.
          if (value === null && this.text.startsWith("null", start))
            return this.finishWrapper(end, null);
          const token =
            value instanceof CommandToken
              ? value
              : new CommandToken(
                  boxedParamString(value),
                  tokenJson(value, this.text.slice(start, this.index)),
                  value,
                );
          return this.finishWrapper(end, token);
        } else {
          if (
            "[{".includes(this.text[start]) ||
            this.text.startsWith("new", start)
          )
            return undefined;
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
      } else if (!tables) {
        const json = tokenJson(value, this.text.slice(start, this.index));
        if (properties && key !== undefined) {
          // JTokenWriter replaces a duplicate property at its new position.
          properties.delete(key);
          properties.set(key, `${quoted(key)}: ${json}`);
        } else items.push(json);
      }

      if (this.skipTrivia(comments)) metadata = false;
      if (this.text[this.index] === end) break;
      if (this.text[this.index++] !== ",") return undefined;
      if (this.skipTrivia(comments)) metadata = false;
    }
    if (end === undefined) return true;
    this.index++;
    if (args) return true;
    if (properties) return container("{", [...properties.values()], "}");
    return container(open, items, end);
  }
}

export function parseCommandArgs(
  raw: string,
): StoryCommandArgs | null | undefined {
  if (!raw) return {};
  return new ArgumentReader(replaceEqualSigns(raw)).read();
}

// AVGVariableConfig.TryLoadConfig (0x18425CE90) reads Dictionary<string,
// object>. Never pass the source through JSON.parse first: an Int64 or
// Double token and the order of numeric property names would be lost.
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
  if (
    replacement instanceof CommandToken ||
    replacement === null ||
    typeof replacement === "number" ||
    typeof replacement === "bigint" ||
    typeof replacement === "boolean"
  )
    return replacement;
  // Embedders can also supply an unparsed JSON dictionary via Context.
  if (typeof replacement === "string")
    return readDateString(replacement, 0) ?? replacement;
  if (typeof replacement === "object") {
    const json = JSON.stringify(replacement);
    return new ArgumentReader(`v:${json}`).read()?.v ?? null;
  }
  return value;
}
