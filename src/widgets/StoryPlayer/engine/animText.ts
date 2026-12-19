import { tryParseInt32 } from "./commandParams";

interface SplitOptions {
  onWarning?: (detail: string) => void;
  plain?: boolean;
}

const SPLIT_TAG_PREFIX = "p=";

/**
 * Native provenance: `Torappu.SharedFormatUtil.LightStringStream`. Indexes
 * UTF-16 code units, like the C# string it wraps.
 */
class LightStringStream {
  head = 0;

  constructor(private readonly source: string) {}

  get isEnd(): boolean {
    return this.head >= this.source.length;
  }

  read(): string {
    return this.source[this.head++]!;
  }

  range(start: number, end: number): string {
    return this.source.slice(start, end);
  }
}

/** Native provenance: `SharedFormatUtil.CheckIfStartTag` (2.7.71 VA 0x186301d80). */
function isStartTag(tag: string): boolean {
  return (
    tag.startsWith("color") ||
    tag === "b" ||
    tag === "i" ||
    tag.startsWith("@") ||
    tag.startsWith("$") ||
    tag.startsWith(SPLIT_TAG_PREFIX)
  );
}

/**
 * Native provenance: `SharedFormatUtil.RichTextConvertTagsHandler`
 * (2.7.71 VA 0x186302390). Returns the converted span when `endTag` closes
 * `startTag`, or `null` to keep scanning. `color`/`b`/`i` close with their own
 * `</color>`/`</b>`/`</i>`; `@style` and `$` close with the bare `</>`.
 *
 * `@style` looks the template up in the common game data's rich-text style
 * table, which the widget does not load, so it takes native's style-not-found
 * branch (plain content) and warns.
 */
function convertRichTextTag(
  startTag: string,
  endTag: string,
  content: string,
  onWarning?: (detail: string) => void,
): string | null {
  if (startTag.startsWith("@")) {
    if (endTag !== "/") return null;
    onWarning?.(`unsupported_visual animtext rich text style:${startTag}`);
    return content;
  }
  if (startTag.startsWith("color")) {
    if (endTag !== "/color") return null;
    const color = startTag.slice(startTag.indexOf("=") + 1);
    return `<color=${color}>${content}</color>`;
  }
  if (startTag === "i") return endTag === "/i" ? `<i>${content}</i>` : null;
  if (startTag === "b") return endTag === "/b" ? `<b>${content}</b>` : null;
  if (startTag.startsWith("$") && endTag === "/") return content;
  return null;
}

/**
 * Native provenance: `FormatUtil._HandleAvgSplitContentTextTags`
 * (2.7.71 VA 0x181f108b0). A `<p=N>` span closes only on the bare `</>`; N is
 * parsed with `Int32.TryParse`, `dict[N - 1] = content` is an upsert (a repeated
 * N keeps the last span), and N ≤ 0 logs
 * `[FormatUtil]Avg split content id should start with 1, not 0` without
 * storing. A failed parse still closes the span, silently.
 */
function closeTag(
  startTag: string | null,
  endTag: string,
  content: string,
  slots: Map<number, string>,
  options: SplitOptions,
): string | null {
  if (!startTag) return null;
  if (!startTag.startsWith(SPLIT_TAG_PREFIX)) {
    const converted = convertRichTextTag(
      startTag,
      endTag,
      content,
      options.onWarning,
    );
    // 2801 SharedFormatUtil.RichTextIgnoreTagsHandler 只去掉成对的已知标签。
    return options.plain && converted !== null ? content : converted;
  }
  if (endTag !== "/") return null;
  const id = tryParseInt32(startTag.slice(SPLIT_TAG_PREFIX.length));
  if (id !== null) {
    if (id - 1 >= 0) slots.set(id - 1, content);
    else
      options.onWarning?.(
        "animtext split content id should start with 1, not 0",
      );
  }
  return content;
}

/**
 * Native provenance: `FormatUtil._FormatAvgSplitContentTextTag`
 * (2.7.71 VA 0x181f0fb50). Recursive descent over `<tag>` tokens: a
 * recognised start tag opens a nested frame that returns when `closeTag`
 * accepts an end tag (so `</>` closes the innermost `p=`/`@`/`$` span), an
 * unrecognised tag is kept literally, and an unclosed frame runs to the end of
 * the input without storing anything. A nested frame's result is also
 * appended to its parent, so `<p=1>a<p=2>b</>c</>` yields slot 0 = `abc`.
 */
function formatSplitContentTag(
  stream: LightStringStream,
  startTag: string | null,
  slots: Map<number, string>,
  options: SplitOptions,
): string {
  let output = "";
  let inTag = false;
  let tagStart = 0;
  let tagLength = 0;
  while (!stream.isEnd) {
    const char = stream.read();
    if (char === "<") {
      if (inTag && tagLength > 0)
        output += `<${stream.range(tagStart, tagStart + tagLength)}`;
      tagStart = stream.head;
      tagLength = 0;
      inTag = true;
    } else if (char === ">" && inTag) {
      inTag = false;
      const tag = stream.range(tagStart, tagStart + tagLength);
      tagStart = 0;
      tagLength = 0;
      const closed = closeTag(startTag, tag, output, slots, options);
      if (closed !== null) return closed;
      output += isStartTag(tag)
        ? formatSplitContentTag(stream, tag, slots, options)
        : `<${tag}>`;
    } else if (inTag) {
      tagLength += 1;
    } else {
      output += char;
    }
  }
  if (tagLength > 0)
    output += `<${stream.range(tagStart, tagStart + tagLength)}`;
  return output;
}

/**
 * Native provenance: `Torappu.FormatUtil.FormatAvgSplitContentTextFromData`
 * (2.7.71 VA 0x181f0a270), consumed by `AnimatedTextStampView.InitView`
 * (2.7.71 VA 0x183ed1470):
 * - the literal two-character `\n` is unescaped into a real newline before
 *   tag parsing;
 * - each closed `<p=N>…</>` stores its (rich-text converted) inner text at
 *   index N - 1;
 * - `InitView` fills `_textArray[i]` (serialized prefab order: `text_main`,
 *   `text_sub`) via `dict.TryGetValue(i)`, `String.Empty` on a miss — slot i ←
 *   `<p=i+1>` by index, NOT document order: a stamp that only writes `<p=2>`
 *   fills the sub slot and leaves the main slot empty.
 */
export function parseSplitContent(
  content: string,
  options: SplitOptions = {},
): ReadonlyMap<number, string> {
  // ListDict supports both slot lookup (stamp) and insertion order (reader).
  const slots = new Map<number, string>();
  if (!content) return slots;
  formatSplitContentTag(
    new LightStringStream(content.replaceAll(String.raw`\n`, "\n")),
    null,
    slots,
    options,
  );
  return slots;
}

/** 2801 FormatUtil.JoinAvgSplitContentText (0x181E45120). */
export function joinAnimText(content: string): string {
  const parts = parseSplitContent(content, { plain: true });
  let text = "";
  for (const part of parts.values()) {
    if (text) text += "\n";
    text += part;
  }
  return text;
}
