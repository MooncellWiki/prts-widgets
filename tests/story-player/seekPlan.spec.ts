import { assert, describe, expect, it, vi } from "vitest";

import type { Context } from "@/widgets/StoryPlayer/context";
import { createExecutionHandle } from "@/widgets/StoryPlayer/engine/execution";
import { planChoicesForLine } from "@/widgets/StoryPlayer/engine/log/seek";
import { analyzeStoryFlow } from "@/widgets/StoryPlayer/engine/log/symbolicFlow";
import { parseScript } from "@/widgets/StoryPlayer/engine/parser";
import { richCharsToTaggedText } from "@/widgets/StoryPlayer/engine/richtext";
import { StoryRuntime } from "@/widgets/StoryPlayer/engine/runtime";
import type {
  DecisionPolicy,
  DecisionSelection,
  TypewriterText,
  LineSeekUpdate,
  StoryAudio,
  StoryRenderer,
  StoryShowItemSlot,
} from "@/widgets/StoryPlayer/engine/types";

import { PlaybackTestFrames } from "./helpers/playbackFrames";
import { FakeRenderer } from "./helpers/runtimeFakes";

/**
 * 行号跳转规划：planChoicesForLine 从符号分析产物里取出「到达目标行的
 * 选择方案」。语义依据与 LogAllList 的 exact 高亮同一条等价关系——满足
 * audience 条件的赋值对应一条能看到该文本的 runtime 选择历史。
 */
const planFor = (source: readonly string[], target: number) =>
  planChoicesForLine(analyzeStoryFlow(parseScript(source)), target);

describe("planChoicesForLine", () => {
  it("returns an empty plan for scripts without decisions", () => {
    const result = planFor(["[name=A]第一句", "旁白一行", "[name=A]第三句"], 2);
    expect(result).toEqual({
      ok: true,
      plan: { choices: new Map(), degraded: false },
    });
  });

  it("reports not_found for command lines and unknown line numbers", () => {
    const source = ["[delay(time=1)]", '[name="A"]文本'];
    expect(planFor(source, 1)).toEqual({ ok: false, reason: "not_found" });
    expect(planFor(source, 99)).toEqual({ ok: false, reason: "not_found" });
  });

  it("only matches the last line of a multiline run, not its fragments", () => {
    const source = [
      '[multiline(name="A")]第一段', // line 1
      "[multiline]第二段", // line 2
      "[multiline(end=true)]第三段", // line 3 — 合成条目行号
    ];
    expect(planFor(source, 2)).toEqual({ ok: false, reason: "not_found" });
    expect(planFor(source, 3)).toEqual({
      ok: true,
      plan: { choices: new Map(), degraded: false },
    });
  });

  it("keeps the plan empty when the default first option reaches the target", () => {
    const source = [
      '[decision(options="A;B",values="1;2")]', // line 1
      '[name="A路"]默认可达', // line 2（value=1）
      '[predicate(references="2")]', // line 3
      '[name="B路"]只有选 B 才到', // line 4
    ];
    expect(planFor(source, 2)).toEqual({
      ok: true,
      plan: { choices: new Map(), degraded: false },
    });
  });

  it("picks the required option when the target is gated behind it", () => {
    const source = [
      '[decision(options="A;B",values="1;2")]', // line 1
      '[name="A路"]默认文本', // line 2
      '[predicate(references="2")]', // line 3
      '[name="B路"]分支文本', // line 4
    ];
    const result = planFor(source, 4);
    expect(result).toEqual({
      ok: true,
      plan: { choices: new Map([[1, 1]]), degraded: false },
    });
  });

  it("prefers the first option for decisions that do not affect the target", () => {
    const source = [
      '[decision(options="X;Y",values="1;2")]', // line 1 — 与目标无关
      '[decision(options="A;B",values="1;2")]', // line 2
      '[name="公共"]两句公共文本', // line 3
      '[predicate(references="2")]', // line 4
      '[name="B路"]分支', // line 5
    ];
    // 方案里只有 gate 需要的 decision；无关 decision 走默认第 0 项
    expect(planFor(source, 5)).toEqual({
      ok: true,
      plan: { choices: new Map([[2, 1]]), degraded: false },
    });
  });

  it("passes through nested decisions and picks both required options", () => {
    const source = [
      '[decision(options="A;B",values="1;2")]', // line 1
      '[name="公共"]开头', // line 2
      '[predicate(references="2")]', // line 3
      '[decision(options="C;D",values="5;6")]', // line 4（只在 B 路执行）
      '[predicate(references="6")]', // line 5
      '[name="深处"]嵌套分支深处', // line 6
    ];
    const result = planFor(source, 6);
    expect(result).toEqual({
      ok: true,
      plan: {
        choices: new Map([
          [1, 1],
          [4, 1],
        ]),
        degraded: false,
      },
    });
  });
});

/** 只实现 decision-policy 测试脚本会用到的渲染方法（其余走不到） */
class DecisionFakeRenderer {
  private readonly frames = new PlaybackTestFrames();
  readonly onFrameUpdate = this.frames.onFrameUpdate;
  decisionCalls: { options: string[]; values: number[] } = {
    options: [],
    values: [],
  };
  decisionPanelShown = 0;
  showItemKeys: (string | null)[] = [];
  lastDialogue = { speaker: "", text: "" };

  showDecision(
    options: readonly string[],
    values: readonly number[],
    _disabled: readonly boolean[],
    onSelect: (selection: DecisionSelection) => void,
  ): void {
    this.decisionPanelShown += 1;
    this.decisionCalls = { options: [...options], values: [...values] };
    onSelect({ optionIndex: 0, value: values[0] ?? 0 });
  }

  settleDecision(): void {}

  createShowItemSlot(): StoryShowItemSlot {
    return {
      show: async (_args, key, finish) => {
        this.showItemKeys.push(key);
        finish();
      },
      hide: (_args, finish) => finish(),
      destroy: () => {},
    };
  }

  setDialogue(speaker: string, { chars, visibleCount }: TypewriterText): void {
    const text = richCharsToTaggedText(chars.slice(0, visibleCount));
    this.lastDialogue = { speaker, text };
  }

  // 自动点击推进时收尾 DialogPanel 命令
  finishDialogueCommand(): void {}

  readonly onFrameEnd = this.frames.onFrameEnd;

  clearSubtitle(): void {}

  showBattleEffect(): void {}
  resetBattleEffects(): void {}
  resetCgItems(): void {}

  destroy(): void {}
}

const asRenderer = (fake: DecisionFakeRenderer): StoryRenderer =>
  fake as unknown as StoryRenderer;

/** 这些脚本没有任何音频指令，全部方法空实现即可 */
class NoopAudio implements StoryAudio {
  destroy(): void {}
  playMusic(): Promise<void> {
    return Promise.resolve();
  }
  playSound(): Promise<void> {
    return Promise.resolve();
  }
  resetAudio(): void {}
  setMusicVolume(): Promise<void> {
    return Promise.resolve();
  }
  setSoundVolume(): Promise<void> {
    return Promise.resolve();
  }
  stopMusic(): Promise<void> {
    return Promise.resolve();
  }
  stopSound(): Promise<void> {
    return Promise.resolve();
  }
}

const audio: StoryAudio = new NoopAudio();

const createContext = (script: readonly string[]): Context => ({
  linkMap: {},
  script,
});

describe("StoryRuntime decision policy", () => {
  it("auto-picks via the injected policy without showing the panel", async () => {
    const fake = new DecisionFakeRenderer();
    const runtime = new StoryRuntime(
      createContext([
        '[decision(options="A;B",values="1;2")]', // line 1
        '[predicate(references="2")]', // line 2
        '[showitem(image="right")]', // line 3 — 只在选 B 后执行
        '[predicate(references="1;2")]', // line 4
        '[name="A"]done', // line 5
      ]),
      asRenderer(fake),
      audio,
    );

    const seen: number[] = [];
    runtime.setDecisionPolicy((decision) => {
      seen.push(decision.decisionId);
      expect(decision.options).toEqual(["A", "B"]);
      expect(decision.values).toEqual([1, 2]);
      return 1;
    });

    await runtime.start();

    expect(seen).toEqual([1]);
    expect(fake.decisionPanelShown).toBe(0); // 面板从未出现
    expect(fake.showItemKeys).toEqual(["right"]);
    expect(runtime.getDecisionSelectValue()).toBe(2);
    expect(runtime.getLogPosition().selections).toEqual([
      { decisionId: 1, optionIndex: 1, value: 2 },
    ]);
    expect(fake.lastDialogue).toEqual({ speaker: "A", text: "done" });
  });

  it.each<{ name: string; policies: (DecisionPolicy | null)[] }>([
    { name: "returns null", policies: [() => null] },
    { name: "returns an out-of-range index", policies: [() => 99] },
    { name: "has been reset to null", policies: [() => 1, null] },
  ])("falls back to the panel when the policy $name", async ({ policies }) => {
    const fake = new DecisionFakeRenderer();
    const runtime = new StoryRuntime(
      createContext(['[decision(options="A;B",values="1;2")]', '[name="A"]x']),
      asRenderer(fake),
      audio,
    );
    for (const policy of policies) runtime.setDecisionPolicy(policy);

    await runtime.start();
    expect(fake.decisionPanelShown).toBe(1);
    // 记录的是面板（fake 固定选第 0 项）的结果，而不是策略的
    expect(runtime.getLogPosition().selections).toEqual([
      { decisionId: 1, optionIndex: 0, value: 1 },
    ]);
  });
});

/**
 * seekToLine 的编排：快速播放 + 自动选分支直达目标行。三种终态各测一遍，
 * 重点是「谁算人工干预」——脚本自身切播放模式（[theater]、隐式 endtip）
 * 不能被当成使用者干预，否则跳转会在半路无声中止并甩出错误文案。
 */
const seekRuntime = (script: readonly string[]) => {
  const renderer = new FakeRenderer();
  renderer.frames.manual = true;
  return {
    frames: renderer.frames,
    renderer,
    runtime: new StoryRuntime(createContext(script), renderer, audio),
  };
};

/** 等到跳转推出终态；超时说明它卡住了，直接把已收到的通知报出来 */
async function waitForTerminal(
  updates: readonly LineSeekUpdate[],
  frames: PlaybackTestFrames,
): Promise<LineSeekUpdate> {
  for (let tick = 0; tick < 100; tick += 1) {
    const terminal = updates.find((update) => update.phase !== "seeking");
    if (terminal) return terminal;
    await frames.advance(100);
  }
  throw new Error(`seek did not settle: ${JSON.stringify(updates)}`);
}

/** 跳转期间被独占、收尾后要还回来的外层 decision 策略（选第 2 项） */
const outerPolicy = (): number => 1;

describe("StoryRuntime seekToLine", () => {
  it("fast-forwards to the target line and hands control back to manual", async () => {
    const { runtime, frames } = seekRuntime([
      '[name="A"]一',
      '[name="A"]二',
      '[name="A"]三',
    ]);
    const updates: LineSeekUpdate[] = [];
    runtime.seekToLine(3, new Map(), (update) => updates.push(update));
    expect(updates).toEqual([{ phase: "seeking", target: 3 }]);

    await runtime.start();
    expect(await waitForTerminal(updates, frames)).toEqual({
      phase: "reached",
      target: 3,
    });
    expect(runtime.getDisplayedLineIndex()).toBe(3);
    expect(runtime.getAutoPlayState().mode).toBe("default");
  });

  it.each([
    { branch: "show", block: ",block=true" },
    { branch: "show", block: ",block=false" },
    { branch: "append", block: ",block=true" },
    { branch: "append", block: ",block=false" },
    { branch: "append", block: "" },
  ])(
    "waits for a click on the target sticker ($branch$block)",
    async ({ branch, block }) => {
      const preceding =
        branch === "append"
          ? ['[sticker(id="s",multi=true,text="first",delay=0,block=false)]']
          : [];
      const script = [
        '[name="A"]before',
        ...preceding,
        `[sticker(id="s",multi=true,text="target",delay=0${block})]`,
        '[sticker(id="next",text="next",delay=0,block=false)]',
        '[sticker(id="s",duration=0.5)]',
        '[name="A"]after',
      ];
      const target = preceding.length + 2;
      const choices = new Map<number, number>();
      expect(planFor(script, target)).toEqual({
        ok: true,
        plan: { choices, degraded: false },
      });

      const { runtime, renderer, frames } = seekRuntime(script);
      const updates: LineSeekUpdate[] = [];
      runtime.seekToLine(target, choices, (update) => updates.push(update));

      await runtime.start();
      expect(await waitForTerminal(updates, frames)).toEqual({
        phase: "reached",
        target,
      });
      await frames.advance(100, 100);
      expect(runtime.getDisplayedLineIndex()).toBe(target);
      expect(runtime.getState()).toBe("waiting_input");
      expect(runtime.getAutoPlayState().mode).toBe("default");
      renderer.finishStickerTypingNaturally();
      const advance = runtime.advance();
      await frames.advance(100, 100);
      await advance;
      expect(runtime.getDisplayedLineIndex()).toBe(script.length);
    },
  );

  it("resumes the script delay at normal speed after seeking to a branch's nonblocking animtext", async () => {
    const script = [
      '[decision(options="A;B",values="1;2")]',
      '[predicate(references="2")]',
      '[animtext(name="group_location_stamp",block=false)]<p=2>拂晓</>',
      "[delay(time=3)]",
      '[predicate(references="1;2")]',
      '[name="A"]after',
    ];
    const result = planFor(script, 3);
    assert(result.ok);
    expect(result.plan.choices).toEqual(new Map([[1, 1]]));
    const { runtime, renderer, frames } = seekRuntime(script);
    const updates: LineSeekUpdate[] = [];
    runtime.seekToLine(3, result.plan.choices, (update) =>
      updates.push(update),
    );
    const starting = runtime.start();
    expect(await waitForTerminal(updates, frames)).toEqual({
      phase: "reached",
      target: 3,
    });
    expect(renderer.animTextCalls).toHaveLength(1);
    expect(runtime.getDisplayedLineIndex()).toBe(3);
    expect(runtime.getState()).toBe("waiting_timer");
    expect(runtime.getAutoPlayState().mode).toBe("default");
    await frames.advance(16, 2999);
    expect(runtime.getDisplayedLineIndex()).toBe(3);
    await frames.advance(1);
    await starting;
    expect(runtime.getDisplayedLineIndex()).toBe(6);
    expect(runtime.getState()).toBe("waiting_input");
  });

  it.each([
    { phase: "reached", duringLoad: () => {} },
    {
      phase: "aborted",
      duringLoad: (runtime: StoryRuntime) => runtime.setAutoPlayMode("default"),
    },
  ])(
    "preserves block=true while loading the target stamp (seek $phase)",
    async ({ phase, duringLoad }) => {
      const { runtime, renderer, frames } = seekRuntime([
        '[animtext(name="group_location_stamp",block=true)]<p=1>地点</>',
        '[name="A"]after',
      ]);
      const animation = createExecutionHandle(true);
      const loading = Promise.withResolvers<typeof animation>();
      const render = vi
        .spyOn(renderer, "setAnimText")
        .mockReturnValue(loading.promise);
      const updates: LineSeekUpdate[] = [];
      runtime.seekToLine(1, new Map(), (update) => updates.push(update));
      const starting = runtime.start();
      const onComplete = render.mock.calls[0]?.[1];
      assert(onComplete);
      expect(runtime.getDisplayedLineIndex()).toBeNull();
      duringLoad(runtime);

      loading.resolve(animation);
      await frames.advance(16, 16);
      expect(updates.at(-1)).toEqual({ phase, target: 1 });
      expect(runtime.getDisplayedLineIndex()).toBe(1);
      expect(runtime.getState()).toBe("running");
      animation.end();
      onComplete();
      await frames.advance(16);
      await starting;
      expect(runtime.getDisplayedLineIndex()).toBe(2);
      expect(runtime.getState()).toBe("waiting_input");
    },
  );

  it("lets theater advance past the target stamp without a manual click", async () => {
    const { runtime, frames } = seekRuntime([
      "[theater(mode=true)]",
      '[animtext(name="group_location_stamp",block=false)]<p=1>地点</>',
      '[name="A"]after',
    ]);
    const updates: LineSeekUpdate[] = [];
    runtime.seekToLine(2, new Map(), (update) => updates.push(update));
    await runtime.start();
    expect(await waitForTerminal(updates, frames)).toEqual({
      phase: "reached",
      target: 2,
    });
    expect(runtime.getAutoPlayState().mode).toBe("button_auto");
    expect(runtime.getDisplayedLineIndex()).toBe(3);
  });

  it("keeps seeking across [theater], which switches mode on its own", async () => {
    // [theater(mode=true)] 切 button_auto，(mode=false) 的缓存恢复又把
    // quick_play 映射回 default——两次都不是人工干预，跳转要照常推进
    const { runtime, frames } = seekRuntime([
      "[theater(mode=true)]", // line 1
      '[name="A"]幕布里', // line 2
      "[theater(mode=false)]", // line 3
      '[name="A"]目标行', // line 4
    ]);
    const updates: LineSeekUpdate[] = [];
    runtime.seekToLine(4, new Map(), (update) => updates.push(update));

    await runtime.start();
    expect(await waitForTerminal(updates, frames)).toEqual({
      phase: "reached",
      target: 4,
    });
  });

  it("keeps seeking across an unpaired [theater(mode=false)]", async () => {
    // 无缓存的未配对退出会把 running auto play 重置为 default(flow.spec 的
    // 未配对用例)。跳转中途落进 default 就再也推不动——applyScriptAutoPlayMode
    // 的跳转夺回逻辑必须立即切回 quick_play,本用例锁住这一点:卡住的话
    // waitForTerminal 会超时。目标不能紧跟在 exit 后面:那一行不用自动点击
    // 也会显示出来,夺回逻辑坏了也照样到达
    const { runtime, frames } = seekRuntime([
      '[name="A"]一', // line 1
      "[theater(mode=false)]", // line 2:unpaired exit,cache 已空
      '[name="A"]二', // line 3:要靠自动点击才能推过去
      '[name="A"]三', // line 4:目标行
    ]);
    const updates: LineSeekUpdate[] = [];
    runtime.seekToLine(4, new Map(), (update) => updates.push(update));

    await runtime.start();
    expect(await waitForTerminal(updates, frames)).toEqual({
      phase: "reached",
      target: 4,
    });
    expect(runtime.getDisplayedLineIndex()).toBe(4);
  });

  it("hands a target inside [theater] back to the theater's button auto", async () => {
    // theater 段内点击全被吞掉，到达后若照常切手动就再也推不动。交还
    // button_auto 后剧情自己播到 exit，exit 再把跳转期间缓存的 quick_play
    // 映射回 default
    const { runtime, frames } = seekRuntime([
      "[theater]", // line 1
      '[name="A"]一', // line 2
      '[name="A"]二', // line 3：目标行
      "[theater(mode=false)]", // line 4
      '[name="A"]三', // line 5
    ]);
    const updates: LineSeekUpdate[] = [];
    let modeAtReach: string | undefined;
    runtime.seekToLine(3, new Map(), (update) => {
      updates.push(update);
      if (update.phase === "reached")
        modeAtReach = runtime.getAutoPlayState().mode;
    });

    await runtime.start();
    expect(await waitForTerminal(updates, frames)).toEqual({
      phase: "reached",
      target: 3,
    });
    expect(modeAtReach).toBe("button_auto");
    await frames.advance(100, 100, 1600, 100, 100);
    expect(runtime.getDisplayedLineIndex()).toBe(5);
    expect(runtime.getAutoPlayState().mode).toBe("default");
  });

  it("reports missed when the whole script plays out without the target", async () => {
    // parser 会补一条隐式 endtip，它同样要切回手动——不能变成 aborted
    const { runtime, frames } = seekRuntime(['[name="A"]一', '[name="A"]二']);
    const updates: LineSeekUpdate[] = [];
    runtime.seekToLine(999, new Map(), (update) => updates.push(update));

    await runtime.start();
    expect(await waitForTerminal(updates, frames)).toEqual({
      phase: "missed",
      reason: "finished",
      target: 999,
    });
  });

  it("aborts when the user switches the play mode themselves", async () => {
    const { runtime } = seekRuntime(['[name="A"]一', '[name="A"]二']);
    const updates: LineSeekUpdate[] = [];
    runtime.seekToLine(2, new Map(), (update) => updates.push(update));

    runtime.setAutoPlayMode("default"); // 公开入口 = 使用者发起
    expect(updates).toEqual([
      { phase: "seeking", target: 2 },
      { phase: "aborted", target: 2 },
    ]);
  });

  it("cancels silently and gives the previously injected policy back", async () => {
    const { runtime } = seekRuntime([
      '[decision(options="A;B",values="1;2")]', // line 1
      '[name="A"]x', // line 2
    ]);
    runtime.setDecisionPolicy(outerPolicy);

    const updates: LineSeekUpdate[] = [];
    const cancel = runtime.seekToLine(2, new Map([[1, 0]]), (update) =>
      updates.push(update),
    );
    cancel();

    // 取消是静默的：只有武装时那条 seeking，没有终态
    expect(updates).toEqual([{ phase: "seeking", target: 2 }]);
    // 跳转期间被独占的策略还回来了：外层策略选第 2 项
    await runtime.start();
    expect(runtime.getLogPosition().selections).toEqual([
      { decisionId: 1, optionIndex: 1, value: 2 },
    ]);
  });
});
