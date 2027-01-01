import type { AnimationPreparation, ExecutionHandle } from "./execution";
import type { RichChar } from "./richtext";

export const STORY_WIDTH = 1280;
export const STORY_HEIGHT = 720;

// Int64 values with 16+ digits use bigint to distinguish them from Double.
export type StoryCommandScalar = boolean | number | bigint | string | null;

// Json.NET DateTime and JToken values have their own ToString. Keeping them
// boxed also prevents AVGVariableConfig from treating JValue strings as $keys.
export class CommandToken {
  constructor(
    private readonly text: string,
    readonly json = text,
    readonly scalar?: StoryCommandScalar,
  ) {}

  toString(): string {
    return this.text;
  }
}

export type StoryCommandValue = StoryCommandScalar | CommandToken;
export type StoryCommandArgs = Record<string, StoryCommandValue>;

export interface StoryFaceRect {
  h: number;
  w: number;
  x: number;
  y: number;
}

export interface StoryCharacterFaceAsset {
  baseUrl: string;
  expression: string;
  faceRect: StoryFaceRect;
  faceUrl: string;
  used: boolean;
}

export interface StoryCharacterGroupFaceOverlay {
  base: string;
  faceRect: StoryFaceRect;
  mode: "face_overlay";
}

export interface StoryCharacterGroupSingle {
  mode: "single";
}

export type StoryCharacterGroup =
  StoryCharacterGroupFaceOverlay | StoryCharacterGroupSingle;

export interface StoryCharacterEntry {
  alias: string;
  /**
   * Where the entry sits in the prefab: `spriteGroups[body].sprites[index]`,
   * the slot `$N#M` addresses. Unrelated to `group`, which indexes the
   * deduplicated face-overlay `groups`. Absent in older character.json.
   */
  body?: number;
  face?: string;
  group: number;
  image?: string;
  index?: number;
  name: string;
}

export interface StoryLinkNode {
  array: StoryCharacterEntry[];
  /**
   * `spriteGroups[body].sprites.Length` for every body of an
   * `AVGCharacterSpriteHubGroup` prefab, base sprites and placeholder rows
   * included -- `array` lists neither, so the lengths `SetImage`'s off-by-one
   * bounds guards compare against are not derivable from it. Absent for a
   * legacy flat `AVGCharacterSpriteHub` (whose guard is correct) and in older
   * character.json.
   */
  bodies?: number[];
  groups: StoryCharacterGroup[];
  pos: { x: number; y: number };
  size: { x: number; y: number };
}

export interface ParsedCommandLine {
  variablesResolved?: true;
  args: StoryCommandArgs;
  /** Set when the parameter list cannot be read as a command dictionary. */
  argsInvalid?: true;
  argsError?: string;
  /** A successfully resolved null root. args remains the safe lookup view. */
  argsNull?: true;
  command: string;
  content: string;
  kind: "command";
  lineNumber: number;
  paramPresent: boolean;
  raw: string;
  trailingText: string;
}

export interface ParsedDialogueLine {
  variablesResolved?: true;
  kind: "dialogue";
  lineNumber: number;
  raw: string;
  speaker: string;
  text: string;
}

export interface ParsedNarrationLine {
  kind: "narration";
  lineNumber: number;
  raw: string;
  text: string;
}

export type ParsedLine =
  ParsedCommandLine | ParsedDialogueLine | ParsedNarrationLine;

export interface StoryMetadata {
  args: StoryCommandArgs;
  characterSortType: string;
  denyAutoSwitchScene: boolean;
  dontClearGameObjectPoolOnStart: boolean;
  fitMode: "BLACK_MASK" | "DEFAULT";
  id: string;
  isAutoable: boolean;
  isSkippable: boolean;
  isTutorial: boolean;
  isVideoOnly: boolean;
  title: string;
}

export type PlayerState =
  | "error"
  | "finished"
  | "idle"
  | "running"
  | "waiting_decision"
  | "waiting_input"
  | "waiting_timer"
  | "waiting_video";
export type AutoPlayMode = "button_auto" | "default" | "quick_play";

export interface AutoPlayState {
  buttonSpeedLevel: number;
  mode: AutoPlayMode;
  quickSpeedLevel: number;
}

/** 一次已执行的选择：decisionId 用该 decision 源行的 lineNumber */
export interface RuntimeChoiceSelection {
  decisionId: number;
  optionIndex: number;
  value: number;
}

/** 点击的选项下标和写入闸门的值。不同选项可复用 value。 */
export interface DecisionSelection {
  /** 点击的选项下标；-1 表示面板未经点击被清除（跳过/销毁） */
  optionIndex: number;
  /** 点击项的 value（`values[optionIndex] ?? 0`，缺项取 0 与原生 `_GetOptionValue` 越界分支一致），写入 decisionSelectValue */
  value: number;
}

/**
 * decision 自动决策钩子（Web 调试侧用，无原生对应）。返回要选的
 * optionIndex；返回 null 或越界值时回落到 DecisionPanel 人工选择。
 */
export type DecisionPolicy = (decision: {
  decisionId: number;
  options: readonly string[];
  values: readonly number[];
}) => number | null;

/** seekToLine 推送的跳转阶段；reached/missed/aborted 为终态 */
export type LineSeekPhase = "seeking" | "reached" | "missed" | "aborted";

/** seekToLine 的进度/终态通知 */
export interface LineSeekUpdate {
  phase: LineSeekPhase;
  /** missed 终态的成因：正常播完还是出错 */
  reason?: "error" | "finished";
  target: number;
}

/** 播放器当前播放位置：显示中的源行 + 实际执行过的全部选择历史 */
export interface RuntimeLogPosition {
  lineIndex: number | null;
  selections: RuntimeChoiceSelection[];
}

export interface RuntimeWarning {
  command?: string;
  cursor: number;
  detail?: string;
  lineNumber?: number;
  type:
    | "error"
    | "invalid_parameter"
    | "missing_asset"
    | "parse"
    | "unsupported_command"
    | "unsupported_visual"
    | "unknown_command";
}

export interface CharacterSlotInput {
  action?:
    "jump" | "move" | "rotate" | "setpos" | "shake" | "shakemove" | "zoom";
  angle?: number;
  alphaFrom?: number;
  /**
   * May be negative on the charslot path: native passes a nameless command's
   * `ato` (default -1) straight into `SlotChangeAlpha`, and the renderer
   * clamps only at the write, so the fade reaches full transparency early
   * exactly as the vertex-colour tween does.
   */
  alphaTo?: number;
  blackEnd?: number;
  blackStart?: number;
  block?: boolean;
  characterKey?: string;
  circles?: number;
  delayMs?: number;
  dimmed?: boolean;
  durationMs?: number;
  enterFrom?: "down" | "left" | "right" | "up";
  enterPosition?: { x: number; y: number };
  expression?: string;
  fadeIdentity?: string;
  focus?: number;
  focusDurationMs?: number;
  /**
   * charslot 的 focus 是全量重刷:`_ProcessFocusArray` 清零后按列表点亮,
   * 不认识的取值(含 "n"/"none"/"a")= 全部槽 unfocus。focusSlots 为点亮集。
   */
  focusMode?: "subset";
  focusSlots?: string[];
  inverse?: boolean;
  /**
   * The raw `name` ref, which is what native stores as
   * `AVGCharacterSlot.m_currentKey` and compares verbatim in `Set`
   * (2791 @ 0x184237BC0) to decide whether to reset the slot offset. Distinct from
   * `fadeIdentity`, which is the alias/index-stripped id used only to skip the
   * image cross-fade.
   */
  nativeKey?: string;
  positionFrom?: { x: number; y: number };
  positionTo?: { x: number; y: number };
  posZoom?: { x: number; y: number };
  power?: number;
  randomness?: number;
  /** 换图 crossfade 时长(native = `duration`,非 `fadetime`) */
  replaceFadeMs?: number;
  scaleX?: number;
  scaleY?: number;
  /** The charslot `end` flag. Defaults to true. */
  sequenceEnd?: boolean;
  slot: string;
  stop?: boolean;
  times?: number;
  transType?: number;
}

export interface CharacterActionInput {
  /**
   * Exit-only: present when the command carries BOTH xpos and ypos (native
   * TryGetParam<int> pair). `SetCharPos` writes it as the absolute
   * `_offset.localPosition` — the slot-anchor displacement (y up) that the
   * `_GenExitPosition` rows also live in, not story-space coordinates.
   */
  absolutePosition?: { x: number; y: number };
  block: boolean;
  /**
   * Native reads `direction` only in the exit branch with GetOrDefault
   * "left"; `_GenExitPosition` also accepts up/down. Undefined here means the
   * raw value was not one of the four native directions (native exits to the
   * slot rest anchor (0,0)).
   */
  direction?: "down" | "left" | "right" | "up";
  durationMs: number;
  /**
   * Zoom-only: native reads xpos/ypos as the [0,1] RectTransform pivot of the
   * character image (default 0.5/0.5, y measured from the bottom like Unity).
   * Runtime rejects out-of-range pivots before dispatch (native no-ops).
   */
  pivot?: { x: number; y: number };
  power: number;
  /**
   * DOShakePosition randomness. Native key is `random` (int, degrees, default
   * 10): the radius each shake waypoint's direction jitters around the
   * previous direction flipped by 180° (DOTween.Shake Full mode).
   */
  randomness: number;
  rotationFromDeg: number;
  rotationLeftDeg: number;
  rotationRightDeg: number;
  scaleX?: number;
  scaleY?: number;
  slot: string;
  stop: boolean;
  times: number;
  type: "exit" | "jump" | "move" | "shake" | "zoom";
  xOffset: number;
  yOffset: number;
}

export interface BlockerInput {
  block: boolean;
  /** Signed scaled duration. Zero selects the native immediate branch. */
  fadeMs: number;
  from: { a: number; b: number; g: number; r: number };
  image?: string;
  inverse: boolean;
  style: "default" | "slider" | "verticalslider";
  to: { a: number; b: number; g: number; r: number };
}

export interface CurtainInput {
  alphaFrom?: number;
  alphaTo?: number;
  block: boolean;
  delayMs: number;
  direction: number;
  /** Signed scaled duration. Zero selects the native immediate branch. */
  fadeMs: number;
  fillFrom?: number;
  fillTo: number;
  grad: boolean;
}

export interface CameraShakeInput {
  block: boolean;
  durationMs: number;
  fadeOut: boolean;
  infinite: boolean;
  randomness: number;
  stop: boolean;
  vibrato: number;
  xStrength: number;
  yStrength: number;
}

export interface CgItemShakeInput extends Omit<CameraShakeInput, "stop"> {
  key: string;
}

export type FocusColorMode = "Colorinverse" | "Grayscale" | "None";

export interface FocusOutInput {
  block: boolean;
  durationMs: number;
  from?: number;
  id: string;
  to: number;
  type: string;
}

export interface FocusParamInput {
  blur: boolean;
  color: FocusColorMode;
}

export interface BackgroundInput {
  block: boolean;
  fadeMs: number;
  scaleX: number;
  scaleY: number;
  screenAdapt?: "coverall" | "fill" | "height" | "showall" | "width";
  tiled: boolean;
  /**
   * Native `width`/`height` params of `AVGImagePanel._LoadImage`
   * (GetOrDefault<float>("width", 1.0)): multipliers applied to the
   * SetNativeSize rect before screenadapt, not pixel sizes.
   */
  width?: number;
  height?: number;
  x: number;
  y: number;
}

export interface BackgroundTweenInput {
  block: boolean;
  durationMs: number;
  /**
   * DOTween `Ease` name or ordinal string (`"OutQuad"`, `"6"`), resolved via
   * the GetEnum Linear default when missing or unparseable.
   */
  ease?: string;
  /** `SetLoops(2*!loop-1)`: true → infinite Restart loop from the From pose. */
  loop?: boolean;
  xFrom?: number;
  xScaleFrom?: number;
  xScaleTo?: number;
  xTo?: number;
  yFrom?: number;
  yScaleFrom?: number;
  yScaleTo?: number;
  yTo?: number;
}

export interface ImageTweenInput {
  block: boolean;
  durationMs: number;
  ease: string;
  /** `SetLoops(2*!loop-1)`: true → infinite Restart loop from the From pose. */
  loop?: boolean;
  xFrom?: number;
  xScaleFrom?: number;
  xScaleTo?: number;
  xTo?: number;
  yFrom?: number;
  yScaleFrom?: number;
  yScaleTo?: number;
  yTo?: number;
}

export interface ImageRotateInput {
  angleDeg: number;
  block: boolean;
  circles: number;
  durationMs: number;
  inverse: boolean;
}

export interface LargeBackgroundTweenInput {
  block: boolean;
  durationMs: number;
  /**
   * Raw `ease` argument: a case-sensitive DOTween `Ease` name or ordinal
   * string, resolved by the renderer (native `GetEnum<Ease>("ease", 1)`,
   * default `Ease.Linear`).
   */
  ease?: string;
  /**
   * `loop=true` maps to native `SetLoops(2*!loop-1)` = -1, an infinite
   * Restart loop that replays the From pose every cycle.
   */
  loop?: boolean;
  xFrom?: number;
  xScaleFrom?: number;
  xScaleTo?: number;
  xTo?: number;
  yFrom?: number;
  yScaleFrom?: number;
  yScaleTo?: number;
  yTo?: number;
}

export interface GridBackgroundInput {
  assetKind?: "background" | "image";
  block: boolean;
  fadeMs: number;
  imageKeys: string[];
  initPositionMode?: "center" | "default" | "lowercenter" | "upperleft";
  layout?: "grid" | "large" | "vertical";
  scaleX: number;
  scaleY: number;
  solidHeights: number[];
  solidWidths: number[];
  x: number;
  y: number;
}

/** The slot instance held by `AVGShowItemPanel._slotInUse`. */
export interface StoryShowItemSlot {
  /** Registers Show and loads the art. onEnd reports animation completion. */
  show: (
    args: StoryCommandArgs,
    key: string | null,
    onEnd: () => void,
  ) => Promise<void> | void;
  hide: (args: StoryCommandArgs, onEnd: () => void) => void;
  destroy: () => void;
}

/** Photo-slot frame metrics: the item's native size plus the 9-slice border. */
export interface ShowItemLayout {
  frameHeight: number;
  frameWidth: number;
}

export type EffectKind = "battle" | "background";
export interface BattleEffectInput {
  kind: EffectKind;
  fade?: boolean;
  fadeMs: number;
  move?: { x: number; y: number; delay: number; duration: number };
  url: string;
  x: number;
  y: number;
  rotationX: number;
  rotationY: number;
  rotationZ: number;
  layer: number;
  delayMs: number;
  durationMs: number;
}

export interface CgItemInput {
  /** undefined selects the built-in blocker template. */
  assetKey?: string;
  alphaDelayMs: number;
  alphaDurationMs: number;
  alphaFrom: number;
  alphaTo: number;
  block: boolean;
  colorFrom?: { r: number; g: number; b: number; a: number };
  colorTo?: { r: number; g: number; b: number; a: number };
  ease: string;
  height: number;
  key: string;
  layer: number;
  positionDelayMs: number;
  positionDurationMs: number;
  positionFrom?: { x: number; y: number };
  positionTo?: { x: number; y: number };
  rotationDurationMs: number;
  rotationFrom: number;
  rotationTo: number;
  scaleDelayMs: number;
  scaleDurationMs: number;
  scaleFrom: number;
  scaleTo: number;
  width: number;
}

/**
 * Native `_CalcMessageLayoutDelta` + `_ApplyMessagePosition` input, handed to
 * `StoryRenderer.setDialogue` once when a DialogPanel command executes.
 */
export interface DialogueLayout {
  /**
   * The DialogPanel executor running the command. All but `_ExecuteEndtip`
   * call `_TryExpandMessageWidthOnOverflow`; `_ExecuteAside` places the
   * message at x = -86 (MESSAGE_ASIDE_X_POS) instead of m_messageOriginXPos.
   */
  executor: "aside" | "dialog" | "endtip" | "multiline";
  /**
   * Plain (tag-free) `command.content`: the whole line, or only the newest
   * fragment for multiline.
   */
  text: string;
}

export interface TypewriterText {
  /** The complete message, including the characters yet to be revealed. */
  chars: readonly RichChar[];
  visibleCount: number;
}

export interface OverlayTextLayout {
  alignment: "center" | "left" | "right";
  sizePx: number;
  widthPx: number;
  x: number;
  y: number;
}

export interface StickerInput extends OverlayTextLayout {
  append: boolean;
  delayMs: number;
  fadeMs: number;
  id: string;
  onTypingComplete?: () => void;
  /** The first multiline append starts a new message in the existing view. */
  resetText?: boolean;
  text: string;
}

/**
 * Native provenance: `Torappu.AVG.StickerPanel._ExecuteStickerTween`
 * (2.7.61 build 2761, VA 0x183e92110) reads three independent tween groups
 * via `CommandParser.ParseAnchorPosParam` / `ParseRotateParam` /
 * `ParseAlphaParam`. A group is only present when its `*to` key exists --
 * native wraps each group in an `IEmptyable` param and `ExecuteTween` skips
 * empty groups entirely. `from` is always a concrete value (an omitted
 * `*from` parses as 0, never "the current value") and the transform is
 * snapped to it before the tween starts, matching
 * `AVGTweenFactory._CreateAlphaTween` / `_CreateAnchorPosTween` /
 * `_CreateRotateTween`. The runtime converts the script durations to
 * milliseconds. The view applies the sequence's playback rate at `isend`.
 */
export interface StickerTweenInput {
  alpha?: { durationMs: number; from: number; to: number };
  id: string;
  /** Only an `isend=true` command builds and plays the accumulated sequence. */
  isend: boolean;
  /** `join=true` joins the previous step in parallel instead of appending. */
  join: boolean;
  position?: {
    durationMs: number;
    from: { x: number; y: number };
    to: { x: number; y: number };
  };
  rotation?: { durationMs: number; from: number; to: number };
  /** 2791 `sto` group: uniform x/y scale (`_CreateScaleTween`). */
  scale?: { durationMs: number; from: number; to: number };
  /** Playback rate for the completed sequence. A zero rate leaves it at the start. */
  timeScale?: number;
}

export interface SpellStickerInput {
  // Optional to mirror native TryGetParam: absent alpha leaves a reused
  // sticker's previous alpha untouched (see SpellStickerPanel.show).
  alpha?: number;
  angle?: number;
  content: string;
  id: string;
  style: string;
  x?: number;
  xScale?: number;
  y?: number;
  yScale?: number;
}

export interface AnimTextInput {
  content: string;
  id: string;
  name: string;
  position: { x: number; y: number };
  style: string;
}

export type AvgDisplayStyle =
  "animekv" | "bgeffect" | "bg" | "character" | "effect" | "spine" | string;
export type AvgDisplaySlot = "bgover" | "cgover" | "charover" | string;

export interface AvgDisplayInput {
  alphaFrom?: number;
  alphaTo?: number;
  durationMs: number;
  entryFrom?: number;
  entryIndex: number;
  entryTo?: number;
  id: string;
  layer: number;
  name: string;
  rotationX: number;
  rotationY: number;
  rotationZ: number;
  scaleX?: number;
  scaleXFrom?: number;
  scaleXTo?: number;
  scaleY?: number;
  scaleYFrom?: number;
  scaleYTo?: number;
  slot: AvgDisplaySlot;
  style: AvgDisplayStyle;
  x?: number;
  xFrom?: number;
  xTo?: number;
  y?: number;
  yFrom?: number;
  yTo?: number;
}

export interface TimerStickerInput {
  durationMs: number;
  fromAlpha: number;
  limitSeconds?: number;
  sizePx: number;
  toAlpha: number;
  widthPx: number;
  x: number;
  y: number;
}

export interface TimerClearInput {
  durationMs: number;
}

/**
 * Native provenance: the `AVGCharacterCutinSlot.FadeStyle` /
 * `AVGShowItemCutinSlot.FadeStyle` enums, whose member names are the literal
 * `fadestyle` values a script may write. Note the vertical members spell
 * `bottom` correctly -- misspelling them makes the value unmatchable, which
 * silently degrades the command to a plain `fade`.
 */
export type CharacterCutinFadeStyle =
  | "fade"
  | "horiz_expand_center"
  | "horiz_expand_left2right"
  | "horiz_expand_right2left"
  | "vert_expand_center"
  | "vert_expand_top2bottom"
  | "vert_expand_bottom2top";

export interface CharacterCutinInput {
  /** Entry layout from AVGCharacterCutinSlot.Show. */
  align?: "horizontal" | "vertical" | number;
  backgroundKey?: string;
  backgroundOffset?: number;
  block: boolean;
  characterKey?: string;
  /** AVGCharacterSlot.Set compares the script name before resolving the art. */
  characterRef?: string;
  /**
   * Native provenance: when `name` cannot be resolved, native still allocates
   * the slot and runs its Show/SlotUpdate tween (only AVGCharacterSlot logs
   * an internal error), so `block` timing must survive a missing character.
   */
  characterMissing?: boolean;
  /** AVGCharacterSpriteHubGroup.SetImage throws after the slot is allocated. */
  invalidCharacterRef?: boolean;
  /**
   * Slot-layout keys. `undefined` means the script omitted the key, which is
   * load-bearing: Show falls back to the serialized prefab defaults, while
   * SlotUpdate (2791 @ 0x184204B20) passes the slot's live transform as each
   * `GetFloat`/`GetInt` default, so an omitted key holds its current value
   * instead of snapping back.
   *
   * `_characterSlot.localPosition` keys; `charOffsetY` carries native's
   * `- maskHeight / 2` correction in the renderer layout math. Only Show
   * reads them -- SlotUpdate never touches the slot node.
   */
  charOffsetX?: number;
  charOffsetY?: number;
  expression?: string;
  /** `animateRatio * fadetime` in ms; AVGCharacterCutinSlot is IFadeTimeRatio. */
  fadeMs: number;
  /** Enum.Parse also accepts unnamed Int32 ordinals. */
  fadeStyle?: CharacterCutinFadeStyle | number;
  offsetX?: number;
  offsetY?: number;
  /** `_zoomAndPovRectTransform.anchoredPosition = (-povX, -povY)`. */
  povX?: number;
  povY?: number;
  widgetId: string;
  /** Mask size along the main axis; `_zoomAndPovRectTransform.localScale`. */
  width?: number;
  zoom?: number;
}

/** CutinParam.ParamType also preserves unnamed Int32 ordinals. */
export type InterludeElementType = number;

export interface InterludeInput {
  alphaDurationMs: number;
  alphaFrom: number;
  alphaTo: number;
  /** Optional resolved art for direct renderer calls. Story commands pass the raw name. */
  avatarCharacterKey?: string;
  avatarExpression?: string;
  block: boolean;
  channel: number;
  charName: string;
  clear: boolean;
  /**
   * 2.7.61 `icharpos`/`icharscale`: written to CutinParam.extra.dialog.charPos/
   * charScale by `AVGCharacterCutinPanel._GenCutinParamWithCommand` (via
   * `_EnsureDialogExtra`) and consumed by `CutinTemplateDialogView`
   * `_ApplyDialogCharLayoutOverride` as an `img_char` position offset and
   * scale multiplier (act54side uses `icharpos`).
   */
  dialogCharPos?: { x: number; y: number };
  dialogCharScale?: { x: number; y: number };
  direction: string;
  durationMs: number;
  maskId: string;
  name: string;
  offset: { x: number; y: number };
  positionFrom?: { x: number; y: number };
  positionTo?: { x: number; y: number };
  scaleDurationMs: number;
  scaleFrom?: { x: number; y: number };
  scaleTo?: { x: number; y: number };
  size: { x: number; y: number };
  slot: string;
  style: number;
  switchOn: boolean;
  templateSizeDurationMs: number;
  templateSizeFrom: { x: number; y: number };
  templateSizeTo: { x: number; y: number };
  type: InterludeElementType;
}

export interface PlaybackFrame {
  /** Unscaled elapsed time since the previous frame. */
  readonly deltaMs: number;
  /** Monotonic time fixed for the current frame. */
  readonly nowMs: number;
  /** Read monotonic real time independently of the frame timestamp. */
  readonly readRealtimeMs: () => number;
}

export interface StoryRenderer {
  showBattleEffect: (input: BattleEffectInput) => void;
  resetBattleEffects: (
    kind?: EffectKind,
    layer?: number,
    fadeMs?: number,
  ) => void;
  clearCgItems: (
    key?: string,
    fadeMs?: number,
    ease?: string,
    block?: boolean,
    onComplete?: () => void,
  ) => ExecutionHandle | void;
  resetCgItems: () => void;
  resetCameraEffects: () => void;
  clearAvgDisplays: () => Promise<void> | void;
  clearAnimTexts: () => Promise<void> | void;
  setCameraEffect: (
    effect: "Colorinverse" | "Grayscale",
    amount: number,
    durationMs: number,
    block: boolean,
    keep: boolean,
    initialAmount?: number,
    onComplete?: () => void,
  ) => ExecutionHandle | void;
  setFocusOut: (
    input: FocusOutInput,
    onComplete?: () => void,
  ) => ExecutionHandle | void;
  setFocusParam: (input: FocusParamInput) => void;
  clearBackground: (fadeMs?: number, block?: boolean) => Promise<void> | void;
  /** A single slot with an explicit duration fades on Update. Omit it to clear immediately. */
  clearCharacters: (
    slot?: string,
    fadeMs?: number,
    onComplete?: () => void,
  ) => ExecutionHandle | void;
  cancelCharacterPreparation: (applyElapsedClears?: boolean) => void;
  resetCharacters: () => void;
  clearCurtains: (fadeMs?: number) => void;
  recycleCurtains: () => void;
  resetCurtains: () => void;
  /** Omit the duration for the command's immediate _ResetPanel path. */
  clearGridBackground: (
    fadeMs?: number,
    block?: boolean,
    onComplete?: () => void,
  ) => ExecutionHandle | void;
  cancelGridBackgroundPreparation: () => void;
  resetGridBackground: () => void;
  clearImage: (
    fadeMs?: number,
    block?: boolean,
    onComplete?: () => void,
  ) => ExecutionHandle | void;
  cancelImagePreparation: () => void;
  resetImage: () => void;
  clearSticker: (id?: string, fadeMs?: number) => Promise<void> | void;
  clearStickers: (fadeMs?: number) => Promise<void> | void;
  clearSpellStickers: () => Promise<void> | void;
  clearSubtitle: (fadeMs?: number) => Promise<void> | void;
  clearTimerSticker: (input?: TimerClearInput) => void;
  clearCharacterCutin: (widgetId?: string) => void;
  clearInterludes: () => void;
  /** Monotonic time shared by callbacks in the active playback update. */
  readonly currentFrameTimeMs: number | undefined;
  destroy: () => void;
  /** Reveal the remaining text of the selected sticker. */
  finishStickerTyping: (id: string) => boolean;
  mount: (host: HTMLElement) => Promise<void>;
  /** Run once after the next scene render and return a cancellation callback. */
  onFrameEnd: (callback: () => void) => () => void;
  /** Subscribe to a phase before the scene renders. Returns an unsubscribe function. */
  onFrameUpdate: (
    callback: (frame: PlaybackFrame) => void,
    phase?: "update" | "afterUpdate",
  ) => () => void;
  playVideo: (url: string, onEnd: () => void) => void;
  setAnimText: (
    input: AnimTextInput,
    onComplete?: () => void,
  ) => AnimationPreparation;
  setAvgDisplay: (
    input: AvgDisplayInput,
    onComplete?: () => void,
  ) => AnimationPreparation;
  setBackground: (key: string, input?: BackgroundInput) => Promise<void>;
  setBackgroundTween: (input: BackgroundTweenInput) => Promise<void>;
  setBlocker: (
    input: BlockerInput,
    onComplete?: () => void,
  ) => ExecutionHandle | void;
  cancelBlockerPreparation: () => void;
  resetBlocker: () => void;
  setCharacter: (input: CharacterSlotInput) => ExecutionHandle | void;
  setCharacterSlot: (
    input: CharacterSlotInput,
    onComplete?: () => void,
  ) => ExecutionHandle | void;
  setCharacterCutin: (
    input: CharacterCutinInput,
    onComplete?: () => void,
  ) => ExecutionHandle | void;
  setCurtain: (
    input: CurtainInput,
    onComplete?: () => void,
  ) => ExecutionHandle | void;
  setGridBackground: (
    input: GridBackgroundInput,
    onComplete?: () => void,
  ) => ExecutionHandle | void;
  runCharacterAction: (
    input: CharacterActionInput,
    onComplete?: () => void,
  ) => ExecutionHandle | void;
  /**
   * `layout` places the message once per command; typewriter updates omit it
   * and keep the current position.
   */
  setDialogue: (
    speaker: string,
    text: TypewriterText,
    layout?: DialogueLayout,
  ) => void;
  /**
   * `DialogPanel.set_isHidden(true)` from the empty-content branches. Kept
   * apart from `setDialogue` because a typewriter starting at zero visible characters
   * (narration, a fresh multiline) is a shown-but-empty box, not a hidden one.
   */
  hideDialogue: () => void;
  /**
   * The waiting DialogPanel command ends (`OnFinish` on the advancing click,
   * `ForceCommandEnd` on skip): undo `_TryExpandMessageWidthOnOverflow`.
   */
  finishDialogueCommand: () => void;
  setImage: (
    key: string,
    input?: BackgroundInput,
    onComplete?: () => void,
  ) => ExecutionHandle | void;
  setImageRotate: (
    input: ImageRotateInput,
    onComplete?: () => void,
  ) => ExecutionHandle | void;
  setImageTween: (
    input: ImageTweenInput,
    onComplete?: () => void,
  ) => ExecutionHandle | void;
  setInterlude: (
    input: InterludeInput,
    onComplete?: () => void,
  ) => ExecutionHandle | void;
  setLargeBackgroundTween: (
    input: LargeBackgroundTweenInput,
    onComplete?: () => void,
  ) => ExecutionHandle | void;
  createShowItemSlot: (style: string) => StoryShowItemSlot | null;
  showCgItem: (
    input: CgItemInput,
    onComplete?: () => void,
  ) => ExecutionHandle | void;
  setSticker: (input: StickerInput) => Promise<void> | void;
  setStickerTypeWriterDelay: (id: string, delayMs: number) => void;
  stickerTween: (input: StickerTweenInput) => Promise<void> | void;
  /** Returns the native show clip's duration in milliseconds when available. */
  setSpellSticker: (
    input: SpellStickerInput,
  ) => Promise<number | undefined> | number | undefined;
  hideSpellSticker: (id: string) => void;
  /** The initial reveal supplies layout. Later reveals keep that layout. */
  setSubtitle: (text: TypewriterText, layout?: OverlayTextLayout) => void;
  setTimerSticker: (input: TimerStickerInput) => void;
  shakeCamera: (
    input: CameraShakeInput,
    onComplete?: () => void,
  ) => ExecutionHandle | void;
  shakeCgItem: (
    input: CgItemShakeInput,
    onComplete?: () => void,
  ) => ExecutionHandle | void;
  stopCameraShake: () => void;
  stopCgItemShakes: (key?: string) => void;
  showDecision: (
    options: string[],
    values: number[],
    /** 与 options 同长的禁用标记（native `_SetupOptionText` 的 `&` 前缀项 interactable=false） */
    disabled: boolean[],
    onSelect: (selection: DecisionSelection) => void,
  ) => void;
  /**
   * 在决策帧末结算、跳段或销毁时关闭面板。跳段关闭面板是 Web 适配，
   * 2791 的 DecisionPanel.ForceCommandEnd 为空，ShouldResetOnSkip 为 false。
   */
  settleDecision: () => void;
  /** Schedule the media stop and panel fade. Omit the delay for teardown. */
  stopVideo: (fadeOutDelayMs?: number) => void;
}

export interface PlayMusicInput {
  crossfadeMs: number;
  delayMs: number;
  intro?: string;
  key: string;
  volume: number;
}

export interface PlaySoundInput {
  channel: string;
  delayMs: number;
  key: string;
  loop: boolean;
  volume: number;
}

export interface StoryAudio {
  destroy: () => void;
  playMusic: (input: PlayMusicInput, source?: "command") => Promise<void>;
  playSound: (input: PlaySoundInput, source?: "command") => Promise<void>;
  /**
   * Native port: `CommonExecutors._ResetAudio`(2791 VA 0x1841C6200)—— story
   * 结束(OnReset)时遍历 `m_allSoundChannels` 对每个残留 SOUND channel 调
   * `StopChannel(name, _soundDefaultFadeTime)` 再 Clear。MUSIC channel 不在
   * 清理范围(BGM 由 AudioManager 全局管理,不归 CommonExecutors 本地状态管)。
   */
  resetAudio: () => void;
  setMusicVolume: (volume: number, fadeMs: number) => Promise<void>;
  setSoundVolume: (
    channel: string,
    volume: number,
    fadeMs: number,
  ) => Promise<void>;
  stopMusic: (fadeMs: number) => Promise<void>;
  stopSound: (channel: string, fadeMs: number) => Promise<void>;
}

/**
 * Web 适配（无原生对应）：引擎向 UI 推送的事件表（mitt）。
 * 以后再有字段需要即时性，往这里加一项即可，不必为每个字段开一条专用通道。
 */
export type StoryPlayerEvents = {
  /** 当前屏幕对话框正在显示的源行 lineNumber；null 表示无显示文本 */
  displayedLineChange: number | null;
};

/** Web 播放偏好。各命令的输出音量系数（0–1），独立于脚本音量。 */
export interface StoryVolumes {
  readonly music: number;
  readonly sound: number;
  readonly video: number;
}

export interface StoryPlayer {
  advance: () => Promise<void>;
  /**
   * 跳过按钮可用性，对应 native 的按钮可见性门控（`_UpdateSkipStatus` →
   * `get_isSkippable`，2.7.81 VA 0x183F934E0 / 0x183F94850）：isRunning &&
   * story.isSkippable && CheckIfSkippableInCurMode，再叠加 web 适配的
   * 「还有未越过的 SkipToThis/skipnode 目的地」。nofirstskip 首通段内恒为
   * false（native 直接藏掉跳过按钮，锁定的视频段不可能被跳过）。
   */
  canSkipNode: () => boolean;
  /** 退出已结束的剧情界面，等待已提交的音效淡停后回收音频。 */
  closeAfterStory: () => Promise<void>;
  destroy: () => void;
  getAutoPlayState: () => AutoPlayState;
  /** 最近一次 decision 玩家所选的 value（0 = 未做选择/默认分支） */
  getDecisionSelectValue: () => number;
  getDisplayedLineIndex: () => number | null;
  /** 当前播放位置：显示中的源行 + 实际执行过的全部选择历史（用于 Log All 路径求值） */
  getLogPosition: () => RuntimeLogPosition;
  getState: () => PlayerState;
  /** theater 期间模式由剧情接管（原生隐藏 HUD），setAutoPlayMode 固定落到 button_auto */
  isTheaterMode: () => boolean;
  mount: (host: HTMLElement) => Promise<void>;
  /**
   * Web 适配（无原生对应）：注册当前显示行变更推送，替代 UI 轮询
   * getDisplayedLineIndex；订阅时立即补发一次当前值。返回注销函数
   */
  onDisplayedLineChange: (
    listener: (lineIndex: number | null) => void,
  ) => () => void;
  setAutoPlayMode: (mode: AutoPlayMode) => void;
  setAutoPlaySpeedLevel: (level: number) => void;
  /** 固定源画布像素为剧情逻辑尺寸，供调试采集使用。 */
  setCanvasResolutionLocked: (locked: boolean) => void;
  setVolumes: (volumes: StoryVolumes) => void;
  /** 注入/移除 decision 自动决策钩子（调试入口用） */
  setDecisionPolicy: (policy: DecisionPolicy | null) => void;
  /**
   * Web 调试适配（无原生对应）：编排一次「快速播放直达目标行」。注入按
   * choices 的自动决策（表外 decision 默认第 0 项）并以 quick_play 最高档
   * 推进；到达目标行（reached）/ 播完出错（missed）/ 使用者自己切走播放
   * 模式（aborted）时收尾并经 onUpdate 推终态，脚本自身的模式切换不算
   * 干预。返回取消函数：静默摘掉策略，不推终态。
   */
  seekToLine: (
    target: number,
    choices: ReadonlyMap<number, number>,
    onUpdate: (update: LineSeekUpdate) => void,
  ) => () => void;
  skipNode: () => Promise<void>;
  start: () => Promise<void>;
}

export interface RuntimeOptions {
  animateRatio?: number;
  firstRead?: boolean;
  /**
   * 行号跳转开始（true）与收尾（false）时触发，到达、错过、中止和取消都算收尾。
   * 销毁（destroy）时不再推送 false；回调异常会被隔离为 runtime error warning。
   */
  onLineSeekActiveChange?: (active: boolean) => void;
  onWarning?: (warning: RuntimeWarning) => void;
  typingIntervalMs?: number;
}
