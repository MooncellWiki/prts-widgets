import {
  Container,
  Graphics,
  Rectangle,
  RenderLayer,
  Sprite,
  Texture,
  type Size,
} from "pixi.js";

import { STORY_HEIGHT, STORY_WIDTH } from "../../types";

import { VideoFrame } from "./VideoFrame";

// 2791 sharedassets1.assets, AVGController (3630) canvas holder config.
export const sceneCanvasOrder = {
  background: 1,
  bgover: 10,
  cgitem: 180,
  cgover: 131,
  character: 61,
  charover: 70,
  cutin: 180,
  // EffectCanvas (2492) on AVGCamera_Scene.
  effect: 181,
  image: 121,
  largeBackground: 2,
  showItem: 130,
  video: 353,
} as const;

/** AVGCanvasLayerHolder._CalculateNewLayer (2791 @ 0x184167D50). */
export function canvasOrderForLayer(base: number, layer: number): number {
  return base + 10 * (layer - 1);
}

// AVGCamera_Scene is orthographic and looks along +Z. Keep depth separate
// from the integer canvas order, including for overlapping effect instances.
const sceneQueue = new WeakMap<Container, number>();
// Queue overrides apply to the material slot. Most transparent effects
// use 3000, with GrabPass at 3100. Keep the integer canvas order intact.
export function setSceneQueue(draw: Container, queue: number) {
  if ((sceneQueue.get(draw) ?? 3000) === queue) return;
  sceneQueue.set(draw, queue);
  draw.depthOfChildModified();
}
const sceneDepth = new WeakMap<Container, number>();
export function setSceneDepth(draw: Container, z: number) {
  if (sceneDepth.get(draw) === z) return;
  sceneDepth.set(draw, z);
  // Pixi caches the layer's draw instructions until the sort order changes.
  draw.depthOfChildModified();
}

/**
 * Unity's SceneCanvas and CgItemCanvas share AVGCamera_Scene. A Pixi
 * RenderLayer reproduces their nested canvases' overrideSorting while
 * SceneCanvas/panel_avg still owns the transform used by camerashake.
 */
export class LayerGraph {
  readonly background = new Container();
  readonly avgDisplayBackground = new Container();
  readonly avgDisplayCharacter = new Container();
  readonly avgDisplayCg = new Container();
  readonly blocker = new Container();
  readonly characters = new Container();
  readonly battleEffects = new Container();
  readonly cgItems = new Container();
  readonly cutins = new Container();
  readonly curtains = new Container();
  readonly gridBackground = new Container();
  readonly images = new Container();
  readonly animTexts = new Container();
  readonly showItems = new Container();
  readonly scene = new Container();
  readonly sceneCamera = new Container();
  readonly sceneDraw = new RenderLayer({ sortableChildren: true });
  readonly sceneViewport = new Container();
  readonly ui = new Container();
  readonly world = new Container();
  readonly video = new VideoFrame();
  readonly domVideoMask = new Sprite({
    anchor: 0.5,
    blendMode: "erase",
    eventMode: "none",
    texture: Texture.WHITE,
    visible: false,
  });

  constructor() {
    // AVGSceneEffectManager._EnsureSourceDesc uses the camera's full viewport.
    // Scene contents can be smaller, larger, or move during camerashake.
    this.sceneCamera.filterArea = new Rectangle(
      0,
      0,
      STORY_WIDTH,
      STORY_HEIGHT,
    );
    this.video.position.set(STORY_WIDTH / 2, STORY_HEIGHT / 2);
    this.video.zIndex = sceneCanvasOrder.video;
    this.domVideoMask.position.copyFrom(this.video.position);
    for (const slots of [
      this.cgItems,
      this.avgDisplayBackground,
      this.avgDisplayCharacter,
      this.avgDisplayCg,
    ]) {
      slots.on("childAdded", (root) => this.sceneDraw.attach(root));
    }
  }

  attach(stage: Container): void {
    this.scene.addChild(
      this.background,
      this.gridBackground,
      this.avgDisplayBackground,
      this.characters,
      this.avgDisplayCharacter,
      this.images,
      this.showItems,
      this.avgDisplayCg,
      this.cutins,
    );
    const fixedCanvases = [
      [this.background, sceneCanvasOrder.background],
      [this.gridBackground, sceneCanvasOrder.largeBackground],
      [this.characters, sceneCanvasOrder.character],
      [this.images, sceneCanvasOrder.image],
      [this.showItems, sceneCanvasOrder.showItem],
      [this.cutins, sceneCanvasOrder.cutin],
    ] as const;
    // At an equal sortingOrder Unity draws SceneCanvas before CgItemCanvas.
    // PC 2801 ForwardShaderRenderLoop::RenderObjectSorter (RVA 0x33ABC0)
    // compares transparent renderer distance before batching.
    this.sceneDraw.sortFunction = (a, b) =>
      a.zIndex - b.zIndex ||
      Number(a.parent === this.cgItems) - Number(b.parent === this.cgItems) ||
      (sceneQueue.get(a) ?? 3000) - (sceneQueue.get(b) ?? 3000) ||
      (sceneDepth.get(b) ?? 0) - (sceneDepth.get(a) ?? 0);
    for (const [root, order] of fixedCanvases) {
      root.zIndex = order;
      this.sceneDraw.attach(root);
    }
    // 2791 story.unity's EmptyCamera (level7, Camera 143) clears to opaque
    // black before AVGCamera_Scene (1708), which clears only the depth.
    const clearColor = new Graphics()
      .rect(0, 0, STORY_WIDTH, STORY_HEIGHT)
      .fill(0x000000);
    this.sceneCamera.addChild(
      clearColor,
      this.scene,
      this.battleEffects,
      this.cgItems,
      this.video,
      this.sceneDraw,
    );
    this.sceneDraw.attach(this.video);
    this.sceneViewport.addChild(this.sceneCamera, this.domVideoMask);
    this.world.addChild(this.sceneViewport);
    // 2791 UICanvas/panel_avg draws panel_blocker, panel_displayable and
    // panel_curtains in that sibling order above the scene canvases.
    this.world.addChild(this.blocker, this.animTexts, this.curtains);
    stage.addChild(this.world);
    stage.addChild(this.ui);
  }

  /**
   * 2791 VideoCanvas (2503) draws on AVGCamera_Scene at order 353, so
   * scene effects also see its opacity during fades. The video_player
   * prefab draws only its centered player rect. For DOM playback, erase
   * the same rect from the canvas below the blocker and HUD.
   */
  setVideoFrame(opacity: number, size?: Size, texture?: Texture): void {
    const visible = size !== undefined && opacity > 0;
    this.video.visible = visible && texture !== undefined;
    this.video.alpha = opacity;
    this.video.setFrame(texture ?? Texture.EMPTY);
    this.domVideoMask.visible = visible && texture === undefined;
    this.domVideoMask.alpha = opacity;
    if (size) {
      this.video.scale.set(size.width, size.height);
      this.domVideoMask.setSize(size);
    }
  }
}
