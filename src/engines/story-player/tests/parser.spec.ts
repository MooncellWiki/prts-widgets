import { assert, describe, expect, it } from "vitest";

import {
  boxedParamString,
  exactArg,
} from "@/engines/story-player/commandParams";
import {
  parseLine,
  parseScript,
  parseStory,
  resolveStoryLine,
} from "@/engines/story-player/parser";
import type { ParsedCommandLine } from "@/engines/story-player/types";

function parseCommand(raw: string): ParsedCommandLine {
  const line = parseLine(raw);
  if (line.kind !== "command") throw new Error(`Expected command: ${raw}`);
  return line;
}

describe("parser", () => {
  it("parses command line with args and trailing text", () => {
    expect(parseLine('[multiline(name="卢西恩",end=true)]她自己。')).toEqual({
      args: { end: true, name: "卢西恩" },
      command: "multiline",
      content: "她自己。",
      kind: "command",
      lineNumber: 1,
      paramPresent: true,
      raw: '[multiline(name="卢西恩",end=true)]她自己。',
      trailingText: "她自己。",
    });
  });

  it("parses dialogue line", () => {
    expect(
      parseLine(
        '[name="剧团长"]如若你是指自己解决了那个名叫莫伊拉的孩子......',
      ),
    ).toEqual({
      kind: "dialogue",
      lineNumber: 1,
      raw: '[name="剧团长"]如若你是指自己解决了那个名叫莫伊拉的孩子......',
      speaker: "剧团长",
      text: "如若你是指自己解决了那个名叫莫伊拉的孩子......",
    });
  });

  it("appends the generated endtip command", () => {
    const input = ["[dialog]", "文本"];
    const output = parseScript(input);
    expect(output).toHaveLength(3);
    expect(output[0].kind).toBe("command");
    expect(output[1].kind).toBe("narration");
    // The implicit endtip reuses the last source line's number.
    expect(output[2]).toEqual({
      args: { block: true },
      command: "endtip",
      content: "",
      kind: "command",
      lineNumber: 2,
      paramPresent: true,
      raw: "[endtip(block=true)]",
      trailingText: "",
    });
  });

  it("appends the implicit endtip even to an empty command list", () => {
    // Empty, whitespace-only and comment-only scripts still reach the
    // blocking end-tip box in auto play.
    for (const source of ["", "  \n\n\t\n", "// only a comment\n\n"]) {
      const output = parseScript(source);
      expect(output).toHaveLength(1);
      expect(output[0]).toMatchObject({
        command: "endtip",
        kind: "command",
        lineNumber: 1,
      });
    }
  });

  it("does not append a duplicate endtip", () => {
    const output = parseScript(["[endtip]"]);
    expect(output).toHaveLength(1);
    expect(output[0]).toMatchObject({ command: "endtip", kind: "command" });
  });

  it("suppresses the implicit endtip only for a valid final GotoPage", () => {
    const route = '[GotoPage(dest="home")]';
    expect(parseScript([route, "// done"]).map((line) => line.raw)).toEqual([
      route,
    ]);
    const spaced = '[GotoPage (dest="home")]';
    expect(parseCommand(spaced).command).toBe("gotopage ");
    for (const lines of [[route, "after"], ["[GotoPage(broken)]"], [spaced]])
      expect(parseScript(lines).at(-1)?.raw).toBe("[endtip(block=true)]");
  });

  it("joins continuations before filtering comments and blank lines", () => {
    const output = parseScript(
      '[Character(name="a",\\\n xScale=1.2)]\n // comment\n\ntext',
    );
    expect(output).toHaveLength(3);
    expect(output[0]).toMatchObject({
      args: { name: "a", xScale: 1.2 },
      kind: "command",
      lineNumber: 1,
      raw: '[Character(name="a", xScale=1.2)]',
    });
    expect(output[1]).toMatchObject({
      kind: "narration",
      lineNumber: 5,
      text: "text",
    });
  });

  it("normalizes command names but preserves parameter key casing", () => {
    const line = parseLine("[BackgroundTween(xScaleFrom=1.2,xscale=2)]");
    expect(line).toMatchObject({
      args: { xScaleFrom: 1.2, xscale: 2 },
      command: "backgroundtween",
      kind: "command",
    });
  });

  it("parses unbracketed text as narration with whitespace preserved", () => {
    const line = parseLine("   ......好热......  ");
    expect(line).toMatchObject({
      kind: "narration",
      text: "   ......好热......  ",
    });
  });

  it("extracts header metadata without consuming the header command", () => {
    // The story id comes from `key`; `id` is not a HEADER param at all.
    const story = parseStory(
      '[HEADER(key="x",fit_mode="BLACK_MASK",is_video_only=true)] T',
    );
    expect(story.metadata).toEqual({
      args: { fit_mode: "BLACK_MASK", is_video_only: true, key: "x" },
      characterSortType: "BY_GAIN_TIME_DOWN",
      denyAutoSwitchScene: false,
      dontClearGameObjectPoolOnStart: false,
      fitMode: "BLACK_MASK",
      id: "x",
      // Video-only stories are not autoable unless is_autoable says so.
      isAutoable: false,
      isSkippable: true,
      isTutorial: false,
      isVideoOnly: true,
      title: "T",
    });
    expect(story.lines[0]).toMatchObject({
      command: "header",
      kind: "command",
    });
  });

  it("converts each HEADER flag before applying tutorial and video defaults", () => {
    const { metadata } = parseStory(
      '[HEADER(key=1e15,is_tutorial=1,is_skippable=" tRuE ",is_video_only="TrUe",is_autoable=-1,deny_auto_switch_scene=1,dont_clear_gameobjectpool_onstart="TRUE")]',
    );
    expect(metadata).toMatchObject({
      id: "1E+15",
      isTutorial: true,
      isVideoOnly: true,
      isAutoable: true,
      isSkippable: true,
      denyAutoSwitchScene: true,
      dontClearGameObjectPoolOnStart: true,
    });
    expect(parseStory("[HEADER(is_tutorial=1)]").metadata).toMatchObject({
      isAutoable: false,
      isSkippable: false,
    });
    expect(
      parseStory('[HEADER(key=true,is_autoable=null,is_skippable="FALSE")]')
        .metadata,
    ).toMatchObject({
      id: "True",
      isAutoable: false,
      isSkippable: false,
    });
  });

  it("limits ECMAScript whitespace to the command shell", () => {
    const lines = parseScript([
      "　// note",
      "　",
      '[\v\f\t Warp(　name　:　"x"　)]　tail',
    ]);
    expect(lines[0]).toMatchObject({
      command: "warp",
      args: { name: "x" },
      content: "　tail",
      lineNumber: 3,
    });
    expect(parseCommand('[　Warp(name="x")]').command).toBe("　warp");
  });

  it("expands top-level parameters once, including escaped dollar signs and own __proto__", () => {
    const variables = { X: "$Y", Y: "second" };
    const raw = parseCommand(
      '[test(a="\\u0024X",b="$x",c={x:"$X"},d={$values:"$X"},__proto__="$X")]',
    );
    const resolved = resolveStoryLine(raw, variables);
    assert(resolved.kind === "command");
    expect(resolved.args.a).toBe("$Y");
    expect(resolved.args.b).toBe("$x");
    expect(boxedParamString(resolved.args.c)).toBe('{\r\n  "x": "$X"\r\n}');
    expect(boxedParamString(resolved.args.d)).toBe("$X");
    expect(exactArg(resolved.args, "__proto__")).toBe("$Y");
    expect(Object.getPrototypeOf(resolved.args)).toBe(Object.prototype);
    expect(resolveStoryLine(resolved, variables)).toBe(resolved);
    expect(raw.args.a).toBe("$X");
  });

  it("ignores a HEADER id param", () => {
    const story = parseStory('[HEADER(id="x")] T');
    expect(story.metadata.id).toBe("");
  });

  it("resolves numeric fit_mode literals by enum value like GetEnum", () => {
    // `Enum.Parse` resolves "1" by value -> FitMode.BLACK_MASK, for both the
    // bare and quoted spelling.
    expect(parseStory("[HEADER(fit_mode=1)] T").metadata.fitMode).toBe(
      "BLACK_MASK",
    );
    expect(parseStory('[HEADER(fit_mode="1")] T').metadata.fitMode).toBe(
      "BLACK_MASK",
    );
    expect(parseStory("[HEADER(fit_mode=0)] T").metadata.fitMode).toBe(
      "DEFAULT",
    );
    // `Enum.Parse` trims before parsing.
    expect(parseStory('[HEADER(fit_mode=" 1 ")] T').metadata.fitMode).toBe(
      "BLACK_MASK",
    );
    // `GetEnum` catches the `Enum.Parse` failure and returns the default.
    expect(parseStory('[HEADER(fit_mode="nope")] T').metadata.fitMode).toBe(
      "DEFAULT",
    );
  });

  it("normalizes numeric char_sort_type literals to enum names", () => {
    // Corpus form: obt/guide/l0-6/0_upgrade_skill.txt:1 writes
    // `char_sort_type = 5`, which is BY_GAIN_TIME_DOWN by enum value.
    expect(
      parseStory("[HEADER(char_sort_type = 5)] T").metadata.characterSortType,
    ).toBe("BY_GAIN_TIME_DOWN");
    // obt/guide/l0-0/2_make_squad.txt:1 uses the string-name spelling.
    expect(
      parseStory('[HEADER(char_sort_type="BY_RARITY_DOWN")] T').metadata
        .characterSortType,
    ).toBe("BY_RARITY_DOWN");
    expect(
      parseStory("[HEADER(char_sort_type=3)] T").metadata.characterSortType,
    ).toBe("BY_RARITY_DOWN");
    // Default: BY_GAIN_TIME_DOWN (5).
    expect(parseStory("[HEADER] T").metadata.characterSortType).toBe(
      "BY_GAIN_TIME_DOWN",
    );
  });

  it("parses char_sort_type the way Enum.Parse does", () => {
    const sortType = (value: string) =>
      parseStory(`[HEADER(char_sort_type=${value})] T`).metadata
        .characterSortType;
    // Case-insensitive names, surrounding whitespace trimmed, and a leading
    // sign accepted on integer literals.
    expect(sortType('" by_rarity_down "')).toBe("BY_RARITY_DOWN");
    expect(sortType('"+3"')).toBe("BY_RARITY_DOWN");
    expect(sortType('"by_level_down,\u0085BY_RARITY_UP"')).toBe(
      "BY_RARITY_DOWN",
    );
    expect(sortType('"BY_LEVEL_DOWN,Missing"')).toBe("BY_GAIN_TIME_DOWN");
    // Empty string: `GetEnum`'s `IsNullOrEmpty` check returns the default.
    expect(sortType('""')).toBe("BY_GAIN_TIME_DOWN");
    // `Enum.Parse` throws on these; `GetEnum` logs and returns the default,
    // so the story still loads.
    expect(sortType('"BY_FOO"')).toBe("BY_GAIN_TIME_DOWN");
    expect(sortType('"  "')).toBe("BY_GAIN_TIME_DOWN");
    expect(sortType("5.5")).toBe("BY_GAIN_TIME_DOWN");
    expect(sortType("true")).toBe("BY_GAIN_TIME_DOWN");
    // In-range integer with no member: native keeps the raw value, which has
    // no name to report here.
    expect(sortType("99")).toBe("BY_GAIN_TIME_DOWN");
  });

  it("decodes quoted, escaped, and colon-separated parameter keys", () => {
    // Native AVGParser._ParseCommand (2801 @ 0x184292DA1) converts unquoted `=`
    // to `:`, and JsonTextReader.ParseProperty (0x1862B4AF0) accepts double-
    // and single-quoted keys as well as existing `:` separators.
    expect(
      parseLine(
        '[BgEffect("name":"avg_snowstorm_01","layer":1,\'fade\'=true)]',
      ),
    ).toMatchObject({
      args: { fade: true, layer: 1, name: "avg_snowstorm_01" },
      command: "bgeffect",
      kind: "command",
    });

    expect(
      parseLine(
        '[CharacterCutin(widgetID="sword1", fadestyle: "horiz_expand_center", note:"a=b")]',
      ),
    ).toMatchObject({
      args: {
        fadestyle: "horiz_expand_center",
        note: "a=b",
        widgetID: "sword1",
      },
      command: "charactercutin",
    });

    expect(
      parseLine(
        '[BgEffect("lay\\u0065r"=1, "a=b"=2, "a,c":3, "q\\"k"=4, ""=5)]',
      ),
    ).toMatchObject({
      args: { "": 5, "a,c": 3, "a=b": 2, layer: 1, 'q"k': 4 },
      command: "bgeffect",
    });

    // Preserves key casing and lets later assignments overwrite earlier ones.
    const dup = parseCommand('[BgEffect(layer=1, "layer"=2, "Layer"=3)]');
    expect(dup.args).toEqual({ Layer: 3, layer: 2 });
    expect(dup.argsInvalid).toBeUndefined();
  });

  it("stores __proto__ as an own enumerable parameter without mutating prototype", () => {
    const bare = parseCommand("[Effect(__proto__=1)]");
    expect(Object.getPrototypeOf(bare.args)).toBe(Object.prototype);
    expect(Object.hasOwn(bare.args, "__proto__")).toBe(true);
    expect(Object.keys(bare.args)).toEqual(["__proto__"]);
    expect(exactArg(bare.args, "__proto__")).toBe(1);
    expect(bare.argsInvalid).toBeUndefined();

    const quotedNull = parseCommand('[Effect("__proto__"=null)]');
    expect(Object.getPrototypeOf(quotedNull.args)).toBe(Object.prototype);
    expect(Object.hasOwn(quotedNull.args, "__proto__")).toBe(true);
    expect(Object.keys(quotedNull.args)).toEqual(["__proto__"]);
    expect(exactArg(quotedNull.args, "__proto__")).toBeNull();

    const overwritten = parseCommand('[Effect(__proto__=1, "__proto__"=2)]');
    expect(exactArg(overwritten.args, "__proto__")).toBe(2);
  });

  it("keeps object and array entries inside their own argument", () => {
    const line = parseCommand(
      '[BgEffect(name="rain",meta={"x":1,"name":"","y":[2,{"layer":0}]},tags=[1,2],layer=3)]',
    );
    expect(line.argsInvalid).toBeUndefined();
    expect(Object.keys(line.args)).toEqual(["name", "meta", "tags", "layer"]);
    expect(line.args).toMatchObject({ name: "rain", layer: 3 });
  });

  it("keeps exact Int64 bounds, finite doubles and special literals", () => {
    const line = parseCommand(
      "[test(min=-9223372036854775808,max=9223372036854775807,f=9223372036854775808.0,g=1e308,n=NaN,p=Infinity,m=-Infinity)]",
    );
    expect(line.args).toEqual({
      min: BigInt("-9223372036854775808"),
      max: BigInt("9223372036854775807"),
      f: Number("9223372036854775808.0"),
      g: 1e308,
      n: NaN,
      p: Infinity,
      m: -Infinity,
    });
    for (const token of [
      "9223372036854775808",
      "-9223372036854775809",
      "0x10000000000000000",
      "02000000000000000000000",
      "1e309",
      "-1e309",
    ]) {
      const rejected = parseCommand(`[test(a=1,b=[{x:${token}}])]`);
      expect(rejected.argsInvalid, token).toBe(true);
      expect(rejected.args).toEqual({});
    }
  });

  it("keeps 16-digit Int64 values distinct from doubles even within Number precision", () => {
    const line = parseCommand(
      "[test(a=9007199254740991,b=-9007199254740993,c=0x8000000000000001,d=01777777777777777777777,e=9007199254740993.0,f=999999999999999,g=1e15,h=0x38d7ea4c68000)]",
    );
    expect(line.args).toEqual({
      a: BigInt(Number.MAX_SAFE_INTEGER),
      b: BigInt("-9007199254740993"),
      c: BigInt("-9223372036854775807"),
      d: -1,
      e: Number("9007199254740993.0"),
      f: 999999999999999,
      g: 1e15,
      h: BigInt("1000000000000000"),
    });
  });

  it("consumes only the leading Json.NET metadata properties", () => {
    const line = parseCommand(
      '[test("\\u0024id":"1",$type="ignored",$ref=null,layer=1,$id="data",$type=null,$ref=2,$values=[])]',
    );
    const { $values, ...args } = line.args;
    expect(args).toEqual({ layer: 1, $id: "data", $type: null, $ref: 2 });
    expect(boxedParamString($values)).toBe("[]");
    expect(parseCommand('[test($id=1,$type="T",name="snow")]').args).toEqual({
      name: "snow",
    });
    expect(parseCommand("[test($other=1,$id=2)]").args).toEqual({
      $other: 1,
      $id: 2,
    });
    expect(parseCommand("[test(/*comment*/$id=1)]").args).toEqual({ $id: 1 });
    expect(parseCommand("[test($id=1,/*comment*/$type=null)]").args).toEqual({
      $type: null,
    });
  });

  it("keeps null roots, null members and malformed arguments distinct", () => {
    const root = parseCommand('[Effect("$ref":"missing")]');
    expect(root.argsNull).toBe(true);
    expect(root.argsInvalid).toBeUndefined();
    expect(parseCommand("[Effect]").argsNull).toBeUndefined();
    expect(parseCommand("[Effect(bad)]").argsNull).toBeUndefined();
    expect(parseStory('[HEADER($ref="missing")]Title').metadata.title).toBe(
      "Title",
    );
    const { args } = parseCommand(
      '[test($id="1",a={$ref:"missing"},b={$ref:"1"},c={$ref:null,x:2})]',
    );
    expect(args.a).toBeNull();
    expect(boxedParamString(args.b)).toBe(
      "System.Collections.Generic.Dictionary`2[System.String,System.Object]",
    );
    expect(boxedParamString(args.c)).toBe('{\r\n  "x": 2\r\n}');
    expect(parseCommand('[test(a={$ref:"1"})]').args.a).toBeNull();
  });

  it("unwraps $values only for direct Object values and requires the wrapper to end", () => {
    const { args } = parseCommand(
      "[test(a={$values:1},b={$values:true},c={$values:[1,2]},d={$values:null},e={x:{$values:0}})]",
    );
    expect(boxedParamString(args.a)).toBe("1");
    expect(boxedParamString(args.b)).toBe("True");
    expect(boxedParamString(args.c)).toBe("[\r\n  1,\r\n  2\r\n]");
    expect(args.d).toBeNull();
    expect(boxedParamString(args.e)).toContain('"$values": 0');
    for (const raw of [
      "$values=1",
      "$values=[]",
      "a={$values:1,x:2}",
      "a={$values:[],x:2}",
    ])
      expect(parseCommand(`[test(${raw})]`).argsInvalid, raw).toBe(true);
  });

  it("rejects incompatible Json.NET metadata before dispatch", () => {
    for (const body of [
      "$ref=1",
      "$ref=undefined",
      '$ref="missing",layer=1',
      "$type=null",
      "$values=[]",
      "meta={$ref:1}",
      'meta={$ref:"1",other:1}',
      'meta={$ref:"2026-01-01T00:00:00Z"}',
      'meta={$ref:"2026-01-01T24:00:00.000"}',
      'meta={$ref:"2024\\u002d02-29T23:59:59.1234567+08:00"}',
      'meta={$ref:"\\/Date(0)\\/"}',
      "meta={$ref:'/Date(-1+0800)/'}",
    ]) {
      const rejected = parseCommand(`[test(${body})]`);
      expect(rejected.argsInvalid, body).toBe(true);
      expect(rejected.args).toEqual({});
    }
    expect(
      parseCommand("[test(meta={$values:[1,2]})]").argsInvalid,
    ).toBeUndefined();
  });

  it("leaves non-dates as strings and only restricts leading reference metadata", () => {
    for (const body of [
      'meta={$ref:"2026-02-29T00:00:00Z"}',
      'meta={$ref:"2026-01-01T24:00:00.001Z"}',
      'meta={$ref:"2026-01-01T00:00:00.12345678Z"}',
      'meta={$ref:"2026-01-01"}',
      'meta={$ref:"/Date(no)/"}',
      'meta={$ref:"/Date(9223372036854775808)/"}',
      'meta={x:0,$ref:"2026-01-01T00:00:00Z"}',
      'meta={x:{$ref:"2026-01-01T00:00:00Z"}}',
    ]) {
      expect(parseCommand(`[test(${body})]`).argsInvalid, body).toBeUndefined();
    }
  });

  it("reads a seven-digit fraction and then consumes the remaining zone characters", () => {
    const prefix = "2026-01-01T00:00:00";
    for (const suffix of [
      "+08:",
      ":",
      "12",
      ".123456789",
      ".1234567Z",
      "-99:99",
    ])
      expect(
        parseCommand(`[test(a={$ref:"${prefix}${suffix}"})]`).argsInvalid,
        suffix,
      ).toBe(true);
    for (const suffix of ["+08:0", ".12345678", ".123456789Z", ".", "Z:"])
      expect(
        parseCommand(`[test(a={$ref:"${prefix}${suffix}"})]`).args.a,
        suffix,
      ).toBeNull();
    const { args } = parseCommand(
      '[test(a="2024-02-29T24:00:00",b=["2026-01-01T00:00:00.123456789"])]',
    );
    expect(boxedParamString(args.a)).toBe("03/01/2024 00:00:00");
    expect(boxedParamString(args.b)).toContain('"2026-01-01T00:00:00.1234567"');
  });

  it("validates Microsoft offsets at the StringReference buffer position", () => {
    // Escapes select a buffer starting at zero, so +08xx needs valid minutes.
    expect(parseCommand('[test(a={$ref:"/Date(0+08xx)/"})]').argsInvalid).toBe(
      true,
    );
    expect(
      parseCommand('[test(a={$ref:"\\/Date(0+08xx)\\/"})]').args.a,
    ).toBeNull();
    expect(
      parseCommand('[test(a={$ref:"\\/Date(0+0800x)\\/"})]').argsInvalid,
    ).toBe(true);
    for (const offset of ["+1", "+xx", "+", "-12+34"])
      expect(
        parseCommand(`[test(a={$ref:"/Date(0${offset})/"})]`).args.a,
        offset,
      ).toBeNull();
    expect(
      boxedParamString(parseCommand('[test(a="/Date(-1)/")]').args.a),
    ).toBe("12/31/1969 23:59:59");
  });

  it("formats boxed dates and ordered JTokens without rewriting property names or raw lines", () => {
    const raw = '[name="2026-01-02T03:04:05Z"]hi';
    expect(parseLine(raw)).toMatchObject({
      raw,
      kind: "dialogue",
      speaker: "01/02/2026 03:04:05",
    });
    const { args } = parseCommand(
      '[test(a={z:1.0,2:true,1:"/Date(0)/",a:[null,"b"]})]',
    );
    expect(boxedParamString(args.a)).toBe(
      [
        "{",
        '  "z": 1.0,',
        '  "2": true,',
        '  "1": "1970-01-01T00:00:00Z",',
        '  "a": [',
        "    null,",
        '    "b"',
        "  ]",
        "}",
      ].join("\r\n"),
    );
  });

  it("checks DateTime overflow before stripping metadata or retaining nested text", () => {
    for (const body of [
      '$id="/Date(253402300800000)/"',
      '$type="\\/Date(-62135596800001+0800)\\/"',
      'text="/Date(253402300800000)/"',
      'items=[{x:"9999-12-31T24:00:00Z"}]',
    ]) {
      const rejected = parseCommand(`[test(${body},layer=1)]`);
      expect(rejected.argsInvalid, body).toBe(true);
      expect(rejected.args).toEqual({});
    }
    const valid = parseCommand(
      '[test($id="/Date(-62135596800000)/",x="/Date(253402300799999)/","/Date(253402300800000)/":1)]',
    );
    expect(boxedParamString(valid.args.x)).toBe("12/31/9999 23:59:59");
    expect(valid.args["/Date(253402300800000)/"]).toBe(1);
  });

  it("indents the end of an empty constructor but keeps empty arrays and objects compact", () => {
    const { args } = parseCommand("[Warp(name=[new Pair(),[],{},[/*k*/]])]");
    expect(boxedParamString(args.name)).toBe(
      "[\r\n  new Pair(\r\n  ),\r\n  [],\r\n  {},\r\n  [\r\n    /*k*/]\r\n]",
    );
  });

  it("copies nested constructors and requires a single Int64 timestamp for Date", () => {
    const meta =
      "[new Date(0,),{x:new Date ( -1 )},new Pair(2,new Date(0x1e))]";
    const { args } = parseCommand(`[test(meta=${meta},layer=2)]`);
    expect(args.layer).toBe(2);
    expect(boxedParamString(args.meta)).toBe(
      [
        "[",
        '  "1970-01-01T00:00:00Z",',
        "  {",
        '    "x": "1969-12-31T23:59:59.999Z"',
        "  },",
        "  new Pair(",
        "    2,",
        '    "1970-01-01T00:00:00.03Z"',
        "  )",
        "]",
      ].join("\r\n"),
    );
    for (const value of [
      "new Date(0)",
      "[new Date()]",
      "[new Date(0,1)]",
      "[new Date(0,,)]",
      "[new Date(0.0)]",
      "[new Date(1e2)]",
      '[new Date("0")]',
      "[new Date(253402300800000)]",
      "[new Date(9223372036854775808)]",
      "[new Date(0]",
      "[new Invalid_Name(0)]",
      "[new Pair(0,new Date(0.1))]",
    ]) {
      const rejected = parseCommand(`[test(layer=2,meta=${value})]`);
      expect(rejected.argsInvalid, value).toBe(true);
      expect(rejected.args).toEqual({});
    }
  });

  it("wraps the Int64 tick calculation before checking DateTime limits", () => {
    // MaxValue milliseconds wraps to one millisecond before the Unix epoch.
    const max = "9223372036854775807";
    const line = parseCommand(
      `[test($id="/Date(${max})/",meta=[new Date(${max})])]`,
    );
    expect(boxedParamString(line.args.meta)).toBe(
      '[\r\n  "1969-12-31T23:59:59.999Z"\r\n]',
    );
  });

  it("rejects excessive nesting without leaking partially parsed arguments", () => {
    const script = (depth: number) =>
      `[BgEffect(name="rain",meta=${"[".repeat(depth)}1${"]".repeat(depth)})]`;
    expect(parseCommand(script(64)).argsInvalid).toBeUndefined();
    const rejected = parseCommand(script(65));
    expect(rejected.argsInvalid).toBe(true);
    expect(rejected.args).toEqual({});
    const nested = `${"new A(".repeat(64)}1${")".repeat(64)}`;
    expect(parseCommand(`[test(meta=[${nested}])]`).argsInvalid).toBe(true);
  });

  it("applies the native double-quote scan before reading either quote style", () => {
    const line = parseCommand(
      '[test(\'a=b\'=\'x=y\',"a=b"="x=y",note="a\\"=b")]',
    );
    expect(line.args).toEqual({ "a:b": "x:y", "a=b": "x=y", note: 'a"=b' });
    // _ReplaceEqualSignWithColon only checks the character just before a quote.
    expect(parseCommand('[test(note="abc\\\\", layer=1)]').argsInvalid).toBe(
      true,
    );
  });

  it("decodes surrogate pairs and replaces lone surrogates in keys, values and speakers", () => {
    const line = parseCommand(
      '[test("\\uD800"="\\uDC00\\uD83D\\uDE00\\uD800")]',
    );
    expect(line.args).toEqual({ "\uFFFD": "\uFFFD😀\uFFFD" });
    expect(parseLine('[name="A\\uD800"]hello')).toMatchObject({
      kind: "dialogue",
      speaker: "A\uFFFD",
    });
    expect(parseCommand('[name="A\\q"]hello').argsInvalid).toBe(true);
  });

  it("preserves JsonTextReader literals and comments between complete tokens", () => {
    const line = parseCommand(
      "[test(/*head*/a:/*value*/.5/*after*/,b:0.,c:-2e+1,d:010,e:0x10,f:undefined,g:,h:null,)]",
    );
    expect(line.argsInvalid).toBeUndefined();
    expect(line.args).toEqual({
      a: 0.5,
      b: 0,
      c: -20,
      d: 8,
      e: 16,
      f: null,
      g: null,
      h: null,
    });
  });

  it("keeps malformed headers and endtips out of story metadata and termination", () => {
    const { metadata, lines } = parseStory([
      '[HEADER("key":"bad",broken)] Bad',
      "[endtip(block=true,broken)]",
    ]);
    expect(metadata.id).toBe("");
    expect(metadata.title).toBe("");
    expect(lines.at(-1)?.raw).toBe("[endtip(block=true)]");
  });

  it("marks malformed non-empty parameter bodies as argsInvalid while keeping valid forms", () => {
    for (const raw of [
      "[BgEffect(bogus)]",
      '[BgEffect("layer=1)]',
      '[BgEffect("layer" extra=1)]',
      "[BgEffect(foo bar=1)]",
      "[BgEffect(,)]",
      "[BgEffect(layer=1,,fade=true)]",
      "[BgEffect(name=)]",
      '[BgEffect(name="rain" "layer"=1)]',
      "[BgEffect(/* unclosed)]",
      '[BgEffect("layer"/*comment*/=1)]',
      '[BgEffect(name="rain",meta={"name":1,"layer":bad})]',
      "[BgEffect(meta=[1,2})]",
      "[BgEffect(meta={a:1)]",
      "[BgEffect(meta=[1 2])]",
      "[BgEffect(layer=08)]",
      '[BgEffect("lay\\u06Gr":1)]',
      '[BgEffect(name="\\u123")]',
      '[BgEffect(name="a\\q")]',
    ]) {
      expect(parseCommand(raw).argsInvalid, raw).toBe(true);
    }

    // Empty, whitespace/comment-only, trailing comma, and comma-terminated empty
    // values remain valid.
    for (const raw of [
      "[BgEffect]",
      "[BgEffect()]",
      "[BgEffect(   )]",
      "[BgEffect(/* comment */)]",
      '[Character(name="a",)]',
      "[BgEffect(y=,layer=1)]",
    ]) {
      expect(parseCommand(raw).argsInvalid, raw).toBeUndefined();
    }
  });
});
