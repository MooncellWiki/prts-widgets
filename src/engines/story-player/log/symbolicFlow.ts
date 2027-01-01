import { buildWarpResolver } from "../GotoLabelController";
import { joinAnimText } from "../animText";
import {
  boxedParamString,
  exactArg,
  isOverlayVisible,
  readBooleanParam,
  readMultilineParams,
  readOverlayLayout,
  readStickerAction,
  readStickerTweenParams,
  readStringParam,
  readTheaterMode,
  readTimerClearParams,
  readTimerStickerParams,
  trimDotNetWhitespace,
  tryConvertToBoolean,
} from "../commandParams";
import { isValidCommand, resolveStoryLine } from "../parser";
import { expandStoryText, needsStoryTextVariables } from "../textVariables";

import { ConditionStore } from "./condition";
import {
  initialRuntimeDecisionState,
  parseDecision,
  parsePredicateReferences,
  passesGate,
} from "./semantics";
import { buildLineEntry, entryContentKey } from "./textEntry";

import type { ParsedCommandLine, ParsedLine } from "../types";
import type {
  ChoiceEmission,
  DecisionDefinition,
  LogEmission,
  LogLineEntry,
  LogLineSource,
  StoryFlowResult,
} from "./types";

/**
 * 符号状态分析器：严格复刻 runtime 的单组 (decisionSelectValue,
 * decisionReferences) 过滤行为，为每条路径条件精确计算可见文本。
 *
 * 结构是一张按行分层的 DAG：同一行处理完后按 runtime 状态合并，
 * 「不同历史 + 相同当前状态」汇合成一个节点（condition 取 OR）。
 * 生产实现流式构建（只保留当前层状态与 emissions），不落完整
 * layers/transitions；统计信息保留规模监控。
 *
 * 与 runtime 的对齐点（闸门与 decision/predicate 解析直接复用
 * ./semantics，runtime 调的是同一组函数）：
 * - gate：predicate 恒过；value=0 恒过；references 空恒过；
 * - decision 先重置 value/references 再校验 options（无效 decision 也重置）；
 * - 被闸门挡住的 decision 完全不执行，旧 value/references 原样保留；
 * - 非空对白或旁白重置 multiline 累积，空文本不重置；
 * - 闸门挡住的行不重置 multiline。
 *
 * multiline 累积是路径状态的一部分（受闸门控制的 multiline 只在部分
 * 路径执行），因此累积器按不可变对象处理，decision 分裂后各路径独立演化。
 * 累积器带 source：对白 multiline 与 sticker/subtitle 的 multi 各自成段，
 * 换源时先结算旧段（原生 reader mode 在 sticker/subtitle/dialog 处都会
 * `_TryEndMultilineMode()`），否则两种文本会粘成一条且丢掉说话人。
 *
 * 状态数超过上限时不抛错，退化为「无条件全量文本」：先结算各路径的
 * 累积，再塌缩成一个初始状态（value=0 闸门全开）继续扫完剩余脚本。
 * Log All 的契约是「显示全部文本」，宁可丢掉分支标注也不能开天窗。
 */

/** 单条符号路径在某一行之前的完整状态 */
interface SymbolicState {
  condition: number;
  selectedValue: number;
  references: readonly number[] | null;
  multiline: MultilineAccumulator | null;
  /** 播放仍可达时记录活跃贴纸。null 的路径继续供全文阅读。 */
  stickers: ReadonlySet<string> | null;
}

/** 可累积成一条日志的来源；不同来源不共用缓冲 */
type AccumulatorSource = Extract<
  LogLineSource,
  "multiline" | "sticker" | "subtitle"
>;

interface MultilineAccumulator {
  name: string;
  text: string;
  source: AccumulatorSource;
  /** 合成 entry 的 lineIndex，取最后一条累积指令的行号 */
  lastLineIndex: number;
  /** 延迟结算时沿用最后一段的可达性，后面的错误不会影响之前的行。 */
  seekable: boolean;
}

interface PendingText {
  entry: LogLineEntry;
  audiences: number[];
  seekAudiences: number[];
}

const noStickers: ReadonlySet<string> = new Set();

type PlaybackCheck = (
  line: ParsedCommandLine,
  slots: Pick<ReadonlySet<string>, "has">,
) => void;

// These commands produce no log entries, but a failed getter stops playback.
const playbackChecks = new Map<string, PlaybackCheck>([
  ["stickertween", readStickerTweenParams],
  ["timersticker", readTimerStickerParams],
  ["timerclear", readTimerClearParams],
  ["theater", readTheaterMode],
]);

const occupiedSlot = { has: () => true };

function isVariable(value: unknown): boolean {
  return typeof value === "string" && value.startsWith("$");
}

function checkPlaybackError(error: unknown) {
  if (!(error instanceof TypeError || error instanceof RangeError)) throw error;
}

function playbackNeedsVariables(line: ParsedCommandLine, read: PlaybackCheck) {
  if (line.variablesResolved || !Object.values(line.args).some(isVariable))
    return false;
  // 复用播放的取参顺序。假设补间能命中槽位，字面量转换失败后不再读取后续键。
  let needed = false;
  const args = new Proxy(line.args, {
    get(target, key) {
      const value: unknown = Reflect.get(target, key);
      if (isVariable(value)) needed = true;
      return value;
    },
  });
  try {
    read({ ...line, args }, occupiedSlot);
  } catch (error) {
    checkPlaybackError(error);
  }
  return needed;
}

function playbackFailure(state: SymbolicState, error: unknown): SymbolicState {
  checkPlaybackError(error);
  return { ...state, stickers: null };
}

function overlayPlayback(
  slots: SymbolicState["stickers"],
  line: ParsedCommandLine,
  variables: Record<string, unknown>,
): { stickers: SymbolicState["stickers"]; displayed: boolean } {
  if (!slots) return { stickers: slots, displayed: false };
  const translate = (raw: string) => expandStoryText(raw, variables);
  try {
    if (line.command === "stickerclear") {
      readBooleanParam(line, "block");
      return { stickers: noStickers, displayed: false };
    }
    if (line.command === "subtitle") {
      const text = translate(readStringParam(line, "text"));
      return {
        stickers: slots,
        displayed: !!text && isOverlayVisible(readOverlayLayout(line)),
      };
    }
    const action = readStickerAction(line, slots, translate);
    if (action.kind === "show" || action.kind === "hide") {
      const stickers = new Set(slots);
      if (action.kind === "show") stickers.add(action.id);
      else stickers.delete(action.id);
      return {
        stickers,
        displayed: action.kind === "show",
      };
    }
    return {
      stickers: slots,
      displayed: action.kind === "append" && !!action.text,
    };
  } catch (error) {
    checkPlaybackError(error);
    return { stickers: null, displayed: false };
  }
}

function overlayLog(line: ParsedCommandLine) {
  // _ProcessSticker / _ProcessSubtitle (2801 @ 0x1842B81C0 /
  // 0x1842B8570) read hidelog only on the reader path.
  const hide = exactArg(line.args, "hidelog");
  if (hide !== undefined && tryConvertToBoolean(hide) !== false) return;
  // _HandleStickerCommand (2801 @ 0x1842B64B0) reads the same boxed
  // text as StickerPanel._ExecuteSticker, including numeric values.
  const rawText = boxedParamString(exactArg(line.args, "text"));
  // _HandleStickerCommand trims before translation. The playback
  // panel and the subtitle reader retain the original whitespace.
  const text =
    line.command === "sticker" ? trimDotNetWhitespace(rawText) : rawText;
  if (!text) return;
  const rawMulti = exactArg(line.args, "multi");
  const multi = tryConvertToBoolean(rawMulti);
  // Subtitle never requires multi. A valid true still requests Web grouping.
  if (
    line.command === "sticker" &&
    rawMulti !== undefined &&
    multi === undefined
  )
    return;
  return { text, multi };
}

interface StickerDependency {
  read?: string;
  overwrite?: string;
}

function stickerDependency(
  line: ParsedCommandLine,
  variables: Record<string, unknown>,
): StickerDependency {
  const id = boxedParamString(exactArg(line.args, "id"));
  if (!id) return {};
  if (line.command === "stickertween") {
    // 补间不产生文本，也不改变槽位。只有命中后读参出错才影响快进。
    try {
      readStickerTweenParams(line, occupiedSlot);
      return {};
    } catch (error) {
      checkPlaybackError(error);
      return { read: id };
    }
  }

  // 复用实际的显示、布局校验和日志规则。即使 hidelog，只有新槽失败也要保留 ID。
  const empty = overlayPlayback(noStickers, line, variables);
  const hit = overlayPlayback(new Set([id]), line, variables);
  if (
    (empty.stickers === null) !== (hit.stickers === null) ||
    (empty.displayed !== hit.displayed && overlayLog(line))
  )
    return { read: id };
  // 两条路径留下同样的槽位时截断后继依赖。静默切换则只传递后继的查询。
  if (empty.stickers?.has(id) === hit.stickers?.has(id))
    return { overwrite: id };
  return {};
}

// 给正向扫描和贴纸分析共用。undefined 表示没有该指令，null 保留重置语义。
function flowControls(
  lines: readonly ParsedLine[],
  variables: Record<string, unknown>,
) {
  const resolveWarp = buildWarpResolver(lines);
  return lines.map((line) => {
    if (isValidCommand(line, "decision"))
      return { decision: parseDecision(line, variables) };
    if (isValidCommand(line, "predicate"))
      return { references: parsePredicateReferences(line) };
    if (isValidCommand(line, "warp")) return { target: resolveWarp(line.args) };
    return {};
  });
}

interface GateNode {
  index: number;
  value: number;
  open: boolean;
  predecessors: GateNode[];
  live: Set<string>;
  overwrite?: string;
}

// 选值是 Int32。下一个 Predicate 会整个替换引用，之前只需区分放行和跳过。
const gateKey = (value: number, open: boolean) => value * 2 + Number(open);
const gatedLine = { kind: "command" };

// 预算计入前向节点、分支、引用检查和逆向沿边传播的次数。耗尽时放弃裁剪。
const MAX_STICKER_WORK = 100_000;

function liveStickerIds(
  lines: readonly ParsedLine[],
  controls: ReturnType<typeof flowControls>,
  variables: Record<string, unknown>,
) {
  if (
    !lines.some(
      (line) =>
        isValidCommand(line, "sticker") || isValidCommand(line, "stickertween"),
    )
  )
    return;
  const dependencies: StickerDependency[] = [];
  let remaining = MAX_STICKER_WORK;
  const at: Map<number, GateNode>[] = [];
  const nodes: GateNode[] = [];
  const pending: { node: GateNode; id: string }[] = [];

  function markLive(node: GateNode, id: string) {
    if (node.live.has(id)) return;
    node.live.add(id);
    pending.push({ node, id });
  }

  function enter(index: number, value: number, open: boolean, from?: GateNode) {
    if (index >= lines.length) return;
    const gates = (at[index] ??= new Map<number, GateNode>());
    const key = gateKey(value, open);
    let node = gates.get(key);
    if (!node) {
      node = { index, value, open, predecessors: [], live: new Set() };
      gates.set(key, node);
      nodes.push(node);
    }
    if (from) node.predecessors.push(from);
  }

  // 只从真实入口展开。被挡住的路径保持原选值，不能在同一谓词段内改走执行边。
  enter(0, 0, true);
  for (const node of nodes) {
    if (--remaining < 0) return;
    const { index, value, open } = node;
    const line = lines[index]!;
    const { decision, references, target } = controls[index]!;
    if (references !== undefined && !(references && "error" in references)) {
      remaining -= references?.length ?? 0;
      if (remaining < 0) return;
      const pass = passesGate({ selectedValue: value, references }, gatedLine);
      enter(index + 1, value, pass, node);
    } else if (!open) {
      enter(index + 1, value, false, node);
    } else if (decision !== undefined) {
      if (!decision || "error" in decision) enter(index + 1, 0, true, node);
      else {
        remaining -= decision.options.length;
        if (remaining < 0) return;
        for (const option of decision.options)
          if (option.value !== null) enter(index + 1, option.value, true, node);
      }
    } else if (target !== undefined) {
      enter(target, value, true, node);
      // 播放沿回跳边走，全文单次扫描仍读取顺序后继。
      if (target <= index) enter(index + 1, value, true, node);
    } else if (isValidCommand(line, "stickerclear")) {
      enter(index + 1, value, true); // 仍可达，但旧槽不能跨过本次清场。
    } else {
      if (
        isValidCommand(line, "sticker") ||
        isValidCommand(line, "stickertween")
      ) {
        const dependency = (dependencies[index] ??= stickerDependency(
          line,
          variables,
        ));
        if (dependency.read) markLive(node, dependency.read);
        if (dependency.overwrite) node.overwrite = dependency.overwrite;
      }
      enter(index + 1, value, true, node);
    }
  }

  // 每对 (节点, ID) 只向前驱传播一次，回跳环也会收敛。
  while (pending.length) {
    const { node, id } = pending.pop()!;
    for (const pred of node.predecessors) {
      if (--remaining < 0) return;
      if (pred.overwrite !== id) markLive(pred, id);
    }
  }
  return (index: number, state: SymbolicState) => {
    if (index === lines.length) return noStickers;
    const key = gateKey(state.selectedValue, passesGate(state, gatedLine));
    return at[index]?.get(key)?.live;
  };
}

/** 符号状态数上限；超过后退化为无条件全量文本（见文件头注释） */
const MAX_STATES = 10_000;

/** Text, branch gates and playback checks can all depend on script variables. */
export function needsLogVariables(lines: readonly ParsedLine[]): boolean {
  return lines.some((line) => {
    if (line.kind === "narration") return needsStoryTextVariables(line.text);
    if (line.kind === "dialogue")
      return (
        (!line.variablesResolved && line.speaker.startsWith("$")) ||
        needsStoryTextVariables(line.speaker) ||
        needsStoryTextVariables(line.text)
      );
    if (line.argsInvalid) return false;
    if (line.command === "animtext" || line.command === "aside")
      return needsStoryTextVariables(line.content);
    const check = playbackChecks.get(line.command);
    if (check) return playbackNeedsVariables(line, check);
    if (
      ![
        "decision",
        "predicate",
        "warp",
        "label",
        "dialog",
        "multiline",
        "sticker",
        "stickerclear",
        "subtitle",
      ].includes(line.command)
    )
      return false;
    if (!line.variablesResolved && Object.values(line.args).some(isVariable))
      return true;
    // The separate {@name} expansion happens after top-level $ substitution.
    const inArg = (key: string) =>
      needsStoryTextVariables(boxedParamString(exactArg(line.args, key)));
    switch (line.command) {
      case "dialog":
      case "multiline":
        return inArg("name") || needsStoryTextVariables(line.content);
      case "decision":
        return inArg("options");
      case "sticker":
      case "subtitle":
        return inArg("text");
      default:
        return false;
    }
  });
}

export interface AnalyzeOptions {
  /** Case-sensitive AVGVariableConfig, separate from folded {@text} aliases. */
  storyVariables?: Readonly<Record<string, unknown>>;
  /** 覆盖状态上限，仅用于测试退化路径 */
  maxStates?: number;
}

export function analyzeStoryFlow(
  lines: readonly ParsedLine[],
  variables: Record<string, unknown> = {},
  options: AnalyzeOptions = {},
): StoryFlowResult {
  const maxStates = options.maxStates ?? MAX_STATES;
  const decisions = new Map<number, DecisionDefinition>();
  /** 已遇到 decision 的全部选项下标；条件增量投影的可达域 */
  const domains = new Map<number, readonly number[]>();
  const conditions = new ConditionStore(domains);
  const emissions: LogEmission[] = [];
  const resolved = lines.map((raw) =>
    resolveStoryLine(raw, options.storyVariables ?? variables),
  );
  const controls = flowControls(resolved, variables);
  const liveAt = liveStickerIds(resolved, controls, variables);

  let states: SymbolicState[] = [
    {
      condition: conditions.true(),
      multiline: null,
      stickers: noStickers,
      ...initialRuntimeDecisionState(),
    },
  ];

  let peakStateCount = 1;
  let decisionCount = 0;
  let degraded = false;

  const mergeStates = (
    index: number,
    pending: Map<string, PendingText>,
  ): void => {
    const byKey = new Map<string, { state: SymbolicState; paths: number[] }>();
    for (const state of states) {
      // 同时裁剪顺序执行和跳转抵达的状态。null 表示播放已失败，与空槽集合不同。
      // 预算耗尽或状态退化后遇到图中没有的入口时，保守保留全部槽位。
      const live = state.stickers?.size
        ? liveAt?.(index + 1, state)
        : undefined;
      const ids =
        state.stickers &&
        [...state.stickers].filter((id) => !live || live.has(id)).sort();
      const key = JSON.stringify([
        state.selectedValue,
        state.references,
        state.multiline,
        ids,
      ]);
      const existing = byKey.get(key);
      if (existing) {
        existing.paths.push(state.condition);
        continue;
      }
      if (ids && ids.length !== state.stickers?.size)
        state.stickers = ids.length ? new Set(ids) : noStickers;
      byKey.set(key, { state, paths: [state.condition] });
    }
    // 同一状态的路径一次求并，避免选项域尚未收齐就触发中间条件的乘积上限。
    states = [...byKey.values()].map(({ state, paths }) => ({
      ...state,
      condition: conditions.or(paths),
    }));
    peakStateCount = Math.max(peakStateCount, states.length);
    if (states.length > maxStates) {
      // 分支组合爆炸：先把各路径的累积按各自条件结算，再塌缩成一个
      // 初始状态。value=0 闸门全开，剩余脚本按全量文本继续收集，
      // 面板只是失去分支标注，不会整个打不开。
      degraded = true;
      for (const state of states) withFlushedMultiline(state, pending);
      states = [
        {
          condition: conditions.true(),
          multiline: null,
          stickers: noStickers,
          ...initialRuntimeDecisionState(),
        },
      ];
    }
  };

  /** 收集当前行各状态产生的同内容文本，合并 audience 后只留一份 */
  const emitText = (
    state: SymbolicState,
    entry: LogLineEntry,
    pending: Map<string, PendingText>,
    seekable = state.stickers !== null,
  ): void => {
    const key = entryContentKey(entry);
    let item = pending.get(key);
    if (!item) {
      item = { audiences: [], seekAudiences: [], entry };
      pending.set(key, item);
    }
    item.audiences.push(state.condition);
    if (seekable) item.seekAudiences.push(state.condition);
  };

  const flushPending = (pending: Map<string, PendingText>) => {
    for (const { audiences, seekAudiences, entry } of pending.values()) {
      const audience = conditions.or(audiences);
      emissions.push({
        audience,
        seekAudience:
          seekAudiences.length === audiences.length
            ? audience
            : seekAudiences.length
              ? conditions.or(seekAudiences)
              : null,
        entry,
        kind: "text",
        lineIndex: entry.lineIndex,
      });
    }
  };

  /** 把 state 的 pending multiline 落成文本条目并清空累积；返回新状态 */
  const withFlushedMultiline = (
    state: SymbolicState,
    pending: Map<string, PendingText>,
  ): SymbolicState => {
    if (!state.multiline || !state.multiline.text) return state;
    emitText(
      state,
      buildLineEntry(
        state.multiline.lastLineIndex,
        state.multiline.name,
        state.multiline.text,
        state.multiline.source,
        variables,
      ),
      pending,
      state.multiline.seekable,
    );
    return { ...state, multiline: null };
  };

  /**
   * 换一种累积来源前先结算旧累积。原生 reader mode 在
   * sticker/subtitle/dialog/animtext/aside 处都会 `_TryEndMultilineMode()`；
   * 共用一个缓冲会把对白和贴纸文本粘成一条，并丢掉对白的说话人。
   */
  const withAccumulationSource = (
    state: SymbolicState,
    source: AccumulatorSource,
    pending: Map<string, PendingText>,
  ): SymbolicState =>
    state.multiline && state.multiline.source !== source
      ? withFlushedMultiline(state, pending)
      : state;

  /** flush pending multiline 后追加一条普通文本 */
  const appendLine = (
    state: SymbolicState,
    lineIndex: number,
    speaker: string,
    text: string,
    source: LogLineEntry["source"],
    pending: Map<string, PendingText>,
    seekable = state.stickers !== null,
  ): SymbolicState => {
    if (!text) return state;
    const flushed = withFlushedMultiline(state, pending);
    emitText(
      flushed,
      buildLineEntry(lineIndex, speaker, text, source, variables),
      pending,
      seekable,
    );
    return flushed;
  };

  const arrivals = new Map<number, SymbolicState[]>();
  for (const [index, line] of resolved.entries()) {
    if (line.kind === "command" && line.argsInvalid) continue;
    const lineIndex = line.lineNumber;
    const pending = new Map<string, PendingText>();
    const nextStates: SymbolicState[] = [];
    const { decision, references, target } = controls[index]!;

    for (const state of states) {
      if (!passesGate(state, line)) {
        // 闸门挡住：runtime 直接 continue，状态（含 multiline）原样保留
        nextStates.push(state);
        continue;
      }

      if (line.kind === "dialogue") {
        // 空对白只隐藏对话框、不结束累积：runtime 的 resetMultiline() 在空文本
        // 判断之后，原生 reader mode 的 _ProcessDialog 也只在 content 非空时
        // _TryEndMultilineMode()。appendLine 对空文本原样返回状态
        nextStates.push(
          appendLine(
            state,
            lineIndex,
            line.speaker,
            line.text,
            "dialogue",
            pending,
          ),
        );
        continue;
      }

      if (line.kind === "narration") {
        // 空旁白在 runtime 直接 continue，不重置 multiline
        nextStates.push(
          appendLine(state, lineIndex, "", line.text, "narration", pending),
        );
        continue;
      }

      switch (line.command) {
        case "warp": {
          if (target === undefined || target <= index) {
            // 未命中时顺序执行。回跳无法用一次前向扫描展开，保留后文并标记不确定性。
            if (target !== undefined) degraded = true;
            nextStates.push(state);
          } else {
            const incoming = arrivals.get(target);
            if (incoming) incoming.push(state);
            else arrivals.set(target, [state]);
          }
          break;
        }

        case "decision": {
          // pending multiline 属于选择前的观众，必须以选择前条件 flush
          const flushed = withFlushedMultiline(state, pending);
          const parsed = decision;
          if (!parsed || "error" in parsed) {
            // 无效 decision：runtime 已重置 value/references，但不产生选择
            nextStates.push({
              ...flushed,
              references: null,
              selectedValue: 0,
            });
            break;
          }

          if (!decisions.has(lineIndex)) {
            decisions.set(lineIndex, {
              decisionId: lineIndex,
              lineIndex,
              options: parsed.options,
            });
            domains.set(
              lineIndex,
              parsed.options.map((option) => option.optionIndex),
            );
            decisionCount += 1;
          }
          for (const option of parsed.options) {
            // The reader can show labels even if committing a choice fails.
            if (option.value === null) continue;
            nextStates.push({
              ...flushed,
              condition: conditions.and(
                flushed.condition,
                conditions.choice(lineIndex, option.optionIndex),
              ),
              references: null,
              selectedValue: option.value,
            });
          }
          break;
        }

        case "predicate": {
          // predicate 恒过闸门；pending multiline 的观众条件不受影响
          nextStates.push(
            references && "error" in references
              ? state
              : { ...state, references: references ?? null },
          );
          break;
        }

        case "multiline": {
          const text = line.trailingText;
          if (!text) {
            // runtime 只清空对话框，不动累积
            nextStates.push(state);
            break;
          }
          let fragment: ReturnType<typeof readMultilineParams>;
          try {
            fragment = readMultilineParams(line);
          } catch (error) {
            nextStates.push(playbackFailure(state, error));
            break;
          }
          const current = withAccumulationSource(state, "multiline", pending);
          // name 取该段首片段的（原生 UpdateCell 传 null 不改单元格名）
          const base = current.multiline ?? {
            lastLineIndex: lineIndex,
            name: fragment.speaker,
            source: "multiline" as const,
            text: "",
          };
          let next: SymbolicState = {
            ...current,
            multiline: {
              ...base,
              lastLineIndex: lineIndex,
              text: base.text + text,
              seekable: current.stickers !== null,
            },
          };
          if (fragment.end) next = withFlushedMultiline(next, pending);
          nextStates.push(next);
          break;
        }

        case "animtext": {
          // 2801 AVGReaderModeAdapter._ProcessAnimText / _HandleAnimTextCommand
          // (0x1842B6E20 / 0x1842B5710)：先结束累积，再将各段合为一条无署名文本。
          const flushed = withFlushedMultiline(state, pending);
          const text = joinAnimText(expandStoryText(line.content, variables));
          if (text) {
            emitText(
              flushed,
              {
                lineIndex,
                source: "animtext",
                speaker: "",
                spans: [{ color: null, text }],
              },
              pending,
            );
          }
          nextStates.push(flushed);
          break;
        }

        case "stickerclear":
        case "sticker":
        case "subtitle": {
          // 播放先处理槽位和布局。hidelog 只影响阅读器。
          const { stickers, displayed } = overlayPlayback(
            state.stickers,
            line,
            variables,
          );
          const played =
            stickers === state.stickers ? state : { ...state, stickers };
          if (line.command === "stickerclear") {
            nextStates.push(played);
            break;
          }
          const log = overlayLog(line);
          if (!log) {
            nextStates.push(played);
            break;
          }
          const { text, multi } = log;
          if (multi) {
            // multi=true 追加到同一个贴纸，日志上也合成一条（web 约定）；
            // 但与对白 multiline 分属不同 source，不会互相污染
            const current = withAccumulationSource(
              played,
              line.command,
              pending,
            );
            const base = current.multiline ?? {
              lastLineIndex: lineIndex,
              name: "",
              source: line.command,
              text: "",
            };
            nextStates.push({
              ...current,
              multiline: {
                ...base,
                lastLineIndex: lineIndex,
                text: base.text + text,
                seekable: displayed,
              },
            });
            break;
          }
          nextStates.push(
            appendLine(
              played,
              lineIndex,
              "",
              text,
              line.command,
              pending,
              displayed,
            ),
          );
          break;
        }

        case "dialog": {
          // `[Dialog(text)]` / `[imagegroup=..]文本` 等落到 dialog 哨兵命令；
          // 只有带 content 的才像对白一样显示并重置 multiline
          const name = exactArg(line.args, "name");
          nextStates.push(
            line.content && name === null
              ? { ...state, stickers: null }
              : appendLine(
                  state,
                  lineIndex,
                  boxedParamString(name),
                  line.content,
                  "dialogue",
                  pending,
                ),
          );
          break;
        }

        case "aside": {
          // 原生 reader mode 的 _ProcessAside：content 非空时结束累积，并记一条
          // 无说话人的对白格（_HandleAddDialogCell(Empty, …)）；空 content 不动
          nextStates.push(
            appendLine(
              state,
              lineIndex,
              "",
              line.content,
              "narration",
              pending,
            ),
          );
          break;
        }

        case "endtip": {
          // runtime 只在自动播放下显示 endtip（shouldProcessEndtip），显示时
          // 才 resetMultiline。是否重置取决于播放时的自动播放状态，静态分析
          // 判定不了，这里按手动播放（无副作用）处理；全语料里 endtip 之后
          // 都没有后续累积，两种取法产出的条目完全一致。
          // endtip 文本本身不进日志——原生 reader mode 有 endtip cell，但 web
          // runtime 手动播放时根本不显示它，收录反而会多出播放时看不到的行。
          nextStates.push(state);
          break;
        }

        default: {
          try {
            if (state.stickers)
              playbackChecks.get(line.command)?.(line, state.stickers);
          } catch (error) {
            nextStates.push(playbackFailure(state, error));
            break;
          }
          nextStates.push(state);
          break;
        }
      }
    }

    // decision 行产生一个 choice emission（audience = 执行该 decision 的
    // 全部状态条件之和）；被闸门挡住的路径看不到这个选择框。
    if (line.kind === "command" && line.command === "decision") {
      const parsed = decision;
      const executing = states.filter((state) => passesGate(state, line));
      if (parsed && "options" in parsed && executing.length > 0) {
        const choiceEmission: ChoiceEmission = {
          audience: conditions.or(executing.map((state) => state.condition)),
          decisionId: lineIndex,
          kind: "choice",
          lineIndex,
          options: parsed.options,
        };
        emissions.push(choiceEmission);
      }
    }

    // 目标一定紧跟有效的 Label。在该 Label 结算后合流，末尾标签也能结算累积。
    const incoming = arrivals.get(index + 1);
    states = incoming ? nextStates.concat(incoming) : nextStates;
    arrivals.delete(index + 1);
    mergeStates(index, pending);

    flushPending(pending);
  }

  // 脚本结束：各路径剩余的 multiline 累积各自成条
  const tail = new Map<string, PendingText>();
  for (const state of states) withFlushedMultiline(state, tail);
  flushPending(tail);

  return {
    conditions,
    decisions,
    emissions,
    stats: {
      conditionCount: conditions.size,
      decisionCount,
      // 条件乘积数失控与符号状态爆炸共用一套退化契约
      degraded: degraded || conditions.degraded,
      emissionCount: emissions.length,
      lineCount: lines.length,
      peakStateCount,
    },
  };
}
