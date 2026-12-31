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

// ConvertUtils.Int64TryParse (0x1862C07B0) checks the original decimal
// digits. Adjacent integers can have the same Number representation.
function fitsInt64(token: string): boolean {
  const negative = token.startsWith("-");
  const digits = negative ? token.slice(1) : token;
  const limit = negative ? "9223372036854775808" : "9223372036854775807";
  return (
    digits.length < limit.length ||
    (digits.length === limit.length && digits <= limit)
  );
}

// JsonTextReader.ParseValue / ParseNumber (2801 @ 0x1862B5670 / 0x1862B3600).
// Undefined is boxed as null. JS undefined signals an invalid token here.
function parseLiteral(token: string): StoryCommandValue | undefined {
  if (token === "true") return true;
  if (token === "false") return false;
  if (token === "null" || token === "undefined") return null;
  if (token === "NaN" || token === "Infinity" || token === "-Infinity")
    return Number(token);

  // Hex and leading-zero integers use signed Int64 conversion.
  if (/^0(?:x[\da-f]+|[0-7]+)$/i.test(token)) {
    const literal = /^0x/i.test(token) ? token : `0o${token.slice(1)}`;
    const number = Number(literal);
    if (Number.isSafeInteger(number)) return number;
    if (number > 2 ** 64 || typeof BigInt === "undefined") return undefined;
    const exact = BigInt(literal);
    if (exact !== BigInt.asUintN(64, exact)) return undefined;
    const signed = BigInt.asIntN(64, exact);
    return Number.isSafeInteger(Number(signed)) ? Number(signed) : signed;
  }
  if (/^0\d/.test(token)) return undefined;
  if (!/^-?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(token))
    return undefined;

  // NumberBufferToDouble (0x18621BED0) rejects infinite results. Explicit
  // Infinity and NaN tokens were handled separately above.
  const number = Number(token);
  if (!Number.isFinite(number)) return undefined;
  if (/[.eE]/.test(token)) return number;

  // Command.TryGetParam<string> (0x18425E7E0) calls Int64.ToString on
  // integer boxes. Preserve their exact value until the typed read.
  if (!fitsInt64(token)) return undefined;
  if (Number.isSafeInteger(number)) return number;
  return typeof BigInt === "undefined" ? undefined : BigInt(token);
}

// JsonTextReader.ParseString (0x1862B4DB0) emits Date before $ref checks
// for String or Null. Match DateTimeUtils.TryParseDateTime (0x1862C5C80)
// on the decoded value, without changing ordinary Web string parameters.
function isDateToken(value: string): boolean {
  const microsoft = /^\/Date\((-?\d+)(?:[+-]\d{2}(?:\d{2})?)?\)\/$/.exec(value);
  if (microsoft) return fitsInt64(microsoft[1]);

  // DateTimeParser.ParseTime / ParseZone (0x1862C30B0 / 0x1862C34E0).
  const iso =
    /^(\d{4}-\d\d-\d\d)T([01]\d|2[0-4]):([0-5]\d):([0-5]\d)(?:\.(\d{1,7}))?(?:[Zz]|[+-]\d\d(?::?\d\d)?)?$/.exec(
      value,
    );
  if (!iso) return false;
  const [, date, hour, minute, second, fraction = ""] = iso;
  if (
    hour === "24" &&
    (minute !== "00" || second !== "00" || /[1-9]/.test(fraction))
  )
    return false;
  // ParseDate requires a real calendar day in years 1–9999. Reject JS
  // normalizations such as February 30 rolling over to March.
  const day = new Date(`${date}T00:00:00Z`);
  return (
    !date.startsWith("0000") &&
    Number.isFinite(day.getTime()) &&
    day.toISOString().startsWith(date)
  );
}

const whitespace = /[\p{White_Space}\0]/u;
const identifierChar = /[\p{L}\p{Nd}_$]/u;
const literalEnd = /[\p{White_Space}\0,/\]}]/u;
const metadataKeys = new Set(["$id", "$type", "$ref", "$values"]);

/**
 * AVGParser deserializes the whole body as Dictionary<string, object>.
 * Consume each value before looking for the next property. Only the outer
 * object writes to the command's scalar argument dictionary.
 */
class ArgumentReader {
  private index = 0;

  constructor(private readonly text: string) {}

  read(): StoryCommandArgs | null {
    const args: StoryCommandArgs = {};
    return this.readEntries(undefined, 0, args) ? args : null;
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
    // A comma in value position yields Undefined without consuming the comma.
    if (first === ",") return null;
    if (first === "{" || first === "[") {
      // CreateObject / CreateList (0x1862EF690 / 0x1862ED0F0) keep nested
      // tokens together. Web commands use scalars, so retain their source
      // as a single opaque value and bound recursion on user-supplied scripts.
      if (depth >= 64) return undefined;
      this.index++;
      if (!this.readEntries(first === "{" ? "}" : "]", depth + 1))
        return undefined;
      return this.text.slice(start, this.index);
    }
    while (
      this.index < this.text.length &&
      !literalEnd.test(this.text[this.index])
    )
      this.index++;
    return parseLiteral(this.text.slice(start, this.index));
  }

  // JsonSerializerInternalReader.ReadMetadataProperties (2801 @ 0x1862F56A0)
  // reads a single token after the colon, before PopulateDictionary runs.
  private readMetadata(key: string, depth: number): boolean {
    this.skipWhitespace();
    const start = this.index;
    const first = this.text[start];
    const value = this.readValue(depth);
    if (value === undefined) return false;
    if (key === "$ref" || key === "$values") {
      // $ref checks JsonToken.Null before undefined is boxed as null.
      if (key === "$ref" && this.text.startsWith("null", start)) return true;
      // A root reference has no prior object to resolve. Neither a null
      // result nor a list supplies a usable Web argument dictionary.
      if (depth === 0) return false;
      if (key === "$values" && first !== "[") return false;
      if (
        key === "$ref" &&
        ((first !== '"' && first !== "'") ||
          typeof value !== "string" ||
          isDateToken(value))
      )
        return false;
      // A nested reference or array wrapper must end the object.
      this.skipWhitespace();
      if (this.text[this.index] === ",") {
        this.index++;
        this.skipWhitespace();
      }
      return this.text[this.index] === "}";
    }
    // $id accepts a null identifier. $type calls ToString on a non-null
    // scalar with TypeNameHandling.None, so no type is instantiated.
    return first !== "[" && first !== "{" && (key === "$id" || value !== null);
  }

  // The outer object has implicit braces. A nested object or array must
  // consume its own closing delimiter, including after a trailing comma.
  private readEntries(
    end: "}" | "]" | undefined,
    depth: number,
    args?: StoryCommandArgs,
  ): boolean {
    // CreateObject handles the dictionary and its object-valued arguments.
    // Deeper descendants are copied as tokens by CreateJObject / CreateJToken.
    let metadata = end !== "]" && depth <= 1;
    if (this.skipTrivia()) metadata = false;
    while (this.text[this.index] !== end) {
      let key: string | undefined;
      if (end !== "]") {
        key = this.readKey();
        if (key === undefined) return false;
        this.skipWhitespace();
        if (this.text[this.index] !== ":") return false;
        this.index++;
        metadata = metadata && metadataKeys.has(key);
        if (!metadata) this.skipTrivia();
      }
      if (metadata && key !== undefined) {
        if (!this.readMetadata(key, depth)) return false;
      } else {
        const value = this.readValue(depth);
        if (value === undefined) return false;
        if (args && key !== undefined) {
          // Keep __proto__ enumerable without invoking the inherited setter.
          Object.defineProperty(args, key, {
            configurable: true,
            enumerable: true,
            value,
            writable: true,
          });
        }
      }

      if (this.skipTrivia()) metadata = false;
      if (this.text[this.index] === end) break;
      if (this.text[this.index] !== ",") return false;
      this.index++;
      if (this.skipTrivia()) metadata = false;
    }
    if (end !== undefined) this.index++;
    return true;
  }
}

export function parseCommandArgs(raw: string): StoryCommandArgs | null {
  if (!raw) return {};
  return new ArgumentReader(replaceEqualSigns(raw)).read();
}
