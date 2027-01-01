import { expandStoryText } from "@/engines/story-player/textVariables";
import type { ParsedLine } from "@/engines/story-player/types";

/**
 * 独立 runtime oracle：按行解释剧本、模拟一条具体玩家路径的小解释器。
 *
 * 与 src/.../engine/log/symbolicFlow.ts 是两套独立实现：oracle 用具体的
 * (selectedValue, references, pendingMultiline) 单实例状态直接走流程，
 * 不做任何符号分裂/合并。两者对同一剧本+同一选择历史必须给出完全一致
 * 的可见文本序列，这是全语料校验的 ground truth。
 *
 * 语义来源（与 runtime processLoop / DecisionPanel 逐条对齐）：
 * - 闸门：value≠0 且 references 非空时，只有 predicate 指令和命中
 *   references 的行能执行；
 * - decision 先重置 value=0/refs=null，options 缺失或为空引用时不产生选择；
 * - 选项按钮按 options 下标渲染；
 * - 非空对白或旁白重置 multiline，空文本不重置；
 * - multiline 空片段不动累积；sticker/subtitle 的 hidelog/multi 是
 *   web 日志侧规则，但两种累积不共用缓冲（原生在 sticker/subtitle 处
 *   会 _TryEndMultilineMode）；
 * - decision 的 values 缺项取 0（原生 _GetOptionValue 越界返回 0）；
 * - 选项文本的 `&` 禁用前缀（原生 _SetupOptionText 剥前缀 +
 *   interactable=false）只作用于渲染层，不影响分支枚举/取值，oracle
 *   不解析它。
 */

export interface OracleChoice {
  lineIndex: number;
  optionIndex: number;
  value: number;
}

export interface OracleEntry {
  lineIndex: number;
  speaker: string;
  source:
    | "animtext"
    | "dialogue"
    | "multiline"
    | "narration"
    | "sticker"
    | "subtitle";
  text: string;
}

export interface OracleTrace {
  choices: OracleChoice[];
  entries: OracleEntry[];
}

export type ChoiceProvider = (lineIndex: number, optionCount: number) => number;

interface MultilineBuffer {
  name: string;
  text: string;
  /** 累积来源；对白 multiline 与 sticker/subtitle 各自成段 */
  source: "multiline" | "sticker" | "subtitle";
  lastLineIndex: number;
}

const toStringValue = (value: unknown): string => String(value ?? "");

// Independent Convert.ToString for display fields. Round before deciding
// whether the invariant Double format uses a mantissa and exponent.
function displayText(value: unknown): string {
  if (typeof value === "boolean") return value ? "True" : "False";
  if (typeof value !== "number" || !Number.isFinite(value))
    return toStringValue(value);
  const rounded = Number(value.toPrecision(15));
  const magnitude = Math.abs(rounded);
  if (magnitude === 0 || (magnitude >= 0.0001 && magnitude < 1e15))
    return String(rounded);
  return value
    .toExponential(14)
    .replace(/\.?0+e/, "e")
    .replace(
      /e([+-])(\d+)$/,
      (_, sign, digits) => `E${sign}${digits.padStart(2, "0")}`,
    );
}

function flag(value: unknown): boolean {
  if (typeof value === "string")
    return /^[\p{White_Space}\0]*true[\p{White_Space}\0]*$/iu.test(value);
  return typeof value === "number"
    ? value !== 0
    : value === true || (typeof value === "bigint" && Boolean(value));
}

const toIntList = (value: unknown): number[] =>
  toStringValue(value)
    .split(";")
    .map((chunk) => {
      const match = /^[\t\n\v\f\r ]*([+-]?\d+)[\t\n\v\f\r ]*$/.exec(chunk);
      const parsed = Number(match?.[1]);
      return parsed >= -2_147_483_648 && parsed <= 2_147_483_647 ? parsed : 0;
    });

export function executeStoryPath(
  lines: readonly ParsedLine[],
  choose: ChoiceProvider,
  variables: Record<string, unknown> = {},
): OracleTrace {
  let selectedValue = 0;
  let references: number[] | null = null;
  let pending: MultilineBuffer | null = null;
  // pending 会被 flush/append 闭包改写；经 getter 读取以绕开直线流收窄
  const peek = (): MultilineBuffer | null => pending;

  const choices: OracleChoice[] = [];
  const entries: OracleEntry[] = [];

  const flush = (): void => {
    if (pending && pending.text) {
      entries.push({
        lineIndex: pending.lastLineIndex,
        speaker: expandStoryText(pending.name, variables),
        source: pending.source,
        text: expandStoryText(pending.text, variables),
      });
    }
    pending = null;
  };

  /** 换累积来源前先结算旧段（原生在 sticker/subtitle/dialog 处会
   * _TryEndMultilineMode），否则对白和贴纸文本会粘成一条 */
  const switchAccumulation = (source: MultilineBuffer["source"]): void => {
    const current = peek();
    if (current && current.source !== source) flush();
  };

  const append = (
    lineIndex: number,
    speaker: string,
    text: string,
    source: OracleEntry["source"],
  ): void => {
    flush();
    if (text)
      entries.push({
        lineIndex,
        speaker: expandStoryText(speaker, variables),
        source,
        text: expandStoryText(text, variables),
      });
  };

  const blocked = (line: ParsedLine): boolean => {
    if (line.kind === "command" && line.command === "predicate") return false;
    if (selectedValue === 0) return false;
    if (references === null || references.length === 0) return false;
    return !references.includes(selectedValue);
  };

  const resolve = (value: unknown) =>
    typeof value === "string" &&
    value.startsWith("$") &&
    Object.hasOwn(variables, value.slice(1))
      ? variables[value.slice(1)]
      : value;

  const labels = new Map<string, number>();
  for (const [index, line] of lines.entries()) {
    if (line.kind !== "command" || line.argsInvalid || line.command !== "label")
      continue;
    if (!Object.hasOwn(line.args, "name")) continue;
    const name = line.variablesResolved
      ? line.args.name
      : resolve(line.args.name);
    if (name != null) labels.set(displayText(name), index);
  }

  for (let index = 0; index < lines.length; index++) {
    const line = lines[index]!;
    if (line.kind === "command" && line.argsInvalid) continue;
    if (blocked(line)) continue;

    if (line.kind === "dialogue") {
      // 空对白只隐藏对话框，不结束 multiline 累积
      if (!line.text) continue;
      const speaker = line.variablesResolved
        ? line.speaker
        : displayText(resolve(line.speaker));
      append(line.lineNumber, speaker, line.text, "dialogue");
      continue;
    }

    if (line.kind === "narration") {
      if (!line.text) continue;
      append(line.lineNumber, "", line.text, "narration");
      continue;
    }

    const arg = (key: string) => {
      if (!Object.hasOwn(line.args, key)) return undefined;
      return line.variablesResolved ? line.args[key] : resolve(line.args[key]);
    };
    switch (line.command) {
      case "warp": {
        const name = arg("name");
        const label = name == null ? undefined : labels.get(displayText(name));
        // 循环末尾再自增，下一次从标签之后执行。回跳只做单遍阅读。
        if (label !== undefined && label > index) index = label;
        break;
      }

      case "decision": {
        flush();
        const options = arg("options");
        if (options === undefined || options === null) {
          selectedValue = 0;
          references = null;
          break;
        }
        // 无法提交的选择没有成功路径，保留本次选择之前的文本。
        if (arg("values") === null) return { choices, entries };
        const labels = displayText(options).split(";");
        const values = toIntList(arg("values"));
        const optionIndex = choose(line.lineNumber, labels.length);
        // values 缺项取 0，与原生 DecisionPanel._GetOptionValue 越界分支一致
        const value = values[optionIndex] ?? 0;
        selectedValue = value;
        references = null;
        choices.push({ lineIndex: line.lineNumber, optionIndex, value });
        break;
      }

      case "predicate": {
        if (arg("references") === null) break;
        references =
          arg("references") === undefined ? null : toIntList(arg("references"));
        break;
      }

      case "multiline": {
        const text = line.trailingText;
        if (!text) break;
        switchAccumulation("multiline");
        pending = {
          lastLineIndex: line.lineNumber,
          name: peek()?.name ?? displayText(arg("name")),
          source: "multiline",
          text: (peek()?.text ?? "") + text,
        };
        if (flag(arg("end"))) flush();
        break;
      }

      case "animtext": {
        // 实际语料的邮戳只有平铺的 <p=N>…</>。独立提取，避免复用被测解析器。
        const parts = new Map<number, string>();
        for (const match of line.content.matchAll(/<p=(\d+)>(.*?)<\/>/gs)) {
          const id = Number(match[1]);
          if (id > 0) parts.set(id, match[2]!);
        }
        append(line.lineNumber, "", [...parts.values()].join("\n"), "animtext");
        break;
      }

      case "sticker":
      case "subtitle": {
        if (flag(arg("hidelog"))) break;
        const raw = displayText(arg("text"));
        const text =
          line.command === "sticker"
            ? raw.replace(/^\p{White_Space}+|\p{White_Space}+$/gu, "")
            : raw;
        if (!text) break;
        if (flag(arg("multi"))) {
          switchAccumulation(line.command);
          pending = {
            lastLineIndex: line.lineNumber,
            name: peek()?.name ?? "",
            source: line.command,
            text: (peek()?.text ?? "") + text,
          };
          break;
        }
        append(line.lineNumber, "", text, line.command);
        break;
      }

      case "dialog": {
        if (line.content)
          append(
            line.lineNumber,
            displayText(arg("name")),
            line.content,
            "dialogue",
          );
        break;
      }

      case "aside": {
        // 无说话人的对白；空 content 只隐藏对话框
        if (line.content)
          append(line.lineNumber, "", line.content, "narration");
        break;
      }

      default: {
        break;
      }
    }
  }

  flush();
  return { choices, entries };
}

/** 枚举全部可达选择路径（按脚本顺序深度优先，选项按下标展开） */
export function enumerateOracleTraces(
  lines: readonly ParsedLine[],
  variables: Record<string, unknown> = {},
  maxTraces = 2000,
): OracleTrace[] {
  const traces: OracleTrace[] = [];

  const walk = (choices: OracleChoice[]): void => {
    if (traces.length >= maxTraces) return;

    let pendingDecision: { lineIndex: number; optionCount: number } | null =
      null;
    const wrapped: ChoiceProvider = (lineIndex, optionCount) => {
      const existing = choices.find((choice) => choice.lineIndex === lineIndex);
      if (existing) return existing.optionIndex;
      // 探路选择：先按第 0 项走，遇到新 decision 时由外层分裂
      pendingDecision = { lineIndex, optionCount };
      return 0;
    };

    const trace = executeStoryPath(lines, wrapped, variables);
    if (!pendingDecision) {
      traces.push(trace);
      return;
    }

    const { lineIndex, optionCount } = pendingDecision;
    for (let optionIndex = 0; optionIndex < optionCount; optionIndex += 1) {
      if (traces.length >= maxTraces) return;
      walk([...choices, { lineIndex, optionIndex, value: -1 }]);
    }
  };

  walk([]);
  return traces;
}
