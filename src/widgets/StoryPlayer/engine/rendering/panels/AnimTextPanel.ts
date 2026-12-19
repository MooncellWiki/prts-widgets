import {
  Assets,
  Container,
  Sprite,
  Text,
  TextStyle,
  type Texture,
  type TextStyleOptions,
} from "pixi.js";

import { STAMP_ASSETS } from "../../../assets";
import { parseSplitContent } from "../../animText";
import {
  createExecutionHandle,
  type AnimationPreparation,
  type ExecutionHandle,
} from "../../execution";
import {
  ANIMTEXT_MAIN_FONT_FAMILY,
  ANIMTEXT_MAIN_FONT_WEIGHT,
  DIALOG_FONT_FAMILY,
  DIALOG_FONT_WEIGHT,
} from "../../font";
import {
  buildTagStyles,
  parseRichChars,
  richCharsToTaggedText,
} from "../../richtext";
import { STORY_HEIGHT, STORY_WIDTH, type AnimTextInput } from "../../types";
import { getCachedTexture } from "../core/TextureAsset";

import type { TweenRunner } from "../core/TweenRunner";

const ANIMATION_MS = 5000;
type StampPart = keyof typeof STAMP_ASSETS;
type StampTextures = Record<StampPart, Texture>;
const stampParts = Object.keys(STAMP_ASSETS) as StampPart[];

function lerpKeyframes(
  time: number,
  frames: ReadonlyArray<readonly [number, number]>,
): number {
  if (time <= frames[0]![0]) return frames[0]![1];
  for (let index = 1; index < frames.length; index += 1) {
    const next = frames[index]!;
    const previous = frames[index - 1]!;
    if (time <= next[0]) {
      const progress = (time - previous[0]) / (next[0] - previous[0]);
      return previous[1] + (next[1] - previous[1]) * progress;
    }
  }
  return frames.at(-1)![1];
}

/**
 * Port scope: `Torappu.AVG.AVGDisplayableExecutor._ExecuteAnimatedText` and
 * the serialized `AVG/AnimateText/group_location_stamp` prefab's visible
 * timeline. Sprite construction and keyframe playback are a Web/PIXI
 * adaptation, not a port of Unity Animator internals.
 *
 * `AnimTextInput.id` is intentionally unused: native `InitView` records it
 * into `m_stampId`, and `_ExecuteAnimatedTextClean` (2.7.71 VA 0x183ecec90)
 * would dismiss stamps by that id (or all of them for an empty id), but it is
 * only reached from `_ExecuteAnimatedText`'s `CmdParam.clear` branch — and
 * `_GenParamWithCmd` (2.7.71 VA 0x183ecf210) reads `clear` without storing it,
 * so the branch is dead. `GetExecutors` (2.7.71 VA 0x183ece380) registers only
 * `animtext`/`avgdisplay`, so the `[animtextclean]` lines in story data hit no
 * executor either. Stamps are therefore only cleared wholesale
 * (`_CleanAllTextStamps` on reset / script end).
 */
export class AnimTextPanel {
  private readonly stamps = new Map<Container, ExecutionHandle>();
  private generation = 0;

  constructor(
    private readonly layer: Container,
    private readonly tween: TweenRunner["run"],
    private readonly onWarning?: (detail: string) => void,
  ) {}

  show(input: AnimTextInput, onComplete?: () => void): AnimationPreparation {
    // Native loads any template via
    // `ResourceRouter.GetAVGAnimateTextTemplatePath` (`AVG/AnimateText/{0}`,
    // 2.7.71 VA 0x183f386c0) and LogError+throws when the prefab is missing. This
    // widget intentionally crops to the only template that exists in the
    // game data (`group_location_stamp`); other names warn and no-op.
    if (input.name !== "group_location_stamp") {
      this.onWarning?.(`unsupported_visual animtext:${input.name}`);
      return;
    }

    const generation = this.generation;
    const draw = (loaded: Texture[]) => {
      if (generation !== this.generation) return;
      const textures = Object.fromEntries(
        stampParts.map((name, index) => [name, loaded[index]]),
      ) as StampTextures;
      return this.playStamp(input, textures, onComplete);
    };
    const textures = stampParts.map((name) => {
      const url = STAMP_ASSETS[name];
      return getCachedTexture(url) ?? Assets.load<Texture>(url);
    });
    if (
      textures.every(
        (texture): texture is Texture => !(texture instanceof Promise),
      )
    ) {
      return draw(textures);
    }
    return Promise.all(textures).then(draw, () => {
      this.onWarning?.("missing animtext prefab sprites: group_location_stamp");
    });
  }

  private playStamp(
    input: AnimTextInput,
    textures: StampTextures,
    onComplete?: () => void,
  ): ExecutionHandle {
    const root = new Container();
    root.position.set(
      STORY_WIDTH / 2 + input.position.x,
      STORY_HEIGHT / 2 - input.position.y,
    );

    const shadow = this.sprite(
      textures.back_shadow,
      root,
      -244.14,
      0,
      520,
      209.06,
      0,
      0.5,
    );
    const outer = this.sprite(textures.frame_outer, root, -143.42, 0, 123, 123);
    const iconGroup = new Container();
    iconGroup.position.set(-143.42, 0);
    root.addChild(iconGroup);
    const iconBack = this.sprite(textures.icon_back, iconGroup, 0, 0, 74, 74);
    iconBack.alpha = 0.6;
    const inner = this.sprite(textures.frame_inner, iconGroup, 0, 0, 53, 53);
    inner.alpha = 0.6;
    const comps = this.sprite(textures.icon_comps, iconGroup, 0, 0, 14, 42);
    comps.alpha = 0;
    const bricks = [
      [-5.5, -5.5],
      [5.5, -5.5],
      [5.5, 5.5],
      [-5.5, 5.5],
    ].map(() => {
      const brick = this.sprite(textures.icon_start, iconGroup, 0, 0, 11, 11);
      brick.alpha = 0;
      return brick;
    });

    const textGroup = new Container();
    textGroup.position.set(-93.42, 0);
    root.addChild(textGroup);
    const gradient = this.sprite(
      textures.back_gradient,
      textGroup,
      -70,
      0,
      260,
      87,
    );
    gradient.anchor.set(0.5);
    gradient.alpha = 0.15;
    const parts = parseSplitContent(input.content, {
      onWarning: this.onWarning,
    });
    // Prefab fonts come from DynFontLoader: text_main loads
    // SourceHanSansCN-Heavy, text_sub NotoSansHans-Medium, both FontStyle
    // Normal.
    const main = this.text(parts.get(0) ?? "", 30, {
      fontFamily: [ANIMTEXT_MAIN_FONT_FAMILY, "sans-serif"],
      fontWeight: ANIMTEXT_MAIN_FONT_WEIGHT,
    });
    const sub = this.text(parts.get(1) ?? "", 26, {
      fontFamily: [DIALOG_FONT_FAMILY, "sans-serif"],
      fontWeight: DIALOG_FONT_WEIGHT,
    });
    main.anchor.set(0, 0.5);
    sub.anchor.set(0, 0.5);
    main.position.set(0, -20);
    sub.position.set(0, 20);
    main.visible = input.style !== "avg_only_medium";
    sub.visible = input.style !== "avg_only_heavy";
    textGroup.addChild(main, sub);

    root.alpha = 0;
    this.layer.addChild(root);
    const animation = createExecutionHandle(onComplete !== undefined);
    this.stamps.set(root, animation);
    const isAlive = () => !root.destroyed;
    const update = (progress: number) => {
      if (!isAlive()) return;
      const time = progress * 5;
      root.alpha = lerpKeyframes(time, [
        [0, 0],
        [1 / 3, 1],
        [4, 1],
        [5, 0],
      ]);
      outer.width = outer.height = lerpKeyframes(time, [
        [0, 25],
        [1 / 3, 109.74],
        [5 / 6, 123],
        [5, 140.01],
      ]);
      inner.width = inner.height = lerpKeyframes(time, [
        [0, 16],
        [1 / 3, 50.1],
        [5 / 6, 53],
        [5, 55.81],
      ]);
      outer.alpha = lerpKeyframes(time, [
        [0, 1],
        [2.5, 1],
        [4.5, 0],
      ]);
      iconGroup.alpha = lerpKeyframes(time, [
        [0, 1],
        [4.5, 1],
        [5, 0],
      ]);
      comps.alpha = lerpKeyframes(time, [
        [0, 0],
        [0.95, 0],
        [1.1167, 1],
      ]);
      textGroup.x = lerpKeyframes(time, [
        [0, -121.03],
        [1 / 3, -97.31],
        [5 / 6, -93.42],
        [5, -85.35],
      ]);
      for (const [index, brick] of bricks.entries()) {
        const [endX, endY] = [
          [-5.5, -5.5],
          [5.5, -5.5],
          [5.5, 5.5],
          [-5.5, 5.5],
        ][index]!;
        brick.alpha = lerpKeyframes(time, [
          [0, 0],
          [1 / 12, 1],
          [0.8167, 1],
          [0.9667, 0],
        ]);
        brick.position.set(
          lerpKeyframes(time, [
            [0, 0],
            [2 / 3, endX * 0.92],
            [0.9167, endX],
          ]),
          lerpKeyframes(time, [
            [0, 0],
            [2 / 3, endY * 0.92],
            [0.9167, endY],
          ]),
        );
      }
      shadow.visible = true;
    };
    const complete = () => {
      if (isAlive()) {
        animation.end();
        onComplete?.();
      } else animation.end("reset");
    };
    void this.tween(ANIMATION_MS, update, complete, { isAlive });
    return animation;
  }

  clear(): void {
    this.generation += 1;
    for (const [stamp, animation] of this.stamps) {
      animation.end("reset");
      stamp.destroy({ children: true });
    }
    this.stamps.clear();
  }

  destroy(): void {
    this.clear();
  }

  /**
   * Renders rich-text spans through the shared rich-text pipeline.
   *
   * Intentional deviation: native `group_location_stamp` serializes
   * `m_RichText` 0 on both Texts, and neither `InitView` (2.7.71 VA
   * 0x183ed1470), the stamp's clips nor any AVG code turns `supportRichText`
   * on, so native would show the tags `RichTextConvertTagsHandler` keeps as
   * literal text. That is a per-prefab setting (the spellsticker prefabs have
   * it on) and no animtext in the corpus carries tags; tags would only ship in
   * animtext content once they render in game, so we parse them instead of
   * betting on the current prefab flag.
   */
  private text(
    content: string,
    fontSize: number,
    font: Pick<TextStyleOptions, "fontFamily" | "fontWeight">,
  ): Text {
    const chars = parseRichChars(content);
    const style = new TextStyle({
      fill: "#ffffff",
      ...font,
      fontSize,
    });
    style.tagStyles = buildTagStyles(chars);
    return new Text({ style, text: richCharsToTaggedText(chars) });
  }

  private sprite(
    texture: Texture,
    parent: Container,
    x: number,
    y: number,
    width: number,
    height: number,
    anchorX = 0.5,
    anchorY = 0.5,
  ): Sprite {
    const sprite = new Sprite(texture);
    sprite.anchor.set(anchorX, anchorY);
    sprite.position.set(x, y);
    sprite.width = width;
    sprite.height = height;
    parent.addChild(sprite);
    return sprite;
  }
}
