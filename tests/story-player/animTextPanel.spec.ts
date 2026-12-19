import { Container, Text, Texture } from "pixi.js";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { parseSplitContent } from "@/widgets/StoryPlayer/engine/animText";
import { AnimTextPanel } from "@/widgets/StoryPlayer/engine/rendering/panels/AnimTextPanel";
import type { AnimTextInput } from "@/widgets/StoryPlayer/engine/types";

const { loadMock } = vi.hoisted(() => ({
  loadMock: vi.fn(async () => Texture.WHITE),
}));

vi.mock("pixi.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("pixi.js")>()),
  Assets: { cache: { has: () => false }, load: loadMock },
}));

function input(overrides: Partial<AnimTextInput> = {}): AnimTextInput {
  return {
    content: "",
    id: "at1",
    name: "group_location_stamp",
    position: { x: -400, y: -200 },
    style: "avg_both",
    ...overrides,
  };
}

// show() resolves after loading the view even with an unfinished tween.
const pendingTween = () => new Promise<void>(() => {});

function collectTexts(container: Container): Text[] {
  const texts: Text[] = [];
  for (const child of container.children) {
    if (child instanceof Text) texts.push(child);
    else if (child instanceof Container) texts.push(...collectTexts(child));
  }
  return texts;
}

async function stampTexts(
  panel: AnimTextPanel,
  layer: Container,
  input: AnimTextInput,
): Promise<{ main: Text; sub: Text }> {
  await panel.show(input);
  const root = layer.children.at(-1) as Container;
  const [main, sub] = collectTexts(root).sort(
    (a, b) => a.position.y - b.position.y,
  );
  return { main: main!, sub: sub! };
}

describe("AnimTextPanel", () => {
  beforeEach(() => {
    loadMock.mockClear();
  });

  it("returns the stamp animation separately from loading its sprites", async () => {
    const layer = new Container();
    const running = Promise.withResolvers<void>();
    const tween = vi.fn(
      (
        _durationMs: number,
        _step: (progress: number) => void,
        _complete?: () => void,
      ) => running.promise,
    );
    const panel = new AnimTextPanel(layer, tween);
    const onComplete = vi.fn();
    const animation = await panel.show(input(), onComplete);

    expect(layer.children).toHaveLength(1);
    expect(animation?.endReason).toBeUndefined();
    expect(onComplete).not.toHaveBeenCalled();
    const [, , complete] = tween.mock.calls[0]!;
    complete?.();
    running.resolve();
    expect(animation?.endReason).toBe("complete");
    await expect(animation?.completion).resolves.toBe("complete");
    expect(onComplete).toHaveBeenCalledTimes(1);
    panel.destroy();
  });

  it("fills slot i from <p=i+1> by index, so a <p=2>-only stamp lands in the sub slot", async () => {
    const layer = new Container();
    const panel = new AnimTextPanel(layer, pendingTween);

    const ordered = await stampTexts(
      panel,
      layer,
      input({
        content: "<p=1>维多利亚边境，布查特市</><p=2>一个月后</>",
      }),
    );
    expect(ordered.main.text).toBe("维多利亚边境，布查特市");
    expect(ordered.sub.text).toBe("一个月后");

    // 生产样本 level_main_15-12_end.txt:342 只写 <p=2> 且 avg_only_medium:
    // native 语义是槽 0 留空、文本进槽 1(sub),而非按出现顺序填 main。
    const skipped = await stampTexts(
      panel,
      layer,
      input({
        content: "<p=2>距离本舰骚乱开始已过去五十七分钟</>",
        style: "avg_only_medium",
      }),
    );
    expect(skipped.main.text).toBe("");
    expect(skipped.sub.text).toBe("距离本舰骚乱开始已过去五十七分钟");
    expect(skipped.main.visible).toBe(false);
    expect(skipped.sub.visible).toBe(true);
  });

  it("unescapes literal \\n into a newline before split parsing", async () => {
    const layer = new Container();
    const panel = new AnimTextPanel(layer, pendingTween);
    const { main } = await stampTexts(
      panel,
      layer,
      input({
        content: String.raw`<p=1>第一行\n第二行</>`,
      }),
    );
    expect(main.text).toBe("第一行\n第二行");
  });

  it("drops <p=0> with a warning and keeps other slots intact", async () => {
    const layer = new Container();
    const warning = vi.fn();
    const panel = new AnimTextPanel(layer, pendingTween, warning);
    const { main, sub } = await stampTexts(
      panel,
      layer,
      input({
        content: "<p=0>非法段</><p=1>主行</><p=2>副行</>",
      }),
    );
    expect(warning).toHaveBeenCalledWith(
      "animtext split content id should start with 1, not 0",
    );
    expect(main.text).toBe("主行");
    expect(sub.text).toBe("副行");
  });

  it("hides the sub row for avg_only_heavy and rejects unknown templates", async () => {
    const layer = new Container();
    const warning = vi.fn();
    const panel = new AnimTextPanel(layer, pendingTween, warning);
    const { main, sub } = await stampTexts(
      panel,
      layer,
      input({
        content: "<p=1>舰船附近的无人地带</>",
        style: "avg_only_heavy",
      }),
    );
    expect(main.text).toBe("舰船附近的无人地带");
    expect(main.visible).toBe(true);
    expect(sub.visible).toBe(false);

    await panel.show(input({ content: "<p=1>x</>", name: "other" }));
    expect(warning).toHaveBeenCalledWith("unsupported_visual animtext:other");
    expect(layer.children).toHaveLength(1);
  });

  it("renders <color> spans inside a slot through tag styles", async () => {
    const layer = new Container();
    const panel = new AnimTextPanel(layer, pendingTween);
    const { main } = await stampTexts(
      panel,
      layer,
      input({ content: "<p=1><color=#ff0000>红</color>字</>" }),
    );
    // Intentional deviation from the prefab's m_RichText 0: see
    // AnimTextPanel.text.
    expect(main.text).toBe("<_cff0000>红</_cff0000>字");
    expect(main.style.tagStyles).toEqual({ _cff0000: { fill: "#ff0000" } });
  });

  it("uses the prefab's DynFontLoader fonts for the two slots", async () => {
    const layer = new Container();
    const panel = new AnimTextPanel(layer, pendingTween);
    const { main, sub } = await stampTexts(
      panel,
      layer,
      input({ content: "<p=1>主</><p=2>副</>" }),
    );
    const font = ({ style }: Text) => ({
      fontFamily: [style.fontFamily].flat()[0],
      fontSize: style.fontSize,
      fontStyle: style.fontStyle,
      fontWeight: style.fontWeight,
    });
    expect(font(main)).toEqual({
      fontFamily: "SourceHanSansCN-Heavy",
      fontSize: 30,
      fontStyle: "normal",
      fontWeight: "900",
    });
    expect(font(sub)).toEqual({
      fontFamily: "NotoSansHans-Medium",
      fontSize: 26,
      fontStyle: "normal",
      fontWeight: "500",
    });
  });
});

describe("parseSplitContent", () => {
  it("parses <p=N> ids like Int32.TryParse", () => {
    const warning = vi.fn();
    expect(
      parseSplitContent("<p= 1 >a</><p=+2>b</>", { onWarning: warning }),
    ).toEqual(
      new Map([
        [0, "a"],
        [1, "b"],
      ]),
    );
    expect(warning).not.toHaveBeenCalled();

    // N ≤ 0 hits the native LogError; a failed parse or Int32 overflow is
    // dropped silently.
    expect(
      parseSplitContent("<p=-1>x</><p=abc>y</><p=99999999999>z</>", {
        onWarning: warning,
      }),
    ).toEqual(new Map());
    expect(warning).toHaveBeenCalledTimes(1);
    expect(warning).toHaveBeenCalledWith(
      "animtext split content id should start with 1, not 0",
    );
  });

  it("keeps the last span for a repeated id", () => {
    expect(parseSplitContent("<p=1>a</><p=1>b</>")).toEqual(
      new Map([[0, "b"]]),
    );
  });

  it("closes the innermost p/@/$ span on </> and folds it into the parent", () => {
    expect(parseSplitContent("<p=1>a<p=2>b</>c</>")).toEqual(
      new Map([
        [0, "abc"],
        [1, "b"],
      ]),
    );
    expect(parseSplitContent("<p=1><$v>A</>B</><p=2>C</>")).toEqual(
      new Map([
        [0, "AB"],
        [1, "C"],
      ]),
    );

    const warning = vi.fn();
    expect(
      parseSplitContent("<p=1><@cc.vup>A</>B</>", { onWarning: warning }),
    ).toEqual(new Map([[0, "AB"]]));
    expect(warning).toHaveBeenCalledWith(
      "unsupported_visual animtext rich text style:@cc.vup",
    );
  });

  it("converts color/b/i spans and keeps unknown tags literally", () => {
    expect(
      parseSplitContent(
        "<p=1><color=#ff0000>红</color><b>粗</b><i>斜</i><size=20>大</size></>",
      ),
    ).toEqual(
      new Map([
        [0, "<color=#ff0000>红</color><b>粗</b><i>斜</i><size=20>大</size>"],
      ]),
    );
  });

  it("stores nothing for spans that never close", () => {
    expect(parseSplitContent("<p=1>abc")).toEqual(new Map());
    // `color` only closes on `</color>`, so the bare `</>` stays inside it and
    // the enclosing <p=1> never closes.
    expect(parseSplitContent("<p=1><color=#f00>A</></>")).toEqual(new Map());
  });
});
