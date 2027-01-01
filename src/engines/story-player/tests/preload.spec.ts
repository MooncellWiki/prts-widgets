// @vitest-environment node

import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  DIALOG_FRAME_URL,
  INTERLUDE_ASSETS,
  SHOWITEM_PHOTO_FRAME_URL,
  SLIDE_MASK_TEXTURE_URL,
  STAMP_ASSETS,
} from "@/engines/story-player/assets";
import {
  type Context,
  normalizeCharacterMap,
} from "@/engines/story-player/context";
import {
  collectContextAssetManifest,
  collectContextAssetUrls,
  preloadContextAssets,
} from "@/engines/story-player/preload";

const { loadFontMock, loadMock } = vi.hoisted(() => ({
  loadFontMock: vi.fn(async (_font: { family: string }) => {}),
  // 对齐 pixi v8 Assets.load 第二参数签名:可以是裸 progress 回调,也可以是
  // LoadOptions({ onProgress, onError, ... })。两种都从 onProgress 求值。
  loadMock: vi.fn(
    async (
      urls: string[],
      onProgressOrOptions?:
        | ((progress: number) => void)
        | { onProgress?: (progress: number) => void },
    ) => {
      const cb =
        typeof onProgressOrOptions === "function"
          ? onProgressOrOptions
          : onProgressOrOptions?.onProgress;
      cb?.(1);
      return urls;
    },
  ),
}));

vi.mock("pixi.js", () => ({
  Assets: {
    load: loadMock,
  },
  // SlideMaskFilter(经 PixiStoryRenderer 引入)在 import/首次构造时会用到
  // 这些导出;本套件不渲染,桩即可。
  Filter: class {},
  GlProgram: { from: () => ({}) },
  GpuProgram: { from: () => ({}) },
  UniformGroup: class {},
}));

vi.mock("@/engines/story-player/font", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  loadFont: loadFontMock,
}));

function createContext(script: readonly string[]): Context {
  return {
    audioVariables: {},
    linkMap: {
      avg_1012_skadisp_1: {
        array: [
          {
            alias: "",
            group: -1,
            image: "avg_1012_skadisp_1/avg_1012_skadisp_1",
            name: "avg_1012_skadisp_1",
          },
          {
            alias: "",
            group: -1,
            image: "avg_1012_skadisp_1/avg_1012_skadisp_2",
            name: "avg_1012_skadisp_2",
          },
        ],
        groups: [],
        pos: { x: 0, y: 0 },
        size: { x: 0, y: 0 },
      },
      avg_npc_180: {
        array: [
          {
            alias: "",
            group: -1,
            image: "avg_npc_180/avg_npc_180_1",
            name: "avg_npc_180_1",
          },
          {
            alias: "",
            group: -1,
            image: "avg_npc_180/avg_npc_180_2",
            name: "avg_npc_180_2",
          },
          {
            alias: "",
            group: -1,
            image: "avg_npc_180/avg_npc_180_3",
            name: "avg_npc_180_3",
          },
        ],
        groups: [],
        pos: { x: 0, y: 0 },
        size: { x: 0, y: 0 },
      },
      char_empty: {
        array: [
          {
            alias: "",
            group: -1,
            image: "char_empty/char_empty",
            name: "char_empty",
          },
        ],
        groups: [],
        pos: { x: 0, y: 0 },
        size: { x: 0, y: 0 },
      },
    },
    script,
  };
}

describe("preloadContextAssets", () => {
  beforeEach(() => {
    loadMock.mockClear();
    loadFontMock.mockClear();
    loadFontMock.mockImplementation(async () => {});
  });

  it("exposes the deduplicated asset URLs without loading them", () => {
    const context = createContext([
      '[background(image="bg_rhodes_day")]',
      '[background(image="bg_rhodes_day")]',
      '[image(image=" AVG_01 ")]',
      '[imagetween(image="ignored_by_move",duration=1)]',
      '[imagerotate(image="ignored_by_rotate",angle=180)]',
    ]);

    // 只列剧情资源:对话框黑条纹理(DIALOG_FRAME_URL)是播放器内置资源,不在其中。
    expect(collectContextAssetUrls(context)).toEqual([
      "https://torappu.prts.wiki/assets/avg/background/bg_rhodes_day.png",
      "https://torappu.prts.wiki/assets/avg/images/avg_01.png",
    ]);
    expect(loadMock).not.toHaveBeenCalled();
  });

  it("preheats animtext stamp textures only for scripts that use animtext", async () => {
    const stampUrls = Object.values(STAMP_ASSETS);

    const withAnimText = createContext([
      '[animtext(id="at1",name="group_location_stamp",style="avg_only_medium",pos="-400,-200",block=false)]<p=2>距离本舰骚乱开始已过去五十七分钟</>',
    ]);
    await preloadContextAssets(withAnimText);
    const loadedWithStamp = loadMock.mock.calls[0]![0] as string[];
    expect(loadedWithStamp).toEqual(expect.arrayContaining(stampUrls));
    // 内置贴片不属于剧情资源,不应进入面向用户的资源清单。
    expect(collectContextAssetUrls(withAnimText)).toEqual(
      expect.not.arrayContaining(stampUrls),
    );

    loadMock.mockClear();
    await preloadContextAssets(
      createContext(['[background(image="bg_rhodes_day")]']),
    );
    const loadedWithoutStamp = loadMock.mock.calls[0]![0] as string[];
    expect(loadedWithoutStamp).toEqual(expect.not.arrayContaining(stampUrls));
  });

  it("preheats the showitem photo frame only for scripts that use showitem", async () => {
    const withShowItem = createContext([
      '[showitem(image="item_act12side_1")]',
    ]);
    await preloadContextAssets(withShowItem);
    expect(loadMock.mock.calls[0]![0]).toEqual(
      expect.arrayContaining([SHOWITEM_PHOTO_FRAME_URL]),
    );
    // 内置相框不属于剧情资源,不应进入面向用户的资源清单。
    expect(collectContextAssetUrls(withShowItem)).toEqual(
      expect.not.arrayContaining([SHOWITEM_PHOTO_FRAME_URL]),
    );

    loadMock.mockClear();
    await preloadContextAssets(
      createContext(['[background(image="bg_rhodes_day")]']),
    );
    expect(loadMock.mock.calls[0]![0]).toEqual(
      expect.not.arrayContaining([SHOWITEM_PHOTO_FRAME_URL]),
    );
  });

  it("preheats the bundled blocker wipe texture for the two slider styles", async () => {
    for (const style of ["slider", "verticalslider", "Slider", "default"]) {
      const context = createContext([`[blocker(style="${style}")]`]);
      await preloadContextAssets(context);
      const urls = loadMock.mock.lastCall![0];
      expect(urls.includes(SLIDE_MASK_TEXTURE_URL)).toBe(
        style === "slider" || style === "verticalslider",
      );
      expect(collectContextAssetUrls(context)).not.toContain(
        SLIDE_MASK_TEXTURE_URL,
      );
    }
  });

  it.each(["slider", "verticalslider"])(
    "unboxes %s, interlude aliases and the CG blocker before preload",
    async (style) => {
      const context = createContext([
        `[Blocker(style={$values:"${style}"})]`,
        '[Interlude(type={$values:"uichar"},name="cutin_char_21#1")]',
        '[Interlude(type={$values:"bg"},name="bg_test")]',
        '[Interlude(type={$values:"char"},name="avg_npc_180#3")]',
        '[CGItem(style={$values:"blocker"},image="unneeded")]',
      ]);
      expect(collectContextAssetUrls(context)).toEqual([]);
      await preloadContextAssets(context);
      const urls = loadMock.mock.lastCall![0];
      expect(urls).toEqual(
        expect.arrayContaining([
          SLIDE_MASK_TEXTURE_URL,
          "https://torappu.prts.wiki/assets/avg/cutin/cutin_char_21.png",
          "https://torappu.prts.wiki/assets/avg/background/bg_test.png",
          "https://torappu.prts.wiki/assets/avg/characters/avg_npc_180/avg_npc_180_3.png",
        ]),
      );
      expect(urls.join(" ")).not.toContain("unneeded");
    },
  );

  it("preloads cut-in art and keeps bundled interlude textures out of the asset list", async () => {
    const context = createContext([
      '[charactercutin(widgetID="1",name="avg_npc_180#3",background="bg_cutin")]',
      '[charactercutin(widgetID="1",name=" avg_npc_180#2")]',
      '[interlude(channel=1,maskid="ui_cutin_mask_horizon")]',
      '[interlude(channel=1,type=2,name="bg_rhodes_day")]',
    ]);
    const storyUrls = [
      "https://torappu.prts.wiki/assets/avg/characters/avg_npc_180/avg_npc_180_3.png",
      "https://torappu.prts.wiki/assets/avg/background/bg_cutin.png",
      "https://torappu.prts.wiki/assets/avg/background/bg_rhodes_day.png",
    ];
    const manifest = collectContextAssetUrls(context);
    expect(manifest.toSorted()).toEqual(storyUrls.toSorted());

    await preloadContextAssets(context);
    expect(loadMock.mock.calls[0]?.[0]).toEqual(
      expect.arrayContaining([
        ...storyUrls,
        ...Object.values(INTERLUDE_ASSETS),
      ]),
    );
  });

  it("replaces orphaned surrogate escapes before encoding cut-in URLs", async () => {
    const context = createContext(['[CharacterCutin("background":"\\uD800")]']);
    await preloadContextAssets(context);
    expect(loadMock.mock.calls[0]?.[0]).toContain(
      "https://torappu.prts.wiki/assets/avg/background/%EF%BF%BD.png",
    );
  });

  it("uses Convert.ToInt32 for interlude asset collection", () => {
    const context = createContext([
      '[interlude(type=1.9,name="bg_battlefield")]',
      '[interlude(type=2.5,name="bg_tie")]',
      '[interlude(type=2.6,name="avg_npc_180#3")]',
      '[interlude(type="1.9",name="quoted_decimal")]',
      '[interlude(type=0.5,name="rounded_to_zero")]',
      '[interlude(type=1,name="cutin_char_21#1")]',
      '[interlude(type=1,name="cutin_char_21@variant")]',
    ]);
    expect(collectContextAssetUrls(context).toSorted()).toEqual([
      "https://torappu.prts.wiki/assets/avg/background/bg_battlefield.png",
      "https://torappu.prts.wiki/assets/avg/background/bg_tie.png",
      "https://torappu.prts.wiki/assets/avg/characters/avg_npc_180/avg_npc_180_3.png",
      "https://torappu.prts.wiki/assets/avg/cutin/cutin_char_21.png",
    ]);
  });

  it("only prewarms playback aliases outside the native interlude resource list", async () => {
    const context = createContext([
      '[interlude(type="uichar",name="cutin_char_21#1")]',
      '[interlude(type="bg",name="bg_test")]',
      '[interlude(type="char",name="avg_npc_180#3")]',
      '[interlude(type=" bg ",name="wrong_case_or_spaces")]',
    ]);
    expect(collectContextAssetUrls(context)).toEqual([]);
    await preloadContextAssets(context);
    const batch = loadMock.mock.calls[0]![0];
    expect(batch).toEqual(
      expect.arrayContaining([
        "https://torappu.prts.wiki/assets/avg/cutin/cutin_char_21.png",
        "https://torappu.prts.wiki/assets/avg/background/bg_test.png",
        "https://torappu.prts.wiki/assets/avg/characters/avg_npc_180/avg_npc_180_3.png",
      ]),
    );
    expect(batch).not.toContain(
      "https://torappu.prts.wiki/assets/avg/background/wrong_case_or_spaces.png",
    );
  });

  it("does not inherit spell sticker actions from the host when warming fonts", async () => {
    const previous = Object.getOwnPropertyDescriptor(
      Object.prototype,
      "action",
    );
    try {
      Object.defineProperty(Object.prototype, "action", {
        configurable: true,
        writable: true,
        value: "hide",
      });
      await preloadContextAssets(createContext(['[SpellSticker(id="s")]hi']));
      expect(loadFontMock.mock.calls.map(([font]) => font.family)).toContain(
        "RoHMinSinkStd-UB",
      );
    } finally {
      if (previous) Object.defineProperty(Object.prototype, "action", previous);
      else Reflect.deleteProperty(Object.prototype, "action");
    }
  });

  it("loads the dialog font always and the template fonts only when used", async () => {
    const fontsFor = async (script: readonly string[]): Promise<string[]> => {
      loadFontMock.mockClear();
      await preloadContextAssets(createContext(script));
      return loadFontMock.mock.calls.map(([font]) => font.family);
    };

    expect(await fontsFor(['[background(image="bg_rhodes_day")]'])).toEqual([
      "NotoSansHans-Medium",
    ]);
    expect(
      await fontsFor([
        '[animtext(id="at1",name="group_location_stamp",style="avg_both",pos="-400,-200",block=false)]<p=1>主</><p=2>副</>',
      ]),
    ).toEqual(["NotoSansHans-Medium", "SourceHanSansCN-Heavy"]);
    expect(
      await fontsFor([
        '[interlude(channel=3,maskid="group_interclude_square_common",char="九")]',
      ]),
    ).toEqual(["NotoSansHans-Medium", "SourceHanSansCN-Heavy"]);

    const sami = ["NotoSansHans-Medium", "方正特雅宋_GBK", "RoHMinSinkStd-UB"];
    expect(
      await fontsFor([
        '[spellsticker(id="spell1", action="show", style="sami", block=true)]<p=1>命运啊，张口！</>',
      ]),
    ).toEqual(sami);
    // runtime 缺省 style 为 sami、比较不区分大小写。
    expect(await fontsFor(['[spellsticker(id="spell1")]<p=1>x</>'])).toEqual(
      sami,
    );
    expect(
      await fontsFor(['[spellsticker(id="spell1", style="SAMI")]<p=1>x</>']),
    ).toEqual(sami);
    // 只有火焰贴纸；不写 style 的 hide 不显示贴纸，不算萨米。
    expect(
      await fontsFor([
        '[spellsticker(id="spell2", action="show", style="fire", block=true)]<p=1>夜雪无痕，噤声。</>',
        '[spellsticker(id="spell2", action="hide")]',
        "[spellstickerclear(block=false)]",
      ]),
    ).toEqual(["NotoSansHans-Medium"]);
  });

  it("counts each font as one unit and only reports 1 once the fonts are loaded", async () => {
    let finishFonts!: () => void;
    const fontsPending = new Promise<void>((resolve) => {
      finishFonts = resolve;
    });
    loadFontMock.mockImplementation(() => fontsPending);
    const progress = vi.fn();

    const done = preloadContextAssets(
      createContext([
        '[background(image="bg_rhodes_day")]',
        '[spellsticker(id="spell1", style="sami")]<p=1>x</>',
      ]),
      progress,
    );
    await vi.waitFor(() => expect(loadMock).toHaveBeenCalledTimes(1));
    // 背景图 + 对话框贴片两条资源已完成，三款字体还在下载：2 / 5。
    expect(progress).toHaveBeenLastCalledWith(2 / 5);
    expect(progress).not.toHaveBeenCalledWith(1);

    finishFonts();
    await done;
    expect(progress).toHaveBeenLastCalledWith(1);
  });

  it("lists every face for a used base and marks referenced faces", () => {
    const context = createContext([
      '[character(name="face_character#1")]',
      '[charslot(slot="m",name="face_character#2")]',
    ]);
    context.linkMap.face_character = {
      array: [
        { alias: "default", face: "face/1", group: 0, name: "1$1" },
        { alias: "smile", face: "face/2", group: 0, name: "2$1" },
        { alias: "angry", face: "face/3", group: 0, name: "3$1" },
      ],
      groups: [
        {
          base: "face/base",
          faceRect: { h: 80, w: 100, x: 120, y: 40 },
          mode: "face_overlay",
        },
      ],
      pos: { x: 0, y: 0 },
      size: { x: 0, y: 0 },
    };

    const manifest = collectContextAssetManifest(context);

    expect(manifest.faceAssets).toEqual([
      {
        baseUrl:
          "https://torappu.prts.wiki/assets/avg/characters/face/base.png",
        expression: "1$1",
        faceRect: { h: 80, w: 100, x: 120, y: 40 },
        faceUrl: "https://torappu.prts.wiki/assets/avg/characters/face/1.png",
        used: true,
      },
      {
        baseUrl:
          "https://torappu.prts.wiki/assets/avg/characters/face/base.png",
        expression: "2$1",
        faceRect: { h: 80, w: 100, x: 120, y: 40 },
        faceUrl: "https://torappu.prts.wiki/assets/avg/characters/face/2.png",
        used: true,
      },
      {
        baseUrl:
          "https://torappu.prts.wiki/assets/avg/characters/face/base.png",
        expression: "3$1",
        faceRect: { h: 80, w: 100, x: 120, y: 40 },
        faceUrl: "https://torappu.prts.wiki/assets/avg/characters/face/3.png",
        used: false,
      },
    ]);
    expect(manifest.urls).toEqual([
      "https://torappu.prts.wiki/assets/avg/characters/face/1.png",
      "https://torappu.prts.wiki/assets/avg/characters/face/base.png",
      "https://torappu.prts.wiki/assets/avg/characters/face/2.png",
    ]);
    expect(loadMock).not.toHaveBeenCalled();
  });

  it("resolves character refs with whitespace inside the suffix like native", () => {
    const context = createContext([
      '[charslot(slot="m",name="avg_4236_tmslot_1#3 $1")]',
    ]);
    context.linkMap.avg_4236_tmslot_1 = {
      array: [
        { alias: "", face: "tmslot/1", group: 0, name: "1$1" },
        { alias: "", face: "tmslot/2", group: 0, name: "2$1" },
        { alias: "", face: "tmslot/3", group: 0, name: "3$1" },
      ],
      groups: [
        {
          base: "tmslot/base",
          faceRect: { h: 80, w: 100, x: 120, y: 40 },
          mode: "face_overlay",
        },
      ],
      pos: { x: 0, y: 0 },
      size: { x: 0, y: 0 },
    };

    const manifest = collectContextAssetManifest(context);

    expect(
      manifest.faceAssets.map((asset) => ({
        expression: asset.expression,
        used: asset.used,
      })),
    ).toEqual([
      { expression: "1$1", used: false },
      { expression: "2$1", used: false },
      { expression: "3$1", used: true },
    ]);
  });

  it("preloads character command portraits using case-insensitive refs", async () => {
    const progress = vi.fn();
    const context = createContext([
      '[character(name="avg_1012_skadiSP_1#2",name2="char_empty")]',
      '[charslot(slot="m",name="avg_npc_180#3")]',
    ]);

    await preloadContextAssets(context, progress);

    expect(loadMock).toHaveBeenCalledTimes(1);
    expect(loadMock.mock.calls[0]?.[0]).toEqual([
      "https://torappu.prts.wiki/assets/avg/characters/avg_1012_skadisp_1/avg_1012_skadisp_2.png",
      "https://torappu.prts.wiki/assets/avg/characters/char_empty/char_empty.png",
      "https://torappu.prts.wiki/assets/avg/characters/avg_npc_180/avg_npc_180_3.png",
      DIALOG_FRAME_URL,
    ]);
    expect(progress).toHaveBeenCalledWith(1);
  });

  it("preloads background command images as background assets", async () => {
    const context = createContext(['[background(image="bg_rhodes_day")]']);

    await preloadContextAssets(context);

    expect(loadMock.mock.calls[0]?.[0]).toEqual([
      "https://torappu.prts.wiki/assets/avg/background/bg_rhodes_day.png",
      DIALOG_FRAME_URL,
    ]);
  });

  it("only requests textures for CG slots that load a sprite", () => {
    const context = createContext([
      '[cgitem(image="visible")]',
      '[cgitem(image="blocker_key",style="blocker")]',
      '[cgitemshake(image="shake_key")]',
      '[hidecgitem(image="hide_key")]',
    ]);
    expect(collectContextAssetUrls(context)).toEqual([
      "https://torappu.prts.wiki/assets/avg/images/visible.png",
    ]);
  });

  it("preloads avgdisplay bg content as a background asset", async () => {
    const context = createContext([
      '[avgdisplay(id="1",style="bg",name="bg_black",slot="bgover")]',
      '[avgdisplay(id="1")]',
    ]);

    await preloadContextAssets(context);

    expect(loadMock.mock.calls[0]?.[0]).toEqual([
      "https://torappu.prts.wiki/assets/avg/background/bg_black.png",
      DIALOG_FRAME_URL,
    ]);
  });

  it("preloads avgdisplay bg content addressed by a numeric style", async () => {
    const context = createContext([
      '[avgdisplay(id="1",style=5,name="bg_black",slot=1)]',
      '[avgdisplay(id="2",style=" +05 ",name="bg_white",slot="bgover")]',
    ]);

    await preloadContextAssets(context);

    expect(loadMock.mock.calls[0]?.[0]).toEqual([
      "https://torappu.prts.wiki/assets/avg/background/bg_black.png",
      "https://torappu.prts.wiki/assets/avg/background/bg_white.png",
      DIALOG_FRAME_URL,
    ]);
  });

  it("preloads gridbg tiles as background assets", async () => {
    const context = createContext([
      '[gridbg(imagegroup="47_g14_skyovercast_L1/47_g14_skyovercast_R1/47_g14_skyovercast_L2/47_g14_skyovercast_R2",solidwidth="1280/1280/1280/1280",solidheight="720/720/720/720")]',
    ]);

    await preloadContextAssets(context);

    expect(loadMock).toHaveBeenCalledTimes(1);
    expect(loadMock.mock.calls[0]?.[0]).toEqual([
      "https://torappu.prts.wiki/assets/avg/background/47_g14_skyovercast_l1.png",
      "https://torappu.prts.wiki/assets/avg/background/47_g14_skyovercast_r1.png",
      "https://torappu.prts.wiki/assets/avg/background/47_g14_skyovercast_l2.png",
      "https://torappu.prts.wiki/assets/avg/background/47_g14_skyovercast_r2.png",
      DIALOG_FRAME_URL,
    ]);
  });

  it("preloads verticalbg cggroup tiles as image assets", async () => {
    const context = createContext([
      '[verticalbg(cggroup="69_i12_1/69_i12_2",solidwidth="1600",solidheight="900/900")]',
    ]);

    await preloadContextAssets(context);

    expect(loadMock).toHaveBeenCalledTimes(1);
    expect(loadMock.mock.calls[0]?.[0]).toEqual([
      "https://torappu.prts.wiki/assets/avg/images/69_i12_1.png",
      "https://torappu.prts.wiki/assets/avg/images/69_i12_2.png",
      DIALOG_FRAME_URL,
    ]);
  });

  it("collects both imagegroup backgrounds and cggroup images from verticalbg", async () => {
    const context = createContext([
      '[verticalbg(imagegroup="47_g14_skyovercast_L1/47_g14_skyovercast_R1",cggroup="69_i12_1/69_i12_2",solidwidth="1280/1280",solidheight="720")]',
    ]);

    await preloadContextAssets(context);

    expect(loadMock).toHaveBeenCalledTimes(1);
    expect(loadMock.mock.calls[0]?.[0]).toEqual([
      "https://torappu.prts.wiki/assets/avg/background/47_g14_skyovercast_l1.png",
      "https://torappu.prts.wiki/assets/avg/background/47_g14_skyovercast_r1.png",
      "https://torappu.prts.wiki/assets/avg/images/69_i12_1.png",
      "https://torappu.prts.wiki/assets/avg/images/69_i12_2.png",
      DIALOG_FRAME_URL,
    ]);
  });

  it("collects only playmusic key and intro plus playsound key", async () => {
    const context = createContext([
      '[playmusic(key="$m",intro="$intro")]',
      '[playsound(key="$s",intro="$ignored")]',
      '[musicvolume(key="$ignored")]',
      '[stopsound(key="$ignored")]',
    ]);
    context.audioVariables = {
      ignored: "sound_beta_2/avg/ignored",
      intro: "sound_beta_2/avg/intro",
      m: "sound_beta_2/avg/music",
      s: "sound_beta_2/avg/sound",
    };

    await preloadContextAssets(context);

    expect(loadMock.mock.calls[0]?.[0]).toEqual([
      "https://torappu.prts.wiki/assets/audio/avg/music.mp3",
      "https://torappu.prts.wiki/assets/audio/avg/intro.mp3",
      "https://torappu.prts.wiki/assets/audio/avg/sound.mp3",
      DIALOG_FRAME_URL,
    ]);
  });

  it("preloads the URLs used by commands with boxed audio keys", async () => {
    const context = createContext([
      "[playmusic(key=7,intro=true)]",
      "[playsound(key=8)]",
      '[playsound(key="$unresolved")]',
    ]);

    await preloadContextAssets(context);

    expect(loadMock.mock.calls[0]?.[0]).toEqual([
      "7.mp3",
      "true.mp3",
      "8.mp3",
      DIALOG_FRAME_URL,
    ]);
  });

  it("collects boxed audio variables and skips empty intro variables", async () => {
    const context = createContext([
      '[playmusic(key="$track",intro="$no_intro")]',
      '[playsound(key="$effect")]',
    ]);
    context.audioVariables = { effect: true, no_intro: "", track: 7 };

    await preloadContextAssets(context);

    expect(loadMock.mock.calls[0]?.[0]).toEqual([
      "7.mp3",
      "true.mp3",
      DIALOG_FRAME_URL,
    ]);
  });
});

describe("own character resources", () => {
  it.each(["__proto__", "constructor"])(
    "preloads only an own %s entry",
    async (key) => {
      const context = createContext([`[Character(name="${key}")]`]);
      const node = context.linkMap.avg_1012_skadisp_1!;
      context.linkMap = {};
      await preloadContextAssets(context);
      const missing = collectContextAssetUrls(context);
      context.linkMap = Object.create({ [key]: node });
      expect(collectContextAssetUrls(context)).toEqual(missing);
      context.linkMap = normalizeCharacterMap({ [key]: node });
      expect(Object.getPrototypeOf(context.linkMap)).toBeNull();
      expect(collectContextAssetUrls(context).join(" ")).toContain(
        "avg_1012_skadisp_1",
      );
      await preloadContextAssets(context);
    },
  );
});
