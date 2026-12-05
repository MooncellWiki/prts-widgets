import {
  Assets,
  BufferImageSource,
  CanvasTextMetrics,
  Container,
  Graphics,
  NineSliceSprite,
  Rectangle,
  Sprite,
  Text,
  TextStyle,
  Texture,
  type UniformGroup,
} from "pixi.js";

import { INTERLUDE_ASSETS } from "../../../assets";
import importedClips from "../../../assets/interlude/clips.json";
import {
  ANIMTEXT_MAIN_FONT_FAMILY,
  ANIMTEXT_MAIN_FONT_WEIGHT,
} from "../../font";
import { getCachedTexture } from "../core/TextureAsset";

import { buildActiveWave } from "./interludeWave";

// interlude mask 模板体系的 Web 重建。
//
// Native provenance:`avg/[UC]Common/MaskTemplate/{maskId}` 下 `CutinTemplate`
// (及 2.7.61+ 子类 `CutinTemplateDialogView`)prefab,资源在 `avg/[uc]common.ab`
// (CDN 热更包,不在 APK 基包);channel 骨架与 `direction` 动画在
// `ui/[uc]common.ab` 的 `cutin_controller`/`cutin_channel`/`cutin_charslot`。
// 布局数值逐项转写自 2.7.81 资源版本 26-10-14 的 prefab RectTransform dump
// (2026-10-21);动画关键帧与切线取自 2791 PC 资源，见 `assets/interlude/clips.json`。逆向
// 记录:arknights-rev `docs/commands/avg-interlude-command.md` §6/§8/§13.1。
//
// 坐标:Unity 的 anchoredPosition/localPosition 已换算到 PIXI(y 取反);
// RectTransform 的 anchor/pivot 折算成父节点内的固定偏移(见各模板注释)。
//
// Web 适配(有意近似,非原生行为):
// - stencil 读写通道(`UIStencilGraphic`/`UIStencilComponent`)用 PIXI
//   `Graphics` mask 近似:mask 图形挂在写入者(`_imgMask`/`img_char_mask`)
//   节点下,自动跟随模板的 DOScale/位移/入场动画;读取者(通道内容层、
//   vertical 的 `img_unknown`、dialog 的 `img_bg`/`img_char`)以它裁切。

/** `assets/interlude/clips.json` 的结构(AnimationClip typetree 转写)。 */
interface ClipKey<T> {
  t: number;
  v: T;
  inSlope: T;
  outSlope: T;
}
interface ClipCurve<T> {
  path: string;
  attr?: string;
  keys: ClipKey<T>[];
}
type ClipVector = { x: number; y: number; z: number };
interface ClipValues {
  position: ClipVector;
  rotation: ClipVector & { w: number };
  scale: ClipVector;
  float: number;
}
type ClipSection = { [K in keyof ClipValues]: ClipCurve<ClipValues[K]>[] };
type ClipMap = Record<string, ClipSection | undefined>;

const CLIPS = importedClips as unknown as ClipMap;

function curve<K extends keyof ClipValues>(
  clip: string,
  section: K,
  path: string,
  attr?: string,
): ClipCurve<ClipValues[K]> | null {
  const c = CLIPS[clip];
  if (!c) return null;
  for (const cu of c[section]) {
    if (
      cu.path === path &&
      (section !== "float" || attr === undefined || cu.attr === attr)
    ) {
      return cu;
    }
  }
  return null;
}

/** The six 2791 legacy AnimationClips use unweighted Hermite tangents. */
function sampleComponent<T>(
  cu: ClipCurve<T> | null,
  t: number,
  fallback: number,
  read: (value: T) => number,
): number {
  if (!cu || cu.keys.length === 0) return fallback;
  const keys = cu.keys;
  if (t <= keys[0]!.t) return read(keys[0]!.v);
  for (let i = 1; i < keys.length; i++) {
    const right = keys[i]!;
    if (t > right.t) continue;
    if (t === right.t) return read(right.v);
    const left = keys[i - 1]!;
    const duration = right.t - left.t;
    const u = (t - left.t) / duration;
    const u2 = u * u;
    const u3 = u2 * u;
    return (
      (2 * u3 - 3 * u2 + 1) * read(left.v) +
      (u3 - 2 * u2 + u) * duration * read(left.outSlope) +
      (3 * u2 - 2 * u3) * read(right.v) +
      (u3 - u2) * duration * read(right.inSlope)
    );
  }
  return read(keys[keys.length - 1]!.v);
}

function sample(
  cu: ClipCurve<number> | null,
  t: number,
  fallback: number,
): number {
  return sampleComponent(cu, t, fallback, (value) => value);
}

function sampleVec2(
  cu: ClipCurve<ClipVector> | null,
  t: number,
  fallback: { x: number; y: number },
): { x: number; y: number } {
  return {
    x: sampleComponent(cu, t, fallback.x, (v) => v.x),
    y: sampleComponent(cu, t, fallback.y, (v) => v.y),
  };
}

/** 对话框只绕 Z 轴旋转，归一化四元数不改变 z/w 的比值。 */
function sampleRotZ(
  cu: ClipCurve<ClipValues["rotation"]> | null,
  t: number,
): number {
  const z = sampleComponent(cu, t, 0, (v) => v.z);
  const w = sampleComponent(cu, t, 1, (v) => v.w);
  return 2 * Math.atan2(z, w);
}

/** 各动画时长(秒),取自关键帧末端。 */
const clipEnd = (name: string): number => {
  const c = CLIPS[name];
  if (!c) return 0;
  let end = 0;
  for (const sec of [c.position, c.rotation, c.scale, c.float]) {
    for (const cu of sec) {
      if (cu.keys.length > 0)
        end = Math.max(end, cu.keys[cu.keys.length - 1]!.t);
    }
  }
  return end;
};

export const CLIP_SECONDS = {
  squareShow: clipEnd("square_show"),
  dialogIntroLeft: clipEnd("dialog_left"),
  dialogIntroRight: clipEnd("dialog_right"),
  horiMaskOpen: clipEnd("hori_mask_open"),
  direction: clipEnd("dir_right"),
} as const;

export interface InterludeTextureSet {
  iconBack: Texture;
  unknownVertical: Texture;
  unknownSquare: Texture;
  commonFrame: Texture;
  waveBase: Texture;
  waveDissolve: Texture;
  waveShadow: Texture;
  dialogGrad: Texture;
  dialogFrame: Texture;
  maskSoftEdge: Texture;
}

const templateTextureUrls = {
  iconBack: INTERLUDE_ASSETS.icon_back,
  unknownVertical: INTERLUDE_ASSETS.unknown_vertical,
  unknownSquare: INTERLUDE_ASSETS.unknown_square,
  commonFrame: INTERLUDE_ASSETS.common_frame,
  waveBase: INTERLUDE_ASSETS.wave_base,
  waveDissolve: INTERLUDE_ASSETS.wave_dissolve,
  waveShadow: INTERLUDE_ASSETS.wave_shadow,
  dialogGrad: INTERLUDE_ASSETS.dialog_grad,
  dialogFrame: INTERLUDE_ASSETS.dialog_frame,
  maskSoftEdge: INTERLUDE_ASSETS.mask_soft_edge,
} satisfies Record<keyof InterludeTextureSet, string>;

/** 模板贴图懒加载(随 widget 打包的静态资源)。 */
export function loadInterludeTextures():
  InterludeTextureSet | Promise<InterludeTextureSet> {
  const cached: Array<[string, Texture]> = [];
  const entries = Object.entries(templateTextureUrls);
  for (const [name, url] of entries) {
    const texture = getCachedTexture(url);
    if (!texture) {
      return Assets.load<Texture>(Object.values(templateTextureUrls)).then(
        (textures) =>
          Object.fromEntries(
            entries.map(([key, path]) => [key, textures[path]]),
          ) as unknown as InterludeTextureSet,
      );
    }
    cached.push([name, texture]);
  }
  return Object.fromEntries(cached) as unknown as InterludeTextureSet;
}

type Vec2 = { x: number; y: number };

/** dialog `img_char` 的 prefab rect(`_ApplyDialogCharLayoutOverride` 每次恢复)。 */
export const DIALOG_CHAR_SIZE = 1380;

/** 2.7.61 `CutinTemplateDialogView` 的节点。 */
export interface DialogNodes {
  /**
   * `group_left/right`:`_dialogGroup`(CanvasGroup)兼入场动画根。pivot 在
   * 左中/右中,节点原点即 pivot,入场的 scale/rotation 绕它进行。
   */
  group: Container;
  /** `img_char_mask`(stencil 写入,入场动画缩放其 y)。 */
  charMask: Container;
  /** `img_frame`(入场动画缩放;left 的 prefab localScale.x = -1)。 */
  frameImg: Container;
  /** `img_char`:立绘落点,固定 1380x1380 rect。 */
  charImage: Sprite;
  /** `img_bg`:type 2 背景落点,固定 rect(不 SetNativeSize)。 */
  bgImage: Sprite;
  right: boolean;
  /** prefab `group_*` 的 anchoredPosition.x(入场动画无 clip 时的静止位)。 */
  restX: number;
  /** prefab `img_char` 的 anchoredPosition(char_part 中心系)。 */
  charBase: Vec2;
  bgSize: Vec2;
}

/** 模板内被面板/动画访问的节点集合。 */
export interface TemplateNodes {
  /** 模板根(`mask_container` 下;面板按 offset 摆放)。 */
  root: Container;
  /**
   * 根节点的水平锚:基类 ShowCutinMask 写 localPosition = offset(相对
   * mask_container 中心);dialog 写 anchoredPosition = offset,而它的
   * anchor/pivot 在左中/右中,即贴屏幕左/右边缘。
   */
  anchor: "center" | "left" | "right";
  /** `_scaleTrans ?? transform`:style 0/2 的 ts DOScale 与 clear 收缩目标。 */
  scaleNode: Container;
  /** scaleNode 的 prefab localScale。 */
  initialScale: Vec2;
  /** `_imgMask`(或 dialog 的 `img_char_mask`)所在节点。 */
  maskNode: Container;
  /** 裁切图形:模板与通道内容层(root_bkg_* / root_char_*)共享 stencil 窗口。 */
  maskGraphics: Graphics;
  /** 模板配了 `_imgMask`(style 1/2 才 Join 3s DOFade;dialog 无)。 */
  hasImgMask: boolean;
  /** 模板内读 `_imgMask` stencil 的 `_components`。 */
  stencilReaders?: readonly Container[];
  /**
   * `_animWrapper` + `_animLocs[0]`:style 3 时播放且 m_cutinSeq = null(立即
   * 完成)。null = 没有 animWrapper,style 3 什么都不播,仍走 1s 地板。
   */
  animatorClip: "hori_mask_open" | null;
  /**
   * 模板根上 legacy Animation 的默认 clip(`playAutomatically`):实例化即
   * 播放,与 style 无关(square 模板与其 deco 同挂这一条)。
   */
  autoClip: "square_show" | null;
  /** `_emptyImg`。 */
  emptyImage: Sprite | null;
  /** square `back_shadow` 的 sizeDelta 写入(content_mask 随之内缩 36)。 */
  setBackShadowSize: ((width: number, height: number) => void) | null;
  /** square `back_shadow` 的 CanvasGroup(alpha 作用到整个子树)。 */
  backShadowGroup: Container | null;
  dialog: DialogNodes | null;
  /** 模板默认尺寸(prefab sizeDelta;命令 size≈0 时沿用)。 */
  defaultSize: Vec2;
  /** 写 sizeDelta 后按各子节点的锚定规则重排。 */
  resize: (width: number, height: number) => void;
}

export interface DecoNodes {
  /** deco 根(`deco_container` 下;面板按 offset 摆放)。 */
  root: Container;
  /** `text_name` 及其横向布局(仅 square deco 有)。 */
  setName?: (name: string) => void;
  /**
   * `TwoStateToggle.set_selected`:selected 显示 `wave_active`(说话中的波形),
   * 否则显示 `wave_stop`(静止横线);Awake(`_setWithAwake`)默认未选中。
   */
  setSwitch: (selected: boolean) => void;
  /** square deco 的 `group_wave`/`group_name`/`group_frame_common`(入场动画目标)。 */
  waveGroup: Container | null;
  nameGroup: Container | null;
  frameGroup: NineSliceSprite | null;
}

function centeredSprite(
  texture: Texture,
  width: number,
  height: number,
): Sprite {
  const s = new Sprite(texture);
  s.anchor.set(0.5);
  s.width = width;
  s.height = height;
  return s;
}

// 2791 UIGradientGraphic._DrawVerticalColoredTapeByPoint interpolates the
// opaque Color32 stops of bg_defaul_gradient at 0, 0.5 and 1. Sample from
// the first texel center to the last so resizing preserves all three stops.
type Rgb = readonly [number, number, number];
function gradientTexture(top: Rgb, middle: Rgb, bottom: Rgb): Texture {
  const source = new BufferImageSource({
    width: 1,
    height: 3,
    format: "rgba8unorm",
    scaleMode: "linear",
    resource: Uint8Array.of(...top, 255, ...middle, 255, ...bottom, 255),
  });
  return new Texture({ source, frame: new Rectangle(0, 0.5, 1, 2) });
}

const verticalGradient = gradientTexture(
  [174, 173, 173],
  [88, 88, 88],
  [180, 180, 180],
);
const squareGradient = gradientTexture(
  [77, 77, 77],
  [103, 103, 103],
  [158, 158, 158],
);

function slicedImage(
  texture: Texture,
  width: number,
  height: number,
  border: number,
): NineSliceSprite {
  return new NineSliceSprite({
    anchor: 0.5,
    bottomHeight: border,
    height,
    leftWidth: border,
    rightWidth: border,
    texture,
    topHeight: border,
    width,
  });
}

/** 以节点原点为中心(重)画裁切矩形。 */
function drawMaskRect(g: Graphics, width: number, height: number): void {
  const w = Math.max(0, width);
  const h = Math.max(0, height);
  g.clear()
    .rect(-w / 2, -h / 2, w, h)
    .fill(0xff_ff_ff);
}

/**
 * Pixi updates only the last batched draw of a shared Graphics mask.
 * Keep template masks unbatched so every reader follows open/close transforms.
 */
function createMaskGraphics(): Graphics {
  const maskGraphics = new Graphics();
  maskGraphics.context.batchMode = "no-batch";
  return maskGraphics;
}

/**
 * 按原生 prefab 层级建模板。缺少相应 prefab 时返回 null。
 * 返回时尺寸为 prefab 默认值,面板按命令 `size`(≈0 时保持默认)调用 `resize`。
 */
export function buildTemplate(
  maskId: string,
  tex: InterludeTextureSet,
): TemplateNodes | null {
  const root = new Container();

  if (maskId === "group_interclude_vertical_common") {
    // root 320x760。back_shadow(icon_back,20px 九宫格,拉伸锚定 = 根尺寸)即 `_scaleTrans`,
    // 其下 content_mask(`_imgMask`,每边内缩 18)→ bg_defaul_gradient。
    // img_unknown 283x720 是 root 的直接子节点:不随 ts 缩放,但它是
    // content_mask 的 stencil 读取者(`_components`),被窗口裁切。
    const scaleNode = new Container();
    const backShadow = slicedImage(tex.iconBack, 320, 760, 20);
    const gradient = centeredSprite(verticalGradient, 320 - 36, 760 - 36);
    const maskNode = new Container();
    const maskGraphics = createMaskGraphics();
    maskNode.addChild(maskGraphics);
    scaleNode.addChild(backShadow, gradient, maskNode);
    const unknown = centeredSprite(tex.unknownVertical, 283, 720);
    unknown.mask = maskGraphics;
    root.addChild(scaleNode, unknown);
    const resize = (width: number, height: number): void => {
      backShadow.width = width;
      backShadow.height = height;
      gradient.width = Math.max(0, width - 36);
      gradient.height = Math.max(0, height - 36);
      drawMaskRect(maskGraphics, width - 36, height - 36);
    };
    resize(320, 760);
    return {
      root,
      anchor: "center",
      scaleNode,
      initialScale: { x: 1, y: 1 },
      maskNode,
      maskGraphics,
      hasImgMask: true,
      stencilReaders: [unknown],
      animatorClip: null,
      autoClip: null,
      emptyImage: unknown,
      setBackShadowSize: null,
      backShadowGroup: null,
      dialog: null,
      defaultSize: { x: 320, y: 760 },
      resize,
    };
  }

  if (maskId === "group_interclude_square_common") {
    // root 300x300(`_scaleTrans` 为空 → DOScale 作用于 root)。back_shadow 使用20px 九宫格,
    // 是居中定尺寸的 250x250(带 CanvasGroup),所以命令 size 只改 root 的
    // sizeDelta,子节点不随之变化;content_mask(`_imgMask`)拉伸内缩 36 →
    // 214x214,其下 bg_defaul_gradient + bg_custom_holder/img_unknown(居中
    // 214x214,不读 stencil)。入场动画见 applySquareShow。
    const backShadowGroup = new Container();
    const backShadow = slicedImage(tex.iconBack, 250, 250, 20);
    const gradient = centeredSprite(squareGradient, 214, 214);
    const unknown = centeredSprite(tex.unknownSquare, 214, 214);
    const maskNode = new Container();
    const maskGraphics = createMaskGraphics();
    maskNode.addChild(maskGraphics);
    backShadowGroup.addChild(backShadow, gradient, unknown, maskNode);
    root.addChild(backShadowGroup);
    const setBackShadowSize = (width: number, height: number): void => {
      backShadow.width = width;
      backShadow.height = height;
      gradient.width = Math.max(0, width - 36);
      gradient.height = Math.max(0, height - 36);
      drawMaskRect(maskGraphics, width - 36, height - 36);
    };
    setBackShadowSize(250, 250);
    return {
      root,
      anchor: "center",
      scaleNode: root,
      initialScale: { x: 1, y: 1 },
      maskNode,
      maskGraphics,
      hasImgMask: true,
      animatorClip: null,
      autoClip: "square_show",
      emptyImage: unknown,
      setBackShadowSize,
      backShadowGroup,
      dialog: null,
      defaultSize: { x: 300, y: 300 },
      resize: () => {},
    };
  }

  const horizon = maskId === "ui_cutin_mask_horizon";
  if (
    maskId === "ui_cutin_mask_vertical" ||
    horizon ||
    maskId === "ui_cutin_mask_angle"
  ) {
    // 2791 PC 纯 stencil 模板的 _imgMask 随根节点拉伸。
    // horizon 支持 avg_cutin_hori_com_mask。vertical 与 angle 初始收起。
    const vertical = maskId === "ui_cutin_mask_vertical";
    const angled = maskId === "ui_cutin_mask_angle";
    const maskNode = new Container();
    const maskGraphics = createMaskGraphics();
    maskNode.addChild(maskGraphics);
    root.addChild(maskNode);
    const edges: Array<{ sprite: Sprite; side: number; height: number }> = [];
    if (angled) {
      // Unity 逆时针 20°，Pixi 的 Y 轴方向相反。
      root.rotation = -Math.PI / 9;
      for (const [side, height] of [
        [1, 19.47],
        [-1, 5],
      ] as const) {
        const sprite = new Sprite({ texture: tex.maskSoftEdge, tint: 0 });
        sprite.anchor.set(0.5, 0);
        if (side > 0) sprite.rotation = Math.PI;
        root.addChild(sprite);
        edges.push({ sprite, side, height });
      }
    }
    const defaultSize = vertical
      ? { x: 337.3, y: 788.5 }
      : { x: 1689.2, y: 335.27 };
    const resize = (width: number, height: number): void => {
      drawMaskRect(maskGraphics, width, height);
      for (const { sprite, side, height: edgeHeight } of edges) {
        sprite.setSize(Math.max(0, width), edgeHeight);
        sprite.y = (side * height) / 2;
      }
    };
    resize(defaultSize.x, defaultSize.y);
    return {
      root,
      anchor: "center",
      scaleNode: root,
      initialScale: { x: vertical ? 0 : 1, y: angled ? 0 : 1 },
      maskNode,
      maskGraphics,
      hasImgMask: true,
      animatorClip: horizon ? "hori_mask_open" : null,
      autoClip: null,
      emptyImage: null,
      setBackShadowSize: null,
      backShadowGroup: null,
      dialog: null,
      defaultSize,
      resize,
    };
  }

  if (
    maskId === "interlude_dialog_left" ||
    maskId === "interlude_dialog_right"
  ) {
    // 2.7.61 CutinTemplateDialogView。left:root 1280x720,anchor/pivot (0,0.5)
    // → group_left(anchor/pivot (0,0.5),+10x,400x350)→ char_part(anchor/
    // pivot (0,0.5),300x300,中心在 group pivot +150)→ img_char_mask
    // (485x403.4 @+48x,stencil 写入)/ img_bg(550x570 @(-12.23,17.7))/
    // img_char(1380x1380 @(0,-520))两个读取者;img_frame 473x426 锚在
    // group 中心(+200)@(0,-12.6),localScale.x = -1。right 是独立 prefab
    // (锚在右中,char_part 在 group pivot -100、中心 -250,img_char_mask
    // 485x399.69 @(3,-3.5),img_bg 620.42x590.9 @(120,0),img_frame 不翻转)。
    const right = maskId === "interlude_dialog_right";
    const restX = right ? -10 : 10;
    const group = new Container();
    group.position.set(restX, 0);
    const charPart = new Container();
    charPart.position.set(right ? -250 : 150, 0);
    const charMask = new Container();
    charMask.position.set(right ? 3 : 48, right ? 3.5 : 0);
    // 2791 UIMeshImage.OnPopulateMesh / _MatchMeshWithRectTransform
    // (0x1815D0E00 / 0x1815D1720). The perimeter vertices below are in
    // prefab pixels: mesh vertex × 485 / mesh bounds width, with Y flipped.
    // _RefreshModelMatIfNeeded scales about the mesh origin.
    const outline = right
      ? [
          { x: -115.618, y: -149.237 },
          { x: 308.508, y: -197.507 },
          { x: 308.508, y: 202.185 },
          { x: -85.181, y: 157.064 },
          { x: -176.492, y: -31.712 },
        ]
      : [
          { x: -259.807, y: 208.052 },
          { x: -259.807, y: -195.35 },
          { x: 161.673, y: -146.751 },
          { x: 225.193, y: -27.39 },
          { x: 132.746, y: 161.44 },
        ];
    const maskGraphics = createMaskGraphics().poly(outline).fill(0xff_ff_ff);
    charMask.addChild(maskGraphics);
    const bgSize = right ? { x: 620.42, y: 590.9 } : { x: 550, y: 570 };
    const bgImage = centeredSprite(tex.dialogGrad, bgSize.x, bgSize.y);
    bgImage.position.set(right ? 120 : -12.23, right ? 0 : -17.7);
    const charBase = { x: 0, y: 520 };
    const charImage = new Sprite(Texture.EMPTY);
    charImage.anchor.set(0.5);
    charImage.position.set(charBase.x, charBase.y);
    charImage.visible = false;
    const charContent = new Container();
    charContent.addChild(bgImage, charImage);
    charContent.mask = maskGraphics;
    charPart.addChild(charMask, charContent);
    const frameImg = new Container();
    frameImg.position.set(right ? -200 : 200, 12.6);
    frameImg.scale.set(right ? 1 : -1, 1);
    frameImg.addChild(centeredSprite(tex.dialogFrame, 473, 426));
    group.addChild(charPart, frameImg);
    root.addChild(group);
    return {
      root,
      anchor: right ? "right" : "left",
      scaleNode: root,
      initialScale: { x: 1, y: 1 },
      maskNode: charMask,
      maskGraphics,
      hasImgMask: false,
      stencilReaders: [charContent],
      animatorClip: null,
      autoClip: null,
      emptyImage: null,
      setBackShadowSize: null,
      backShadowGroup: null,
      dialog: {
        group,
        charMask,
        frameImg,
        charImage,
        bgImage,
        right,
        restX,
        charBase,
        bgSize,
      },
      defaultSize: { x: 1280, y: 720 },
      // group 锚在 root 的左中/右中(与 root pivot 重合),root 尺寸不影响布局。
      resize: () => {},
    };
  }

  return null;
}

/**
 * wave_shadow + wave_active(4 片 wave_base 80x42,pivot (1,0),x=±4.8,以
 * scale ±1 镜像成上下左右对称的波形)+ wave_stop(2 片 80x3.98 灰线)。
 */
function buildWaves(
  tex: InterludeTextureSet,
  waveUniforms: UniformGroup,
): {
  shadow: Sprite;
  active: Container;
  stop: Container;
} {
  const shadow = centeredSprite(tex.waveShadow, 220.14, 130);
  shadow.alpha = 0.672;
  const active = buildActiveWave(tex.waveBase, tex.waveDissolve, waveUniforms);
  const stop = new Container();
  for (const [x, sx] of [
    [4.8, 1],
    [-4.8, -1],
  ] as const) {
    const w = new Sprite(tex.waveBase);
    w.anchor.set(1, 0.5);
    w.width = 80;
    w.height = 3.98;
    w.scale.x *= sx;
    w.tint = 0x8c_8c_8c;
    w.position.set(x, 0);
    stop.addChild(w);
  }
  return { shadow, active, stop };
}

/**
 * 按原生 deco prefab 建装饰层(`CutinTemplate._decoPrefab`)。root 的 prefab
 * 摆位会被 ShowCutinMask 的 `localPosition = offset` 覆盖,故原点即通道
 * 中心 + offset,与模板根重合。
 */
export function buildDeco(
  maskId: string,
  tex: InterludeTextureSet,
  waveUniforms: UniformGroup,
): DecoNodes | null {
  if (maskId === "group_interclude_vertical_common") {
    // 167.55x100,localScale (1,1.15):wave_shadow/wave_active/wave_stop 直挂根下,
    // 无 text_name。
    const root = new Container();
    root.scale.set(1, 1.15);
    const { shadow, active, stop } = buildWaves(tex, waveUniforms);
    root.addChild(shadow, active, stop);
    const setSwitch = (selected: boolean): void => {
      active.visible = selected;
      stop.visible = !selected;
    };
    setSwitch(false);
    return {
      root,
      setSwitch,
      waveGroup: null,
      nameGroup: null,
      frameGroup: null,
    };
  }

  if (maskId === "group_interclude_square_common") {
    // 300x300:group_wave @(0,-136) localScale (1,0.75) + group_frame_common
    // 236x236(interclude_common_frame)+ group_name @(-145.3,-85.19)
    // {name_back(icon_back)+ text_name(18px、(0.196,0.196,0.196)、
    // MiddleLeft、SourceHanSansCN-Heavy)}。
    const root = new Container();
    const waveGroup = new Container();
    waveGroup.position.set(0, 136);
    waveGroup.scale.set(1, 0.75);
    const { shadow, active, stop } = buildWaves(tex, waveUniforms);
    waveGroup.addChild(shadow, active, stop);
    // 2791 common_frame is a Sliced Image with 16px edges at reference PPU100.
    const frameGroup = slicedImage(tex.commonFrame, 236, 236, 16);
    const nameGroup = new Container();
    nameGroup.position.set(-145.3, 85.19);
    // group_name has a left pivot, a 120px minimum width and a 23px height.
    // name_back ignores the horizontal layout and stretches 20px beyond it.
    const nameBack = slicedImage(tex.iconBack, 160, 63, 20);
    nameBack.anchor.x = 0;
    nameBack.x = -20;
    const brick = new Graphics().rect(5, -7, 14, 14).fill(0x28_28_28);
    const label = new Text({
      text: "",
      style: new TextStyle({
        fill: 0x32_32_32,
        fontSize: 18,
        fontFamily: [ANIMTEXT_MAIN_FONT_FAMILY, "sans-serif"],
        fontWeight: ANIMTEXT_MAIN_FONT_WEIGHT,
      }),
    });
    label.anchor.set(0, 0.5);
    // 5px left padding + 14px brick + 5px spacing.
    label.x = 24;
    nameGroup.addChild(nameBack, brick, label);
    const setName = (name: string): void => {
      if (!name || label.text === name) return;
      label.text = name;
      const { width } = CanvasTextMetrics.measureText(name, label.style);
      nameBack.width = Math.max(120, width + label.x + 5) + 40;
    };
    root.addChild(waveGroup, frameGroup, nameGroup);
    const setSwitch = (selected: boolean): void => {
      active.visible = selected;
      stop.visible = !selected;
    };
    setSwitch(false);
    return { root, setName, setSwitch, waveGroup, nameGroup, frameGroup };
  }

  return null;
}

/**
 * avg_interclude_square_common_show 在 t 秒的姿态。模板根与 deco 根的
 * Animation 都以它为 `playAutomatically` 默认 clip:模板侧只有 back_shadow
 * 路径命中,deco 侧命中 group_frame_common/group_name/group_wave。
 */
export function applySquareShow(
  nodes: {
    setBackShadowSize: ((width: number, height: number) => void) | null;
    backShadowGroup: Container | null;
    frameGroup: NineSliceSprite | null;
    nameGroup: Container | null;
    waveGroup: Container | null;
  },
  t: number,
): void {
  const { backShadowGroup, frameGroup, nameGroup, waveGroup } = nodes;
  // back_shadow 居中定尺寸:m_SizeDelta 即绝对尺寸(40.1 → 250)。
  nodes.setBackShadowSize?.(
    sample(
      curve("square_show", "float", "back_shadow", "m_SizeDelta.x"),
      t,
      250,
    ),
    sample(
      curve("square_show", "float", "back_shadow", "m_SizeDelta.y"),
      t,
      250,
    ),
  );
  if (backShadowGroup) {
    backShadowGroup.alpha = sample(
      curve("square_show", "float", "back_shadow", "m_Alpha"),
      t,
      1,
    );
  }
  if (frameGroup && !frameGroup.destroyed) {
    // Resize the nine-slice geometry as Unity resizes the RectTransform.
    frameGroup.setSize(
      sample(
        curve("square_show", "float", "group_frame_common", "m_SizeDelta.x"),
        t,
        236,
      ),
      sample(
        curve("square_show", "float", "group_frame_common", "m_SizeDelta.y"),
        t,
        236,
      ),
    );
    frameGroup.alpha = sample(
      curve("square_show", "float", "group_frame_common", "m_Alpha"),
      t,
      1,
    );
  }
  if (nameGroup && !nameGroup.destroyed) {
    nameGroup.position.x = sample(
      curve("square_show", "float", "group_name", "m_AnchoredPosition.x"),
      t,
      -145.3,
    );
    nameGroup.alpha = sample(
      curve("square_show", "float", "group_name", "m_Alpha"),
      t,
      1,
    );
  }
  if (waveGroup && !waveGroup.destroyed) {
    waveGroup.position.y = -sample(
      curve("square_show", "float", "group_wave", "m_AnchoredPosition.y"),
      t,
      -136,
    );
    waveGroup.alpha = sample(
      curve("square_show", "float", "group_wave", "m_Alpha"),
      t,
      1,
    );
  }
}

/** 对话框入场动画(avg_dialogue_left/right,挂在 group 上)在 t 秒的姿态。 */
export function applyDialogIntro(dialog: DialogNodes, t: number): void {
  const name = dialog.right ? "dialog_right" : "dialog_left";
  const { group, charMask, frameImg } = dialog;
  const sc = sampleVec2(curve(name, "scale", ""), t, { x: 1, y: 1 });
  group.scale.set(sc.x, sc.y);
  // Unity z 轴正向为逆时针(y 向上);PIXI rotation 正向为顺时针(y 向下)。
  group.rotation = -sampleRotZ(curve(name, "rotation", ""), t);
  group.position.x = sample(
    curve(name, "float", "", "m_AnchoredPosition.x"),
    t,
    dialog.restX,
  );
  group.alpha = sample(curve(name, "float", "", "m_Alpha"), t, 1);
  const cm = sampleVec2(curve(name, "scale", "char_part/img_char_mask"), t, {
    x: 1,
    y: 1,
  });
  charMask.scale.set(cm.x, cm.y);
  // clip 的 img_frame 曲线自带 prefab 的 x 符号(left 为 -1)。
  const fi = sampleVec2(curve(name, "scale", "img_frame"), t, {
    x: dialog.right ? 1 : -1,
    y: 1,
  });
  frameImg.scale.set(fi.x, fi.y);
}

/**
 * `_ApplyDialogCharLayoutOverride`:先恢复缓存的 prefab 布局(1380x1380 @
 * (0,-520)),再叠加 `icharpos` 偏移(x/y 都加)、按 `icharscale` 乘 localScale。
 */
export function layoutDialogChar(
  dialog: DialogNodes,
  offset: Vec2,
  scaleMul: Vec2,
): void {
  const img = dialog.charImage;
  const tw = img.texture.width || 1;
  const th = img.texture.height || 1;
  img.scale.set(
    (DIALOG_CHAR_SIZE / tw) * scaleMul.x,
    (DIALOG_CHAR_SIZE / th) * scaleMul.y,
  );
  img.position.set(dialog.charBase.x + offset.x, dialog.charBase.y - offset.y);
}

/** `_RefreshDialogBackground`:换图保持 prefab rect;null = 清空并隐藏。 */
export function setDialogBackground(
  dialog: DialogNodes,
  texture: Texture | null,
): void {
  const img = dialog.bgImage;
  if (!texture) {
    img.texture = Texture.EMPTY;
    img.visible = false;
    return;
  }
  img.texture = texture;
  img.width = dialog.bgSize.x;
  img.height = dialog.bgSize.y;
  img.visible = true;
}

/** avg_cutin_hori_com_mask(y 轴 0→1 开幕,1.8s 后合上)在 t 秒的姿态。 */
export function applyHoriMaskOpen(maskNode: Container, t: number): void {
  const sc = sampleVec2(curve("hori_mask_open", "scale", "ui_cutin_mask"), t, {
    x: 1,
    y: 1,
  });
  maskNode.scale.set(sc.x, sc.y);
}

/**
 * `direction=rin/lin` 的通道横扫动画(avg_cutin_hori_{right,left}_in_chanel,
 * 2.083s)在 t 秒的姿态:root_bkg_* / root_char_* 的 scale 弹入 + poz 漂移,
 * 通道 CanvasGroup alpha 包络 0→1→0。
 */
export function applyDirectionClip(
  nodes: {
    alphaTarget: Container;
    bkgScale: Container;
    bkgPoz: Container;
    charScale: Container;
    charPoz: Container;
  },
  direction: "rin" | "lin",
  t: number,
): void {
  const name = direction === "rin" ? "dir_right" : "dir_left";
  nodes.alphaTarget.alpha = sample(curve(name, "float", "", "m_Alpha"), t, 1);
  const bs = sampleVec2(curve(name, "scale", "root_bkg_scale"), t, {
    x: 1,
    y: 1,
  });
  nodes.bkgScale.scale.set(bs.x, bs.y);
  nodes.bkgScale.position.y = -sample(
    curve(name, "float", "root_bkg_scale", "m_AnchoredPosition.y"),
    t,
    0,
  );
  nodes.bkgPoz.position.x = sample(
    curve(name, "float", "root_bkg_scale/root_bkg_poz", "m_AnchoredPosition.x"),
    t,
    0,
  );
  const cs = sampleVec2(curve(name, "scale", "root_char_scale"), t, {
    x: 1,
    y: 1,
  });
  nodes.charScale.scale.set(cs.x, cs.y);
  nodes.charScale.position.y = -sample(
    curve(name, "float", "root_char_scale", "m_AnchoredPosition.y"),
    t,
    0,
  );
  nodes.charPoz.position.x = sample(
    curve(
      name,
      "float",
      "root_char_scale/root_char_poz",
      "m_AnchoredPosition.x",
    ),
    t,
    0,
  );
}
