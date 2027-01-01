// @vitest-environment node

import { afterEach, describe, expect, it, vi } from "vitest";

import {
  findMissingVideoUrls,
  loadContextByScript,
  loadStoryVariables,
  normalizeCharacterMap,
  normalizeSpritePpuMap,
} from "@/engines/story-player/context";
import { parseStory } from "@/engines/story-player/parser";

describe("normalizeCharacterMap", () => {
  it("keys the link map by the lowercased base so mixed-case entries resolve", () => {
    const linkMap = normalizeCharacterMap({
      char_259_Jessica_1: {
        array: [
          {
            alias: "",
            group: -1,
            image: "char_259_Jessica_1/1$1",
            name: "1$1",
          },
        ],
        groups: [],
        pos: { x: 0, y: 0 },
        size: { x: 0, y: 0 },
      },
    });

    // resolveCharacterName / resolveCharacterSelection lowercase the story ref
    // before the lookup, so the original-cased key was unreachable.
    expect(Object.keys(linkMap)).toEqual(["char_259_jessica_1"]);
  });

  it("keeps name and image verbatim because they are asset paths", () => {
    const linkMap = normalizeCharacterMap({
      AVG_char_501_Durin_1: {
        array: [
          {
            alias: "",
            group: -1,
            image: "AVG_char_501_Durin_1/AVG_char_501_Durin_1",
            name: "AVG_char_501_Durin_1",
          },
        ],
        groups: [],
        pos: { x: 0, y: 0 },
        size: { x: 0, y: 0 },
      },
    });

    expect(linkMap.avg_char_501_durin_1?.array[0]).toMatchObject({
      image: "AVG_char_501_Durin_1/AVG_char_501_Durin_1",
      name: "AVG_char_501_Durin_1",
    });
  });

  it("preserves face-overlay groups when folding the key", () => {
    const linkMap = normalizeCharacterMap({
      npc_2004_Alty: {
        array: [{ alias: "", face: "npc_2004_Alty/1", group: 0, name: "1$1" }],
        groups: [
          {
            base: "npc_2004_Alty/base",
            faceRect: { h: 80, w: 100, x: 120, y: 40 },
            mode: "face_overlay",
          },
        ],
        pos: { x: 0, y: 0 },
        size: { x: 0, y: 0 },
      },
    });

    expect(linkMap).toEqual({
      npc_2004_alty: {
        array: [{ alias: "", face: "npc_2004_Alty/1", group: 0, name: "1$1" }],
        groups: [
          {
            base: "npc_2004_Alty/base",
            faceRect: { h: 80, w: 100, x: 120, y: 40 },
            mode: "face_overlay",
          },
        ],
        pos: { x: 0, y: 0 },
        size: { x: 0, y: 0 },
      },
    });
  });
});

describe("normalizeCharacterMap body/index", () => {
  const entries = (array: unknown[]) =>
    normalizeCharacterMap({
      avg_npc_9: {
        array,
        groups: [],
        pos: { x: 0, y: 0 },
        size: { x: 0, y: 0 },
      },
    }).avg_npc_9?.array;

  it("keeps the prefab slot of each entry", () => {
    expect(
      entries([
        {
          alias: "",
          body: 1,
          group: -1,
          image: "a/1$2",
          index: 3,
          name: "1$2",
        },
      ]),
    ).toEqual([
      { alias: "", body: 1, group: -1, image: "a/1$2", index: 3, name: "1$2" },
    ]);
  });

  it("drops a slot unless both body and index are integers", () => {
    const [onlyBody, fractional, text] = entries([
      { alias: "", body: 1, group: -1, image: "a/1", name: "1" },
      { alias: "", body: 1, group: -1, image: "a/2", index: 0.5, name: "2" },
      { alias: "", body: "1", group: -1, image: "a/3", index: 0, name: "3" },
    ])!;
    for (const entry of [onlyBody, fractional, text]) {
      expect(entry).not.toHaveProperty("body");
      expect(entry).not.toHaveProperty("index");
    }
  });
});

describe("normalizeSpritePpuMap", () => {
  it("folds keys lowercase and keeps finite positive ppus", () => {
    const map = normalizeSpritePpuMap({
      bg_cher_1: 68.24644470214844,
      BG_Woods: 100,
    });

    expect(map).toEqual({
      bg_cher_1: 68.24644470214844,
      bg_woods: 100,
    });
  });

  it("drops null, NaN and non-positive ppus but coerces numeric strings", () => {
    const map = normalizeSpritePpuMap({
      bg_bad_string: "80",
      bg_bad_null: null,
      bg_bad_negative: -1,
      bg_bad_zero: 0,
      bg_bad_nan: Number.NaN,
      bg_ok: 80,
    });

    // "80" is a valid numeric string per toNumber, mirroring how story
    // params are parsed; only non-numeric junk is dropped.
    expect(map).toEqual({ bg_bad_string: 80, bg_ok: 80 });
  });

  it("returns an empty map for non-object payloads", () => {
    expect(normalizeSpritePpuMap(null)).toEqual({});
    expect(normalizeSpritePpuMap([1, 2])).toEqual({});
    expect(normalizeSpritePpuMap("nope")).toEqual({});
  });
});

describe("loadContextByScript", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("distinguishes a failed variable request from a valid empty dictionary", async () => {
    let available = false;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url.endsWith("/avg/metadata.json"))
          return Response.json({
            backgroundPpuMap: {},
            ...(available ? { storyVariables: {} } : {}),
          });
        if (url.endsWith("/story_variables.json"))
          return new Response(null, { status: 503 });
        return Response.json({});
      }),
    );
    expect(await loadStoryVariables()).toMatchObject({
      storyVariables: {},
      storyVariablesUnavailable: true,
    });
    expect((await loadContextByScript("text")).storyVariablesUnavailable).toBe(
      true,
    );
    available = true;
    const context = await loadContextByScript("text");
    expect(context.storyVariables).toEqual({});
    expect(context.storyVariablesUnavailable).toBeUndefined();
    expect(
      (await loadStoryVariables()).storyVariablesUnavailable,
    ).toBeUndefined();
  });

  it("loads both sprite maps and story variables with one metadata request", async () => {
    const fetchMock = vi.fn(async (url: string) =>
      Response.json(
        url.endsWith("/avg/metadata.json")
          ? {
              backgroundPpuMap: { ac6_3: 100 },
              imagePpuMap: { AC6_3: 68.25, invalid: 0 },
              storyVariables: { Music: "track" },
            }
          : {},
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    const context = await loadContextByScript('[Image(image="ac6_3")]');

    expect(fetchMock.mock.calls.flat()).toEqual([
      "https://torappu.prts.wiki/assets/avg/metadata.json",
      "https://torappu.prts.wiki/assets/avg/character.json",
    ]);
    expect(context.imagePpuMap).toEqual({ ac6_3: 68.25 });
    expect(context.backgroundPpuMap).toEqual({ ac6_3: 100 });
    expect(context.storyVariables).toEqual({ Music: "track" });
    expect(context.audioVariables).toEqual({ music: "track" });
  });

  it("keeps partial metadata and parses variables before JSON loses Int64 precision", async () => {
    const raw =
      '{"storyVariables":{"Today":"2026-01-01T00:00:00Z","Obj":{"x":1},"Big":9223372036854775807,"Arr":[9007199254740993],"Opts":"A;B","__proto__":"own"},"imagePpuMap":{"Sprite":80}}';
    const fetchMock = vi.fn(
      async (url: string) =>
        new Response(
          url.endsWith("/avg/metadata.json")
            ? raw
            : url.endsWith("/avg/background.json")
              ? '{"BG":40}'
              : "{}",
        ),
    );
    vi.stubGlobal("fetch", fetchMock);
    const reader = await loadStoryVariables();
    const ctx = await loadContextByScript("text");
    expect(ctx.storyVariables).toEqual(reader.storyVariables);
    expect(ctx.storyVariables?.Big).toBe(BigInt("9223372036854775807"));
    expect(String(ctx.storyVariables?.Obj)).toBe('{\r\n  "x": 1\r\n}');
    expect(String(ctx.storyVariables?.Arr)).toBe(
      "[\r\n  9007199254740993\r\n]",
    );
    expect(String(ctx.storyVariables?.Today)).toBe("01/01/2026 00:00:00");
    expect(ctx.storyVariables?.__proto__).toBe("own");
    expect(ctx.backgroundPpuMap).toEqual({ bg: 40 });
    expect(ctx.imagePpuMap).toEqual({ sprite: 80 });
    expect(fetchMock.mock.calls.flat().join(" ")).not.toContain(
      "story_variables.json",
    );
  });

  it("loads the older variables and background table when metadata is unavailable", async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url.endsWith("/avg/metadata.json"))
        return new Response(null, { status: 404 });
      if (url.endsWith("/story_variables.json"))
        return Response.json({ LegacyMusic: "track" });
      if (url.endsWith("/avg/background.json"))
        return Response.json({ ac6_3: 80 });
      return Response.json({});
    });
    vi.stubGlobal("fetch", fetchMock);

    const context = await loadContextByScript('[Image(image="ac6_3")]');

    expect(fetchMock.mock.calls.flat()).toEqual([
      "https://torappu.prts.wiki/assets/avg/metadata.json",
      "https://torappu.prts.wiki/assets/avg/character.json",
      "https://torappu.prts.wiki/gamedata/latest/story/story_variables.json",
      "https://torappu.prts.wiki/assets/avg/background.json",
    ]);
    expect(context.imagePpuMap).toEqual({});
    expect(context.backgroundPpuMap).toEqual({ ac6_3: 80 });
    expect(context.storyVariables).toEqual({ LegacyMusic: "track" });
    expect(context.audioVariables).toEqual({ legacymusic: "track" });
  });

  it("resolves exact variables before HEADER and missing-video checks", async () => {
    const url = "https://torappu.prts.wiki/assets/video/entry.mp4";
    const fetchMock = vi.fn(async (input: string) => {
      if (input === url) return new Response(null, { status: 404 });
      return Response.json(
        input.endsWith("/avg/metadata.json")
          ? {
              storyVariables: { Movie: "video/entry.mp4", Flag: 0 },
              imagePpuMap: {},
              backgroundPpuMap: {},
            }
          : {},
      );
    });
    vi.stubGlobal("fetch", fetchMock);
    expect(await loadStoryVariables()).toMatchObject({
      storyVariables: { Movie: "video/entry.mp4" },
      audioVariables: { movie: "video/entry.mp4" },
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const context = await loadContextByScript(
      '[HEADER(is_skippable="$Flag")]\n[Video(res="$Movie")]',
    );
    expect(context.storyMetadata?.isSkippable).toBe(false);
    expect(context.missingVideoUrls).toEqual(new Set([url]));
  });

  it("checks for missing entry movies in video-only stories", async () => {
    const url = "https://torappu.prts.wiki/assets/video/act15side/iw01.mp4";
    vi.stubGlobal("fetch", async (input: string) =>
      input === url ? new Response(null, { status: 404 }) : Response.json({}),
    );

    const context = await loadContextByScript(
      '[HEADER(key="x", is_video_only=true)]\n[Video(res="video/act15side/IW01.mp4")]',
    );

    expect(context.missingVideoUrls).toEqual(new Set([url]));
  });
});

describe("findMissingVideoUrls", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("HEAD-probes each res once and only counts 404/410 as missing", async () => {
    const statuses: Record<string, number> = {
      "https://torappu.prts.wiki/assets/video/02.mp4": 200,
      "https://torappu.prts.wiki/assets/video/forbidden.mp4": 403,
      "https://torappu.prts.wiki/assets/video/gone.mp4": 404,
      "https://torappu.prts.wiki/assets/video/old.mp4": 410,
    };
    const fetchMock = vi.fn(async (url: string) => {
      const status = statuses[url];
      if (status === undefined) throw new TypeError("Failed to fetch");
      return { status };
    });
    vi.stubGlobal("fetch", fetchMock);
    const { lines } = parseStory([
      '[Video(res="video/02.mp4")]',
      '[video(res="video/02.mp4")]',
      '[video(res="video/Gone.mp4")]',
      '[video(res="video/old.mp4")]',
      '[video(res="video/forbidden.mp4")]',
      '[video(res="video/offline.mp4")]',
      '[video("res":"video/broken.mp4",bad)]',
      // `url` takes priority and native never checks it.
      '[video(url="video/url.mp4", res="video/shadowed.mp4")]',
      '[video(url="", res="video/also-shadowed.mp4")]',
    ]);

    const missing = await findMissingVideoUrls(lines);

    expect([...missing].sort()).toEqual([
      "https://torappu.prts.wiki/assets/video/gone.mp4",
      "https://torappu.prts.wiki/assets/video/old.mp4",
    ]);
    expect(fetchMock.mock.calls.map(([url]) => url).sort()).toEqual([
      "https://torappu.prts.wiki/assets/video/02.mp4",
      "https://torappu.prts.wiki/assets/video/forbidden.mp4",
      "https://torappu.prts.wiki/assets/video/gone.mp4",
      "https://torappu.prts.wiki/assets/video/offline.mp4",
      "https://torappu.prts.wiki/assets/video/old.mp4",
    ]);
    expect(fetchMock).toHaveBeenCalledWith(expect.any(String), {
      method: "HEAD",
    });
  });
});

describe("normalizeCharacterMap bodies", () => {
  const node = (bodies: unknown) =>
    normalizeCharacterMap({
      avg_npc_9: { array: [], bodies, groups: [], pos: {}, size: {} },
    }).avg_npc_9;

  it("keeps per-body sprite counts", () => {
    expect(node([15, 13, 0])?.bodies).toEqual([15, 13, 0]);
  });

  it("drops bodies unless every count is a non-negative integer", () => {
    for (const bodies of [undefined, null, 3, [1, -1], [1.5], ["2"]])
      expect(node(bodies)).not.toHaveProperty("bodies");
  });
});
