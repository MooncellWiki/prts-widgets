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
    if (Number.isSafeInteger(number) || typeof BigInt === "undefined")
      return number;
    const exact = BigInt(literal);
    if (exact === BigInt.asUintN(64, exact))
      return Number(BigInt.asIntN(64, exact));
    return undefined;
  }
  if (/^0\d/.test(token)) return undefined;
  if (/^-?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(token))
    return Number(token);
  return undefined;
}

const whitespace = /[\p{White_Space}\0]/u;
const identifierChar = /[\p{L}\p{Nd}_$]/u;
const literalEnd = /[\p{White_Space}\0,/\]}]/u;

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

  private skipTrivia(): void {
    this.skipWhitespace();
    while (this.text.startsWith("/*", this.index)) {
      const end = this.text.indexOf("*/", this.index + 2);
      if (end === -1) return; // Leave the unexpected slash for the caller.
      this.index = end + 2;
      this.skipWhitespace();
    }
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

  // The outer object has implicit braces. A nested object or array must
  // consume its own closing delimiter, including after a trailing comma.
  private readEntries(
    end: "}" | "]" | undefined,
    depth: number,
    args?: StoryCommandArgs,
  ): boolean {
    this.skipTrivia();
    while (this.text[this.index] !== end) {
      let key: string | undefined;
      if (end !== "]") {
        key = this.readKey();
        if (key === undefined) return false;
        this.skipWhitespace();
        if (this.text[this.index] !== ":") return false;
        this.index++;
        this.skipTrivia();
      }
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

      this.skipTrivia();
      if (this.text[this.index] === end) break;
      if (this.text[this.index] !== ",") return false;
      this.index++;
      this.skipTrivia();
    }
    if (end !== undefined) this.index++;
    return true;
  }
}

export function parseCommandArgs(raw: string): StoryCommandArgs | null {
  if (!raw) return {};
  return new ArgumentReader(replaceEqualSigns(raw)).read();
}
